import { claimedGst, projectCashOutRows, type ExpenseMathExpense, type ExpenseMathPayment } from './projects/expenseMath.js';

/**
 * Company-level result after overhead. Pure functions: no database access.
 *
 * Overhead is company_expenses only and is never allocated to a project, so nothing here may be used for a
 * project-scoped report. Dates: overhead counts on its expense date, overhead paid on its paid date.
 */

export interface CompanyOverheadRow {
    id?: unknown;
    amount?: unknown;
    status?: string | null;
    category?: string | null;
    expense_date?: string | null;
    paid_date?: string | null;
}

type InPeriod = (date: unknown) => boolean;
const always: InPeriod = () => true;

function money(value: unknown): number {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
}

const round = (value: number) => Number(value.toFixed(2));
const isActive = (row: CompanyOverheadRow) => row.status === 'paid' || row.status === 'unpaid';

/**
 * In a date range, `paid` follows the paid date and the other two follow the expense date, so rent booked in March
 * and paid in April is March overhead and April cash. Without a range, overhead = paid + unpaid.
 */
export function summarizeCompanyOverhead(rows: CompanyOverheadRow[], inPeriod: InPeriod = always) {
    let overhead = 0;
    let paid = 0;
    let unpaid = 0;
    for (const row of rows) {
        if (!isActive(row)) continue;
        const amount = money(row.amount);
        if (inPeriod(row.expense_date)) {
            overhead += amount;
            if (row.status === 'unpaid') unpaid += amount;
        }
        if (row.status === 'paid' && inPeriod(row.paid_date ?? row.expense_date)) paid += amount;
    }
    return { overhead: round(overhead), paid: round(paid), unpaid: round(unpaid) };
}

/** Non-cancelled overhead per category, largest first. */
export function companyOverheadByCategory(rows: CompanyOverheadRow[]) {
    const totals = new Map<string, number>();
    for (const row of rows) {
        if (!isActive(row)) continue;
        const category = row.category?.trim() || 'Uncategorised';
        totals.set(category, (totals.get(category) ?? 0) + money(row.amount));
    }
    return Array.from(totals, ([category, amount]) => ({ category, amount: round(amount) }))
        .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
}

export const isIssuedInvoice = (row: { status?: unknown }) => String(row.status ?? '').trim() === 'Issued';

/**
 * Invoice value without GST, from the stored totals (computeInvoiceFinancials saves grand_total = subtotal + tax_amount,
 * after discount). The stored tax is used, not is_gst_invoice: invoices that charge tax can carry that flag as false.
 * An invoice with no tax counts in full.
 */
export function invoiceRevenue(row: { grand_total?: unknown; tax_amount?: unknown }): number {
    return money(row.grand_total) - money(row.tax_amount);
}

export interface CompanyResultInput {
    invoices: any[];
    receipts: any[];
    expenses: Array<ExpenseMathExpense>;
    expensePayments: ExpenseMathPayment[];
    /** null when overhead could not be read because migration 0052 is not applied. */
    companyExpenses: CompanyOverheadRow[] | null;
}

/**
 * projectRevenue = issued invoices excluding GST. projectResult = projectRevenue minus project spend, without the GST on
 * bills that the company claims back (projectGstClaimed).
 * profitAfterOverhead = projectResult minus overhead. A management figure, not statutory net profit.
 * companyNetCashFlowAfterOverhead = projectNetCashFlow minus overhead paid.
 * When overhead is unavailable every figure that depends on it is null, never 0.
 */
export function buildCompanyResult(input: CompanyResultInput, inPeriod: InPeriod = always) {
    const sum = (rows: any[], amount: (row: any) => unknown, date: (row: any) => unknown) =>
        rows.reduce((total: number, row: any) => (inPeriod(date(row)) ? total + money(amount(row)) : total), 0);

    const projectRevenue = sum(
        input.invoices.filter(isIssuedInvoice),
        invoiceRevenue,
        (row) => row.invoice_date ?? row.created_at,
    );
    const collected = sum(input.receipts.filter((row) => !row.voided_at), (row) => row.amount, (row) => row.received_date ?? row.created_at);
    const projectSpend = sum(
        input.expenses.filter((row) => (row.status ?? 'void') !== 'void'),
        (row) => row.bill_amount,
        (row) => row.bill_date ?? row.created_at,
    );
    const cashOut = sum(projectCashOutRows(input.expenses, input.expensePayments), (row) => row.amount, (row) => row.date);

    const projectGstClaimed = sum(input.expenses, (row) => claimedGst(row), (row) => row.bill_date ?? row.created_at);
    const projectResult = projectRevenue - (projectSpend - projectGstClaimed);
    const projectNetCashFlow = collected - cashOut;
    const overhead = input.companyExpenses ? summarizeCompanyOverhead(input.companyExpenses, inPeriod) : null;

    return {
        projectSpend: round(projectSpend),
        projectGstClaimed: round(projectGstClaimed),
        projectRevenue: round(projectRevenue),
        projectResult: round(projectResult),
        projectNetCashFlow: round(projectNetCashFlow),
        companyOverhead: overhead ? overhead.overhead : null,
        companyOverheadPaid: overhead ? overhead.paid : null,
        companyOverheadUnpaid: overhead ? overhead.unpaid : null,
        totalSpend: overhead ? round(projectSpend + overhead.overhead) : null,
        profitAfterOverhead: overhead ? round(projectResult - overhead.overhead) : null,
        companyNetCashFlowAfterOverhead: overhead ? round(projectNetCashFlow - overhead.paid) : null,
    };
}

/**
 * Adds the company result (projectRevenue, projectResult, overhead, overheadPaid, profitAfterOverhead and
 * companyNetCashFlowAfterOverhead) to a monthly or yearly series. `invoices` must be the rows behind the series'
 * `billed`. A period that has only overhead gets its own row. Existing fields are unchanged.
 */
export function addCompanyResultToSeries<K extends 'month' | 'year'>(
    series: any[],
    periodField: K,
    keyOf: (date: string | null | undefined) => string,
    invoices: any[],
    rows: CompanyOverheadRow[] | null,
): any[] {
    const revenueByPeriod = new Map<string, number>();
    for (const invoice of invoices.filter(isIssuedInvoice)) {
        const key = keyOf(invoice.invoice_date ?? invoice.created_at);
        if (key) revenueByPeriod.set(key, (revenueByPeriod.get(key) ?? 0) + invoiceRevenue(invoice));
    }
    const projectFigures = (entry: any) => {
        const revenue = revenueByPeriod.get(entry[periodField]) ?? 0;
        return { projectRevenue: round(revenue), projectResult: round(revenue - (money(entry.expenses) - money(entry.gstClaimed))) };
    };
    if (!rows) {
        return series.map((entry) => ({
            ...entry, ...projectFigures(entry), overhead: null, overheadPaid: null, profitAfterOverhead: null, companyNetCashFlowAfterOverhead: null,
        }));
    }

    const totals = new Map<string, { overhead: number; overheadPaid: number }>();
    const add = (key: string, field: 'overhead' | 'overheadPaid', amount: number) => {
        if (!key) return;
        const current = totals.get(key) ?? { overhead: 0, overheadPaid: 0 };
        current[field] += amount;
        totals.set(key, current);
    };
    for (const row of rows) {
        if (!isActive(row)) continue;
        add(keyOf(row.expense_date), 'overhead', money(row.amount));
        if (row.status === 'paid') add(keyOf(row.paid_date ?? row.expense_date), 'overheadPaid', money(row.amount));
    }

    const byKey = new Map(series.map((entry) => [entry[periodField] as string, entry]));
    for (const key of totals.keys()) {
        if (!byKey.has(key)) {
            byKey.set(key, { [periodField]: key, billed: 0, collected: 0, expenses: 0, paid: 0, netCashFlow: 0, projectPaid: 0, projectNetCashFlow: 0 });
        }
    }
    return Array.from(byKey.values())
        .map((entry) => {
            const period = totals.get(entry[periodField]) ?? { overhead: 0, overheadPaid: 0 };
            const project = projectFigures(entry);
            return {
                ...entry,
                ...project,
                overhead: round(period.overhead),
                overheadPaid: round(period.overheadPaid),
                profitAfterOverhead: round(project.projectResult - period.overhead),
                companyNetCashFlowAfterOverhead: round(money(entry.projectNetCashFlow) - period.overheadPaid),
            };
        })
        .sort((a, b) => String(a[periodField]).localeCompare(String(b[periodField])));
}
