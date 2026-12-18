import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    expenseAmounts,
    pendingSupplierBills,
    projectCashOutRows,
    sumActivePaymentsByExpense,
    sumActivePaymentsOnExpenses,
    summarizeProjectExpenses,
} from '../server/src/projects/expenseMath.ts';

const supplier = (id: string, bill: number, status = 'unpaid', extra: Record<string, unknown> = {}) => ({ id, expense_type: 'supplier_bill', status, bill_amount: bill, ...extra });
const direct = (id: string, bill: number, status = 'unpaid', extra: Record<string, unknown> = {}) => ({ id, expense_type: 'direct', status, bill_amount: bill, bill_date: '2026-12-05', ...extra });
const pay = (expenseId: string, amount: number, extra: Record<string, unknown> = {}) => ({ project_expense_id: expenseId, amount, payment_date: '2026-12-10', voided_at: null, ...extra });

test('supplier bill: paid is the non-voided payments and outstanding is the rest', () => {
    const payments = [pay('s1', 300), pay('s1', 200), pay('s1', 999, { voided_at: '2026-12-11' })];
    const amounts = expenseAmounts(supplier('s1', 1000, 'partially_paid'), sumActivePaymentsByExpense(payments));
    assert.deepEqual(amounts, { kind: 'supplier_bill', paid: 500, outstanding: 500 });
});

test('supplier bill: unpaid, fully paid and overpaid never give a negative outstanding', () => {
    const paid = sumActivePaymentsByExpense([pay('s2', 1000), pay('s3', 1200)]);
    assert.equal(expenseAmounts(supplier('s1', 1000), paid).outstanding, 1000);
    assert.equal(expenseAmounts(supplier('s2', 1000, 'paid'), paid).outstanding, 0);
    assert.equal(expenseAmounts(supplier('s3', 1000, 'paid'), paid).outstanding, 0);
    assert.equal(expenseAmounts(supplier('s3', 1000, 'paid'), paid).paid, 1200, 'actual cash paid is not clamped');
});

test('supplier bill: the stored status does not decide paid or outstanding', () => {
    // A bill marked paid with no payment records is still fully outstanding.
    assert.deepEqual(expenseAmounts(supplier('s1', 500000, 'paid'), new Map()), { kind: 'supplier_bill', paid: 0, outstanding: 500000 });
});

test('direct expense: paid is all, unpaid is nothing, a legacy partially_paid counts as unpaid', () => {
    const none = new Map<string, number>();
    assert.deepEqual(expenseAmounts(direct('d1', 400, 'paid'), none), { kind: 'direct', paid: 400, outstanding: 0 });
    assert.deepEqual(expenseAmounts(direct('d2', 400, 'unpaid'), none), { kind: 'direct', paid: 0, outstanding: 400 });
    assert.deepEqual(expenseAmounts(direct('d3', 400, 'partially_paid'), none), { kind: 'direct', paid: 0, outstanding: 400 });
});

test('direct expense: stray payment rows are ignored so it is never counted twice', () => {
    const payments = [pay('d1', 400)];
    const summary = summarizeProjectExpenses([direct('d1', 400, 'paid')], payments);
    assert.equal(summary.directExpensesPaid, 400);
    assert.equal(summary.supplierPayments, 0);
    assert.equal(summary.projectCashOut, 400);
    const rows = projectCashOutRows([direct('d1', 400, 'paid')], payments);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'direct_expense');
    const unpaid = summarizeProjectExpenses([direct('d2', 400, 'unpaid')], [pay('d2', 400)]);
    assert.equal(unpaid.projectCashOut, 0);
    assert.equal(unpaid.unpaidDirectExpenses, 400);
});

test('void expenses and their payments count for nothing', () => {
    const expenses = [supplier('s1', 1000, 'void'), direct('d1', 300, 'void'), { id: 'x', expense_type: 'direct', bill_amount: 50 }];
    const summary = summarizeProjectExpenses(expenses, [pay('s1', 400)]);
    assert.equal(summary.actualCost, 0);
    assert.equal(summary.supplierPayments, 0);
    assert.equal(summary.supplierOutstanding, 0);
    assert.equal(summary.projectCashOut, 0);
    assert.deepEqual(projectCashOutRows(expenses, [pay('s1', 400)]), []);
    assert.deepEqual(expenseAmounts(supplier('s1', 1000, 'void'), new Map([['s1', 400]])), { kind: 'supplier_bill', paid: 0, outstanding: 0 });
});

test('summary keeps supplier outstanding to supplier bills and reports the other figures separately', () => {
    const expenses = [
        supplier('s1', 1000, 'partially_paid'),
        supplier('s2', 500),
        direct('d1', 200, 'paid'),
        direct('d2', 300, 'unpaid'),
    ];
    const summary = summarizeProjectExpenses(expenses, [pay('s1', 400)]);
    assert.equal(summary.actualCost, 2000);
    assert.equal(summary.supplierBillTotal, 1500);
    assert.equal(summary.directTotal, 500);
    assert.equal(summary.supplierPayments, 400);
    assert.equal(summary.supplierOutstanding, 1100);
    assert.equal(summary.directExpensesPaid, 200);
    assert.equal(summary.unpaidDirectExpenses, 300);
    assert.equal(summary.totalProjectExpenseOutstanding, 1400);
    assert.equal(summary.projectCashOut, 600);
    // Cost = paid out + still owed: nothing is dropped or counted twice.
    assert.equal(summary.actualCost, summary.projectCashOut + summary.totalProjectExpenseOutstanding);
});

test('cash-out rows use the payment date for supplier payments and the bill date for a paid direct expense', () => {
    const rows = projectCashOutRows(
        [supplier('s1', 1000), direct('d1', 200, 'paid'), direct('d2', 90, 'paid', { bill_date: null, created_at: '2026-11-02T08:00:00Z' })],
        [pay('s1', 400, { payment_date: '2026-12-20' }), pay('s1', 50, { voided_at: '2026-12-21' })],
    );
    assert.deepEqual(rows.map((r) => [r.kind, r.amount, r.date]), [
        ['direct_expense', 200, '2026-12-05'],
        ['direct_expense', 90, '2026-11-02T08:00:00Z'],
        ['supplier_payment', 400, '2026-12-20'],
    ]);
});

test('pending supplier bills lists supplier bills with a balance only', () => {
    const today = new Date('2026-12-18T10:00:00');
    const rows = pendingSupplierBills(
        [
            supplier('s1', 1000, 'partially_paid', { project_id: 'p1', due_date: '2026-12-01' }),
            supplier('s2', 500, 'paid', { project_id: 'p1' }),
            supplier('s3', 100, 'void', { project_id: 'p1' }),
            direct('d1', 300, 'unpaid', { project_id: 'p1' }),
        ],
        [pay('s1', 400), pay('s2', 500)],
        today,
    );
    assert.deepEqual(rows, [{ expenseId: 's1', projectId: 'p1', outstanding: 600, dueDate: '2026-12-01', isOverdue: true }]);
});

test('sumActivePaymentsOnExpenses is the historic payment total: any type, non-voided, only the expenses passed in', () => {
    const payments = [pay('s1', 300), pay('s1', 50, { voided_at: '2026-12-11' }), pay('d1', 40), pay('s9', 999)];
    assert.equal(sumActivePaymentsOnExpenses([supplier('s1', 1000), direct('d1', 100, 'paid')], payments), 340);
    assert.equal(sumActivePaymentsOnExpenses([supplier('s1', 1000)], payments), 300);
    assert.equal(sumActivePaymentsOnExpenses([], payments), 0);
});

test('actualCost is a plain, unrounded sum of non-void bill amounts, in row order, as before', () => {
    const summary = summarizeProjectExpenses([direct('a', 0.1, 'paid'), direct('b', 0.2, 'unpaid'), supplier('c', 1000, 'void')], []);
    assert.equal(summary.actualCost, 0.1 + 0.2);
});
