import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { buildCompanyFinancialReport, summarizeReceivables, type CompanyFinancialSource } from '../server/src/routeHelpers.ts';
import { updateProjectReceiptRow, voidProjectReceiptRow } from '../server/src/projects/receipts.ts';
import { issueInvoiceRow } from '../server/src/invoices.ts';
import { activeReceiptTotal } from '../src/lib/financeDisplay.ts';

// A stand-in for the Supabase client: each table returns canned rows; writes are recorded, not applied.
type Rows = Record<string, { one?: unknown; list?: unknown[] }>;
const original = (supabaseAdmin as any).from;
let writes: Array<{ table: string; op: string; values?: unknown }> = [];
function install(rows: Rows) {
    writes = [];
    (supabaseAdmin as any).from = (table: string) => {
        const chain: any = new Proxy({}, {
            get(_t, prop) {
                if (prop === 'update' || prop === 'insert' || prop === 'delete') {
                    return (values?: unknown) => { writes.push({ table, op: String(prop), values }); return chain; };
                }
                if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: rows[table]?.one ?? null, error: null });
                if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: rows[table]?.list ?? [], count: (rows[table]?.list ?? []).length, error: null });
                return () => chain;
            },
        });
        return chain;
    };
}
afterEach(() => { (supabaseAdmin as any).from = original; });

// ── Shared fixture: one project, invoices paid by project and company-level receipts ──
const invoices = [
    { id: 'inv1', project_id: 'p1', customer_id: 'c1', status: 'Issued', grand_total: 1000 },
    { id: 'inv2', project_id: 'p1', customer_id: 'c1', status: 'Issued', grand_total: 500 },
    { id: 'inv3', project_id: 'p1', customer_id: 'c1', status: 'Draft', grand_total: 700 },
    { id: 'inv4', project_id: 'p1', customer_id: 'c1', status: 'Cancelled', grand_total: 900 },
];
const receipts = [
    { id: 'r1', project_id: 'p1', customer_id: 'c1', amount: 800, voided_at: null },
    { id: 'r2', project_id: 'p1', customer_id: 'c1', amount: 300, voided_at: null },
    { id: 'r3', project_id: null, customer_id: 'c1', amount: 400, voided_at: null },
    { id: 'r4', project_id: 'p1', customer_id: 'c1', amount: 250, voided_at: '2026-12-01T00:00:00Z' },
];
const allocations = [
    { id: 'a1', invoice_id: 'inv1', receipt_id: 'r1', allocated_amount: 600 },
    { id: 'a2', invoice_id: 'inv2', receipt_id: 'r1', allocated_amount: 200 },
    { id: 'a3', invoice_id: 'inv1', receipt_id: 'r3', allocated_amount: 300 },
    { id: 'a4', invoice_id: 'inv2', receipt_id: 'r4', allocated_amount: 100 },
];
const source: CompanyFinancialSource = {
    projects: [{ id: 'p1', name: 'Villa', status: 'active', contract_amount: 5000, budget_amount: 0 }],
    invoices,
    expenses: [],
    receipts,
    allocations,
    investors: [],
    customers: [{ id: 'c1', name: 'Ravi' }],
    expensePayments: [],
};

// ── H1 ──────────────────────────────────────────────────────────────────────
test('H1: a company-level receipt applied to a project invoice reduces that project\'s outstanding in a project-scoped report', () => {
    const report: any = buildCompanyFinancialReport(source, 'p1');
    // inv1: 1000 - (600 + 300 company-level) = 100; inv2: 500 - 200 = 300 (the voided r4 payment is ignored)
    assert.equal(report.totalOutstanding, 400);
    assert.equal(report.projectSummaries[0].outstanding, 400);
    // Collections in scope are still only the project's own non-voided receipts.
    assert.equal(report.totalCollected, 1100);
});

test('H1: the project-scoped and company-wide reports agree on that project\'s outstanding', () => {
    const scoped: any = buildCompanyFinancialReport(source, 'p1');
    const companyWide: any = buildCompanyFinancialReport(source, null);
    assert.equal(companyWide.projectSummaries[0].outstanding, scoped.projectSummaries[0].outstanding);
});

// ── H3 ──────────────────────────────────────────────────────────────────────
test('H3: receivables cover partial payments, several receipts per invoice, one receipt across invoices and advances', () => {
    const summary = summarizeReceivables({
        invoices,
        scopeReceipts: receipts.filter((r) => r.project_id === 'p1'),
        allReceipts: receipts,
        allocations,
    });
    const { billed, applied, outstanding, collected, unapplied } = summary;
    assert.deepEqual({ billed, applied, outstanding, collected, unapplied }, {
        billed: 1500, // issued only: drafts and cancelled invoices are not billed
        applied: 1100, // r1 600 + 200, r3 300; voided r4 is ignored
        outstanding: 400,
        collected: 1100, // r1 + r2; voided r4 and company-level r3 are not this project's receipts
        unapplied: 300, // r2 untouched; r1 fully applied
    });
});

test('H3: the project summary uses the same outstanding as Reports', () => {
    const summary = summarizeReceivables({ invoices, scopeReceipts: receipts.filter((r) => r.project_id === 'p1'), allReceipts: receipts, allocations });
    const report: any = buildCompanyFinancialReport(source, 'p1');
    assert.equal(summary.outstanding, report.totalOutstanding);
    assert.equal(summary.billed, report.totalBilled);
    assert.equal(summary.collected, report.totalCollected);
});

test('H3: an over-applied invoice never shows negative outstanding and a receipt is never counted twice', () => {
    const summary = summarizeReceivables({
        invoices: [{ id: 'i', status: 'Issued', grand_total: 100 }],
        scopeReceipts: [{ id: 'r', amount: 150, voided_at: null }],
        allReceipts: [{ id: 'r', amount: 150, voided_at: null }],
        allocations: [{ invoice_id: 'i', receipt_id: 'r', allocated_amount: 100 }],
    });
    assert.equal(summary.outstanding, 0);
    assert.equal(summary.applied + summary.unapplied, summary.collected);
});

// ── M3 ──────────────────────────────────────────────────────────────────────
const legacyRow = (extra: Record<string, unknown> = {}) => ({
    id: 'r1', company_id: 'co1', project_id: 'p1', customer_id: 'c1', amount: 500, receipt_number: 'RCPT/2026/001',
    payment_method: 'cash', visibility_status: 'internal', voided_at: null, projects: { id: 'p1', company_id: 'co1' }, ...extra,
});

test('M3: the older receipt API cannot edit a voided receipt', async () => {
    install({ project_receipts: { one: legacyRow({ voided_at: '2026-12-01T00:00:00Z' }) }, payment_allocations: { list: [] } });
    await assert.rejects(updateProjectReceiptRow('r1', 'co1', { amount: 900 }), (err: any) => err.statusCode === 409);
    assert.equal(writes.length, 0);
});

test('M3: the older receipt API cannot edit a receipt with applied payments, or void it without a reason', async () => {
    install({ project_receipts: { one: legacyRow() }, payment_allocations: { list: [{ allocated_amount: 200 }] } });
    await assert.rejects(updateProjectReceiptRow('r1', 'co1', { projectId: 'p2' }), (err: any) => err.statusCode === 400);
    await assert.rejects(voidProjectReceiptRow('r1', 'co1', { userId: 'u1', reason: null }), (err: any) => err.statusCode === 400);
    assert.equal(writes.length, 0);
});

test('M3: the older receipt API rejects a zero amount instead of saving it', async () => {
    install({ project_receipts: { one: legacyRow() }, payment_allocations: { list: [] } });
    await assert.rejects(updateProjectReceiptRow('r1', 'co1', { amount: 0 }), (err: any) => err.statusCode === 400);
    assert.equal(writes.length, 0);
});

test('M3: voiding through the older API records who voided it and why', async () => {
    install({ project_receipts: { one: legacyRow() }, payment_allocations: { list: [] } });
    await voidProjectReceiptRow('r1', 'co1', { userId: 'u1', reason: 'Entered twice' });
    const update = writes.find((w) => w.table === 'project_receipts' && w.op === 'update');
    assert.ok(update);
    assert.equal((update!.values as any).voided_by, 'u1');
    assert.equal((update!.values as any).void_reason, 'Entered twice');
    assert.ok((update!.values as any).voided_at);
});

test('M3: a receipt of another company is refused before any write', async () => {
    install({ project_receipts: { one: legacyRow({ company_id: 'co2', projects: { id: 'p1', company_id: 'co2' } }) }, payment_allocations: { list: [] } });
    await assert.rejects(updateProjectReceiptRow('r1', 'co1', { notes: 'x' }), (err: any) => err.statusCode === 403);
    await assert.rejects(voidProjectReceiptRow('r1', 'co1'), (err: any) => err.statusCode === 403);
    assert.equal(writes.length, 0);
});

// ── L1 ──────────────────────────────────────────────────────────────────────
const draft = { id: 'inv1', company_id: 'co1', status: 'Draft', customer_id: 'c-suresh', project_id: 'p1' };

test('L1: a draft whose customer does not match the project customer cannot be issued', async () => {
    install({
        invoices: { one: draft },
        invoice_items: { list: [] },
        payment_allocations: { list: [] },
        customers: { one: { id: 'c-suresh', company_id: 'co1' } },
        projects: { one: { id: 'p1', company_id: 'co1', deleted_at: null, customer_id: 'c-ravi', business_model: 'contract_construction' } },
    });
    await assert.rejects(issueInvoiceRow('inv1', 'co1'), (err: any) => err.statusCode === 400 && /different customer/.test(err.message));
    assert.equal(writes.length, 0);
});

test('L1: a draft on a deleted project cannot be issued', async () => {
    install({
        invoices: { one: draft },
        invoice_items: { list: [] },
        payment_allocations: { list: [] },
        customers: { one: { id: 'c-suresh', company_id: 'co1' } },
        projects: { one: { id: 'p1', company_id: 'co1', deleted_at: '2026-12-01T00:00:00Z', customer_id: null } },
    });
    await assert.rejects(issueInvoiceRow('inv1', 'co1'), (err: any) => err.statusCode === 400 && /deleted/.test(err.message));
    assert.equal(writes.length, 0);
});

test('L1: on an apartment project a draft for a buyer with a booking can be issued, whatever the project customer', async () => {
    install({
        invoices: { one: { ...draft, status: 'Draft' } },
        documents: { list: [{ id: 'booking-1' }] },
        invoice_items: { list: [] },
        payment_allocations: { list: [] },
        customers: { one: { id: 'c-suresh', company_id: 'co1' } },
        projects: { one: { id: 'p1', company_id: 'co1', deleted_at: null, customer_id: 'c-ravi', business_model: 'property_development' } },
    });
    await issueInvoiceRow('inv1', 'co1');
    assert.ok(writes.some((w) => w.table === 'invoices' && w.op === 'update' && (w.values as any).status === 'Issued'));
});

// ── L2 ──────────────────────────────────────────────────────────────────────
test('L2: voided receipts are listed but not totalled', () => {
    assert.equal(activeReceiptTotal([
        { amount: 1000, voidedAt: null },
        { amount: 250, voidedAt: '2026-12-01T00:00:00Z' },
        { amount: 500 },
    ]), 1500);
});
