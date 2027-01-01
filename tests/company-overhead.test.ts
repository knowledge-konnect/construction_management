import assert from 'node:assert/strict';
import Fastify from '../server/node_modules/fastify/fastify.js';
import type { FastifyInstance } from '../server/node_modules/fastify/fastify.js';
import { afterEach, test } from 'node:test';

import { signJwt, supabaseAdmin } from '../server/src/auth.ts';
import { companyOverheadByCategory } from '../server/src/companyOverhead.ts';
import { calculateInvoiceFinancials } from '../server/src/invoices.ts';
import { PROTECTED_ROUTES } from '../server/src/idempotency.ts';
import { registerCompanyExpenseRoutes } from '../server/src/routes/companyExpenses.ts';
import { registerReportRoutes } from '../server/src/routes/reports.ts';
import {
    buildCompanyFinancialReport,
    buildCompanyResultFromSource,
    buildMonthlySeriesFromSource,
    getCompanyFinancialYearlySeries,
    loadCompanyFinancialSource,
    loadCompanyOverheadRows,
    type CompanyFinancialSource,
} from '../server/src/routeHelpers.ts';

// Company overhead: company-level only, counted once, void rows excluded, never in a project figure.
const source: CompanyFinancialSource = {
    projects: [{ id: 'p1', name: 'Villa', status: 'in_progress', contract_amount: 5000, budget_amount: 0 }],
    invoices: [
        { id: 'i1', project_id: 'p1', status: 'Issued', grand_total: 3000, invoice_date: '2026-03-10' },
        { id: 'i2', project_id: 'p1', status: 'Draft', grand_total: 9999, invoice_date: '2026-03-10' },
        { id: 'i3', project_id: 'p1', status: 'Cancelled', grand_total: 9999, invoice_date: '2026-03-10' },
    ],
    expenses: [
        { id: 's1', project_id: 'p1', expense_type: 'supplier_bill', status: 'partially_paid', bill_amount: 1000, bill_date: '2026-03-05' },
        { id: 'd1', project_id: 'p1', expense_type: 'direct', status: 'paid', bill_amount: 200, bill_date: '2026-03-06' },
    ],
    receipts: [
        { id: 'r1', project_id: 'p1', amount: 2000, received_date: '2026-03-12', voided_at: null },
        { id: 'r2', project_id: 'p1', amount: 7000, received_date: '2026-03-12', voided_at: '2026-03-13' },
    ],
    allocations: [],
    investors: [{ id: 'v1', project_id: 'p1', amount: 50000, contribution_date: '2026-03-01' }],
    customers: [],
    expensePayments: [{ id: 'x1', project_expense_id: 's1', amount: 400, payment_date: '2026-04-02', voided_at: null }],
    companyExpenses: [
        // Booked in March, paid in April.
        { id: 'c1', category: 'Rent', status: 'paid', amount: 500, expense_date: '2026-03-31', paid_date: '2026-04-05' },
        { id: 'c2', category: 'Salaries', status: 'unpaid', amount: 300.5, expense_date: '2026-03-31', paid_date: null },
        { id: 'c3', category: 'Rent', status: 'void', amount: 8000, expense_date: '2026-03-31', paid_date: '2026-03-31' },
        { id: 'c4', category: 'Rent', status: 'paid', amount: 50, expense_date: '2026-06-01', paid_date: '2026-06-01' },
    ],
};
const overheadKeys = ['companyOverhead', 'companyOverheadPaid', 'companyOverheadUnpaid', 'totalSpend', 'profitAfterOverhead', 'companyNetCashFlowAfterOverhead'];

test('company report: overhead is counted once and void, draft, cancelled and investor rows are left out', () => {
    const report: any = buildCompanyFinancialReport(source, null);
    assert.equal(report.companyOverhead, 850.5);
    assert.equal(report.companyOverheadPaid, 550);
    assert.equal(report.companyOverheadUnpaid, 300.5);
    assert.equal(report.projectSpend, 1200);
    assert.equal(report.totalSpend, 2050.5);
    assert.equal(report.projectResult, 1800);
    assert.equal(report.profitAfterOverhead, 949.5);
    assert.equal(report.projectNetCashFlow, 1400);
    assert.equal(report.companyNetCashFlowAfterOverhead, 850);
});

test('existing company fields do not change when overhead exists', () => {
    const strip = (report: any) => Object.fromEntries(Object.entries(report).filter(([key]) => !overheadKeys.includes(key)));
    const without = buildCompanyFinancialReport({ ...source, companyExpenses: [] }, null);
    assert.deepEqual(strip(buildCompanyFinancialReport(source, null)), strip(without));
});

test('a project-scoped report and series carry no overhead at all', async () => {
    const withOverhead = buildCompanyFinancialReport(source, 'p1');
    assert.deepEqual(withOverhead, buildCompanyFinancialReport({ ...source, companyExpenses: [] }, 'p1'));
    for (const key of overheadKeys) assert.ok(!(key in withOverhead), key);
    for (const row of [...buildMonthlySeriesFromSource(source, 'p1'), ...await getCompanyFinancialYearlySeries('c1', 'p1', source)]) {
        assert.ok(!('overhead' in row) && !('overheadPaid' in row));
    }
});

test('the company report never adds overhead to a project summary', () => {
    const report: any = buildCompanyFinancialReport(source, null);
    assert.equal(report.projectSummaries[0].expenses, 1200);
    for (const key of overheadKeys) assert.ok(!(key in report.projectSummaries[0]), key);
});

test('date range: overhead follows the expense date and overhead paid follows the paid date', () => {
    const march = buildCompanyResultFromSource(source, new Date('2026-03-01'), new Date('2026-03-31'));
    assert.equal(march.companyOverhead, 800.5);
    assert.equal(march.companyOverheadPaid, 0);
    assert.equal(march.companyOverheadUnpaid, 300.5);
    assert.equal(march.profitAfterOverhead, 3000 - 1200 - 800.5);
    assert.equal(march.companyNetCashFlowAfterOverhead, 2000 - 200);

    const april = buildCompanyResultFromSource(source, new Date('2026-04-01'), new Date('2026-04-30'));
    assert.equal(april.companyOverhead, 0);
    assert.equal(april.companyOverheadPaid, 500);
    assert.equal(april.companyNetCashFlowAfterOverhead, -400 - 500);
});

test('monthly and yearly series: overhead totals match the report and an overhead-only month gets a row', async () => {
    const monthly: any[] = buildMonthlySeriesFromSource(source, null);
    const yearly: any[] = await getCompanyFinancialYearlySeries('c1', null, source);
    assert.deepEqual(monthly.map((m) => [m.month, m.overhead, m.overheadPaid]), [['2026-03', 800.5, 0], ['2026-04', 0, 500], ['2026-06', 50, 50]]);
    assert.deepEqual(yearly.map((y) => [y.year, y.overhead, y.overheadPaid, y.companyNetCashFlowAfterOverhead]), [['2026', 850.5, 550, 850]]);
    const june = monthly.find((m) => m.month === '2026-06');
    for (const key of ['billed', 'collected', 'expenses', 'paid', 'netCashFlow', 'projectPaid', 'projectNetCashFlow']) assert.equal(june[key], 0, key);
    assert.equal(june.companyNetCashFlowAfterOverhead, -50);
});

// Totals come from the real invoice calculation, so the fixtures match what the app stores.
const line = (amount: number, rate: number, treatment = 'taxable') => ({ description: 'Work', quantity: 1, rate: amount, tax_percentage: rate, tax_treatment: treatment });
function invoice(id: string, date: string, items: any[], options: any = {}, extra: any = {}) {
    const { subtotal, tax_amount, grand_total } = calculateInvoiceFinancials(items, options);
    return { id, project_id: 'p1', status: 'Issued', invoice_date: date, subtotal, tax_amount, grand_total, ...extra };
}
const withInvoices = (invoices: any[]): CompanyFinancialSource => ({ ...source, invoices });
const gst = invoice('g1', '2026-03-10', [line(1000, 18)], { supplyType: 'intra_state' });
const nonGst = invoice('n1', '2026-03-11', [line(500, 0, 'non_gst')]);

test('GST invoice: revenue excludes the stored tax while Total Invoiced keeps it', () => {
    const report: any = buildCompanyFinancialReport(withInvoices([gst]), null);
    assert.equal(report.totalBilled, 1180);
    assert.equal(report.projectRevenue, 1000);
    assert.equal(report.projectResult, 1000 - 1200);
    assert.equal(report.profitAfterOverhead, 1000 - 1200 - 850.5);
    assert.equal(report.companyNetCashFlowAfterOverhead, 850, 'cash flow is unaffected');
});

test('GST is excluded for IGST, tax-inclusive and discounted invoices, whatever is_gst_invoice says', () => {
    const revenue = (inv: any) => (buildCompanyFinancialReport(withInvoices([inv]), null) as any).projectRevenue;
    assert.equal(revenue(invoice('a', '2026-03-10', [line(1000, 18)], { supplyType: 'inter_state' })), 1000);
    assert.equal(revenue(invoice('b', '2026-03-10', [line(1180, 18)], { taxInclusive: true })), 1000);
    assert.equal(revenue(invoice('c', '2026-03-10', [line(1000, 18)], { discountPercentage: 10 })), 900);
    assert.equal(revenue(invoice('d', '2026-03-10', [line(1000, 18)], {}, { is_gst_invoice: false })), 1000);
});

test('non-GST, exempt and nil-rated invoices count in full', () => {
    const exempt = invoice('e1', '2026-03-12', [line(300, 0, 'exempt')]);
    const nil = invoice('e2', '2026-03-12', [line(200, 0, 'nil_rated')]);
    const report: any = buildCompanyFinancialReport(withInvoices([nonGst, exempt, nil]), null);
    assert.equal(report.totalBilled, 1000);
    assert.equal(report.projectRevenue, 1000);
});

test('mixed invoices: taxable and non-GST lines and invoices add up; draft and cancelled are left out', () => {
    const mixedLines = invoice('m1', '2026-03-12', [line(1000, 18), line(400, 0, 'exempt'), line(100, 5)]);
    const draft = { ...gst, id: 'x1', status: 'Draft' };
    const cancelled = { ...gst, id: 'x2', status: 'Cancelled' };
    const report: any = buildCompanyFinancialReport(withInvoices([gst, nonGst, mixedLines, draft, cancelled]), null);
    assert.equal(report.totalBilled, 1180 + 500 + 1685);
    assert.equal(report.projectRevenue, 1000 + 500 + 1500);
    assert.equal(report.projectResult, 3000 - 1200);
});

test('monthly and yearly: revenue excludes GST per period, billed keeps it, and the periods add up to the report', async () => {
    const april = invoice('g2', '2026-04-10', [line(2000, 12)]);
    const lastYear = invoice('g3', '2025-12-10', [line(100, 18)]);
    const cancelled = { ...april, id: 'x3', status: 'Cancelled' };
    const data = withInvoices([gst, nonGst, april, lastYear, cancelled]);
    const monthly: any[] = buildMonthlySeriesFromSource(data, null);
    const pick = (row: any) => [row.month ?? row.year, row.billed, row.projectRevenue, row.projectResult, row.profitAfterOverhead];
    assert.deepEqual(monthly.map(pick), [
        ['2025-12', 118, 100, 100, 100],
        ['2026-03', 1680, 1500, 300, -500.5],
        ['2026-04', 2240, 2000, 2000, 2000],
        ['2026-06', 0, 0, 0, -50],
    ]);
    const yearly: any[] = await getCompanyFinancialYearlySeries('c1', null, data);
    assert.deepEqual(yearly.map(pick), [['2025', 118, 100, 100, 100], ['2026', 3920, 3500, 2300, 1449.5]]);
    const report: any = buildCompanyFinancialReport(data, null);
    for (const series of [monthly, yearly]) {
        assert.equal(series.reduce((sum, row) => sum + row.projectResult, 0), report.projectResult);
        assert.equal(series.reduce((sum, row) => sum + row.profitAfterOverhead, 0), report.profitAfterOverhead);
    }
    const march = buildCompanyResultFromSource(data, new Date('2026-03-01'), new Date('2026-03-31'));
    assert.equal(march.projectRevenue, 1500);
    const noOverhead: any = buildMonthlySeriesFromSource({ ...data, companyExpenses: null }, null)[1];
    assert.deepEqual([noOverhead.projectResult, noOverhead.profitAfterOverhead], [300, null]);
});

test('the company loader reads the stored invoice tax', async () => {
    install({});
    await loadCompanyFinancialSource('c1');
    assert.ok(selects.invoices.split(',').map((c) => c.trim()).includes('tax_amount'), selects.invoices);
});

test('overhead that could not be read is null, never zero', () => {
    const report: any = buildCompanyFinancialReport({ ...source, companyExpenses: null }, null);
    for (const key of overheadKeys) assert.equal(report[key], null, key);
    assert.equal(report.projectResult, 1800);
    assert.equal((buildMonthlySeriesFromSource({ ...source, companyExpenses: null }, null)[0] as any).overhead, null);
});

test('by category: void rows excluded, largest first', () => {
    assert.deepEqual(companyOverheadByCategory(source.companyExpenses!), [{ category: 'Rent', amount: 550 }, { category: 'Salaries', amount: 300.5 }]);
});

test('adding a company expense is protected against duplicate submission', () => {
    assert.ok(PROTECTED_ROUTES.has('/api/company-expenses'));
});

// ── Loader and routes, with the database replaced by canned rows ─────────────
const originalFrom = (supabaseAdmin as any).from;
let app: FastifyInstance | null = null;
let read: string[] = [];
let filters: Array<[string, string, unknown]> = [];
let selects: Record<string, string> = {};
afterEach(async () => {
    (supabaseAdmin as any).from = originalFrom;
    await app?.close();
    app = null;
});

function install(lists: Record<string, unknown[]>, errors: Record<string, unknown> = {}) {
    read = [];
    filters = [];
    selects = {};
    (supabaseAdmin as any).from = (table: string) => {
        read.push(table);
        const chain: any = new Proxy({}, { get(_t, prop) {
            if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: (lists[table] ?? [])[0] ?? null, error: null });
            if (prop === 'then') return (resolve: (v: unknown) => void) => resolve(errors[table]
                ? { data: null, count: null, error: errors[table] }
                : { data: lists[table] ?? [], count: (lists[table] ?? []).length, error: null });
            if (prop === 'select') return (columns: string) => { selects[table] = columns; return chain; };
            if (prop === 'eq') return (column: string, value: unknown) => { filters.push([table, column, value]); return chain; };
            return () => chain;
        } });
        return chain;
    };
}
const member = (role: string) => ({ company_users: [{ company_id: 'c1', user_id: 'u1', role, is_active: true }] });
const headers = { authorization: `Bearer ${signJwt({ sub: 'u1' })}` };
async function start() {
    app = Fastify();
    registerReportRoutes(app);
    registerCompanyExpenseRoutes(app);
    await app.ready();
    return app;
}

test('loader: only a missing table means "not available"; any other error is thrown', async () => {
    install({}, { company_expenses: { code: 'PGRST205', message: 'missing' } });
    assert.equal(await loadCompanyOverheadRows('c1'), null);
    install({}, { company_expenses: { code: '42P01', message: 'missing' } });
    assert.equal(await loadCompanyOverheadRows('c1'), null);
    install({}, { company_expenses: { code: '57014', message: 'timeout' } });
    await assert.rejects(() => loadCompanyOverheadRows('c1'));
});

test('loader: rows are scoped to the company', async () => {
    install({ company_expenses: [] });
    assert.deepEqual(await loadCompanyOverheadRows('c1'), []);
    assert.deepEqual(filters, [['company_expenses', 'company_id', 'c1']]);
});

const overheadRoutes = ['/api/reports/company-expenses', '/api/reports/company-summary', '/api/reports/dashboard-full', '/api/reports/monthly', '/api/reports/yearly', '/api/company-expenses', '/api/company-expenses/categories'];

test('overhead routes need a login and refuse staff without reading company expenses', async () => {
    install({ ...member('staff'), company_expenses: source.companyExpenses! });
    const server = await start();
    for (const url of overheadRoutes) {
        assert.equal((await server.inject({ url })).statusCode, 401, url);
        assert.equal((await server.inject({ url, headers })).statusCode, 403, url);
    }
    assert.ok(!read.includes('company_expenses'));
});

test('the summary report does not return overhead, and staff cannot open it', async () => {
    install({ ...member('owner'), company_expenses: source.companyExpenses! });
    const res = await (await start()).inject({ url: '/api/reports/summary', headers });
    assert.equal(res.statusCode, 200);
    assert.ok(!read.includes('company_expenses'));
    assert.ok(!/overhead/i.test(res.body));

    install(member('staff'));
    assert.equal((await (await start()).inject({ url: '/api/reports/summary', headers })).statusCode, 403);
});

test('company summary: owner sees overhead for all projects, nothing when one project is selected', async () => {
    install({ ...member('owner'), company_expenses: source.companyExpenses! });
    const server = await start();
    const all = (await server.inject({ url: '/api/reports/company-summary', headers })).json().summary;
    assert.equal(all.companyOverhead, 850.5);
    assert.equal(all.profitAfterOverhead, -850.5);
    assert.equal(all.profitEstimate, 0);

    read = [];
    const scoped = (await server.inject({ url: '/api/reports/company-summary?projectId=p1', headers })).json().summary;
    assert.ok(!('companyOverhead' in scoped));
    assert.ok(!read.includes('company_expenses'));
});

test('company summary still works before migration 0052, with overhead marked unavailable', async () => {
    install(member('admin'), { company_expenses: { code: 'PGRST205', message: 'missing' } });
    const res = await (await start()).inject({ url: '/api/reports/company-summary', headers });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().summary.companyOverhead, null);
});

test('company expenses report returns rows, totals and categories; a bad date is a 400', async () => {
    install({ ...member('owner'), company_expenses: source.companyExpenses!.filter((row) => row.status !== 'void') });
    const server = await start();
    const body = (await server.inject({ url: '/api/reports/company-expenses', headers })).json();
    assert.equal(body.expenses.length, 3);
    assert.deepEqual(body.summary, { total: 850.5, paid: 550, unpaid: 300.5 });
    assert.equal(body.byCategory[0].category, 'Rent');
    assert.equal((await server.inject({ url: '/api/reports/company-expenses?from=nope', headers })).statusCode, 400);
});
