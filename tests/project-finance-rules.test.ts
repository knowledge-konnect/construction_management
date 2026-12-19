import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { supabaseAdmin } from '../server/src/auth.ts';
import { expenseRuleError } from '../server/src/projects/projectRules.ts';
import { createProjectExpenseForProject, updateProjectExpenseRow } from '../server/src/projects/expenses.ts';
import { createProjectAttachmentForProject } from '../server/src/projects/attachments.ts';

test('expenseRuleError checks amount, status and dates', () => {
    assert.equal(expenseRuleError({ billAmount: 100 }, { creating: true }), null);
    for (const billAmount of [0, -5, 'abc', null, undefined, Number.NaN]) {
        assert.match(expenseRuleError({ billAmount }, { creating: true }) ?? '', /greater than 0/, String(billAmount));
    }
    assert.match(expenseRuleError({ billAmount: 0 }, { creating: false }) ?? '', /greater than 0/);
    assert.equal(expenseRuleError({ status: 'paid' }, { creating: false }), null, 'amount untouched on update');
    assert.match(expenseRuleError({ billAmount: 10, status: 'void' }, { creating: true }) ?? '', /Cancel action/);
    assert.match(expenseRuleError({ billAmount: 10, billDate: '2026-12-10', dueDate: '2026-12-01' }, { creating: true }) ?? '', /Due date cannot be earlier/);
    assert.match(expenseRuleError({ dueDate: '2026-12-01', currentBillDate: '2026-12-10' }, { creating: false }) ?? '', /Due date cannot be earlier/);
    assert.match(expenseRuleError({ billAmount: 10, billDate: 'x' }, { creating: true }) ?? '', /valid dates/);
});

type Canned = Record<string, { one?: unknown; list?: unknown[] }>;
let original: unknown;
let originalRpc: unknown;
let captured: Array<{ table: string; op: string; payload: any }> = [];
// Expense writes go through the apply_expense_change RPC (migration 0051); record them as the insert/update they perform.
const RPC_TABLE: Record<string, string> = { project_expense: 'project_expenses', project_expense_payment: 'project_expense_payments' };
const RPC_OP: Record<string, string> = { create: 'insert', update: 'update', void: 'update' };
function install(canned: Canned) {
    original = (supabaseAdmin as any).from;
    originalRpc = (supabaseAdmin as any).rpc;
    captured = [];
    (supabaseAdmin as any).rpc = async (fn: string, args: any) => {
        if (fn !== 'apply_expense_change') throw new Error(`unexpected rpc ${fn}`);
        captured.push({ table: RPC_TABLE[args.p_entity], op: RPC_OP[args.p_action], payload: args.p_values });
        return { data: { before: null, after: { id: args.p_entity_id ?? 'e1', ...args.p_values } }, error: null };
    };
    (supabaseAdmin as any).from = (table: string) => {
        let op = 'select';
        let payload: any;
        const chain: any = new Proxy({}, { get(_t, prop) {
            if (prop === 'insert') return (value: any) => { op = 'insert'; payload = value; captured.push({ table, op, payload }); return chain; };
            if (prop === 'update') return (value: any) => { op = 'update'; payload = value; captured.push({ table, op, payload }); return chain; };
            if (prop === 'single' || prop === 'maybeSingle') return async () => ({ data: op === 'insert' || op === 'update' ? { id: 'e1', ...payload, projects: null } : canned[table]?.one ?? null, error: null });
            if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: canned[table]?.list ?? [], count: (canned[table]?.list ?? []).length, error: null });
            return () => chain;
        } });
        return chain;
    };
}
afterEach(() => {
    if (original) (supabaseAdmin as any).from = original;
    if (originalRpc) (supabaseAdmin as any).rpc = originalRpc;
    original = null;
    originalRpc = null;
});

test('a supplier bill is created unpaid whatever status is sent, and bad amounts are refused', async () => {
    install({ projects: { one: { id: 'p1', company_id: 'c1' } } });
    await createProjectExpenseForProject('p1', 'c1', { supplierName: 'ACME', billAmount: 500, status: 'paid' }, 'u1');
    assert.equal(captured.find((c) => c.op === 'insert')?.payload.status, 'unpaid');
    await assert.rejects(createProjectExpenseForProject('p1', 'c1', { supplierName: 'ACME', billAmount: -1 }, 'u1'), (e: any) => e.statusCode === 400);
    await assert.rejects(createProjectExpenseForProject('p1', 'c1', { supplierName: 'ACME', billAmount: 5, status: 'void' }, 'u1'), (e: any) => e.statusCode === 400);
});

test('editing: voided bills are refused, and the amount cannot drop below what was paid', async () => {
    install({ project_expenses: { one: { id: 'e1', status: 'void', voided_at: '2026-12-01', project_id: 'p1', projects: { id: 'p1', company_id: 'c1' } } } });
    await assert.rejects(updateProjectExpenseRow('e1', 'c1', { description: 'x' }), (e: any) => e.statusCode === 409);

    install({
        project_expenses: { one: { id: 'e1', status: 'partially_paid', expense_type: 'supplier_bill', project_id: 'p1', projects: { id: 'p1', company_id: 'c1' } } },
        project_expense_payments: { list: [{ amount: 300, voided_at: null }, { amount: 50, voided_at: '2026-12-02' }] },
    });
    await assert.rejects(updateProjectExpenseRow('e1', 'c1', { billAmount: 200 }), (e: any) => e.statusCode === 400 && /already paid/.test(e.message));
    assert.equal(captured.some((c) => c.op === 'update'), false);
});

test('a direct expense is paid or unpaid: partially_paid is refused, a supplier bill may still use it, and an unchanged legacy value is allowed', () => {
    assert.match(expenseRuleError({ billAmount: 10, status: 'partially_paid', expenseType: 'direct' }, { creating: true }) ?? '', /paid or unpaid/);
    assert.match(expenseRuleError({ status: 'partially_paid', expenseType: 'direct', currentStatus: 'unpaid' }, { creating: false }) ?? '', /paid or unpaid/);
    assert.equal(expenseRuleError({ status: 'partially_paid', expenseType: 'supplier_bill', currentStatus: 'unpaid' }, { creating: false }), null);
    assert.equal(expenseRuleError({ status: 'partially_paid', expenseType: 'direct', currentStatus: 'partially_paid' }, { creating: false }), null, 'legacy row left as it is');
    assert.equal(expenseRuleError({ billAmount: 10, status: 'paid', expenseType: 'direct' }, { creating: true }), null);
});

test('creating a direct expense with partially_paid is refused before any write', async () => {
    install({ projects: { one: { id: 'p1', company_id: 'c1' } } });
    await assert.rejects(createProjectExpenseForProject('p1', 'c1', { expenseType: 'direct', description: 'Sand', billAmount: 100, status: 'partially_paid' }, 'u1'), (e: any) => e.statusCode === 400);
    assert.equal(captured.some((c) => c.op === 'insert'), false);
});

test('changing the type of an expense with any payment record, even a voided one, is refused with 409', async () => {
    install({
        project_expenses: { one: { id: 'e1', status: 'unpaid', expense_type: 'supplier_bill', project_id: 'p1', projects: { id: 'p1', company_id: 'c1' } } },
        project_expense_payments: { list: [{ id: 'pay1', amount: 50, voided_at: '2026-12-02' }] },
    });
    await assert.rejects(updateProjectExpenseRow('e1', 'c1', { expenseType: 'direct' }), (e: any) => e.statusCode === 409);
    assert.equal(captured.some((c) => c.op === 'update'), false);
});

test('changing the type without payment history resets the status to unpaid', async () => {
    install({
        project_expenses: { one: { id: 'e1', status: 'paid', expense_type: 'direct', project_id: 'p1', projects: { id: 'p1', company_id: 'c1' } } },
        project_expense_payments: { list: [] },
    });
    await updateProjectExpenseRow('e1', 'c1', { expenseType: 'supplier_bill', status: 'paid' });
    const update = captured.find((c) => c.table === 'project_expenses' && c.op === 'update');
    assert.equal(update?.payload.expense_type, 'supplier_bill');
    assert.equal(update?.payload.status, 'unpaid');
});

test('an update with nothing to change writes nothing', async () => {
    install({ project_expenses: { one: { id: 'e1', status: 'unpaid', expense_type: 'direct', project_id: 'p1', projects: { id: 'p1', company_id: 'c1' } } } });
    const result: any = await updateProjectExpenseRow('e1', 'c1', {});
    assert.equal(result.id, 'e1');
    assert.equal(captured.some((c) => c.op === 'update'), false);
});

test('a document can be shared with the client portal or kept internal; other values stay internal', async () => {
    install({ projects: { one: { id: 'p1', company_id: 'c1' } } });
    await createProjectAttachmentForProject('p1', 'c1', { storagePath: 'https://x.test/a.pdf', visibilityStatus: 'published' }, 'u1');
    await createProjectAttachmentForProject('p1', 'c1', { storagePath: 'https://x.test/b.pdf', visibilityStatus: 'everyone' }, 'u1');
    const inserts = captured.filter((c) => c.op === 'insert').map((c) => c.payload.visibility_status);
    assert.deepEqual(inserts, ['published', 'internal']);
});
