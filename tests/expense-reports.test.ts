import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import {
    buildCompanyFinancialReport,
    buildMonthlySeriesFromSource,
    getCompanyFinancialYearlySeries,
    getProjectExpenseOutstanding,
    withExpenseAmounts,
    type CompanyFinancialSource,
} from '../server/src/routeHelpers.ts';

// One project, 1,000 received, and a mix of project expenses.
const source: CompanyFinancialSource = {
    projects: [{ id: 'p1', name: 'Villa', status: 'in_progress', contract_amount: 5000, budget_amount: 0 }, { id: 'p2', name: 'Shop', status: 'in_progress', contract_amount: 0, budget_amount: 0 }],
    invoices: [],
    expenses: [
        { id: 's1', project_id: 'p1', expense_type: 'supplier_bill', status: 'partially_paid', bill_amount: 1000, bill_date: '2026-12-01', due_date: null },
        { id: 's2', project_id: 'p1', expense_type: 'supplier_bill', status: 'paid', bill_amount: 500, bill_date: '2026-12-02', due_date: null },
        { id: 'd1', project_id: 'p1', expense_type: 'direct', status: 'paid', bill_amount: 200, bill_date: '2026-12-05', due_date: null },
        { id: 'd2', project_id: 'p1', expense_type: 'direct', status: 'unpaid', bill_amount: 300, bill_date: '2026-12-06', due_date: null },
        { id: 'v1', project_id: 'p1', expense_type: 'supplier_bill', status: 'void', bill_amount: 9000, bill_date: '2026-12-07', due_date: null },
        { id: 'o1', project_id: 'p2', expense_type: 'direct', status: 'paid', bill_amount: 70, bill_date: '2025-06-10', due_date: null },
    ],
    receipts: [{ id: 'r1', project_id: 'p1', customer_id: null, amount: 1000, received_date: '2026-12-03', voided_at: null }],
    allocations: [],
    investors: [],
    customers: [],
    expensePayments: [
        { project_expense_id: 's1', amount: 400, payment_date: '2026-12-10', voided_at: null },
        { project_expense_id: 's1', amount: 100, payment_date: '2026-12-11', voided_at: '2026-12-12' },
        { project_expense_id: 's2', amount: 500, payment_date: '2027-01-04', voided_at: null },
        { project_expense_id: 'v1', amount: 800, payment_date: '2026-12-08', voided_at: null },
    ],
};

test('project report: supplierOutstanding is supplier bills only; direct expenses are separate fields', () => {
    const report: any = buildCompanyFinancialReport(source, 'p1');
    assert.equal(report.totalExpenses, 2000);
    assert.equal(report.supplierOutstanding, 600);
    assert.equal(report.unpaidDirectExpenses, 300);
    assert.equal(report.totalProjectExpenseOutstanding, 900);
    assert.equal(report.directExpensesPaid, 200);
    assert.equal(report.projectCashOut, 1100);
});

test('project report: existing netCashFlow keeps its exact historic meaning; projectNetCashFlow is the corrected figure', () => {
    const report: any = buildCompanyFinancialReport(source, 'p1');
    assert.equal(report.totalCollected, 1000);
    // Historic definition: every non-voided payment on an expense in scope, void bills included (400 + 500 + 800 on the void bill).
    assert.equal(report.netCashFlow, 1000 - 1700);
    // Corrected: void bills ignored, the paid direct expense (200) deducted.
    assert.equal(report.projectNetCashFlow, -100);
    // The per-project figure keeps its historic definition too: non-void expenses, payments only.
    assert.equal(report.projectSummaries[0].netCashFlow, 100);
    assert.equal(report.projectSummaries[0].projectNetCashFlow, -100);
});

test('series: months with both receipts and payments give finite numbers, monthly and yearly', async () => {
    const monthly: any[] = buildMonthlySeriesFromSource(source, 'p1');
    const yearly: any[] = await getCompanyFinancialYearlySeries('c1', 'p1', source);
    for (const row of [...monthly, ...yearly]) {
        for (const key of ['billed', 'collected', 'expenses', 'paid', 'netCashFlow', 'projectPaid', 'projectNetCashFlow']) {
            assert.ok(Number.isFinite(row[key]), `${row.month ?? row.year} ${key} = ${row[key]}`);
        }
    }
    // December 2026 has a receipt (1000) and a supplier payment (400): this used to give paid = NaN.
    const dec = monthly.find((m) => m.month === '2026-12');
    assert.equal(dec.collected, 1000);
    assert.equal(dec.paid, 400);
    assert.equal(dec.netCashFlow, 600);
    const y2026 = yearly.find((y) => y.year === '2026');
    assert.equal(y2026.collected, 1000);
    assert.equal(y2026.paid, 400);
    assert.equal(y2026.netCashFlow, 600);
});

test('company report: each expense is counted once and the voided bill and its payment are left out', () => {
    const report: any = buildCompanyFinancialReport(source, null);
    assert.equal(report.totalExpenses, 2070);
    assert.equal(report.directExpensesPaid, 270);
    assert.equal(report.projectCashOut, 400 + 500 + 270);
    assert.equal(report.totalExpenses, report.projectCashOut + report.totalProjectExpenseOutstanding);
    assert.equal(report.projectNetCashFlow, 1000 - 1170);
});

test('monthly series: projectPaid uses payment dates and the direct expense date; paid is unchanged', () => {
    const monthly: any[] = buildMonthlySeriesFromSource(source, 'p1');
    const dec = monthly.find((m) => m.month === '2026-12');
    const jan = monthly.find((m) => m.month === '2027-01');
    assert.equal(dec.paid, 400);
    assert.equal(dec.projectPaid, 400 + 200);
    assert.equal(dec.netCashFlow, 1000 - 400);
    assert.equal(dec.projectNetCashFlow, 1000 - 600);
    assert.equal(jan.paid, 500);
    assert.equal(jan.projectPaid, 500);
});

test('yearly series: the same project cash-out figures', async () => {
    const yearly: any[] = await getCompanyFinancialYearlySeries('c1', 'p1', source);
    const y2026 = yearly.find((y) => y.year === '2026');
    const y2027 = yearly.find((y) => y.year === '2027');
    assert.equal(y2026.projectPaid, 600);
    assert.equal(y2027.projectPaid, 500);
    assert.equal(y2026.paid, 400);
});

// ── Stubbed database: the endpoints that read expenses and payments directly ──
const original = (supabaseAdmin as any).from;
afterEach(() => { (supabaseAdmin as any).from = original; });
function installPayments(payments: unknown[]) {
    (supabaseAdmin as any).from = () => {
        const chain: any = new Proxy({}, { get(_t, prop) {
            if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: payments, error: null });
            return () => chain;
        } });
        return chain;
    };
}

test('getProjectExpenseOutstanding: the per-bill map holds supplier bills only; direct is in the summary', async () => {
    installPayments(source.expensePayments);
    const { summary, outstandingByExpense } = await getProjectExpenseOutstanding(source.expenses.filter((e: any) => e.project_id === 'p1'));
    assert.deepEqual(Object.fromEntries(outstandingByExpense), { s1: 600, s2: 0 });
    assert.equal(summary.unpaidDirectExpenses, 300);
    assert.equal(summary.totalProjectExpenseOutstanding, 900);
});

test('withExpenseAmounts adds paid_amount and outstanding_amount and keeps every existing field', async () => {
    installPayments(source.expensePayments);
    const rows = await withExpenseAmounts(source.expenses.filter((e: any) => e.project_id === 'p1'));
    const byId = Object.fromEntries(rows.map((r: any) => [r.id, r]));
    assert.deepEqual([byId.s1.paid_amount, byId.s1.outstanding_amount], [400, 600]);
    assert.deepEqual([byId.d1.paid_amount, byId.d1.outstanding_amount], [200, 0]);
    assert.deepEqual([byId.d2.paid_amount, byId.d2.outstanding_amount], [0, 300]);
    assert.deepEqual([byId.v1.paid_amount, byId.v1.outstanding_amount], [0, 0]);
    assert.equal(byId.s1.bill_amount, 1000);
    assert.equal(byId.s1.expense_type, 'supplier_bill');
});
