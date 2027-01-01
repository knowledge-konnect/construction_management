import { apiGet } from '@/services/apiClient';
import { mapCompanyExpenseRow, type CompanyExpenseRecord, type CompanyExpenseSummary } from '@/services/companyExpense.service';

/**
 * Company-wide figures after overhead. Sent only for the all-projects view, so `companyOverhead` is undefined in a
 * project-scoped report. null = overhead could not be read (not the same as zero).
 */
export interface CompanyResultFigures {
    projectSpend?: number;
    /** Issued invoices excluding GST. Total Invoiced (totalBilled) includes GST. */
    projectRevenue?: number;
    /** projectRevenue minus projectSpend. */
    projectResult?: number;
    projectNetCashFlow?: number;
    companyOverhead?: number | null;
    companyOverheadPaid?: number | null;
    companyOverheadUnpaid?: number | null;
    totalSpend?: number | null;
    /** projectResult minus companyOverhead. A management figure, not statutory net profit. */
    profitAfterOverhead?: number | null;
    companyNetCashFlowAfterOverhead?: number | null;
}

export interface ReportMonthSnapshot {
    label: string;
    revenue: number;
    cost: number;
    profit: number;
    margin: number;
}

export interface ReportSummary {
    revenue: number;
    cost: number;
    profit: number;
    margin: number;
    projectsTracked: number;
    projectsAtRisk: number;
    months: ReportMonthSnapshot[];
}

export interface DashboardReport extends CompanyResultFigures {
    projectsCount: number;
    activeProjects: number;
    projectsAtRisk: number;
    totalContract: number;
    totalBilled: number;
    totalOutstanding: number;
    totalUnappliedAdvances?: number;
    netOutstanding?: number;
    totalCollected: number;
    totalExpenses: number;
    netCashFlow: number;
    collectionEfficiency: number;
    totalCost: number;
    totalCollections: number;
    supplierOutstanding: number;
    /** Supplier bills only. Unpaid direct expenses are reported separately. */
    unpaidDirectExpenses?: number;
    totalProjectExpenseOutstanding?: number;
    directExpensesPaid?: number;
    projectCashOut?: number;
    /** Collections minus supplier bill payments and paid direct expenses. Not a bank balance. */
    projectNetCashFlow?: number;
    /** Gross balance of issued invoices past their due date. Customer advances are not netted. Absent on older servers. */
    customerOverdue?: { amount: number; count: number };
    /** Supplier bills with a balance past their due date. Absent on older servers. */
    supplierOverdue?: { amount: number; count: number };
    /** Customers with an amount pending, largest first. dueInvoices counts invoices past their due date. */
    defaulters?: DefaulterReportRow[];
    projectSummaries: DashboardProjectSummary[];
}

export interface DashboardProjectSummary {
    projectId: string;
    projectName: string;
    status: string;
    businessModel: string | null;
    contractValue: number;
    projectedSalesValue: number;
    landCost: number;
    projectBudget: number;
    expectedEndDate: string | null;
    billed: number;
    collected: number;
    outstanding: number;
    unappliedAdvances?: number;
    netOutstanding?: number;
    expenses: number;
    netCashFlow: number;
    projectNetCashFlow?: number;
    budgetUtilization: number | null;
}

export interface ProjectProgressSummary {
    projectId: string;
    projectName: string;
    status: string;
    expectedEndDate: string | null;
    currentStageName: string | null;
    progressPercent: number | null;
    latestProgressDate: string | null;
    /** The latest of: site update, work stage started or finished, project added. */
    lastActivityDate?: string | null;
}

export interface PendingSupplierPayment {
    expenseId: string;
    projectId: string | null;
    outstanding: number;
    dueDate: string | null;
    isOverdue: boolean;
}

export interface DashboardStage {
    id: string;
    projectId: string;
    name: string;
    status: 'pending' | 'in_progress' | 'completed' | 'on_hold' | 'skipped';
    sequenceNumber: number;
    completionPercentage: number;
}

export interface DashboardV2Response {
    dashboard: DashboardReport;
    projectProgress: ProjectProgressSummary[];
    pendingSupplierPayments: PendingSupplierPayment[];
}

export interface MonthlyFinancialEntry {
    month: string;
    billed: number;
    collected: number;
    expenses: number;
    paid?: number;
    netCashFlow: number;
    projectPaid?: number;
    projectNetCashFlow?: number;
    /** All-projects view only. Overhead fields are null when overhead is not available. */
    projectRevenue?: number;
    projectResult?: number;
    overhead?: number | null;
    overheadPaid?: number | null;
    profitAfterOverhead?: number | null;
    companyNetCashFlowAfterOverhead?: number | null;
}

export interface MonthlyFinancialReport {
    summary: {
        totalBilled: number;
        totalCollected: number;
        totalExpenses: number;
        totalOutstanding: number;
        netCashFlow: number;
        projectNetCashFlow?: number;
    };
    monthly: MonthlyFinancialEntry[];
}

export interface DefaulterReportRow {
    customerId: string;
    customerName: string;
    outstanding: number;
    unappliedAdvances?: number;
    netOutstanding?: number;
    invoices: number;
    /** Invoices with a balance past their due date (India calendar day). */
    dueInvoices: number;
    /** Gross balance of those overdue invoices. Advances are not netted. */
    overdueAmount?: number;
}

export interface CompanyReceiptRow {
    id: string;
    projectId: string | null;
    customerId: string | null;
    receiptNumber: string;
    amount: number;
    receivedDate: string | null;
    paymentMethodId: string | null;
    paymentMethod: string;
    referenceNumber: string | null;
    notes: string | null;
    createdAt: string | null;
    updatedAt: string | null;
    voidedAt: string | null;
    allocatedAmount?: number;
    unallocatedAmount?: number;
    project?: {
        id: string;
        name: string;
        projectNumber?: string | null;
    } | null;
    customer?: {
        id: string;
        name: string;
    } | null;
}

export interface ReportFilters {
    from?: string;
    to?: string;
    projectId?: string;
    status?: string;
}

export interface ProjectReportRow {
    id: string;
    name: string;
    project_number?: string | null;
    contract_amount?: number | null;
    budget_amount?: number | null;
    status?: string | null;
    start_date?: string | null;
    created_at?: string | null;
    expected_end_date?: string | null;
}

export interface ExpenseReportRow {
    id: string;
    project_id?: string | null;
    category?: string | null;
    description?: string | null;
    outstandingAmount?: number | null;
    supplier_name?: string | null;
    supplier_bill_number?: string | null;
    bill_date?: string | null;
    due_date?: string | null;
    bill_amount?: number | null;
    status?: string | null;
    created_at?: string | null;
}

export interface CollectionReportRow {
    id: string;
    project_id?: string | null;
    receipt_number?: string | null;
    amount?: number | null;
    received_date?: string | null;
    created_at?: string | null;
    voided_at?: string | null;
}

export interface DashboardBookingReceipt {
    id: string;
    projectId: string | null;
    projectName: string | null;
    receiptNumber: string;
    buyerName: string;
    bookingStatus: string;
    occurredOn: string | null;
    agreementValue: number;
    paidAmount: number;
    outstandingAmount: number;
}

export type UpcomingKind = 'customer_invoice' | 'supplier_bill' | 'stage_end' | 'po_delivery' | 'flat_instalment';

export interface DashboardUpcomingItem {
    kind: UpcomingKind;
    /** Calendar day, YYYY-MM-DD. */
    date: string;
    title: string;
    subtitle: string | null;
    /** Money still to be received or paid; null when the item is not an amount. */
    amount: number | null;
    percent: number | null;
    projectId: string | null;
}

export interface DashboardRecentInvoice {
    id: string;
    number: string | null;
    date: string | null;
    amount: number;
    customerName: string | null;
    projectId: string | null;
}

/** Flat sales (property development only). Kept apart from invoices and receipts. */
export interface DashboardFlatSales {
    bookings: number;
    agreementValue: number;
    paid: number;
    balanceDue: number;
    /** Unpaid instalments past their due date on confirmed or completed bookings. Absent on older servers. */
    overdue?: { amount: number; count: number };
}

export interface DashboardFullResponse {
    dashboard: DashboardReport;
    /** The next 14 days. Absent on older servers. */
    upcoming?: DashboardUpcomingItem[];
    recentInvoices?: DashboardRecentInvoice[];
    /** null (or absent) unless the scope contains a property-development project. */
    flatSales?: DashboardFlatSales | null;
    /** The calendar day the server used for "overdue" and "coming up", in India time. */
    asOf?: string;
    projectProgress: ProjectProgressSummary[];
    projectStages?: DashboardStage[];
    pendingSupplierPayments: PendingSupplierPayment[];
    bookingReceipts: DashboardBookingReceipt[];
    monthly: MonthlyFinancialEntry[];
    monthlySummary: {
        totalBilled: number;
        totalCollected: number;
        totalExpenses: number;
        totalOutstanding: number;
        netCashFlow: number;
    };
    projects: Array<{
        id: string;
        name: string;
        status: string;
        projectNumber: string | null;
        businessModel: string | null;
        contractAmount: number;
        projectedSalesValue: number;
        landCost: number;
        budgetAmount: number | null;
        startDate: string | null;
        expectedEndDate: string | null;
        developmentArrangement: string | null;
        projectTypeSnapshot: string | null;
    }>;
}

export interface InvestorContributionRow {
    id: string;
    investorId: string;
    projectId: string | null;
    projectName: string | null;
    investorName: string;
    amount: number;
    contributionDate: string | null;
    referenceNumber: string | null;
    notes: string | null;
    createdAt: string | null;
}

export async function getDashboardFull(projectId?: string): Promise<DashboardFullResponse | null> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    const full = await apiGet<DashboardFullResponse>(`/api/reports/dashboard-full${query}`);
    if (!full.error && full.data?.dashboard) {
        return full.data;
    }

    // Fall back for deployments that still serve the existing dashboard/v2 routes.
    // This keeps the dashboard functional while the merged endpoint is unavailable
    // or while frontend and backend versions are temporarily out of sync.
    const v2 = await apiGet<DashboardV2Response>(`/api/reports/dashboard-v2${query}`);
    if (!v2.error && v2.data?.dashboard) {
        const dashboard = v2.data.dashboard;
        const progressById = new Map((v2.data.projectProgress ?? []).map((row) => [row.projectId, row]));
        return {
            dashboard,
            projectProgress: v2.data.projectProgress ?? [],
            pendingSupplierPayments: v2.data.pendingSupplierPayments ?? [],
            bookingReceipts: [],
            monthly: [],
            monthlySummary: {
                totalBilled: dashboard.totalBilled,
                totalCollected: dashboard.totalCollected,
                totalExpenses: dashboard.totalExpenses,
                totalOutstanding: dashboard.totalOutstanding,
                netCashFlow: dashboard.netCashFlow,
            },
            projects: (dashboard.projectSummaries ?? []).map((summary) => {
                const progress = progressById.get(summary.projectId);
                return {
                    id: summary.projectId,
                    name: summary.projectName,
                    status: summary.status,
                    projectNumber: null,
                    businessModel: summary.businessModel,
                    contractAmount: summary.contractValue,
                    projectedSalesValue: summary.projectedSalesValue,
                    landCost: 0,
                    budgetAmount: summary.projectBudget,
                    startDate: null,
                    expectedEndDate: progress?.expectedEndDate ?? summary.expectedEndDate,
                    developmentArrangement: null,
                    projectTypeSnapshot: null,
                };
            }),
        };
    }

    const basic = await apiGet<{ dashboard: DashboardReport }>(`/api/reports/dashboard${query}`);
    if (!basic.error && basic.data?.dashboard) {
        const dashboard = basic.data.dashboard;
        return {
            dashboard,
            projectProgress: [],
            pendingSupplierPayments: [],
            bookingReceipts: [],
            monthly: [],
            monthlySummary: {
                totalBilled: dashboard.totalBilled,
                totalCollected: dashboard.totalCollected,
                totalExpenses: dashboard.totalExpenses,
                totalOutstanding: dashboard.totalOutstanding,
                netCashFlow: dashboard.netCashFlow,
            },
            projects: (dashboard.projectSummaries ?? []).map((summary) => ({
                id: summary.projectId,
                name: summary.projectName,
                status: summary.status,
                projectNumber: null,
                businessModel: summary.businessModel,
                contractAmount: summary.contractValue,
                projectedSalesValue: summary.projectedSalesValue,
                landCost: 0,
                budgetAmount: summary.projectBudget,
                startDate: null,
                expectedEndDate: summary.expectedEndDate,
                developmentArrangement: null,
                projectTypeSnapshot: null,
            })),
        };
    }

    console.warn('Failed to load full, v2, or basic dashboard report', full.error, v2.error, basic.error);
    return null;
}

export async function getAllInvestorContributions(): Promise<InvestorContributionRow[]> {
    const { data, error } = await apiGet<{ contributions?: InvestorContributionRow[] }>('/api/investor-contributions/all');
    if (error || !Array.isArray(data?.contributions)) {
        console.warn('Failed to load investor contributions', error);
        return [];
    }
    return data.contributions;
}

function buildQuery(filters?: ReportFilters): string {
    if (!filters) return '';
    const params = new URLSearchParams();
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    if (filters.projectId) params.set('projectId', filters.projectId);
    if (filters.status) params.set('status', filters.status);
    const query = params.toString();
    return query ? `?${query}` : '';
}

export async function getReportSummary(): Promise<ReportSummary | null> {
    const { data, error } = await apiGet<{ summary: ReportSummary }>('/api/reports/summary');
    if (error || !data?.summary) {
        console.warn('Failed to load report summary', error);
        return null;
    }

    return data.summary;
}

export async function getDashboardReport(projectId?: string): Promise<DashboardReport | null> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    const { data, error } = await apiGet<{ dashboard: DashboardReport }>(`/api/reports/dashboard${query}`);
    if (error || !data?.dashboard) {
        console.warn('Failed to load dashboard report', error);
        return null;
    }
    return data.dashboard;
}

export async function getDashboardV2(): Promise<DashboardV2Response | null> {
    const { data, error } = await apiGet<DashboardV2Response>('/api/reports/dashboard-v2');
    if (error || !data?.dashboard) {
        console.warn('Failed to load dashboard v2 report', error);
        return null;
    }
    return data;
}

export async function getMonthlyFinancialReport(projectId?: string): Promise<MonthlyFinancialReport | null> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    const { data, error } = await apiGet<MonthlyFinancialReport>(`/api/reports/monthly${query}`);
    if (error || !data || !Array.isArray(data.monthly)) {
        console.warn('Failed to load monthly financial report', error);
        return null;
    }
    return data;
}

export async function getDefaultersReport(): Promise<DefaulterReportRow[]> {
    const { data, error } = await apiGet<{ defaulters?: DefaulterReportRow[] }>('/api/reports/defaulters');
    if (error || !Array.isArray(data?.defaulters)) {
        console.warn('Failed to load defaulter report', error);
        return [];
    }
    return data.defaulters;
}

export async function getProjectsReport(filters?: ReportFilters): Promise<ProjectReportRow[]> {
    const { data, error } = await apiGet<{ projects?: ProjectReportRow[] }>(`/api/reports/projects${buildQuery(filters)}`);
    if (error || !Array.isArray(data?.projects)) {
        console.warn('Failed to load projects report', error);
        return [];
    }
    return data.projects;
}

export async function getExpensesReport(filters?: ReportFilters): Promise<{ expenses: any[]; total: number }> {
    const { data, error } = await apiGet<{ expenses?: ExpenseReportRow[]; total?: number }>(`/api/reports/expenses${buildQuery(filters)}`);
    if (error || !data) {
        console.warn('Failed to load expenses report', error);
        return { expenses: [], total: 0 };
    }
    return { expenses: data.expenses ?? [], total: Number(data.total ?? 0) };
}

export async function getCollectionsReport(filters?: ReportFilters): Promise<{ receipts: any[]; total: number }> {
    const { data, error } = await apiGet<{ receipts?: CollectionReportRow[]; total?: number }>(`/api/reports/collections${buildQuery(filters)}`);
    if (error || !data) {
        console.warn('Failed to load collections report', error);
        return { receipts: [], total: 0 };
    }
    return { receipts: data.receipts ?? [], total: Number(data.total ?? 0) };
}

export async function getSupplierOutstandingReport(projectId?: string): Promise<{ outstanding: any[]; totalOutstanding: number }> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    const { data, error } = await apiGet<{ outstanding?: any[]; totalOutstanding?: number }>(`/api/reports/supplier-outstanding${query}`);
    if (error || !data) {
        console.warn('Failed to load supplier outstanding report', error);
        return { outstanding: [], totalOutstanding: 0 };
    }
    return { outstanding: data.outstanding ?? [], totalOutstanding: Number(data.totalOutstanding ?? 0) };
}

export async function getProjectFinancials(projectId: string): Promise<{ contractValue: number; projectBudget: number; actualCost: number; customerCollections: number; projectReceiptCollections: number; bookingReceiptCollections: number; bookingReceiptOutstanding: number; billed: number; appliedPayments: number; invoiceOutstanding: number; unappliedAdvances: number; netOutstanding: number; supplierPayments: number; supplierOutstanding: number; investorContributions: number; expectedProjectMargin: number | null; cashBasedProfitLoss: number; budgetRemaining: number; budgetUtilization: number; netCashFlow: number; directExpensesPaid?: number; projectCashOut?: number; projectNetCashFlow?: number; unpaidDirectExpenses?: number; totalProjectExpenseOutstanding?: number } | null> {
    const { data, error } = await apiGet<{ summary?: any }>(`/api/reports/project-financials?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.summary) {
        console.warn('Failed to load project financial report', error);
        return null;
    }
    return {
        contractValue: Number(data.summary.contractValue ?? 0),
        projectBudget: Number(data.summary.projectBudget ?? 0),
        actualCost: Number(data.summary.actualCost ?? 0),
        customerCollections: Number(data.summary.customerCollections ?? 0),
        projectReceiptCollections: Number(data.summary.projectReceiptCollections ?? 0),
        bookingReceiptCollections: Number(data.summary.bookingReceiptCollections ?? 0),
        bookingReceiptOutstanding: Number(data.summary.bookingReceiptOutstanding ?? 0),
        billed: Number(data.summary.billed ?? 0),
        appliedPayments: Number(data.summary.appliedPayments ?? 0),
        invoiceOutstanding: Number(data.summary.invoiceOutstanding ?? 0),
        unappliedAdvances: Number(data.summary.unappliedAdvances ?? 0),
        netOutstanding: Number(data.summary.netOutstanding ?? data.summary.invoiceOutstanding ?? 0),
        supplierPayments: Number(data.summary.supplierPayments ?? 0),
        supplierOutstanding: Number(data.summary.supplierOutstanding ?? 0),
        investorContributions: Number(data.summary.investorContributions ?? 0),
        expectedProjectMargin: data.summary.expectedProjectMargin == null ? null : Number(data.summary.expectedProjectMargin),
        cashBasedProfitLoss: Number(data.summary.cashBasedProfitLoss ?? 0),
        budgetRemaining: Number(data.summary.budgetRemaining ?? 0),
        budgetUtilization: Number(data.summary.budgetUtilization ?? 0),
        netCashFlow: Number(data.summary.netCashFlow ?? 0),
        directExpensesPaid: Number(data.summary.directExpensesPaid ?? 0),
        projectCashOut: Number(data.summary.projectCashOut ?? 0),
        projectNetCashFlow: Number(data.summary.projectNetCashFlow ?? data.summary.netCashFlow ?? 0),
        unpaidDirectExpenses: Number(data.summary.unpaidDirectExpenses ?? 0),
        totalProjectExpenseOutstanding: Number(data.summary.totalProjectExpenseOutstanding ?? 0),
    };
}

export interface CompanySummary extends CompanyResultFigures {
    projectsTracked: number;
    quotationRevenue: number;
    expenseTotal: number;
    profitEstimate: number;
}

export async function getCompanySummary(filters?: ReportFilters): Promise<CompanySummary | null> {
    const { data, error } = await apiGet<{ summary?: any }>(`/api/reports/company-summary${buildQuery(filters)}`);
    if (error || !data?.summary) {
        console.warn('Failed to load company summary report', error);
        return null;
    }
    return {
        ...data.summary,
        projectsTracked: Number(data.summary.projectsTracked ?? 0),
        quotationRevenue: Number(data.summary.quotationRevenue ?? 0),
        expenseTotal: Number(data.summary.expenseTotal ?? 0),
        profitEstimate: Number(data.summary.profitEstimate ?? 0),
    };
}

export interface CompanyExpensesReport {
    expenses: CompanyExpenseRecord[];
    summary: CompanyExpenseSummary;
    byCategory: Array<{ category: string; amount: number }>;
}

/** Company overhead report (owner/admin only). null when it could not be loaded. */
export async function getCompanyExpensesReport(filters?: { from?: string; to?: string }): Promise<CompanyExpensesReport | null> {
    const { data, error } = await apiGet<{ expenses?: any[]; summary?: CompanyExpenseSummary; byCategory?: CompanyExpensesReport['byCategory'] }>(`/api/reports/company-expenses${buildQuery({ from: filters?.from, to: filters?.to })}`);
    if (error || !data?.expenses || !data.summary) {
        console.warn('Failed to load company expenses report', error);
        return null;
    }
    return { expenses: data.expenses.map(mapCompanyExpenseRow), summary: data.summary, byCategory: data.byCategory ?? [] };
}

export async function getCompanyReceipts(filters?: { projectId?: string | null; customerId?: string | null }): Promise<CompanyReceiptRow[]> {
    const params = new URLSearchParams();
    if (filters?.projectId !== undefined) params.set('projectId', filters.projectId === null ? 'null' : filters.projectId);
    if (filters?.customerId !== undefined) params.set('customerId', filters.customerId === null ? 'null' : filters.customerId);
    const query = params.toString();

    const { data, error } = await apiGet<{ receipts?: CompanyReceiptRow[] }>(`/api/receipts${query ? `?${query}` : ''}`);
    if (error || !Array.isArray(data?.receipts)) {
        console.warn('Failed to load company receipts', error);
        return [];
    }

    return data.receipts;
}
