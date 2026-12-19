import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { expenseChangeError, readReason } from '../server/src/projects/expenseAudit.ts';
import {
    createProjectExpensePaymentForExpense,
    normalizePaymentDate,
    updateProjectExpensePaymentRow,
    voidProjectExpensePaymentRow,
} from '../server/src/projects/expensePayments.ts';
import { createProjectExpenseForProject, updateProjectExpenseRow, voidProjectExpenseRow } from '../server/src/projects/expenses.ts';

// Every expense and payment write must be ONE call to apply_expense_change (migration 0051), which writes the
// record, recomputes the bill status and inserts the audit row in a single transaction. These tests check that the
// API never writes those tables or the audit log directly, sends the right audit inputs, and maps database
// failures (which roll the whole call back) to the right status codes.

type Canned = Record<string, { one?: unknown; list?: unknown[] }>;
type RpcCall = { fn: string; args: any };
let originalFrom: unknown;
let originalRpc: unknown;
let directWrites: Array<{ table: string; op: string }> = [];
let rpcCalls: RpcCall[] = [];
let rpcResult: { data?: any; error?: any } | null = null;

function install(canned: Canned) {
    originalFrom = (supabaseAdmin as any).from;
    originalRpc = (supabaseAdmin as any).rpc;
    directWrites = [];
    rpcCalls = [];
    rpcResult = null;
    (supabaseAdmin as any).from = (table: string) => {
        const chain: any = new Proxy({}, {
            get(_t, prop) {
                if (prop === 'insert' || prop === 'update' || prop === 'delete' || prop === 'upsert') {
                    return () => { directWrites.push({ table, op: String(prop) }); return chain; };
                }
                if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: canned[table]?.one ?? null, error: null });
                if (prop === 'then') {
                    return (resolve: (v: unknown) => void) => resolve({ data: canned[table]?.list ?? [], count: (canned[table]?.list ?? []).length, error: null });
                }
                return () => chain;
            },
        });
        return chain;
    };
    (supabaseAdmin as any).rpc = async (fn: string, args: any) => {
        rpcCalls.push({ fn, args });
        if (rpcResult) return rpcResult;
        return { data: { before: args.p_entity_id ? { id: args.p_entity_id } : null, after: { id: args.p_entity_id ?? 'new1', ...args.p_values } }, error: null };
    };
}
afterEach(() => {
    if (originalFrom) (supabaseAdmin as any).from = originalFrom;
    if (originalRpc) (supabaseAdmin as any).rpc = originalRpc;
    originalFrom = null;
    originalRpc = null;
});

const project = { id: 'p1', company_id: 'c1', project_number: 'P1', name: 'Villa' };
const bill = (extra: Record<string, unknown> = {}) => ({ id: 'e1', project_id: 'p1', expense_type: 'supplier_bill', status: 'unpaid', bill_amount: 1000, projects: project, ...extra });
const payment = (extra: Record<string, unknown> = {}) => ({
    id: 'pay1', project_expense_id: 'e1', company_id: 'c1', amount: 300, payment_date: '2026-12-01', payment_method: 'cash',
    voided_at: null, project_expenses: { id: 'e1', project_id: 'p1', projects: project }, ...extra,
});
const onlyAtomicWrites = () => {
    assert.deepEqual(directWrites, [], 'no direct write to an expense, payment or audit table');
    assert.ok(rpcCalls.every((c) => c.fn === 'apply_expense_change'));
};

// ── Helpers ──────────────────────────────────────────────────────────────────
test('reason helper trims, caps and treats blank as missing', () => {
    assert.equal(readReason('  wrong entry '), 'wrong entry');
    assert.equal(readReason('   '), null);
    assert.equal(readReason(undefined), null);
    assert.equal(readReason('x'.repeat(900))?.length, 500);
});

test('payment date: today when absent, valid dates kept, bad dates refused (the column is NOT NULL)', () => {
    assert.match(normalizePaymentDate(undefined), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(normalizePaymentDate(null), /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(normalizePaymentDate('2026-12-10'), '2026-12-10');
    assert.equal(normalizePaymentDate('2026-12-10T08:00:00Z'), '2026-12-10');
    assert.throws(() => normalizePaymentDate('10/12/2026'), (e: any) => e.statusCode === 400);
    assert.throws(() => normalizePaymentDate('2026-13-45'), (e: any) => e.statusCode === 400);
});

test('database errors from the atomic call map to user-safe status codes; anything else stays a 500', () => {
    assert.equal(expenseChangeError({ code: 'P0002', message: 'Record not found for this company.' }).statusCode, 404);
    assert.equal(expenseChangeError({ code: '22023', message: 'Give a reason.' }).statusCode, 400);
    assert.equal(expenseChangeError({ code: 'P0001', message: 'Payment exceeds the expense outstanding amount.' }).statusCode, 409);
    const raw = { code: '42P01', message: 'relation does not exist' };
    assert.equal(expenseChangeError(raw), raw, 'unknown database errors are not exposed as user messages');
});

// ── Rollback: a failed operation leaves nothing behind ───────────────────────
test('rollback: when the database rejects the change, the API surfaces it and makes no separate audit write', async () => {
    install({ project_expense_payments: { one: payment() }, project_expenses: { one: bill() } });
    rpcResult = { data: null, error: { code: 'P0001', message: 'Payment exceeds the expense outstanding amount. Available: 700.00, requested: 900.00.' } };
    await assert.rejects(
        updateProjectExpensePaymentRow('pay1', 'c1', { amount: 900, reason: 'typo' }, 'u1'),
        (e: any) => e.statusCode === 409 && /exceeds/.test(e.message),
    );
    assert.equal(rpcCalls.length, 1, 'one atomic call: the audit row is inside it, so it rolled back with the change');
    onlyAtomicWrites();

    install({ project_expenses: { one: bill() } });
    rpcResult = { data: null, error: { code: 'P0001', message: 'This bill has active payments. Cancel its payments first, then cancel the bill.' } };
    await assert.rejects(voidProjectExpenseRow('e1', 'c1', { userId: 'u1', reason: 'duplicate' }), (e: any) => e.statusCode === 409);
    onlyAtomicWrites();

    install({ project_expenses: { one: bill() } });
    rpcResult = { data: null, error: { code: 'XX000', message: 'internal' } };
    await assert.rejects(voidProjectExpenseRow('e1', 'c1', { userId: 'u1', reason: 'duplicate' }), (e: any) => e.statusCode === undefined);
    onlyAtomicWrites();
});

// ── Expense creation, edit, cancellation ─────────────────────────────────────
test('expense creation is one audited call with the actor and the full new values', async () => {
    install({ projects: { one: { id: 'p1', company_id: 'c1' } }, project_expenses: { one: bill() } });
    await createProjectExpenseForProject('p1', 'c1', { supplierName: 'ACME', billAmount: 500, expenseType: 'supplier_bill' }, 'u1');
    assert.equal(rpcCalls.length, 1);
    const { args } = rpcCalls[0];
    assert.equal(args.p_entity, 'project_expense');
    assert.equal(args.p_action, 'create');
    assert.equal(args.p_actor_id, 'u1');
    assert.equal(args.p_company_id, 'c1');
    assert.equal(args.p_values.bill_amount, 500);
    assert.equal(args.p_values.status, 'unpaid');
    assert.equal(args.p_values.created_by, 'u1');
    onlyAtomicWrites();
});

test('bill edit is one audited call: only the changed fields, the actor, and an optional reason', async () => {
    install({ project_expenses: { one: bill({ status: 'partially_paid' }) }, project_expense_payments: { list: [{ amount: 300, voided_at: null }] } });
    await updateProjectExpenseRow('e1', 'c1', { billAmount: 1200, reason: 'supplier corrected the invoice' }, 'u1');
    assert.equal(rpcCalls.length, 1);
    const { args } = rpcCalls[0];
    assert.equal(args.p_entity, 'project_expense');
    assert.equal(args.p_action, 'update');
    assert.equal(args.p_entity_id, 'e1');
    assert.equal(args.p_actor_id, 'u1');
    assert.deepEqual(args.p_values, { bill_amount: 1200 });
    assert.equal(args.p_reason, 'supplier corrected the invoice');
    onlyAtomicWrites();

    // No reason is needed for an ordinary edit.
    install({ project_expenses: { one: bill({ expense_type: 'direct', status: 'unpaid' }) }, project_expense_payments: { list: [] } });
    await updateProjectExpenseRow('e1', 'c1', { description: 'Cement, 50 bags' }, 'u1');
    assert.equal(rpcCalls[0].args.p_reason, null);
    assert.deepEqual(rpcCalls[0].args.p_values, { description: 'Cement, 50 bags' });
});

test('expense cancellation needs a reason, and is one audited call with it', async () => {
    install({ project_expenses: { one: bill() } });
    await assert.rejects(voidProjectExpenseRow('e1', 'c1', { userId: 'u1' }), (e: any) => e.statusCode === 400 && /reason/.test(e.message));
    assert.equal(rpcCalls.length, 0);

    install({ project_expenses: { one: bill() } });
    await voidProjectExpenseRow('e1', 'c1', { userId: 'u1', reason: '  duplicate entry ' });
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].args.p_action, 'void');
    assert.equal(rpcCalls[0].args.p_reason, 'duplicate entry');
    assert.equal(rpcCalls[0].args.p_actor_id, 'u1');
    onlyAtomicWrites();

    install({ project_expenses: { one: bill({ status: 'void', voided_at: '2026-12-01T00:00:00Z' }) } });
    await voidProjectExpenseRow('e1', 'c1', { userId: 'u1', reason: 'again' });
    assert.equal(rpcCalls.length, 0, 'already cancelled: quiet no-op');
});

// ── Supplier payments ────────────────────────────────────────────────────────
test('payment creation is one audited call; refused for a direct expense; a missing date is filled in', async () => {
    install({ project_expenses: { one: bill({ expense_type: 'direct' }) } });
    await assert.rejects(createProjectExpensePaymentForExpense('e1', 'c1', { amount: 10 }, 'u1'), (e: any) => e.statusCode === 400 && /supplier bill/.test(e.message));
    assert.equal(rpcCalls.length, 0);

    install({ project_expenses: { one: bill() }, project_expense_payments: { list: [] } });
    await createProjectExpensePaymentForExpense('e1', 'c1', { amount: 100, paymentDate: null, referenceNumber: 'UTR1' }, 'u1');
    assert.equal(rpcCalls.length, 1);
    const { args } = rpcCalls[0];
    assert.equal(args.p_entity, 'project_expense_payment');
    assert.equal(args.p_action, 'create');
    assert.equal(args.p_actor_id, 'u1');
    assert.equal(args.p_values.project_expense_id, 'e1');
    assert.equal(args.p_values.amount, 100);
    assert.equal(args.p_values.reference_number, 'UTR1');
    assert.match(args.p_values.payment_date, /^\d{4}-\d{2}-\d{2}$/);
    onlyAtomicWrites();
});

test('payment edit: voided is refused with 409, a reason is required, and a valid edit is one audited call', async () => {
    install({ project_expense_payments: { one: payment({ voided_at: '2026-12-02T00:00:00Z' }) } });
    await assert.rejects(updateProjectExpensePaymentRow('pay1', 'c1', { notes: 'x', reason: 'r' }, 'u1'), (e: any) => e.statusCode === 409 && /cancelled/.test(e.message));
    assert.equal(rpcCalls.length, 0);

    install({ project_expense_payments: { one: payment() } });
    await assert.rejects(updateProjectExpensePaymentRow('pay1', 'c1', { notes: 'x' }, 'u1'), (e: any) => e.statusCode === 400 && /reason/.test(e.message));
    assert.equal(rpcCalls.length, 0);

    install({ project_expense_payments: { one: payment() } });
    await updateProjectExpensePaymentRow('pay1', 'c1', {}, 'u1');
    assert.equal(rpcCalls.length, 0, 'nothing to change: nothing written');

    install({ project_expense_payments: { one: payment() } });
    await updateProjectExpensePaymentRow('pay1', 'c1', { notes: 'corrected', reason: 'typo in notes' }, 'u1');
    assert.equal(rpcCalls.length, 1);
    const { args } = rpcCalls[0];
    assert.equal(args.p_action, 'update');
    assert.equal(args.p_entity_id, 'pay1');
    assert.deepEqual(args.p_values, { notes: 'corrected' });
    assert.equal(args.p_reason, 'typo in notes');
    assert.equal(args.p_actor_id, 'u1');
    onlyAtomicWrites();
});

test('payment cancellation needs a reason; a valid one is one audited call; an already voided payment is a no-op', async () => {
    install({ project_expense_payments: { one: payment() } });
    await assert.rejects(voidProjectExpensePaymentRow('pay1', 'c1', { userId: 'u1' }), (e: any) => e.statusCode === 400 && /reason/.test(e.message));
    assert.equal(rpcCalls.length, 0);

    install({ project_expense_payments: { one: payment() } });
    await voidProjectExpensePaymentRow('pay1', 'c1', { userId: 'u1', reason: 'paid twice' });
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].args.p_action, 'void');
    assert.equal(rpcCalls[0].args.p_reason, 'paid twice');
    onlyAtomicWrites();

    install({ project_expense_payments: { one: payment({ voided_at: '2026-12-02T00:00:00Z' }) } });
    await voidProjectExpensePaymentRow('pay1', 'c1', { userId: 'u1', reason: 'again' });
    assert.equal(rpcCalls.length, 0);
});

// ── Company isolation ────────────────────────────────────────────────────────
test('another company cannot create, change or cancel; the atomic call always carries the caller company', async () => {
    const otherProject = { id: 'p1', company_id: 'c2' };
    install({ project_expense_payments: { one: payment({ project_expenses: { id: 'e1', project_id: 'p1', projects: otherProject } }) } });
    await assert.rejects(updateProjectExpensePaymentRow('pay1', 'c1', { notes: 'x', reason: 'r' }, 'u1'), (e: any) => e.statusCode === 403);
    await assert.rejects(voidProjectExpensePaymentRow('pay1', 'c1', { userId: 'u1', reason: 'r' }), (e: any) => e.statusCode === 403);

    install({ project_expenses: { one: bill({ projects: otherProject }) } });
    await assert.rejects(createProjectExpensePaymentForExpense('e1', 'c1', { amount: 10 }, 'u1'), (e: any) => e.statusCode === 403);
    await assert.rejects(updateProjectExpenseRow('e1', 'c1', { description: 'x' }, 'u1'), (e: any) => e.statusCode === 403);
    await assert.rejects(voidProjectExpenseRow('e1', 'c1', { userId: 'u1', reason: 'r' }), (e: any) => e.statusCode === 403);
    assert.equal(rpcCalls.length, 0);

    install({ projects: { one: null } });
    await assert.rejects(createProjectExpenseForProject('p9', 'c1', { billAmount: 10 }, 'u1'), (e: any) => e.statusCode === 404);
    assert.equal(rpcCalls.length, 0);

    install({ project_expenses: { one: bill() } });
    await voidProjectExpenseRow('e1', 'c1', { userId: 'u1', reason: 'r' });
    assert.equal(rpcCalls[0].args.p_company_id, 'c1', 'the database re-checks the row belongs to this company');
});
