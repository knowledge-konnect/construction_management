/**
 * routeHelpers.ts
 *
 * Shared utilities used across multiple route files.
 * These were previously inline in index.ts.
 */

import { supabaseAdmin } from './auth.js';
import type { CompanyMembership } from './authz.js';
import { fetchAllRows, fetchAllRowsForIds } from './fetchAll.js';
import {
    getPrimaryMembership,
    requireAuth,
    resolveProjectScopedAccess,
} from './authz.js';
import { listProjectExpensesForCompany } from './projects.js';
import { addCompanyResultToSeries, buildCompanyResult, type CompanyOverheadRow } from './companyOverhead.js';
import { hasBillGst } from './projects/billGst.js';
import { claimedGst, pendingSupplierBills, projectCashOutRows, sumActivePaymentsOnExpenses, summarizeProjectExpenses } from './projects/expenseMath.js';
import { buildUpcomingItems, dashboardToday, summarizeFlatSales, summarizeOverdueReceivables, summarizeSupplierOverdue } from './dashboardInsights.js';

// ─── Error sanitization ──────────────────────────────────────────────────────

const TECHNICAL_ERROR_PATTERN =
    /(insert failed|update failed|delete failed|sql|postgres|supabase|stack|trace|exception|jwt_secret|razorpay_key|ecconn|enotfound|econnreset|econnrefused|pgrst|schema|relation|column|table|violates|duplicate key value|syntax error|permission denied)/i;

export function fallbackErrorByStatus(statusCode: number): string {
    if (statusCode === 400) return 'Please check the entered information and try again.';
    if (statusCode === 401) return 'Your session has expired. Please sign in again.';
    if (statusCode === 403) return 'You do not have permission to perform this action.';
    if (statusCode === 404) return 'The requested record could not be found.';
    if (statusCode === 409) return 'This record conflicts with existing information. Please review and try again.';
    if (statusCode === 422) return 'Please correct the highlighted fields and try again.';
    if (statusCode === 429) return 'Too many requests. Please wait a moment and try again.';
    if (statusCode >= 500) return 'Something went wrong on our side. Please try again later.';
    return 'Something went wrong. Please try again.';
}

export function sanitizeUserFacingError(error: unknown, statusCode: number): string {
    if (typeof error !== 'string') return fallbackErrorByStatus(statusCode);
    const trimmed = error.trim();
    if (!trimmed) return fallbackErrorByStatus(statusCode);
    if (TECHNICAL_ERROR_PATTERN.test(trimmed)) return fallbackErrorByStatus(statusCode);
    return trimmed;
}

// ─── Date / number utilities ─────────────────────────────────────────────────

export function parseNumber(value: unknown): number {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return Number(value) || 0;
    return 0;
}

export function parseDateOrNull(value: unknown): Date | null {
    if (!value || typeof value !== 'string') return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function inDateRange(
    value: unknown,
    from?: Date | null,
    to?: Date | null,
): boolean {
    const date = parseDateOrNull(value);
    if (!date) return false;
    if (from && date < from) return false;
    // A date-only end ("2026-03-31") means the whole day, so rows stamped later that day still count.
    const isDateOnlyEnd = to && to.getTime() % 86_400_000 === 0;
    const end = to && isDateOnlyEnd ? new Date(to.getTime() + 86_400_000 - 1) : to;
    if (end && date > end) return false;
    return true;
}

export function toMoney(value: unknown): number {
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
}

export function monthKeyFromDate(value: string | Date | null | undefined): string {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function yearKeyFromDate(value: string | Date | null | undefined): string {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return String(date.getFullYear());
}

export function formatMoneyNumber(value: number): number {
    return Number(value.toFixed(2));
}

export function getRequestMeta(request: any): { userAgent: string | null; ip: string | null } {
    return {
        userAgent: (request.headers['user-agent'] as string | undefined) ?? null,
        ip: request.ip ?? null,
    };
}

// ─── Project-scoped access helper ────────────────────────────────────────────

export async function getProjectScopedAccessForRead(
    request: any,
    reply: any,
    routeName: string,
    projectId?: string | null,
    options?: { requireFinancialAccess?: boolean; requireClientReceiptAccess?: boolean },
): Promise<{ projectIds: Set<string>; membership: CompanyMembership | null; projectScope: any } | null> {
    const userId = requireAuth(request, reply);
    if (!userId) return null;

    const membership = await getPrimaryMembership(userId);
    if (membership) {
        return { projectIds: new Set<string>(), membership, projectScope: null };
    }

    const projectScope = await resolveProjectScopedAccess(userId);
    if (!projectScope || projectScope.authorizedProjectIds.length === 0) {
        reply.status(403).send({ error: `Forbidden: ${routeName}` });
        return null;
    }

    if (projectId && !projectScope.authorizedProjectIds.includes(projectId)) {
        reply.status(403).send({ error: `Forbidden: ${routeName}` });
        return null;
    }

    if (options?.requireFinancialAccess && !projectScope.investorFinancialAccess) {
        reply.status(403).send({ error: `Forbidden: ${routeName}` });
        return null;
    }

    if (options?.requireClientReceiptAccess && !projectScope.investorClientReceiptAccess) {
        reply.status(403).send({ error: `Forbidden: ${routeName}` });
        return null;
    }

    return { projectIds: new Set(projectScope.authorizedProjectIds), membership: null, projectScope };
}

// ─── Outstanding expense helper ───────────────────────────────────────────────

/** Non-voided and voided payment rows for the given expenses (the shared expense math ignores voided rows). */
async function loadPaymentsForExpenses(expenses: any[]): Promise<any[]> {
    const expenseIds = expenses.map((row) => row.id).filter(Boolean);
    if (expenseIds.length === 0) return [];
    return fetchAllRowsForIds(expenseIds, (ids, from, to) => supabaseAdmin
        .from('project_expense_payments')
        .select('id, project_expense_id, amount, payment_date, voided_at, created_at', { count: 'exact' })
        .in('project_expense_id', ids)
        .order('id', { ascending: true })
        .range(from, to));
}

/**
 * Outstanding for the given project expenses, from the shared expense math.
 * `outstandingByExpense` holds supplier bills only; direct expenses are reported in the summary totals.
 */
export async function getProjectExpenseOutstanding(expenses: any[]) {
    const payments = await loadPaymentsForExpenses(expenses);
    const summary = summarizeProjectExpenses(expenses, payments);
    const outstandingByExpense = new Map<string, number>();
    for (const [expenseId, amounts] of summary.perExpense) {
        if (amounts.kind === 'supplier_bill') outstandingByExpense.set(expenseId, amounts.outstanding);
    }
    return { summary, outstandingByExpense };
}

/** Adds paid_amount and outstanding_amount (from the shared expense math) to expense rows. Existing fields are untouched. */
export async function withExpenseAmounts<T extends Record<string, any>>(expenses: T[]): Promise<Array<T & { paid_amount: number; outstanding_amount: number }>> {
    const payments = await loadPaymentsForExpenses(expenses);
    const { perExpense } = summarizeProjectExpenses(expenses, payments);
    return expenses.map((row) => {
        const amounts = perExpense.get(String(row.id));
        return { ...row, paid_amount: amounts?.paid ?? 0, outstanding_amount: amounts?.outstanding ?? 0 };
    });
}

export async function getOutstandingByExpenseId(
    companyId: string,
    projectId?: string | null,
): Promise<Map<string, number>> {
    const expenses = await listProjectExpensesForCompany(companyId, projectId ?? null);
    return (await getProjectExpenseOutstanding(expenses)).outstandingByExpense;
}

// ─── Financial report helpers ─────────────────────────────────────────────────

export interface CompanyFinancialSource {
    projects: any[];
    invoices: any[];
    expenses: any[];
    receipts: any[];
    allocations: any[];
    investors: any[];
    customers: any[];
    expensePayments: any[];
    /** Company overhead. null or absent = not available (migration 0052 not applied), which is not the same as none. */
    companyExpenses?: CompanyOverheadRow[] | null;
}

/** Company overhead rows, or null when the company_expenses table does not exist yet. Any other error is thrown. */
export async function loadCompanyOverheadRows(companyId: string, more = ''): Promise<CompanyOverheadRow[] | null> {
    try {
        return await fetchAllRows((from, to) => supabaseAdmin
            .from('company_expenses')
            .select(`id, amount, status, category, expense_date, paid_date${more}`, { count: 'exact' })
            .eq('company_id', companyId)
            .order('id', { ascending: true })
            .range(from, to));
    } catch (err: any) {
        if (err?.code === '42P01' || err?.code === 'PGRST205') return null;
        throw err;
    }
}

/** One company-scoped read of the tables shared by the dashboard, monthly series, and v2 extras.
 *  Fetches only the columns each consumer actually needs to minimise wire payload. detail adds what only the reports print. */
export async function loadCompanyFinancialSource(companyId: string, detail = false): Promise<CompanyFinancialSource> {
    const more = (columns: string) => (detail ? `, ${columns}` : '');
    const billGst = (await hasBillGst()) ? ', gst_amount, gst_claim' : '';
    const readAll = (table: string, columns: string, filter?: (query: any) => any) =>
        fetchAllRows((from, to) => {
            let query: any = supabaseAdmin.from(table).select(columns, { count: 'exact' }).eq('company_id', companyId);
            if (filter) query = filter(query);
            return query.order('id', { ascending: true }).range(from, to);
        });

    // Every read pages to the exact row count and throws on error, so a total is never built from a partial list.
    const [projects, invoices, expenses, receipts, allocations, investors, customers, expensePayments, companyExpenses] = await Promise.all([
        (await import('./projects.js')).listProjectsForCompany(companyId),
        // Only the columns used by buildCompanyFinancialReport / buildMonthlySeriesFromSource.
        // tax_amount is required: without it project revenue would silently include GST.
        readAll('invoices', `id, invoice_number, project_id, customer_id, status, grand_total, tax_amount, invoice_date, due_date, created_at${more('is_gst_invoice, subtotal, tax_breakup, supply_type, place_of_supply_state_code, customer_gstin_snapshot')}`),
        // expense_type is required: without it every supplier bill would be read as a direct expense (see projects/expenseMath.ts).
        readAll('project_expenses', `id, project_id, expense_type, status, bill_amount, bill_date, due_date, created_at, supplier_name, supplier_bill_number, description${more('category, party_id')}${billGst}`),
        readAll('project_receipts', `id, project_id, customer_id, amount, received_date, voided_at, created_at${more('receipt_number, payment_method')}`),
        readAll('payment_allocations', 'id, invoice_id, receipt_id, allocated_amount'),
        readAll('project_investor_contributions', `id, project_id, amount, contribution_date, created_at${more('project_investor_id')}`, (q) => q.is('voided_at', null)),
        readAll('customers', 'id, name'),
        readAll('project_expense_payments', `id, project_expense_id, amount, payment_date, voided_at, created_at${more('payment_method')}`),
        loadCompanyOverheadRows(companyId, more('description, vendor_name, payment_method')),
    ]);

    return {
        projects: projects ?? [],
        invoices: invoices ?? [],
        expenses: expenses ?? [],
        receipts: receipts ?? [],
        allocations: allocations ?? [],
        investors: investors ?? [],
        customers: customers ?? [],
        expensePayments: expensePayments ?? [],
        companyExpenses,
    };
}

/**
 * Receivables for one scope, on the same rules as buildCompanyFinancialReport:
 * billed = issued invoices; applied = allocations to those invoices from any non-voided receipt;
 * outstanding = per-invoice total less applied, never below zero; collected = non-voided receipts in scope;
 * unapplied = what those receipts have not yet applied to any invoice (advances).
 * netOutstanding = per customer, outstanding less that customer's unapplied advances, never below zero.
 * An advance only offsets its own customer's invoices; one with no customer offsets nothing.
 * Each payment is counted once: applied and unapplied split a receipt, they never overlap.
 */
export function summarizeReceivables(input: {
    invoices: any[];
    scopeReceipts: any[];
    allReceipts: any[];
    allocations: any[];
}) {
    const issued = (input.invoices ?? []).filter((inv: any) => String(inv.status ?? '').trim() === 'Issued');
    const issuedIds = new Set(issued.map((inv: any) => String(inv.id)));
    const validReceiptIds = new Set((input.allReceipts ?? []).filter((r: any) => !r.voided_at).map((r: any) => String(r.id)));

    const appliedByInvoice = new Map<string, number>();
    const appliedByReceipt = new Map<string, number>();
    for (const allocation of input.allocations ?? []) {
        const receiptId = String(allocation.receipt_id ?? '');
        if (!validReceiptIds.has(receiptId)) continue;
        const amount = toMoney(allocation.allocated_amount);
        appliedByReceipt.set(receiptId, (appliedByReceipt.get(receiptId) ?? 0) + amount);
        const invoiceId = String(allocation.invoice_id ?? '');
        if (issuedIds.has(invoiceId)) appliedByInvoice.set(invoiceId, (appliedByInvoice.get(invoiceId) ?? 0) + amount);
    }

    const activeReceipts = (input.scopeReceipts ?? []).filter((r: any) => !r.voided_at);
    const billed = issued.reduce((sum: number, inv: any) => sum + toMoney(inv.grand_total), 0);
    const applied = Array.from(appliedByInvoice.values()).reduce((sum, value) => sum + value, 0);
    const outstanding = issued.reduce(
        (sum: number, inv: any) => sum + Math.max(0, toMoney(inv.grand_total) - (appliedByInvoice.get(String(inv.id)) ?? 0)),
        0,
    );
    const collected = activeReceipts.reduce((sum: number, r: any) => sum + toMoney(r.amount), 0);
    const unapplied = activeReceipts.reduce(
        (sum: number, r: any) => sum + Math.max(0, toMoney(r.amount) - (appliedByReceipt.get(String(r.id)) ?? 0)),
        0,
    );

    const outstandingByCustomer = new Map<string, number>();
    for (const inv of issued) {
        const due = Math.max(0, toMoney(inv.grand_total) - (appliedByInvoice.get(String(inv.id)) ?? 0));
        if (due <= 0) continue;
        const key = String(inv.customer_id ?? '');
        outstandingByCustomer.set(key, (outstandingByCustomer.get(key) ?? 0) + due);
    }
    const unappliedByCustomer = new Map<string, number>();
    for (const r of activeReceipts) {
        const left = Math.max(0, toMoney(r.amount) - (appliedByReceipt.get(String(r.id)) ?? 0));
        if (left <= 0 || !r.customer_id) continue;
        const key = String(r.customer_id);
        unappliedByCustomer.set(key, (unappliedByCustomer.get(key) ?? 0) + left);
    }
    let netOutstanding = 0;
    for (const [customerId, due] of outstandingByCustomer) {
        netOutstanding += Math.max(0, due - (customerId ? unappliedByCustomer.get(customerId) ?? 0 : 0));
    }

    return {
        billed: formatMoneyNumber(billed),
        applied: formatMoneyNumber(applied),
        outstanding: formatMoneyNumber(outstanding),
        collected: formatMoneyNumber(collected),
        unapplied: formatMoneyNumber(unapplied),
        netOutstanding: formatMoneyNumber(netOutstanding),
        outstandingByCustomer,
        unappliedByCustomer,
    };
}

/** Receivables for one project: its invoices, its receipts, and every allocation touching either. */
export async function loadProjectReceivables(companyId: string, projectId: string, projectReceipts: any[]) {
    const invoices = await fetchAllRows((from, to) => supabaseAdmin
        .from('invoices')
        .select('id, customer_id, status, grand_total', { count: 'exact' })
        .eq('company_id', companyId)
        .eq('project_id', projectId)
        .order('id', { ascending: true })
        .range(from, to));

    const invoiceIds = (invoices ?? []).map((row: any) => String(row.id));
    const receiptIds = (projectReceipts ?? []).map((row: any) => String(row.id));
    const fetchAllocations = async (column: 'invoice_id' | 'receipt_id', ids: string[]) => {
        return fetchAllRowsForIds(ids, (idChunk, from, to) => supabaseAdmin
            .from('payment_allocations')
            .select('id, invoice_id, receipt_id, allocated_amount', { count: 'exact' })
            .eq('company_id', companyId)
            .in(column, idChunk)
            .order('id', { ascending: true })
            .range(from, to));
    };
    const [byInvoice, byReceipt] = await Promise.all([fetchAllocations('invoice_id', invoiceIds), fetchAllocations('receipt_id', receiptIds)]);
    const allocations = Array.from(new Map([...byInvoice, ...byReceipt].map((row: any) => [String(row.id), row])).values());

    // Receipts from outside the project (company-level ones) that paid its invoices: only their void state is needed.
    const knownReceiptIds = new Set(receiptIds);
    const otherReceiptIds = [...new Set(allocations.map((row: any) => String(row.receipt_id)).filter((id) => !knownReceiptIds.has(id)))];
    let otherReceipts: any[] = [];
    if (otherReceiptIds.length > 0) {
        otherReceipts = await fetchAllRowsForIds(otherReceiptIds, (idChunk, from, to) => supabaseAdmin
            .from('project_receipts')
            .select('id, voided_at', { count: 'exact' })
            .eq('company_id', companyId)
            .in('id', idChunk)
            .order('id', { ascending: true })
            .range(from, to));
    }

    return summarizeReceivables({
        invoices: invoices ?? [],
        scopeReceipts: projectReceipts ?? [],
        allReceipts: [...(projectReceipts ?? []), ...otherReceipts],
        allocations,
    });
}

export async function getCompanyFinancialReport(companyId: string, projectId?: string | null) {
    const source = await loadCompanyFinancialSource(companyId);
    return buildCompanyFinancialReport(source, projectId);
}

/**
 * Company result after overhead for a date range, on the same rows as buildCompanyFinancialReport's all-projects view.
 * Company-wide only: never call it for one project.
 */
export function buildCompanyResultFromSource(source: CompanyFinancialSource, from?: Date | null, to?: Date | null) {
    const projectIds = new Set((source.projects ?? []).map((p: any) => p.id));
    const inScope = (row: any) => !row.project_id || projectIds.has(row.project_id);
    return buildCompanyResult({
        invoices: (source.invoices ?? []).filter(inScope),
        receipts: (source.receipts ?? []).filter(inScope),
        expenses: (source.expenses ?? []).filter(inScope),
        expensePayments: source.expensePayments ?? [],
        companyExpenses: source.companyExpenses ?? null,
    }, from || to ? (date) => inDateRange(date, from, to) : undefined);
}

export function buildCompanyFinancialReport(source: CompanyFinancialSource, projectId?: string | null, asOf: string = dashboardToday()) {
    const { projects, invoices, expenses, receipts, allocations, investors, customers, expensePayments } = source;

    const allProjects = projects ?? [];
    const scopedProjects = projectId
        ? allProjects.filter((p: any) => p.id === projectId)
        : allProjects;
    const projectIds = new Set(scopedProjects.map((p: any) => p.id));
    const isInScope = (rowProjectId: string | null | undefined) => {
        if (projectId) return rowProjectId === projectId || (!rowProjectId && projectId === 'company-wide');
        return !rowProjectId || projectIds.has(rowProjectId);
    };
    const customerMap = new Map((customers ?? []).map((c: any) => [c.id, c]));

    const invoiceRows = (invoices ?? []).filter((inv: any) => {
        return isInScope(inv.project_id);
    });
    const expenseRows = (expenses ?? []).filter((exp: any) => {
        return isInScope(exp.project_id);
    });
    const receiptRows = (receipts ?? []).filter((rec: any) => {
        return isInScope(rec.project_id);
    });
    const investorRows = (investors ?? []).filter((contribution: any) => isInScope(contribution.project_id));

    const issuedInvoices = invoiceRows.filter((inv: any) => String(inv.status ?? '').trim() === 'Issued');
    const issuedInvoiceIds = new Set(issuedInvoices.map((inv: any) => inv.id));
    // A payment counts against an in-scope invoice whatever the receipt's own scope: a company-level receipt
    // applied to a project invoice still pays that invoice. Only voided receipts are left out.
    const validReceiptIds = new Set((receipts ?? []).filter((r: any) => !r.voided_at).map((r: any) => r.id));
    const paidAllocations = (allocations ?? []).filter((a: any) =>
        issuedInvoiceIds.has(a.invoice_id) && validReceiptIds.has(a.receipt_id)
    );

    const allocatedByInvoice = new Map<string, number>();
    for (const allocation of paidAllocations) {
        const next = (allocatedByInvoice.get(allocation.invoice_id) ?? 0) + toMoney(allocation.allocated_amount);
        allocatedByInvoice.set(allocation.invoice_id, next);
    }

    const totalBilled = issuedInvoices.reduce((s: number, inv: any) => s + toMoney(inv.grand_total), 0);
    const totalCollected = receiptRows
        .filter((r: any) => !r.voided_at)
        .reduce((s: number, r: any) => s + toMoney(r.amount), 0);
    const totalExpenses = expenseRows
        .filter((e: any) => (e.status ?? 'void') !== 'void')
        .reduce((s: number, e: any) => s + toMoney(e.bill_amount), 0);
    const investorContributions = investorRows.reduce((s: number, c: any) => s + toMoney(c.amount), 0);
    const totalOutstanding = issuedInvoices.reduce((s: number, inv: any) => {
        const paid = allocatedByInvoice.get(inv.id) ?? 0;
        return s + Math.max(0, toMoney(inv.grand_total) - paid);
    }, 0);

    const collectionEfficiency = totalBilled > 0 ? (totalCollected / totalBilled) * 100 : 0;
    // Paid, outstanding and cash out come from one shared calculation (projects/expenseMath.ts):
    // supplier bills from non-voided payments, direct expenses all-or-nothing. Void expenses count for nothing.
    const expenseSummary = summarizeProjectExpenses(expenseRows, expensePayments);
    const supplierOutstanding = expenseSummary.supplierOutstanding;
    // netCashFlow keeps its exact historic meaning: collections minus every non-voided payment on an expense in scope
    // (void expenses included, whatever the type). The corrected figure, which also deducts paid direct expenses and
    // ignores void bills, is projectNetCashFlow.
    const netCashFlow = totalCollected - sumActivePaymentsOnExpenses(expenseRows, expensePayments);
    const projectNetCashFlow = totalCollected - expenseSummary.projectCashOut;

    const receivables = summarizeReceivables({ invoices: invoiceRows, scopeReceipts: receiptRows, allReceipts: receipts ?? [], allocations: allocations ?? [] });
    // Overdue figures use the same invoices and allocations as the totals above. Advances are not netted against overdue.
    const customerOverdue = summarizeOverdueReceivables(issuedInvoices, allocatedByInvoice, asOf);
    const supplierOverdue = summarizeSupplierOverdue(pendingSupplierBills(expenseRows, expensePayments), asOf);

    const defaulters = Array.from(
        issuedInvoices
            .reduce((map: Map<string, any>, inv: any) => {
                const outstanding = Math.max(0, toMoney(inv.grand_total) - (allocatedByInvoice.get(inv.id) ?? 0));
                if (outstanding <= 0) return map;
                const customerId = inv.customer_id ?? 'unknown';
                const existing = map.get(customerId) ?? {
                    customerId,
                    customerName: customerMap.get(customerId)?.name ?? 'Unknown customer',
                    outstanding: 0,
                    invoices: 0,
                    dueInvoices: 0,
                    overdueAmount: 0,
                };
                existing.outstanding += outstanding;
                existing.invoices += 1;
                // Same cut-off as customerOverdue: due before today, in India time (due today is not overdue).
                if (typeof inv.due_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(inv.due_date) && inv.due_date.slice(0, 10) < asOf) {
                    existing.dueInvoices += 1;
                    existing.overdueAmount += outstanding;
                }
                map.set(customerId, existing);
                return map;
            }, new Map())
            .values(),
    )
        // outstanding stays the gross invoice balance; a customer whose advances cover it is not a defaulter.
        .map((row: any) => {
            const unappliedAdvances = row.customerId === 'unknown' ? 0 : receivables.unappliedByCustomer.get(String(row.customerId)) ?? 0;
            return {
                ...row,
                outstanding: formatMoneyNumber(row.outstanding),
                overdueAmount: formatMoneyNumber(row.overdueAmount),
                unappliedAdvances: formatMoneyNumber(unappliedAdvances),
                netOutstanding: formatMoneyNumber(Math.max(0, row.outstanding - unappliedAdvances)),
            };
        })
        .filter((row: any) => row.netOutstanding > 0)
        .sort((a: any, b: any) => b.netOutstanding - a.netOutstanding);

    const projectSummaries = scopedProjects.map((project: any) => {
        const pInvoices = issuedInvoices.filter((inv: any) => inv.project_id === project.id);
        const pExpenses = expenseRows.filter((e: any) => e.project_id === project.id && (e.status ?? 'void') !== 'void');
        const pReceipts = receiptRows.filter((r: any) => r.project_id === project.id && !r.voided_at);

        const billed = pInvoices.reduce((s: number, inv: any) => s + toMoney(inv.grand_total), 0);
        const collected = pReceipts.reduce((s: number, r: any) => s + toMoney(r.amount), 0);
        const exps = pExpenses.reduce((s: number, e: any) => s + toMoney(e.bill_amount), 0);
        const projectExpenseSummary = summarizeProjectExpenses(pExpenses, expensePayments);
        const outstanding = pInvoices.reduce((s: number, inv: any) => {
            const paid = allocatedByInvoice.get(inv.id) ?? 0;
            return s + Math.max(0, toMoney(inv.grand_total) - paid);
        }, 0);

        const projectReceivables = summarizeReceivables({
            invoices: pInvoices,
            scopeReceipts: pReceipts,
            allReceipts: receipts ?? [],
            allocations: allocations ?? [],
        });

        const projectBudget = toMoney(project.budget_amount);
        const budgetUtilization = projectBudget > 0 ? formatMoneyNumber((exps / projectBudget) * 100) : null;

        return {
            projectId: project.id,
            projectName: project.name,
            status: project.status ?? 'planned',
            businessModel: project.business_model ?? null,
            contractValue: formatMoneyNumber(toMoney(project.contract_amount)),
            projectedSalesValue: formatMoneyNumber(toMoney(project.projected_sales_value)),
            projectBudget: formatMoneyNumber(projectBudget),
            expectedEndDate: project.expected_end_date ?? null,
            billed: formatMoneyNumber(billed),
            collected: formatMoneyNumber(collected),
            outstanding: formatMoneyNumber(outstanding),
            unappliedAdvances: projectReceivables.unapplied,
            netOutstanding: projectReceivables.netOutstanding,
            expenses: formatMoneyNumber(exps),
            netCashFlow: formatMoneyNumber(collected - sumActivePaymentsOnExpenses(pExpenses, expensePayments)),
            projectNetCashFlow: formatMoneyNumber(collected - projectExpenseSummary.projectCashOut),
            budgetUtilization,
        };
    });

    // Projects at risk: distinct projects with overdue invoices, budget overrun, or past expected end date
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const projectsAtRiskSet = new Set<string>();
    // Overdue invoices
    for (const inv of issuedInvoices) {
        if (!inv.project_id) continue;
        const outstanding = Math.max(0, toMoney(inv.grand_total) - (allocatedByInvoice.get(inv.id) ?? 0));
        if (outstanding > 0 && inv.due_date) {
            const due = new Date(inv.due_date);
            if (!Number.isNaN(due.getTime()) && due < today) {
                projectsAtRiskSet.add(inv.project_id);
            }
        }
    }
    // Budget overrun
    for (const summary of projectSummaries) {
        if (summary.projectBudget > 0 && summary.expenses > summary.projectBudget) {
            projectsAtRiskSet.add(summary.projectId);
        }
        if (summary.expectedEndDate && summary.status !== 'completed' && summary.status !== 'cancelled') {
            const end = new Date(summary.expectedEndDate);
            if (!Number.isNaN(end.getTime()) && end < today) {
                projectsAtRiskSet.add(summary.projectId);
            }
        }
    }

    return {
        totalContract: formatMoneyNumber(projects.reduce((s: number, p: any) => s + toMoney(p.contract_amount), 0)),
        totalBilled: formatMoneyNumber(totalBilled),
        totalCollected: formatMoneyNumber(totalCollected),
        totalOutstanding: formatMoneyNumber(totalOutstanding),
        totalUnappliedAdvances: receivables.unapplied,
        netOutstanding: receivables.netOutstanding,
        totalExpenses: formatMoneyNumber(totalExpenses),
        totalCost: formatMoneyNumber(totalExpenses),
        totalCollections: formatMoneyNumber(totalCollected),
        supplierOutstanding: formatMoneyNumber(supplierOutstanding),
        unpaidDirectExpenses: formatMoneyNumber(expenseSummary.unpaidDirectExpenses),
        totalProjectExpenseOutstanding: formatMoneyNumber(expenseSummary.totalProjectExpenseOutstanding),
        directExpensesPaid: formatMoneyNumber(expenseSummary.directExpensesPaid),
        projectCashOut: formatMoneyNumber(expenseSummary.projectCashOut),
        netCashFlow: formatMoneyNumber(netCashFlow),
        projectNetCashFlow: formatMoneyNumber(projectNetCashFlow),
        collectionEfficiency: formatMoneyNumber(collectionEfficiency),
        customerOverdue,
        supplierOverdue,
        defaulters,
        projectSummaries,
        projectsCount: scopedProjects.length,
        activeProjects: scopedProjects.filter((p: any) => p.status === 'in_progress').length,
        projectsAtRisk: projectsAtRiskSet.size,
        // Company overhead figures exist only in the all-projects view; a project report never carries them.
        ...(projectId ? {} : companyOverheadFields(source)),
    };
}

/**
 * Dashboard-only extras for the same scope as buildCompanyFinancialReport: the next 14 days ("coming up"), the latest
 * issued invoices, and flat sales (property-development projects only, never mixed into invoices or receipts).
 * `stages`, `purchaseOrders` and `bookings` are loaded by the route; everything else comes from the shared source.
 */
export function buildDashboardExtras(
    source: CompanyFinancialSource,
    opts: { projectId?: string | null; stages: any[]; purchaseOrders: any[]; bookings: any[]; asOf?: string },
) {
    const asOf = opts.asOf ?? dashboardToday();
    const projects = source.projects ?? [];
    const scopedProjects = opts.projectId ? projects.filter((p: any) => p.id === opts.projectId) : projects;
    const projectIds = new Set(scopedProjects.map((p: any) => String(p.id)));
    const inScope = (rowProjectId: string | null | undefined) =>
        opts.projectId ? rowProjectId === opts.projectId : (!rowProjectId || projectIds.has(String(rowProjectId)));

    const issuedInvoices = (source.invoices ?? []).filter((inv: any) => inScope(inv.project_id) && String(inv.status ?? '').trim() === 'Issued');
    const issuedIds = new Set(issuedInvoices.map((inv: any) => String(inv.id)));
    const validReceiptIds = new Set((source.receipts ?? []).filter((r: any) => !r.voided_at).map((r: any) => String(r.id)));
    const appliedByInvoice = new Map<string, number>();
    for (const allocation of source.allocations ?? []) {
        const invoiceId = String(allocation.invoice_id ?? '');
        if (!issuedIds.has(invoiceId) || !validReceiptIds.has(String(allocation.receipt_id ?? ''))) continue;
        appliedByInvoice.set(invoiceId, (appliedByInvoice.get(invoiceId) ?? 0) + toMoney(allocation.allocated_amount));
    }

    const customerNames = new Map<string, string>((source.customers ?? []).map((c: any) => [String(c.id), String(c.name ?? '')]));
    const projectNames = new Map<string, string>(scopedProjects.map((p: any) => [String(p.id), String(p.name ?? '')]));
    const runningProjectIds = new Set<string>(
        scopedProjects.filter((p: any) => !['completed', 'cancelled'].includes(String(p.status ?? 'planned'))).map((p: any) => String(p.id)),
    );

    const expenseRows = (source.expenses ?? []).filter((exp: any) => inScope(exp.project_id));
    const expenseById = new Map<string, any>(expenseRows.map((exp: any) => [String(exp.id), exp]));
    const supplierBills = pendingSupplierBills(expenseRows, source.expensePayments).map((bill) => {
        const expense = expenseById.get(bill.expenseId);
        const label = [expense?.supplier_bill_number, expense?.supplier_name].filter(Boolean).join(' · ') || expense?.description || null;
        return { ...bill, label };
    });

    // Bookings and purchase orders are loaded company-wide by the route; keep only those of the projects in scope.
    const scopedBookings = (opts.bookings ?? []).filter((b: any) => projectIds.has(String(b.project_id ?? '')));
    const scopedPurchaseOrders = (opts.purchaseOrders ?? []).filter((po: any) => projectIds.has(String(po.project_id ?? '')));

    const upcoming = buildUpcomingItems({
        asOf,
        days: 14,
        issuedInvoices,
        appliedByInvoice,
        customerNames,
        supplierBills,
        stages: (opts.stages ?? []).filter((stage: any) => projectIds.has(String(stage.project_id))),
        purchaseOrders: scopedPurchaseOrders,
        bookings: scopedBookings,
        projectNames,
        runningProjectIds,
    });

    const recentInvoices = [...issuedInvoices]
        .sort((a: any, b: any) => String(b.invoice_date ?? b.created_at ?? '').localeCompare(String(a.invoice_date ?? a.created_at ?? '')) || String(b.id).localeCompare(String(a.id)))
        .slice(0, 10)
        .map((inv: any) => ({
            id: String(inv.id),
            number: inv.invoice_number ?? null,
            date: inv.invoice_date ?? inv.created_at ?? null,
            amount: formatMoneyNumber(toMoney(inv.grand_total)),
            customerName: inv.customer_id ? customerNames.get(String(inv.customer_id)) ?? null : null,
            projectId: inv.project_id ?? null,
        }));

    const propertyDevelopmentIds = new Set<string>(
        scopedProjects.filter((p: any) => p.business_model === 'property_development').map((p: any) => String(p.id)),
    );
    const flatSales = summarizeFlatSales(scopedBookings, propertyDevelopmentIds, asOf);

    return { upcoming, recentInvoices, flatSales };
}

function companyOverheadFields(source: CompanyFinancialSource) {
    // projectNetCashFlow is already on the report; the rest is additive.
    const { projectNetCashFlow: _reported, ...fields } = buildCompanyResultFromSource(source);
    return fields;
}

export function buildMonthlySeriesFromSource(source: CompanyFinancialSource, projectId?: string | null) {
    const isInScope = (rowProjectId: string | null | undefined) => {
        if (!projectId) return true;
        return rowProjectId === projectId || (!rowProjectId && projectId === 'company-wide');
    };
    const invoices = (source.invoices ?? []).filter((inv: any) => isInScope(inv.project_id));
    const expenses = (source.expenses ?? []).filter((exp: any) => isInScope(exp.project_id));
    const receipts = (source.receipts ?? []).filter((rec: any) => isInScope(rec.project_id));
    const payments = paymentsForExpenses(source.expensePayments, expenses);

    const series = monthlySeriesFromRows(invoices, expenses, receipts, payments, projectCashOutRows(expenses, source.expensePayments));
    return projectId ? series : addCompanyResultToSeries(series, 'month', monthKeyFromDate, invoices, source.companyExpenses ?? null);
}

// Cash that actually left: non-voided supplier payments on the expenses in scope.
function paymentsForExpenses(expensePayments: any[] | undefined, expenses: any[]) {
    const expenseIds = new Set(expenses.filter((e: any) => (e.status ?? 'void') !== 'void').map((e: any) => String(e.id)));
    return (expensePayments ?? []).filter((p: any) => !p.voided_at && expenseIds.has(String(p.project_expense_id ?? '')));
}

function monthlySeriesFromRows(invoices: any[], expenses: any[], receipts: any[], payments: any[], cashOut: Array<{ amount: number; date: string | null }>) {

    const monthMap = new Map<string, any>();
    for (const inv of invoices.filter((r: any) => String(r.status ?? '').trim() === 'Issued')) {
        const key = monthKeyFromDate(inv.invoice_date ?? inv.created_at);
        if (!key) continue;
        const cur = monthMap.get(key) ?? { month: key, billed: 0, collected: 0, expenses: 0, netCashFlow: 0 };
        cur.billed += toMoney(inv.grand_total);
        monthMap.set(key, cur);
    }
    for (const rec of receipts.filter((r: any) => !r.voided_at)) {
        const key = monthKeyFromDate(rec.received_date ?? rec.created_at);
        if (!key) continue;
        const cur = monthMap.get(key) ?? { month: key, billed: 0, collected: 0, expenses: 0, netCashFlow: 0 };
        cur.collected += toMoney(rec.amount);
        monthMap.set(key, cur);
    }
    for (const exp of expenses.filter((r: any) => (r.status ?? 'void') !== 'void')) {
        const key = monthKeyFromDate(exp.bill_date ?? exp.created_at);
        if (!key) continue;
        const cur = monthMap.get(key) ?? { month: key, billed: 0, collected: 0, expenses: 0, paid: 0, netCashFlow: 0 };
        cur.expenses += toMoney(exp.bill_amount);
        const gst = claimedGst(exp);
        if (gst) cur.gstClaimed = (cur.gstClaimed ?? 0) + gst;
        monthMap.set(key, cur);
    }
    for (const payment of payments) {
        const key = monthKeyFromDate(payment.payment_date ?? payment.created_at);
        if (!key) continue;
        const cur = monthMap.get(key) ?? { month: key, billed: 0, collected: 0, expenses: 0, paid: 0, netCashFlow: 0 };
        cur.paid = (cur.paid ?? 0) + toMoney(payment.amount);
        monthMap.set(key, cur);
    }

    // Project cash out: each supplier payment on its payment date, each paid direct expense once on its bill date.
    for (const row of cashOut) {
        const key = monthKeyFromDate(row.date);
        if (!key) continue;
        const cur = monthMap.get(key) ?? { month: key, billed: 0, collected: 0, expenses: 0, paid: 0, netCashFlow: 0 };
        cur.projectPaid = (cur.projectPaid ?? 0) + toMoney(row.amount);
        monthMap.set(key, cur);
    }

    return Array.from(monthMap.values())
        .map((entry: any) => ({
            month: entry.month,
            billed: formatMoneyNumber(entry.billed),
            collected: formatMoneyNumber(entry.collected),
            expenses: formatMoneyNumber(entry.expenses),
            paid: formatMoneyNumber(entry.paid ?? 0),
            netCashFlow: formatMoneyNumber(entry.collected - (entry.paid ?? 0)),
            projectPaid: formatMoneyNumber(entry.projectPaid ?? 0),
            projectNetCashFlow: formatMoneyNumber(entry.collected - (entry.projectPaid ?? 0)),
        }))
        .sort((a: any, b: any) => a.month.localeCompare(b.month));
}

export async function getCompanyFinancialMonthlySeries(companyId: string, projectId?: string | null) {
    const source = await loadCompanyFinancialSource(companyId);
    const report = buildCompanyFinancialReport(source, projectId);
    const monthly = buildMonthlySeriesFromSource(source, projectId);

    return {
        summary: {
            totalBilled: report.totalBilled,
            totalCollected: report.totalCollected,
            totalExpenses: report.totalExpenses,
            totalOutstanding: report.totalOutstanding,
            netCashFlow: report.netCashFlow,
            projectNetCashFlow: report.projectNetCashFlow,
            ...(projectId ? {} : companyOverheadFields(source)),
        },
        monthly,
    };
}

export async function getCompanyFinancialYearlySeries(companyId: string, projectId?: string | null, preloaded?: CompanyFinancialSource) {
    const source = preloaded ?? await loadCompanyFinancialSource(companyId);
    const invoices = source.invoices ?? [];
    const expenses = source.expenses ?? [];
    const receipts = source.receipts ?? [];

    const filteredInvoices = invoices.filter((r: any) => {
        const inScope = projectId
            ? r.project_id === projectId || (!r.project_id && projectId === 'company-wide')
            : true;
        return inScope && String(r.status ?? '').trim() === 'Issued';
    });
    const filteredReceipts = receipts.filter((r: any) => {
        if (projectId) return r.project_id === projectId || (!r.project_id && projectId === 'company-wide');
        return !r.voided_at;
    });
    const filteredExpenses = expenses.filter((r: any) => {
        const inScope = projectId
            ? r.project_id === projectId || (!r.project_id && projectId === 'company-wide')
            : true;
        return inScope && (r.status ?? 'void') !== 'void';
    });
    const filteredPayments = paymentsForExpenses(source.expensePayments, filteredExpenses);

    const yearMap = new Map<string, any>();
    for (const inv of filteredInvoices) {
        const key = yearKeyFromDate(inv.invoice_date ?? inv.created_at);
        if (!key) continue;
        const cur = yearMap.get(key) ?? { year: key, billed: 0, collected: 0, expenses: 0, netCashFlow: 0 };
        cur.billed += toMoney(inv.grand_total);
        yearMap.set(key, cur);
    }
    for (const rec of filteredReceipts.filter((r: any) => !r.voided_at)) {
        const key = yearKeyFromDate(rec.received_date ?? rec.created_at);
        if (!key) continue;
        const cur = yearMap.get(key) ?? { year: key, billed: 0, collected: 0, expenses: 0, netCashFlow: 0 };
        cur.collected += toMoney(rec.amount);
        yearMap.set(key, cur);
    }
    for (const exp of filteredExpenses) {
        const key = yearKeyFromDate(exp.bill_date ?? exp.created_at);
        if (!key) continue;
        const cur = yearMap.get(key) ?? { year: key, billed: 0, collected: 0, expenses: 0, netCashFlow: 0 };
        cur.expenses += toMoney(exp.bill_amount);
        const gst = claimedGst(exp);
        if (gst) cur.gstClaimed = (cur.gstClaimed ?? 0) + gst;
        yearMap.set(key, cur);
    }
    for (const payment of filteredPayments) {
        const key = yearKeyFromDate(payment.payment_date ?? payment.created_at);
        if (!key) continue;
        const cur = yearMap.get(key) ?? { year: key, billed: 0, collected: 0, expenses: 0, paid: 0, netCashFlow: 0 };
        cur.paid = (cur.paid ?? 0) + toMoney(payment.amount);
        yearMap.set(key, cur);
    }

    for (const row of projectCashOutRows(filteredExpenses, source.expensePayments)) {
        const key = yearKeyFromDate(row.date);
        if (!key) continue;
        const cur = yearMap.get(key) ?? { year: key, billed: 0, collected: 0, expenses: 0, paid: 0, netCashFlow: 0 };
        cur.projectPaid = (cur.projectPaid ?? 0) + toMoney(row.amount);
        yearMap.set(key, cur);
    }

    const series = Array.from(yearMap.values())
        .map((entry: any) => ({
            year: entry.year,
            billed: formatMoneyNumber(entry.billed),
            collected: formatMoneyNumber(entry.collected),
            expenses: formatMoneyNumber(entry.expenses),
            paid: formatMoneyNumber(entry.paid ?? 0),
            netCashFlow: formatMoneyNumber(entry.collected - (entry.paid ?? 0)),
            projectPaid: formatMoneyNumber(entry.projectPaid ?? 0),
            projectNetCashFlow: formatMoneyNumber(entry.collected - (entry.projectPaid ?? 0)),
        }))
        .sort((a: any, b: any) => a.year.localeCompare(b.year));
    return projectId ? series : addCompanyResultToSeries(series, 'year', yearKeyFromDate, filteredInvoices, source.companyExpenses ?? null);
}

// ─── Quotation helpers (used by both quotations and flatBilling routes) ───────

export function mapStatusToDb(status: string): string {
    switch (status) {
        case 'DRAFT': return 'Draft';
        case 'GENERATED': return 'Generated';
        case 'SENT': return 'Sent';
        case 'ACCEPTED': return 'Accepted';
        case 'REJECTED': return 'Rejected';
        case 'EXPIRED': return 'Expired';
        default: return 'Draft';
    }
}

export async function getQuotationRowsForCompany(companyId: string) {
    const { data, error } = await supabaseAdmin
        .from('documents')
        .select(`*, customers(name,mobile,email,address,city,state,pincode), document_sections(id,section_name,display_order,document_items(*)), document_specifications(*), document_inclusions(*), document_exclusions(*), payment_schedules(*), document_terms(*)`)
        .eq('company_id', companyId)
        .eq('document_type', 'Quotation')
        .eq('is_deleted', false)
        .order('updated_at', { ascending: false });
    if (error) throw error;
    return data ?? [];
}

export async function getQuotationRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('documents')
        .select(`*, customers(name,mobile,email,address,city,state,pincode), document_sections(id,section_name,display_order,document_items(*)), document_specifications(*), document_inclusions(*), document_exclusions(*), payment_schedules(*), document_terms(*)`)
        .eq('id', id)
        .eq('document_type', 'Quotation')
        .eq('is_deleted', false)
        .maybeSingle();
    if (error) throw error;
    return data;
}
