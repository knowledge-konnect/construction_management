import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import {
    buildCompanyFinancialReport,
    buildMonthlySeriesFromSource,
    getCompanyFinancialYearlySeries,
    loadCompanyFinancialSource,
} from '../server/src/routeHelpers.ts';

// Regression: the company loader once dropped `expense_type` from its select. The report helper then read every
// supplier bill as a direct expense, so a supplier bill marked paid was counted as cash paid out.

const original = (supabaseAdmin as any).from;
afterEach(() => { (supabaseAdmin as any).from = original; });

type Tables = Record<string, any[]>;
let selects: Record<string, string> = {};

// A stand-in for Supabase that returns only the columns the query asked for, like the real thing.
function installLoader(tables: Tables) {
    selects = {};
    (supabaseAdmin as any).from = (table: string) => {
        const chain: any = new Proxy({}, {
            get(_t, prop) {
                if (prop === 'select') return (columns: string) => { selects[table] = columns; return chain; };
                if (prop === 'then') {
                    return (resolve: (v: unknown) => void) => {
                        const asked = (selects[table] ?? '*').split(',').map((c) => c.trim());
                        const wholeRow = asked.includes('*') || asked.some((c) => c.includes('('));
                        const rows = (tables[table] ?? []).map((row) => (
                            wholeRow ? row : Object.fromEntries(asked.filter((c) => c in row).map((c) => [c, row[c]]))
                        ));
                        resolve({ data: rows, count: rows.length, error: null });
                    };
                }
                return () => chain;
            },
        });
        return chain;
    };
}

const tables: Tables = {
    projects: [{ id: 'p1', name: 'Villa', status: 'in_progress', contract_amount: 0, budget_amount: 0 }],
    project_expenses: [
        { id: 's1', company_id: 'c1', project_id: 'p1', expense_type: 'supplier_bill', status: 'partially_paid', bill_amount: 1000, bill_date: '2026-12-01', due_date: null, created_at: '2026-12-01T00:00:00Z', supplier_name: 'ACME' },
        // Marked paid but with no payment records: still fully outstanding, never a paid direct expense.
        { id: 's2', company_id: 'c1', project_id: 'p1', expense_type: 'supplier_bill', status: 'paid', bill_amount: 500000, bill_date: '2026-11-05', due_date: null, created_at: '2026-11-05T00:00:00Z', supplier_name: null },
        { id: 'd1', company_id: 'c1', project_id: 'p1', expense_type: 'direct', status: 'paid', bill_amount: 200, bill_date: '2026-12-05', due_date: null, created_at: '2026-12-05T00:00:00Z', supplier_name: null },
    ],
    project_expense_payments: [
        { id: 'pay1', company_id: 'c1', project_expense_id: 's1', amount: 400, payment_date: '2026-12-10', voided_at: null, created_at: '2026-12-10T00:00:00Z' },
    ],
};

test('the company loader selects expense_type from project_expenses', async () => {
    installLoader(tables);
    await loadCompanyFinancialSource('c1');
    const columns = selects.project_expenses.split(',').map((c) => c.trim());
    assert.ok(columns.includes('expense_type'), `project_expenses select was: ${selects.project_expenses}`);
});

test('company report and monthly/yearly series built from the loaded source keep supplier bills as supplier bills', async () => {
    installLoader(tables);
    const loaded = await loadCompanyFinancialSource('c1');
    assert.deepEqual(loaded.expenses.map((row: any) => row.expense_type).sort(), ['direct', 'supplier_bill', 'supplier_bill']);

    const report: any = buildCompanyFinancialReport(loaded, null);
    assert.equal(report.supplierOutstanding, 600 + 500000);
    assert.equal(report.directExpensesPaid, 200);
    assert.equal(report.projectCashOut, 400 + 200);
    assert.equal(report.unpaidDirectExpenses, 0);

    const monthly: any[] = buildMonthlySeriesFromSource(loaded, null);
    assert.equal(monthly.find((m) => m.month === '2026-12').projectPaid, 600);
    assert.equal(monthly.find((m) => m.month === '2026-11')?.projectPaid ?? 0, 0, 'the 5,00,000 supplier bill is not cash out');

    const yearly: any[] = await getCompanyFinancialYearlySeries('c1', null, loaded);
    assert.equal(yearly.find((y) => y.year === '2026').projectPaid, 600);
});
