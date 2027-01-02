/**
 * Shared paid / outstanding / cash-out math for project expenses.
 *
 * Every report, the dashboard, the project financial summary and the expense list use these functions so a
 * figure means the same thing everywhere. Pure functions: no database access.
 *
 * Rules
 *  - A void expense counts for nothing. A missing status is treated as void, like the rest of the reports.
 *  - Supplier bill: paid = non-voided payments; outstanding = bill amount minus paid, never below zero.
 *  - Direct expense: all or nothing. `paid` is paid in full (on its bill date), anything else is unpaid.
 *    Payment rows are ignored for a direct expense, so it can never be counted twice.
 *    A legacy `partially_paid` direct expense is treated as unpaid; the record itself is not changed.
 *  - Supplier payments on a void bill are not counted.
 */

export type ExpenseKind = 'supplier_bill' | 'direct';

export interface ExpenseMathExpense {
    id?: unknown;
    status?: string | null;
    expense_type?: string | null;
    bill_amount?: unknown;
    bill_date?: string | null;
    created_at?: string | null;
}

export interface ExpenseMathPayment {
    project_expense_id?: unknown;
    amount?: unknown;
    payment_date?: string | null;
    created_at?: string | null;
    voided_at?: string | null;
}

export interface ExpenseAmounts {
    kind: ExpenseKind;
    paid: number;
    outstanding: number;
}

export interface ProjectExpenseSummary {
    /** Non-void bill amounts, direct and supplier together. */
    actualCost: number;
    supplierBillTotal: number;
    directTotal: number;
    /** Non-voided payments recorded against non-void supplier bills. */
    supplierPayments: number;
    /** Supplier bills only: bill amount minus non-voided payments. */
    supplierOutstanding: number;
    /** Direct expenses marked paid, counted in full. */
    directExpensesPaid: number;
    /** Direct expenses not marked paid, counted in full. */
    unpaidDirectExpenses: number;
    totalProjectExpenseOutstanding: number;
    /** supplierPayments + directExpensesPaid: money that left for project costs. */
    projectCashOut: number;
    perExpense: Map<string, ExpenseAmounts>;
}

export interface CashOutRow {
    kind: 'supplier_payment' | 'direct_expense';
    amount: number;
    date: string | null;
    expenseId: string;
}

function money(value: unknown): number {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * GST in a bill that the company claims back, so it is not a cost. 0 for a void row, GST that is not claimed, and every
 * row before migration 0062. Used for profit only: spending, budgets and what is still to pay use the whole bill.
 */
export function claimedGst(row: { status?: string | null; gst_amount?: unknown; gst_claim?: unknown }): number {
    return isActiveExpense(row) && row.gst_claim === true ? money(row.gst_amount) : 0;
}

export function isActiveExpense(row: ExpenseMathExpense): boolean {
    return (row.status ?? 'void') !== 'void';
}

export function expenseKind(row: ExpenseMathExpense): ExpenseKind {
    return row.expense_type === 'supplier_bill' ? 'supplier_bill' : 'direct';
}

/** Sum of non-voided payments per expense id. */
export function sumActivePaymentsByExpense(payments: ExpenseMathPayment[] | null | undefined): Map<string, number> {
    const paid = new Map<string, number>();
    for (const payment of payments ?? []) {
        if (payment.voided_at) continue;
        const expenseId = String(payment.project_expense_id ?? '');
        if (!expenseId) continue;
        paid.set(expenseId, (paid.get(expenseId) ?? 0) + money(payment.amount));
    }
    return paid;
}

/** Paid and outstanding for one expense. A void expense is 0 / 0. */
export function expenseAmounts(row: ExpenseMathExpense, paidByExpense: Map<string, number>): ExpenseAmounts {
    const kind = expenseKind(row);
    if (!isActiveExpense(row)) return { kind, paid: 0, outstanding: 0 };
    const bill = money(row.bill_amount);
    if (kind === 'direct') {
        const paid = row.status === 'paid' ? bill : 0;
        return { kind, paid, outstanding: bill - paid };
    }
    const paid = paidByExpense.get(String(row.id ?? '')) ?? 0;
    return { kind, paid, outstanding: Math.max(0, bill - paid) };
}

export function summarizeProjectExpenses(
    expenses: ExpenseMathExpense[] | null | undefined,
    payments: ExpenseMathPayment[] | null | undefined,
): ProjectExpenseSummary {
    const paidByExpense = sumActivePaymentsByExpense(payments);
    const perExpense = new Map<string, ExpenseAmounts>();
    let actualCost = 0;
    let supplierBillTotal = 0;
    let directTotal = 0;
    let supplierPayments = 0;
    let supplierOutstanding = 0;
    let directExpensesPaid = 0;
    let unpaidDirectExpenses = 0;

    for (const row of expenses ?? []) {
        if (!isActiveExpense(row)) continue;
        const amounts = expenseAmounts(row, paidByExpense);
        perExpense.set(String(row.id ?? ''), amounts);
        const bill = money(row.bill_amount);
        actualCost += bill;
        if (amounts.kind === 'supplier_bill') {
            supplierBillTotal += bill;
            supplierPayments += amounts.paid;
            supplierOutstanding += amounts.outstanding;
        } else {
            directTotal += bill;
            directExpensesPaid += amounts.paid;
            unpaidDirectExpenses += amounts.outstanding;
        }
    }

    return {
        // Plain sums, no rounding: callers format as they always did.
        actualCost,
        supplierBillTotal,
        directTotal,
        supplierPayments,
        supplierOutstanding,
        directExpensesPaid,
        unpaidDirectExpenses,
        totalProjectExpenseOutstanding: supplierOutstanding + unpaidDirectExpenses,
        projectCashOut: supplierPayments + directExpensesPaid,
        perExpense,
    };
}

/**
 * The historic payment total behind `netCashFlow`, `supplierPayments` and `cashBasedProfitLoss`: every non-voided
 * payment recorded against the given expenses, whatever their type. The caller decides which expenses are in scope
 * (the company report passes every expense in scope; the project report passes the non-void ones).
 * Kept separate from `summarizeProjectExpenses` so those existing fields keep their exact meaning.
 */
export function sumActivePaymentsOnExpenses(
    expenses: ExpenseMathExpense[] | null | undefined,
    payments: ExpenseMathPayment[] | null | undefined,
): number {
    const ids = new Set((expenses ?? []).map((row) => String(row.id ?? '')).filter(Boolean));
    let total = 0;
    for (const payment of payments ?? []) {
        if (payment.voided_at) continue;
        if (!ids.has(String(payment.project_expense_id ?? ''))) continue;
        total += money(payment.amount);
    }
    return total;
}

/** Dated cash-out entries for monthly and yearly series: each supplier payment, and each paid direct expense once. */
export function projectCashOutRows(
    expenses: ExpenseMathExpense[] | null | undefined,
    payments: ExpenseMathPayment[] | null | undefined,
): CashOutRow[] {
    const rows: CashOutRow[] = [];
    const supplierBillIds = new Set<string>();

    for (const row of expenses ?? []) {
        if (!isActiveExpense(row)) continue;
        const id = String(row.id ?? '');
        if (expenseKind(row) === 'supplier_bill') {
            supplierBillIds.add(id);
        } else if (row.status === 'paid') {
            rows.push({ kind: 'direct_expense', amount: money(row.bill_amount), date: row.bill_date ?? row.created_at ?? null, expenseId: id });
        }
    }

    for (const payment of payments ?? []) {
        if (payment.voided_at) continue;
        const expenseId = String(payment.project_expense_id ?? '');
        if (!supplierBillIds.has(expenseId)) continue;
        rows.push({ kind: 'supplier_payment', amount: money(payment.amount), date: payment.payment_date ?? payment.created_at ?? null, expenseId });
    }

    return rows;
}

export interface PendingSupplierBill {
    expenseId: string;
    projectId: string | null;
    outstanding: number;
    dueDate: string | null;
    isOverdue: boolean;
}

/** Supplier bills that still have a balance. Direct expenses are never listed here. */
export function pendingSupplierBills(
    expenses: Array<ExpenseMathExpense & { project_id?: string | null; due_date?: string | null }> | null | undefined,
    payments: ExpenseMathPayment[] | null | undefined,
    today: Date = new Date(),
): PendingSupplierBill[] {
    const startOfToday = new Date(today);
    startOfToday.setHours(0, 0, 0, 0);
    const paidByExpense = sumActivePaymentsByExpense(payments);
    const rows: PendingSupplierBill[] = [];
    for (const row of expenses ?? []) {
        if (!isActiveExpense(row) || expenseKind(row) !== 'supplier_bill') continue;
        const { outstanding } = expenseAmounts(row, paidByExpense);
        if (outstanding <= 0) continue;
        rows.push({
            expenseId: String(row.id ?? ''),
            projectId: row.project_id ?? null,
            outstanding,
            dueDate: row.due_date ?? null,
            isOverdue: row.due_date ? new Date(row.due_date) < startOfToday : false,
        });
    }
    return rows;
}
