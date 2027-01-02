import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { listInvoicesForCompany } from '../server/src/invoices.ts';
import { loadCompanyFinancialSource } from '../server/src/routeHelpers.ts';

// An in-memory PostgREST: eq / in / is filters, ordering, exact counts, and a hard 1000-row cap per response.
type Row = Record<string, any>;
const CAP = 1000;
let tables: Record<string, Row[]> = {};
let failTable: string | null = null;
const original = (supabaseAdmin as any).from;

function fakeFrom(table: string) {
    let rows = [...(tables[table] ?? [])];
    let wantCount = false;
    let range: [number, number] | null = null;
    const builder: any = {
        select(_cols?: string, opts?: { count?: string }) { wantCount = opts?.count === 'exact'; return builder; },
        eq(col: string, value: unknown) { rows = rows.filter((r) => r[col] === value); return builder; },
        in(col: string, values: unknown[]) { rows = rows.filter((r) => values.includes(r[col])); return builder; },
        is(col: string, value: unknown) { rows = rows.filter((r) => (r[col] ?? null) === value); return builder; },
        order(col: string, o?: { ascending?: boolean }) {
            const dir = o?.ascending === false ? -1 : 1;
            rows.sort((a, b) => (a[col] > b[col] ? dir : a[col] < b[col] ? -dir : 0));
            return builder;
        },
        range(from: number, to: number) { range = [from, to]; return builder; },
        limit() { return builder; },
        then(resolve: (v: any) => void, reject?: (e: any) => void) {
            if (failTable === table) return Promise.resolve({ data: null, error: { message: 'boom' }, count: null }).then(resolve, reject);
            const total = rows.length;
            const [from, to] = range ?? [0, CAP - 1];
            const page = rows.slice(from, Math.min(to, from + CAP - 1) + 1);
            return Promise.resolve({ data: page, error: null, count: wantCount ? total : null }).then(resolve, reject);
        },
    };
    return builder;
}

beforeEach(() => {
    failTable = null;
    (supabaseAdmin as any).from = (table: string) => fakeFrom(table);
});
afterEach(() => { (supabaseAdmin as any).from = original; });

const pad = (n: number) => String(n).padStart(5, '0');

test('the invoice list returns every invoice, item and payment past the 1000-row API cap', async () => {
    tables = {
        invoices: Array.from({ length: 1500 }, (_, i) => ({ id: `i${pad(i)}`, company_id: 'c1', project_id: null, invoice_date: '2026-01-01', created_at: '2026-01-01', grand_total: 100 })),
        invoice_items: Array.from({ length: 3000 }, (_, i) => ({ id: `it${pad(i)}`, invoice_id: `i${pad(i % 1500)}`, display_order: 0 })),
        payment_allocations: Array.from({ length: 1500 }, (_, i) => ({ id: `a${pad(i)}`, invoice_id: `i${pad(i)}`, allocated_amount: 10 })),
    };
    const list = await listInvoicesForCompany('c1');
    assert.equal(list.length, 1500);
    assert.ok(list.every((inv: any) => inv.items.length === 2), 'every invoice has both of its items');
    assert.ok(list.every((inv: any) => inv.paid_amount === 10), 'every invoice has its payment');
});

test('the dashboard source loads every row of every table and never mixes companies', async () => {
    const mk = (prefix: string, n: number, extra: Row = {}) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${pad(i)}`, company_id: 'c1', ...extra }));
    tables = {
        projects: mk('p', 1200, { deleted_at: null, updated_at: '2026-01-01' }),
        invoices: [...mk('i', 2100), { id: 'other', company_id: 'c2' }],
        project_expenses: mk('e', 1100),
        project_receipts: mk('r', 1001),
        payment_allocations: mk('a', 1500),
        project_investor_contributions: mk('c', 1300, { voided_at: null }),
        customers: mk('u', 1050),
        project_expense_payments: mk('x', 1999),
    };
    const src = await loadCompanyFinancialSource('c1');
    assert.deepEqual(
        [src.projects.length, src.invoices.length, src.expenses.length, src.receipts.length, src.allocations.length, src.investors.length, src.customers.length, src.expensePayments.length],
        [1200, 2100, 1100, 1001, 1500, 1300, 1050, 1999],
    );
});

test('a failing table makes the dashboard source fail instead of reporting zero rows', async () => {
    tables = { projects: [], invoices: [], project_expenses: [], project_receipts: [], payment_allocations: [], project_investor_contributions: [], customers: [], project_expense_payments: [] };
    failTable = 'project_receipts';
    await assert.rejects(() => loadCompanyFinancialSource('c1'), (err: any) => err?.message === 'boom');
});
