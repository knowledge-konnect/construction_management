import CompanyResultPanel from '@/components/CompanyResultPanel';
import { InlineLoader } from '@/components/loading/Loaders';
import DataTable, { CellStack, type Column } from '@/components/ui/DataTable';
import { AppButton, EmptyState, PageHeader, PremiumCard, SkeletonRow, StatCardButton, StatusPill } from '@/components/ui/DesignSystem';
import { BUSINESS_MODEL_FORM_CONFIG } from '@/lib/businessModels';
import { formatDate, formatINR, formatTime } from '@/lib/utils';
import {
    getAllInvestorContributions,
    getCollectionsReport,
    getCompanyReceipts,
    getDashboardFull,
    getExpensesReport,
    type CollectionReportRow,
    type CompanyReceiptRow,
    type DashboardBookingReceipt,
    type DashboardProjectSummary,
    type DashboardReport,
    type DashboardStage,
    type ExpenseReportRow,
    type InvestorContributionRow,
    type MonthlyFinancialEntry,
    type PendingSupplierPayment,
    type ProjectProgressSummary
} from '@/services/report.service';
import {
    Activity,
    AlertTriangle,
    ArrowDownLeft,
    ArrowUpRight,
    BarChart3,
    Building2,
    CalendarClock,
    ChevronRight,
    FileText,
    FolderKanban,
    HardHat,
    IndianRupee,
    Plus,
    ReceiptText,
    RefreshCcw,
    TrendingDown,
    TrendingUp,
    Wallet,
    WalletCards
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

const formatStatus = (status: string) => {
    const label = status.replace(/_/g, ' ');
    return label.charAt(0).toUpperCase() + label.slice(1);
};

/** Short Indian-style amounts for tight spaces (₹48.2L, ₹1.2Cr). Full values stay in tooltips. */
const formatCompactINR = (value: number | null | undefined) => {
    if (value === null || value === undefined || !Number.isFinite(value)) return 'N/A';
    const abs = Math.abs(value);
    const sign = value < 0 ? '-' : '';
    const trim = (n: number) => String(Number(n.toFixed(2)));
    if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)}Cr`;
    if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)}L`;
    return formatINR(value);
};

const kpiIcons: Record<string, ReactNode> = {
    'Active Projects': <FolderKanban className="h-5 w-5 text-[var(--primary)]" />,
    'Project Status': <Activity className="h-5 w-5 text-[var(--primary)]" />,
    'Contract Value': <FileText className="h-5 w-5 text-[var(--primary)]" />,
    'Total Project Value': <IndianRupee className="h-5 w-5 text-[var(--primary)]" />,
    'Total Invoiced': <IndianRupee className="h-5 w-5 text-[var(--primary)]" />,
    'Amount Collected': <Wallet className="h-5 w-5 text-[var(--primary)]" />,
    'Amount Due': <CalendarClock className="h-5 w-5 text-[var(--primary)]" />,
    'Total Expenses': <WalletCards className="h-5 w-5 text-[var(--primary)]" />,
    'Project Spend': <WalletCards className="h-5 w-5 text-[var(--primary)]" />,
    'Net Cash Flow': <BarChart3 className="h-5 w-5 text-[var(--primary)]" />,
};

const kpiIconTones: Record<string, string> = {
    'Active Projects': 'bg-[var(--primary-soft)] text-[var(--primary)]',
    'Project Status': 'bg-[var(--primary-soft)] text-[var(--primary)]',
    'Contract Value': 'bg-[var(--primary-soft)] text-[var(--primary)]',
    'Total Invoiced': 'bg-[color-mix(in_oklab,var(--chart-1)_16%,white)] text-[var(--primary)]',
    'Amount Collected': 'bg-[color-mix(in_oklab,var(--success)_14%,white)] text-[var(--success-fg)]',
    'Amount Due': 'bg-[color-mix(in_oklab,var(--warning)_16%,white)] text-[var(--warning-fg)]',
    'Total Expenses': 'bg-[color-mix(in_oklab,var(--danger)_15%,white)] text-[var(--danger-fg)]',
    'Project Spend': 'bg-[color-mix(in_oklab,var(--danger)_15%,white)] text-[var(--danger-fg)]',
    'Net Cash Flow': 'bg-[color-mix(in_oklab,var(--primary)_12%,white)] text-[var(--primary)]',
};

/* Colours the big number inside a KPI card (the value <p> is the one the card already sizes). */
const kpiValueTones = {
    success: '[&>div>div:nth-child(2)>p]:text-[var(--success-fg)]',
    danger: '[&>div>div:nth-child(2)>p]:text-[var(--danger-fg)]',
    warning: '[&>div>div:nth-child(2)>p]:text-[var(--warning-fg)]',
} as const;

type KpiCard = {
    label: string;
    value: string | null;
    /** Full-precision amount shown on hover when `value` is compact. */
    exact?: string;
    sub: string;
    tooltip: string;
    valueTone?: keyof typeof kpiValueTones;
};

type DashboardTransaction = {
    id: string;
    kind: 'collection' | 'expense' | 'investment';
    amount: number;
    occurredOn: string | null;
    reference: string;
    statusLabel: string;
    statusTone: 'neutral' | 'info' | 'warning' | 'success';
    projectId: string | null;
    projectName: string;
    counterparty: string;
    isCompanyLevel: boolean;
};

type ProjectDashboardFilter = 'all' | 'active' | 'planned' | 'completed';

function dateValue(value?: string | null): number {
    if (!value) return 0;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
}

function inDateWindow(value: string | null | undefined, from?: string, to?: string): boolean {
    if (!from && !to) return true;
    if (!value) return false;
    const time = dateValue(value);
    if (!time) return false;
    if (from) {
        const fromTime = dateValue(from);
        if (fromTime && time < fromTime) return false;
    }
    if (to) {
        const toDate = new Date(to);
        if (!Number.isNaN(toDate.getTime())) {
            toDate.setHours(23, 59, 59, 999);
            if (time > toDate.getTime()) return false;
        }
    }
    return true;
}

export default function DashboardPage() {
    const navigate = useNavigate();
    const [dashboard, setDashboard] = useState<DashboardReport | null>(null);
    const [projectProgress, setProjectProgress] = useState<ProjectProgressSummary[]>([]);
    const [projectStages, setProjectStages] = useState<DashboardStage[]>([]);
    const [pendingSupplierPayments, setPendingSupplierPayments] = useState<PendingSupplierPayment[]>([]);
    const [bookingReceipts, setBookingReceipts] = useState<DashboardBookingReceipt[]>([]);
    // projects list is now derived from the merged dashboard-full response
    const [projects, setProjects] = useState<Array<{
        id: string; name: string; status: string; projectNumber: string | null;
        businessModel: string | null; contractAmount: number; projectedSalesValue: number;
        budgetAmount: number | null; startDate: string | null; expectedEndDate: string | null;
        developmentArrangement: string | null; projectTypeSnapshot: string | null;
        landCost: number;
    }>>([]);
    const [monthlySeries, setMonthlySeries] = useState<MonthlyFinancialEntry[]>([]);
    const [loadingDashboard, setLoadingDashboard] = useState(true);
    const [loadingTransactions, setLoadingTransactions] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [transactionError, setTransactionError] = useState<string | null>(null);
    const [syncedAt, setSyncedAt] = useState<string | null>(null);
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [appliedFrom, setAppliedFrom] = useState('');
    const [appliedTo, setAppliedTo] = useState('');
    const [expenseRows, setExpenseRows] = useState<ExpenseReportRow[]>([]);
    const [collectionRows, setCollectionRows] = useState<CollectionReportRow[]>([]);
    const [companyOnlyReceipts, setCompanyOnlyReceipts] = useState<CompanyReceiptRow[]>([]);
    const [investorContributionRows, setInvestorContributionRows] = useState<InvestorContributionRow[]>([]);
    const [projectFilter, setProjectFilter] = useState<ProjectDashboardFilter>('all');

    // Global project selector for filtering KPIs and financial sections
    const [selectedProjectId, setSelectedProjectId] = useState<string | 'all'>('all');

    const projectById = useMemo(
        () => new Map(projects.map((project) => [project.id, project])),
        [projects],
    );

    const formatCurrencyValue = (value: number | null | undefined) => {
        if (value === null || value === undefined || Number.isNaN(value)) return 'N/A';
        if (!Number.isFinite(value)) return 'N/A';
        return formatINR(value);
    };

    const getProjectValueMeta = (project: { businessModel?: string | null; contractAmount?: number; projectedSalesValue?: number } | DashboardProjectSummary) => {
        const isProjectRecord = 'contractAmount' in project && !('contractValue' in project);
        if (isProjectRecord) {
            const rec = project as { businessModel?: string | null; contractAmount?: number; projectedSalesValue?: number };
            const modelConfig = BUSINESS_MODEL_FORM_CONFIG[(rec.businessModel ?? 'contract_construction') as keyof typeof BUSINESS_MODEL_FORM_CONFIG] ?? BUSINESS_MODEL_FORM_CONFIG['contract_construction'];
            const contractValue = Number(rec.contractAmount ?? 0);
            const projectedSales = Number(rec.projectedSalesValue ?? 0);
            const valueForDisplay = rec.businessModel === 'property_development' && projectedSales > 0 && contractValue === 0
                ? projectedSales
                : contractValue;
            return { label: rec.businessModel ? modelConfig.contractValueLabel : 'Project value', value: valueForDisplay };
        }
        const sum = project as DashboardProjectSummary;
        const modelKey = (sum.businessModel ?? 'contract_construction') as keyof typeof BUSINESS_MODEL_FORM_CONFIG;
        const modelConfig = BUSINESS_MODEL_FORM_CONFIG[modelKey in BUSINESS_MODEL_FORM_CONFIG ? modelKey : 'contract_construction'];
        const contractValue = Number(sum.contractValue ?? 0);
        const projectedSales = Number(sum.projectedSalesValue ?? 0);
        const valueForDisplay = sum.businessModel === 'property_development' && projectedSales > 0 && contractValue === 0
            ? projectedSales
            : contractValue;
        return { label: sum.businessModel ? modelConfig.contractValueLabel : 'Project value', value: valueForDisplay };
    };

    // Single merged fetch — replaces the previous 4-call + 3-call waterfall.
    // The dashboard-full endpoint returns financial report, project progress,
    // pending supplier payments, monthly series, and project list all at once.
    const loadDashboard = async (projectId: string | 'all' = selectedProjectId) => {
        setLoadingDashboard(true);
        setError(null);
        const scopedProjectId = projectId === 'all' ? undefined : projectId;
        try {
            const result = await getDashboardFull(scopedProjectId);

            if (!result) {
                setError('Unable to load dashboard totals right now.');
                setDashboard(null);
                setProjectProgress([]);
                setPendingSupplierPayments([]);
                setBookingReceipts([]);
                setProjects([]);
                setMonthlySeries([]);
                return;
            }

            setDashboard(result.dashboard);
            setProjectProgress(result.projectProgress ?? []);
            setProjectStages(result.projectStages ?? []);
            setPendingSupplierPayments(result.pendingSupplierPayments ?? []);
            setBookingReceipts(result.bookingReceipts ?? []);
            setMonthlySeries(result.monthly ?? []);
            setProjects(result.projects ?? []);
            setSyncedAt(new Date().toISOString());
        } catch (err) {
            console.error(err);
            setError('Unable to load dashboard totals right now.');
            setDashboard(null);
            setProjectProgress([]);
            setPendingSupplierPayments([]);
            setBookingReceipts([]);
            setProjects([]);
            setMonthlySeries([]);
        } finally {
            setLoadingDashboard(false);
        }
    };

    const loadTransactions = async (filters?: { from?: string; to?: string }) => {
        setLoadingTransactions(true);
        setTransactionError(null);

        const fromValue = filters?.from ?? from;
        const toValue = filters?.to ?? to;

        if (fromValue && toValue && dateValue(fromValue) > dateValue(toValue)) {
            setTransactionError('Start date cannot be later than end date.');
            setLoadingTransactions(false);
            return;
        }

        const projectIdFilter = selectedProjectId === 'all' ? undefined : selectedProjectId;

        try {
            const [expenseReport, collectionReport, companyReceipts] = await Promise.all([
                getExpensesReport({ from: fromValue || undefined, to: toValue || undefined, projectId: projectIdFilter }),
                getCollectionsReport({ from: fromValue || undefined, to: toValue || undefined, projectId: projectIdFilter }),
                getCompanyReceipts({ projectId: null }),
            ]);

            setExpenseRows(expenseReport.expenses);
            setCollectionRows(collectionReport.receipts);
            setCompanyOnlyReceipts(
                companyReceipts.filter(
                    (row) => row.projectId == null && inDateWindow(row.receivedDate ?? row.createdAt, fromValue, toValue),
                ),
            );
        } catch (err) {
            console.error(err);
            setTransactionError('Unable to load recent transactions right now.');
            setExpenseRows([]);
            setCollectionRows([]);
            setCompanyOnlyReceipts([]);
        } finally {
            setLoadingTransactions(false);
        }
    };

    // Fire both the merged dashboard fetch and the transaction fetch in parallel on mount
    // and whenever selectedProjectId changes.
    useEffect(() => {
        void Promise.all([loadDashboard(selectedProjectId), loadTransactions({ from, to })]);
    }, [selectedProjectId]);

    const projectSummaryMap = useMemo(() => {
        const map = new Map<string, DashboardProjectSummary>();
        for (const row of dashboard?.projectSummaries ?? []) {
            map.set(row.projectId, row);
        }
        return map;
    }, [dashboard]);

    const monthlyChartData = useMemo(() => {
        const monthKeys = Array.from({ length: 6 }, (_, index) => {
            const date = new Date();
            date.setHours(0, 0, 0, 0);
            date.setDate(1);
            date.setMonth(date.getMonth() - (5 - index));
            return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        });

        const lookup = new Map((monthlySeries ?? []).map((entry) => [entry.month, entry]));
        return monthKeys.map((month) => {
            const entry: MonthlyFinancialEntry = lookup.get(month) ?? { month, billed: 0, collected: 0, expenses: 0, netCashFlow: 0 };
            return {
                month,
                billed: Number(entry.billed ?? 0),
                collected: Number(entry.collected ?? 0),
                expenses: Number(entry.expenses ?? 0),
                // Project net cash flow: also deducts paid direct expenses.
                netCashFlow: Number(entry.projectNetCashFlow ?? entry.netCashFlow ?? 0),
            };
        });
    }, [monthlySeries]);

    const recentTransactions = useMemo<DashboardTransaction[]>(() => {
        const collectionTransactions = collectionRows.map((row) => {
            const project = row.project_id ? projectById.get(row.project_id) : null;
            return {
                id: `collection-${row.id}`,
                kind: 'collection' as const,
                amount: Number(row.amount ?? 0),
                occurredOn: row.received_date ?? row.created_at ?? null,
                reference: row.receipt_number ?? 'Client receipt',
                statusLabel: row.voided_at ? 'Voided' : 'Received',
                statusTone: row.voided_at ? 'warning' as const : 'success' as const,
                projectId: row.project_id ?? null,
                projectName: project?.name ?? 'Project receipt',
                counterparty: 'Client collection',
                isCompanyLevel: false,
            };
        });

        const companyCollectionTransactions = selectedProjectId === 'all' ? companyOnlyReceipts.map((row) => ({
            id: `company-collection-${row.id}`,
            kind: 'collection' as const,
            amount: Number(row.amount ?? 0),
            occurredOn: row.receivedDate ?? row.createdAt ?? null,
            reference: row.receiptNumber || 'Company receipt',
            statusLabel: row.voidedAt ? 'Voided' : 'Received',
            statusTone: row.voidedAt ? 'warning' as const : 'success' as const,
            projectId: null,
            projectName: 'Company-level',
            counterparty: row.customer?.name || 'Client collection',
            isCompanyLevel: true,
        })) : [];

        const expenseTransactions = expenseRows.map((row) => {
            const project = row.project_id ? projectById.get(row.project_id) : null;
            const label = String(row.status ?? 'unpaid');
            return {
                id: `expense-${row.id}`,
                kind: 'expense' as const,
                amount: Number(row.bill_amount ?? 0),
                occurredOn: row.bill_date ?? row.created_at ?? null,
                reference: row.supplier_bill_number ?? row.description ?? 'Supplier expense',
                statusLabel: formatStatus(label),
                statusTone: label === 'paid' ? 'success' as const : label === 'void' ? 'warning' as const : 'info' as const,
                projectId: row.project_id ?? null,
                projectName: project?.name ?? 'Project expense',
                counterparty: row.supplier_name || 'Supplier payment',
                isCompanyLevel: false,
            };
        });

        const investmentTransactions = investorContributionRows
            .filter((row) => (selectedProjectId === 'all' || row.projectId === selectedProjectId) && inDateWindow(row.contributionDate, from, to))
            .map((row) => ({
                id: `investment-${row.id}`,
                kind: 'investment' as const,
                amount: Number(row.amount ?? 0),
                occurredOn: row.contributionDate ?? null,
                reference: row.referenceNumber ?? 'Investor contribution',
                statusLabel: 'Received',
                statusTone: 'success' as const,
                projectId: row.projectId ?? null,
                projectName: row.projectName ?? 'Investor funding',
                counterparty: row.investorName || 'Investor',
                isCompanyLevel: false,
            }));

        const bookingCollectionTransactions = bookingReceipts
            .filter((row) => row.paidAmount > 0 && (selectedProjectId === 'all' || row.projectId === selectedProjectId))
            .map((row) => ({
                id: `booking-${row.id}`,
                kind: 'collection' as const,
                amount: row.paidAmount,
                occurredOn: row.occurredOn,
                reference: row.receiptNumber || 'Booking receipt',
                statusLabel: row.bookingStatus,
                statusTone: 'success' as const,
                projectId: row.projectId,
                projectName: row.projectName ?? 'Property development',
                counterparty: row.buyerName || 'Buyer collection',
                isCompanyLevel: false,
            }));

        return [...collectionTransactions, ...companyCollectionTransactions, ...expenseTransactions, ...investmentTransactions, ...bookingCollectionTransactions]
            .sort((a, b) => dateValue(b.occurredOn) - dateValue(a.occurredOn))
            .slice(0, 10);
    }, [collectionRows, companyOnlyReceipts, expenseRows, investorContributionRows, bookingReceipts, projectById, selectedProjectId, from, to]);

    const isDateRangeValid = !from || !to || dateValue(from) <= dateValue(to);
    const hasDateRangeChanged = from !== appliedFrom || to !== appliedTo;

    const handleApplyFilters = () => {
        if (!isDateRangeValid || !hasDateRangeChanged) return;
        setAppliedFrom(from);
        setAppliedTo(to);
        void loadTransactions({ from, to });
    };

    const handleResetFilters = () => {
        setFrom('');
        setTo('');
        setAppliedFrom('');
        setAppliedTo('');
        void loadTransactions({ from: '', to: '' });
    };

    const openCreateProject = () => navigate('/projects', { state: { openCreate: true } });

    // Single batch fetch for all investor contributions — replaces the previous
    // per-project, per-investor nested loop (N×M API calls → 1 call).
    useEffect(() => {
        let cancelled = false;
        const loadInvestorContributions = async () => {
            try {
                const rows = await getAllInvestorContributions();
                if (!cancelled) setInvestorContributionRows(rows);
            } catch (err) {
                console.error(err);
                if (!cancelled) setInvestorContributionRows([]);
            }
        };
        void loadInvestorContributions();
        return () => { cancelled = true; };
    }, []); // runs once on mount — contributions don't change with project filter

    // Filtered project summaries based on global project selector
    const filteredSummaries = useMemo(() => {
        if (selectedProjectId === 'all') return dashboard?.projectSummaries ?? [];
        return (dashboard?.projectSummaries ?? []).filter((s) => s.projectId === selectedProjectId);
    }, [dashboard, selectedProjectId]);

    const isAllProjectsView = selectedProjectId === 'all';
    const selectedProjectSummary = isAllProjectsView ? null : (filteredSummaries[0] ?? null);

    // Aggregated KPI values based on filtered summaries (or global dashboard totals for "all")
    const kpiValues = useMemo(() => {
        if (!dashboard) return null;
        if (selectedProjectId === 'all') {
            return {
                activeProjects: (dashboard.projectSummaries ?? []).filter((s) => s.status === 'in_progress').length,
                totalBilled: dashboard.totalBilled,
                totalCollected: dashboard.totalCollected,
                totalOutstanding: dashboard.netOutstanding ?? dashboard.totalOutstanding,
                grossOutstanding: dashboard.totalOutstanding,
                unappliedAdvances: dashboard.totalUnappliedAdvances ?? 0,
                totalExpenses: dashboard.totalExpenses,
                netCashFlow: dashboard.projectNetCashFlow ?? dashboard.netCashFlow,
            };
        }
        const s = filteredSummaries[0];
        if (!s) return { activeProjects: 0, totalBilled: 0, totalCollected: 0, totalOutstanding: 0, grossOutstanding: 0, unappliedAdvances: 0, totalExpenses: 0, netCashFlow: 0 };
        return {
            activeProjects: s.status === 'in_progress' ? 1 : 0,
            totalBilled: s.billed,
            totalCollected: s.collected,
            totalOutstanding: s.netOutstanding ?? s.outstanding,
            grossOutstanding: s.outstanding,
            unappliedAdvances: s.unappliedAdvances ?? 0,
            totalExpenses: s.expenses,
            netCashFlow: s.projectNetCashFlow ?? s.netCashFlow,
        };
    }, [dashboard, selectedProjectId, filteredSummaries]);

    const kpiCards = useMemo<KpiCard[]>(() => {
        const kv = kpiValues;
        // Compact text for the card, exact text for the hover tooltip.
        const compact = (n: number | undefined) => (loadingDashboard ? null : kv ? formatCompactINR(n) : 'N/A');
        const exact = (n: number | undefined) => (loadingDashboard || !kv ? undefined : formatCurrencyValue(n));
        const dueSub = (fallback: string) => (kv && kv.unappliedAdvances > 0
            ? `After ${formatCompactINR(kv.unappliedAdvances)} unapplied advances (gross ${formatCompactINR(kv.grossOutstanding)})`
            : fallback);
        const dueTooltip = 'Issued invoice amount minus applied receipts, less each customer\'s unapplied advances. Voided receipts are excluded.';

        if (selectedProjectId !== 'all') {
            const contractValue = selectedProjectSummary?.contractValue ?? 0;
            return [
                { label: 'Project Status', value: loadingDashboard ? null : (selectedProjectSummary ? formatStatus(selectedProjectSummary.status) : 'Unknown'), sub: 'Overall project status', tooltip: 'Overall project status; construction stages are shown separately.' },
                { label: 'Contract Value', value: loadingDashboard ? null : formatCompactINR(contractValue), exact: loadingDashboard ? undefined : formatCurrencyValue(contractValue), sub: 'Approved contract amount', tooltip: 'Approved or accepted project contract value.' },
                { label: 'Total Invoiced', value: compact(kv?.totalBilled), exact: exact(kv?.totalBilled), sub: 'Issued invoices', tooltip: 'Sum of valid issued invoices, including GST.' },
                { label: 'Amount Collected', value: compact(kv?.totalCollected), exact: exact(kv?.totalCollected), sub: 'Valid customer receipts', tooltip: 'Valid receipts excluding reversed or cancelled receipts.' },
                { label: 'Amount Due', value: compact(kv?.totalOutstanding), exact: exact(kv?.totalOutstanding), valueTone: kv && kv.totalOutstanding > 0 ? 'warning' : undefined, sub: dueSub('Invoice balance outstanding'), tooltip: dueTooltip },
                { label: 'Total Expenses', value: compact(kv?.totalExpenses), exact: exact(kv?.totalExpenses), sub: 'Actual recorded expenses', tooltip: 'Valid project expenses; approved purchase orders are excluded.' },
            ];
        }
        return [
            { label: 'Active Projects', value: loadingDashboard ? null : kv ? String(kv.activeProjects) : 'N/A', sub: 'Projects currently in progress', tooltip: 'Projects with overall status in_progress.' },
            { label: 'Total Invoiced', value: compact(kv?.totalBilled), exact: exact(kv?.totalBilled), sub: 'Issued invoices', tooltip: 'Sum of valid issued invoices, including GST.' },
            { label: 'Amount Collected', value: compact(kv?.totalCollected), exact: exact(kv?.totalCollected), sub: 'Valid customer receipts', tooltip: 'Valid receipts excluding reversed or cancelled receipts.' },
            { label: 'Amount Due', value: compact(kv?.totalOutstanding), exact: exact(kv?.totalOutstanding), valueTone: kv && kv.totalOutstanding > 0 ? 'warning' : undefined, sub: dueSub('Customer balance outstanding'), tooltip: dueTooltip },
            { label: 'Project Spend', value: compact(kv?.totalExpenses), exact: exact(kv?.totalExpenses), sub: 'Actual recorded expenses', tooltip: 'Valid project expenses (bill amounts, excluding voided records). Company overhead is shown separately.' },
            { label: 'Project Net Cash Flow', value: compact(kv?.netCashFlow), exact: exact(kv?.netCashFlow), valueTone: kv ? (kv.netCashFlow >= 0 ? 'success' : 'danger') : undefined, sub: 'Received minus project costs paid', tooltip: 'Valid customer receipts minus supplier payments and paid direct expenses on projects. This is not a bank balance or cash in hand.' },
        ];
    }, [kpiValues, loadingDashboard, selectedProjectId, selectedProjectSummary]);

    // ── Project Financial Summary rows (all projects, using dashboard summaries) ──
    type ProjectFinancialRow = DashboardProjectSummary & { projectValueLabel: string; displayValue: number };
    const projectFinancialRows = useMemo<ProjectFinancialRow[]>(() => {
        return (dashboard?.projectSummaries ?? []).map((summary) => {
            const projectRecord = projectById.get(summary.projectId);
            let displayValue = summary.contractValue;
            let projectValueLabel = 'Project value';
            if (summary.businessModel) {
                const modelKey = summary.businessModel as keyof typeof BUSINESS_MODEL_FORM_CONFIG;
                const modelConfig = BUSINESS_MODEL_FORM_CONFIG[modelKey in BUSINESS_MODEL_FORM_CONFIG ? modelKey : 'contract_construction'];
                projectValueLabel = modelConfig.contractValueLabel ?? 'Project value';
                if (summary.businessModel === 'property_development' && summary.projectedSalesValue > 0 && summary.contractValue === 0) {
                    displayValue = summary.projectedSalesValue;
                }
            } else if (projectRecord) {
                const meta = getProjectValueMeta({
                    businessModel: projectRecord.businessModel,
                    contractAmount: projectRecord.contractAmount,
                    projectedSalesValue: projectRecord.projectedSalesValue,
                });
                displayValue = meta.value;
                projectValueLabel = meta.label;
            }
            return { ...summary, displayValue, projectValueLabel };
        });
    }, [dashboard, projectById]);

    const visibleFinancialRows = useMemo(() => {
        if (selectedProjectId === 'all') return projectFinancialRows;
        return projectFinancialRows.filter((r) => r.projectId === selectedProjectId);
    }, [projectFinancialRows, selectedProjectId]);

    const projectColumns: Column<ProjectFinancialRow>[] = useMemo(() => [
        {
            key: 'project',
            header: 'Project',
            width: 'w-[18%]',
            sortValue: (p) => p.projectName,
            cell: (p) => (
                <CellStack
                    title={<span className="block truncate" title={p.projectName} aria-label={p.projectName}>{p.projectName}</span>}
                    subtitle={p.projectValueLabel}
                />
            ),
        },
        {
            key: 'status',
            header: 'Status',
            width: 'w-[10%]',
            sortValue: (p) => formatStatus(p.status),
            cell: (p) => (
                <StatusPill
                    label={formatStatus(p.status)}
                    tone={p.status === 'completed' ? 'success' : p.status === 'on_hold' || p.status === 'cancelled' ? 'warning' : 'info'}
                />
            ),
        },
        {
            key: 'progress',
            header: 'Progress',
            width: 'w-[14%]',
            sortValue: (p) => {
                const prog = projectProgress.find((r) => r.projectId === p.projectId);
                return typeof prog?.progressPercent === 'number' ? prog.progressPercent : -1;
            },
            cell: (p) => {
                const prog = projectProgress.find((r) => r.projectId === p.projectId);
                if (!prog || typeof prog.progressPercent !== 'number') {
                    return <span className="text-xs text-[var(--text-muted)]">No progress yet</span>;
                }
                const pct = Math.max(0, Math.min(100, prog.progressPercent));
                return (
                    <div className="min-w-[96px]">
                        <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate text-[var(--text-secondary)]" title={prog.currentStageName ?? undefined}>{prog.currentStageName ?? 'Stage not set'}</span>
                            <span className="font-semibold tabular-nums text-[var(--text)]">{pct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${p.projectName} progress`}>
                            <div className={`h-full rounded-full ${pct >= 80 ? 'bg-[var(--success)]' : 'bg-[var(--primary)]'}`} style={{ width: `${pct}%` }} />
                        </div>
                    </div>
                );
            },
        },
        {
            key: 'value',
            header: 'Value',
            align: 'right',
            width: 'w-[11%]',
            sortValue: (p) => p.displayValue,
            cell: (p) => <span className="whitespace-nowrap tabular-nums text-[var(--text)]">{formatCurrencyValue(p.displayValue)}</span>,
        },
        {
            key: 'budget',
            header: 'Budget',
            align: 'right',
            width: 'w-[11%]',
            sortValue: (p) => p.projectBudget,
            cell: (p) => <span className="whitespace-nowrap tabular-nums text-[var(--text)]">{p.projectBudget > 0 ? formatCurrencyValue(p.projectBudget) : <span className="text-[var(--text-muted)]">—</span>}</span>,
        },
        {
            key: 'expenses',
            header: 'Expenses',
            align: 'right',
            width: 'w-[11%]',
            sortValue: (p) => p.expenses,
            cell: (p) => <span className="whitespace-nowrap tabular-nums text-[var(--text)]">{formatCurrencyValue(p.expenses)}</span>,
        },
        {
            key: 'collected',
            header: 'Collected',
            align: 'right',
            width: 'w-[11%]',
            sortValue: (p) => p.collected,
            cell: (p) => <span className="whitespace-nowrap tabular-nums text-[var(--text)]">{formatCurrencyValue(p.collected)}</span>,
        },
        {
            key: 'outstanding',
            header: 'Due',
            align: 'right',
            width: 'w-[11%]',
            sortValue: (p) => p.outstanding,
            cell: (p) => <span className="whitespace-nowrap tabular-nums text-[var(--text)]">{formatCurrencyValue(p.outstanding)}</span>,
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
    ], [projectProgress, formatCurrencyValue]);

    // ── Project Progress Overview ──
    const today = useMemo(() => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        return d;
    }, []);

    const visibleProgress = useMemo(() => {
        const rows = selectedProjectId === 'all'
            ? projectProgress
            : projectProgress.filter((r) => r.projectId === selectedProjectId);
        return rows.filter((r) => r.status !== 'cancelled');
    }, [projectProgress, selectedProjectId]);

    const visiblePendingSupplierPayments = useMemo(() => {
        return selectedProjectId === 'all'
            ? pendingSupplierPayments
            : pendingSupplierPayments.filter((row) => row.projectId === selectedProjectId);
    }, [pendingSupplierPayments, selectedProjectId]);

    // ── Management Attention alerts ──
    const managementAlerts = useMemo(() => {
        if (!dashboard) return [];
        const alerts: Array<{ key: string; icon: ReactNode; label: string; value: string; tone: 'warning' | 'danger' | 'info'; navigate: () => void }> = [];
        const scopedSummaries = selectedProjectId === 'all'
            ? (dashboard?.projectSummaries ?? [])
            : (dashboard?.projectSummaries ?? []).filter((s) => s.projectId === selectedProjectId);
        const scopedProgress = selectedProjectId === 'all'
            ? projectProgress
            : projectProgress.filter((p) => p.projectId === selectedProjectId);
        // 1. Projects exceeding available budget
        const overBudgetProjects = scopedSummaries.filter((s) => s.projectBudget > 0 && s.expenses > s.projectBudget);
        if (overBudgetProjects.length > 0) {
            const label = overBudgetProjects.length === 1
                ? `${overBudgetProjects[0].projectName} has exceeded its budget`
                : `${overBudgetProjects.length} projects have exceeded their budget`;
            alerts.push({
                key: 'over-budget',
                icon: <TrendingUp className="h-4 w-4" />,
                label,
                value: '',
                tone: 'warning',
                navigate: () => overBudgetProjects.length === 1 ? navigate(`/projects/${overBudgetProjects[0].projectId}`) : navigate('/projects'),
            });
        }

        // 2. Projects past expected completion date
        const overdueProjects = scopedSummaries.filter((s) => {
            if (!s.expectedEndDate || s.status === 'completed' || s.status === 'cancelled') return false;
            const end = new Date(s.expectedEndDate);
            return !Number.isNaN(end.getTime()) && end < today;
        });
        if (overdueProjects.length > 0) {
            const label = overdueProjects.length === 1
                ? `${overdueProjects[0].projectName} is past expected completion date`
                : `${overdueProjects.length} projects are past their expected completion date`;
            alerts.push({
                key: 'overdue-completion',
                icon: <AlertTriangle className="h-4 w-4" />,
                label,
                value: '',
                tone: 'warning',
                navigate: () => overdueProjects.length === 1 ? navigate(`/projects/${overdueProjects[0].projectId}`) : navigate('/projects'),
            });
        }

        // 3. In-progress projects without progress updates in the last 30 days
        const thirtyDaysAgo = new Date(today);
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const staleProgressProjects = scopedProgress.filter((p) => {
            if (p.status !== 'in_progress') return false;
            if (!p.latestProgressDate) return true; // no updates at all
            const lastUpdate = new Date(p.latestProgressDate);
            return !Number.isNaN(lastUpdate.getTime()) && lastUpdate < thirtyDaysAgo;
        });
        if (staleProgressProjects.length > 0) {
            alerts.push({
                key: 'stale-progress',
                icon: <TrendingDown className="h-4 w-4" />,
                label: `${staleProgressProjects.length} active project${staleProgressProjects.length !== 1 ? 's' : ''} with no construction progress update in 30 days`,
                value: '',
                tone: 'info',
                navigate: () => navigate('/projects'),
            });
        }

        return alerts;
    }, [dashboard, projectProgress, navigate, selectedProjectId]);

    const maxMonthlyValue = monthlyChartData.length > 0
        ? monthlyChartData.reduce((max, entry) => Math.max(max, entry.billed, entry.collected, entry.expenses), 0)
        : 0;

    const monthlyAxisTicks = useMemo(() => {
        if (maxMonthlyValue <= 0) return [0];
        const mid = maxMonthlyValue / 2;
        return [maxMonthlyValue, mid, 0];
    }, [maxMonthlyValue]);

    const chartMonthLabel = (monthValue: string) => {
        if (!monthValue) return '—';
        const date = new Date(`${monthValue}-01T00:00:00`);
        if (Number.isNaN(date.getTime())) return monthValue;
        return date.toLocaleDateString(undefined, { month: 'short' });
    };

    const projectFilterOptions: { label: string; value: ProjectDashboardFilter }[] = [
        { label: 'All', value: 'all' },
        { label: 'Active', value: 'active' },
        { label: 'Planned', value: 'planned' },
        { label: 'Completed', value: 'completed' },
    ];

    const selectedProjectRecord = isAllProjectsView ? null : projectById.get(selectedProjectId) ?? null;
    const selectedProjectValueMeta = selectedProjectSummary
        ? getProjectValueMeta(selectedProjectSummary)
        : selectedProjectRecord
            ? getProjectValueMeta({ businessModel: selectedProjectRecord.businessModel, contractAmount: selectedProjectRecord.contractAmount, projectedSalesValue: selectedProjectRecord.projectedSalesValue })
            : null;

    // Projects list sidebar: filter + sort by risk
    const visibleProjectsSidebar = useMemo(() => {
        const filtered = projects.filter((project) => {
            if (projectFilter === 'all') return true;
            if (projectFilter === 'active') return project.status === 'in_progress';
            if (projectFilter === 'planned') return project.status === 'planned';
            return project.status === 'completed';
        });

        return filtered.map((project) => {
            const summary = projectSummaryMap.get(project.id);
            const customerOutstanding = Number(summary?.outstanding ?? 0);
            const actualCost = Number(summary?.expenses ?? 0);
            // budgetAmount comes from the slim project shape (dashboard-full response)
            const projectBudget = Number(summary?.projectBudget ?? project.budgetAmount ?? 0);
            const isOverBudget = projectBudget > 0 && actualCost > projectBudget;
            const hasOverdueExpected = summary?.expectedEndDate && project.status !== 'completed' && project.status !== 'cancelled'
                ? new Date(summary.expectedEndDate) < today
                : false;
            // slim shape doesn't have updatedAt/createdAt — use expectedEndDate as proxy for recency
            const recency = project.startDate ? new Date(project.startDate).getTime() : 0;
            return {
                ...project,
                customerOutstanding,
                actualCost,
                projectBudget,
                isOverBudget,
                hasOverdueExpected,
                priority: customerOutstanding > 0 ? 0 : isOverBudget ? 1 : hasOverdueExpected ? 2 : 3,
                recency,
            };
        })
            .sort((a, b) => {
                const priorityDiff = a.priority - b.priority;
                if (priorityDiff !== 0) return priorityDiff;
                return b.recency - a.recency;
            })
            .slice(0, 5);
    }, [projects, projectFilter, projectSummaryMap, today]);

    const scopeLabel = isAllProjectsView ? 'all projects' : (selectedProjectSummary?.projectName ?? 'the selected project');

    return (
        <div className="space-y-3.5 print:space-y-2 lg:space-y-4">
            <PageHeader
                compact
                title="Dashboard"
                description={
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-sm">
                        <span>Live summary of projects, billing, expenses and collections.</span>
                        {(loadingDashboard || loadingTransactions) && <span className="ml-2"><InlineLoader label="Refreshing…" /></span>}
                        {syncedAt && !loadingDashboard && (
                            <span className="whitespace-nowrap text-xs font-medium text-[var(--text-muted)]">Last synced {formatDate(syncedAt)} {formatTime(syncedAt)}</span>
                        )}
                    </div>
                }
                actions={
                    <>
                        <div className="flex items-center gap-2">
                            <label htmlFor="project-selector" className="text-xs font-medium text-[var(--text-muted)]">Project</label>
                            <select
                                id="project-selector"
                                value={selectedProjectId}
                                onChange={(e) => setSelectedProjectId(e.target.value)}
                                className="input-shell !h-9 !min-h-0 !w-auto min-w-[170px] max-w-[240px] !py-0"
                            >
                                <option value="all">All Projects</option>
                                {projects.map((p) => (
                                    <option key={p.id} value={p.id}>{p.name}</option>
                                ))}
                            </select>
                        </div>
                        <AppButton className="h-9 px-3" variant="secondary" onClick={() => void Promise.all([loadDashboard(selectedProjectId), loadTransactions({ from, to })])} loading={loadingDashboard || loadingTransactions} loadingText="Refreshing…">
                            <RefreshCcw className="h-4 w-4" />
                            Refresh
                        </AppButton>
                        <AppButton className="h-9 px-3" variant="secondary" onClick={() => navigate('/reports')}>
                            <BarChart3 className="h-4 w-4" />
                            Open reports
                        </AppButton>
                        <AppButton className="h-9 px-3" onClick={openCreateProject}>
                            <Plus className="h-4 w-4" />
                            New project
                        </AppButton>
                    </>
                }
            />

            {error && (
                <div role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-fg)]">{error}</div>
            )}

            {/* ── B. KPI Cards ── */}
            <section aria-label="Key figures" className="space-y-2">
                <p className="text-xs text-[var(--text-muted)]">Totals for {scopeLabel}</p>
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
                    {kpiCards.map((card) => (
                        card.value === null ? (
                            <div
                                key={card.label}
                                aria-busy="true"
                                aria-label={`Loading ${card.label}`}
                                className="flex min-h-[104px] flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 shadow-sm"
                            >
                                <SkeletonRow className="h-3 w-24" />
                                <SkeletonRow className="h-6 w-20" />
                            </div>
                        ) : (
                            <div key={card.label} title={card.exact ? `${card.tooltip} Exact value: ${card.exact}` : card.tooltip}>
                                <StatCardButton
                                    label={card.label}
                                    value={card.value}
                                    sub={undefined}
                                    icon={kpiIcons[card.label] ?? <IndianRupee className="h-5 w-5 text-[var(--primary)]" />}
                                    iconTone={kpiIconTones[card.label] ?? 'bg-[var(--primary-soft)] text-[var(--primary)]'}
                                    className={`h-full [&>div]:min-h-[104px] [&>div]:rounded-xl [&>div]:border-[var(--border)] [&>div]:p-2.5 [&>div]:shadow-sm [&>div>p:first-child]:text-xs [&>div>p:first-child]:tracking-[0.01em] [&>div>div:nth-child(2)>p]:text-xl [&>div>div:nth-child(2)>p]:leading-tight [&>div>p:last-child]:min-h-[2rem] ${card.valueTone ? kpiValueTones[card.valueTone] : ''}`}
                                    onClick={() => navigate('/reports')}
                                />
                            </div>
                        )
                    ))}
                </div>
            </section>

            {!loadingDashboard && !error && managementAlerts.length === 0 && (
                <div role="status" className="flex items-center gap-2 rounded-xl border border-[var(--success-border)] bg-[var(--success-soft)] px-4 py-2.5 text-sm text-[var(--success-fg)]">
                    <span className="font-semibold">No issues flagged.</span>
                    <span>No projects are over budget, past their completion date, or missing progress updates.</span>
                </div>
            )}

            {/* ── F. Management Attention (moved up: the most actionable card) ── */}
            {(loadingDashboard || error || managementAlerts.length > 0) && (
                <PremiumCard className="overflow-hidden print:break-inside-avoid">
                    <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
                        <div>
                            <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
                                <AlertTriangle className="h-4 w-4 text-[var(--warning-fg)]" aria-hidden="true" />
                                Needs Attention
                            </h2>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">Items that need follow-up action.</p>
                        </div>
                        {managementAlerts.length > 0 && (
                            <StatusPill label={`${managementAlerts.length} item${managementAlerts.length !== 1 ? 's' : ''}`} tone="warning" />
                        )}
                    </div>

                    {loadingDashboard ? (
                        <div className="divide-y divide-[var(--border)] px-4 py-1.5">
                            {[0, 1, 2].map((i) => (
                                <div key={i} className="flex items-center justify-between gap-4 py-2.5">
                                    <SkeletonRow className="h-4 w-64" />
                                    <SkeletonRow className="h-4 w-20" />
                                </div>
                            ))}
                        </div>
                    ) : managementAlerts.length === 0 ? (
                        <div className="p-5 text-sm text-[var(--text-muted)]">
                            Attention items are unavailable right now. Refresh to try again.
                        </div>
                    ) : (
                        <ol className="divide-y divide-[var(--border)]">
                            {managementAlerts.map((alert) => (
                                <li key={alert.key}>
                                    <button
                                        type="button"
                                        onClick={alert.navigate}
                                        className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left transition-colors hover:bg-[var(--surface-soft)] focus-visible:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
                                    >
                                        <div className="flex min-w-0 items-center gap-3">
                                            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${alert.tone === 'danger' ? 'bg-[var(--danger-soft)] text-[var(--danger-fg)]' : alert.tone === 'warning' ? 'bg-[var(--warning-soft)] text-[var(--warning-fg)]' : 'bg-[var(--info-soft)] text-[var(--info-fg)]'}`}>
                                                {alert.icon}
                                            </span>
                                            <span className="text-sm leading-5 text-[var(--text)]">{alert.label}</span>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-3">
                                            {alert.value && (
                                                <span className="text-sm font-semibold tabular-nums text-[var(--text)]">{alert.value}</span>
                                            )}
                                            <ChevronRight className="h-4 w-4 text-[var(--text-subtle)]" aria-hidden="true" />
                                        </div>
                                    </button>
                                </li>
                            ))}
                        </ol>
                    )}
                </PremiumCard>
            )}

            {/* Company overhead: all-projects view only, never for a single project. */}
            {isAllProjectsView && !loadingDashboard && dashboard && dashboard.companyOverhead !== undefined && (
                <CompanyResultPanel figures={dashboard} periodLabel="All dates" />
            )}

            {/* ── C. Project Financial Summary ── */}
            <div className="grid grid-cols-1 gap-4">
                <PremiumCard className="self-start overflow-hidden print:break-inside-avoid">
                    <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
                        <div>
                            <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
                                <FolderKanban className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                                {isAllProjectsView ? 'Project-wise Summary' : 'Selected Project Overview'}
                            </h2>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">
                                {isAllProjectsView
                                    ? 'Project value, expenses and collections across all projects.'
                                    : 'Project value and budget for the selected project. Billing and collections are in the cards above.'}
                            </p>
                        </div>
                    </div>
                    {isAllProjectsView ? (
                        <DataTable
                            bare
                            dense
                            mobileLayout="cards"
                            className="project-summary-table"
                            caption="Project-wise Summary"
                            columns={projectColumns}
                            rows={visibleFinancialRows}
                            rowKey={(p) => p.projectId}
                            onRowClick={(p) => navigate(`/projects/${p.projectId}`)}
                            empty={{ title: 'No projects added yet', description: 'Project value, expenses and collections will appear here once you add projects.' }}
                        />
                    ) : selectedProjectSummary ? (
                        <div className="space-y-4 p-4">
                            <div className="grid gap-2 sm:grid-cols-2">
                                <SnapshotRow
                                    icon={<FolderKanban className="h-4 w-4 text-[var(--primary)]" />}
                                    label="Project"
                                    value={selectedProjectSummary.projectName}
                                />
                                <SnapshotRow
                                    icon={<IndianRupee className="h-4 w-4 text-[var(--primary)]" />}
                                    label={selectedProjectValueMeta?.label ?? 'Project value'}
                                    value={formatCurrencyValue(selectedProjectValueMeta?.value ?? selectedProjectSummary.contractValue)}
                                />
                            </div>
                            <BudgetMeter
                                budget={selectedProjectSummary.projectBudget}
                                spent={selectedProjectSummary.expenses}
                                utilization={selectedProjectSummary.budgetUtilization ?? null}
                                format={formatCurrencyValue}
                            />
                        </div>
                    ) : (
                        <div className="p-5">
                            <EmptyState
                                icon={<FolderKanban className="h-6 w-6" />}
                                title="Project summary unavailable"
                                description="This project does not have enough data to render an overview yet."
                            />
                        </div>
                    )}
                </PremiumCard>
            </div>

            {/* ── D. Monthly Financial Performance ── */}
            <div className="grid gap-4 xl:grid-cols-2">
                {/* ── E. Project Progress Overview ── */}
                <PremiumCard className="min-w-0 overflow-hidden print:break-inside-avoid">
                    <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
                        <div>
                            <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
                                <HardHat className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                                Construction Progress
                            </h2>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">Current construction stage and work completed by project.</p>
                        </div>
                        <button type="button" onClick={() => navigate('/projects')} className="shrink-0 rounded-md text-sm font-medium text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
                            View all
                        </button>
                    </div>

                    {loadingDashboard ? (
                        <div className="divide-y divide-[var(--border)]" aria-busy="true">
                            {[0, 1, 2].map((i) => (
                                <div key={i} className="flex items-center justify-between gap-4 px-4 py-3">
                                    <div className="space-y-2">
                                        <SkeletonRow className="h-4 w-40" />
                                        <SkeletonRow className="h-3 w-28" />
                                    </div>
                                    <SkeletonRow className="h-4 w-16" />
                                </div>
                            ))}
                        </div>
                    ) : visibleProgress.length === 0 ? (
                        <div className="p-5">
                            <EmptyState
                                icon={<FolderKanban className="h-6 w-6" />}
                                title="No progress recorded yet"
                                description="Add construction stages and progress updates to track work completion."
                            />
                        </div>
                    ) : (
                        <ol className="divide-y divide-[var(--border)]">
                            {visibleProgress.slice(0, 6).map((prog) => {
                                const isOverdue = prog.expectedEndDate && prog.status !== 'completed'
                                    ? new Date(prog.expectedEndDate) < today
                                    : false;
                                const hasNoRecentUpdate = prog.status === 'in_progress' && (
                                    !prog.latestProgressDate || new Date(prog.latestProgressDate) < new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000)
                                );
                                const progressPercent = typeof prog.progressPercent === 'number'
                                    ? Math.max(0, Math.min(100, prog.progressPercent))
                                    : null;
                                const progressTone = progressPercent == null
                                    ? 'text-[var(--text-muted)]'
                                    : progressPercent >= 80
                                        ? 'text-[var(--success-fg)]'
                                        : progressPercent >= 40
                                            ? 'text-[var(--primary)]'
                                            : 'text-[var(--warning-fg)]';
                                return (
                                    <li key={prog.projectId}>
                                        <button
                                            type="button"
                                            onClick={() => navigate(`/projects/${prog.projectId}`)}
                                            className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-soft)] focus-visible:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <p className="truncate text-sm font-semibold text-[var(--text)]">{prog.projectName}</p>
                                                    {isOverdue && <StatusPill label="Delayed" tone="warning" />}
                                                    {hasNoRecentUpdate && <StatusPill label="No update" tone="neutral" />}
                                                </div>
                                                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                                    <StatusPill
                                                        label={`Status: ${formatStatus(prog.status)}`}
                                                        tone={prog.status === 'completed' ? 'success' : prog.status === 'on_hold' || prog.status === 'cancelled' ? 'warning' : 'info'}
                                                    />
                                                    <StatusPill
                                                        label={prog.currentStageName ? `Current stage: ${prog.currentStageName}` : 'Current stage: Not set'}
                                                        tone="info"
                                                    />
                                                    {prog.expectedEndDate && (
                                                        <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--text-muted)]">
                                                            Expected completion {formatDate(prog.expectedEndDate)}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="shrink-0 text-right">
                                                {progressPercent != null ? (
                                                    <div className="flex min-w-[110px] flex-col items-end gap-1">
                                                        <span className={`text-base font-bold tabular-nums ${progressTone}`}>{progressPercent}%</span>
                                                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--surface-muted)]" aria-hidden="true">
                                                            <div
                                                                className={`h-full rounded-full ${progressPercent >= 80 ? 'bg-[var(--success)]' : progressPercent >= 40 ? 'bg-[var(--primary)]' : 'bg-[var(--warning-fg)]'}`}
                                                                style={{ width: `${progressPercent}%` }}
                                                            />
                                                        </div>
                                                        <span className="text-xs uppercase tracking-wide text-[var(--text-muted)]">progress</span>
                                                    </div>
                                                ) : (
                                                    <span className="text-xs text-[var(--text-muted)]">—</span>
                                                )}
                                            </div>
                                            <ChevronRight className="hidden h-4 w-4 shrink-0 text-[var(--text-subtle)] sm:block" aria-hidden="true" />
                                        </button>
                                    </li>
                                );
                            })}
                        </ol>
                    )}
                </PremiumCard>

                <PremiumCard className="overflow-hidden print:break-inside-avoid">
                    <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
                        <div>
                            <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
                                <BarChart3 className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                                Monthly Income & Expenses
                            </h2>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">
                                {isAllProjectsView
                                    ? 'Last 6 months — invoiced, collected and expenses (all projects combined).'
                                    : 'Last 6 months — invoiced, collected and expenses for the selected project.'}
                            </p>
                        </div>
                        <button type="button" onClick={() => navigate('/reports')} className="shrink-0 rounded-md text-sm font-medium text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
                            View report
                        </button>
                    </div>

                    {loadingDashboard ? (
                        <div className="p-5" aria-busy="true" aria-label="Loading monthly chart">
                            <div className="flex h-44 items-end gap-3">
                                {[0, 1, 2, 3, 4, 5].map((i) => (
                                    <div key={i} className="flex-1">
                                        <SkeletonRow className="h-24 w-full rounded-t-lg" />
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : monthlyChartData.length === 0 ? (
                        <div className="p-5 text-sm text-[var(--text-muted)]">No monthly data recorded yet.</div>
                    ) : (
                        <div className="p-5">
                            <div className="mb-4 flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
                                <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[var(--chart-1)]" />Total Invoiced</span>
                                <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[var(--chart-2)]" />Amount Collected</span>
                                <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[var(--chart-3)]" />Total Expenses</span>
                            </div>
                            {maxMonthlyValue === 0 && (
                                <p className="mb-3 text-xs text-[var(--text-muted)]">No invoices, collections or expenses recorded in the last six months.</p>
                            )}
                            <div className="flex gap-3">
                                <div className="hidden h-48 w-16 shrink-0 flex-col justify-between pb-6 pt-1 text-right text-xs tabular-nums text-[var(--text-muted)] sm:flex">
                                    {monthlyAxisTicks.map((tick, index) => (
                                        <span key={`tick-${index}`} title={formatINR(tick)}>{formatCompactINR(tick)}</span>
                                    ))}
                                </div>
                                <div className="relative flex h-48 flex-1 items-end gap-3">
                                    <span className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-[var(--border)]" aria-hidden="true" />
                                    <span className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--border)]" aria-hidden="true" />
                                    <span className="pointer-events-none absolute inset-x-0 bottom-6 border-t border-[var(--border)]" aria-hidden="true" />
                                    {monthlyChartData.map((entry) => {
                                        const billedHeight = maxMonthlyValue > 0 ? (entry.billed / maxMonthlyValue) * 100 : 0;
                                        const collectedHeight = maxMonthlyValue > 0 ? (entry.collected / maxMonthlyValue) * 100 : 0;
                                        const expenseHeight = maxMonthlyValue > 0 ? (entry.expenses / maxMonthlyValue) * 100 : 0;
                                        const monthTotal = entry.billed + entry.collected + entry.expenses;
                                        return (
                                            <div key={`${entry.month}-chart`} className="z-[1] flex min-w-0 flex-1 flex-col items-center gap-2">
                                                <div className="hidden h-4 text-xs font-medium tabular-nums text-[var(--text-muted)] sm:block" title={`Total activity ${formatINR(monthTotal)}`}>
                                                    {monthTotal > 0 ? formatCompactINR(monthTotal) : ''}
                                                </div>
                                                <div role="img" className="flex h-[calc(100%-1.5rem)] w-full items-end justify-center gap-1" aria-label={`${chartMonthLabel(entry.month)} invoiced ${formatINR(entry.billed)}, collected ${formatINR(entry.collected)}, expenses ${formatINR(entry.expenses)}`}>
                                                    <span className="block w-1/3 rounded-t-md bg-[var(--chart-1)] opacity-85" style={{ height: `${billedHeight}%` }} title={`Invoiced ${formatINR(entry.billed)}`} />
                                                    <span className="block w-1/3 rounded-t-md bg-[var(--chart-2)] opacity-85" style={{ height: `${collectedHeight}%` }} title={`Collected ${formatINR(entry.collected)}`} />
                                                    <span className="block w-1/3 rounded-t-md bg-[var(--chart-3)] opacity-85" style={{ height: `${expenseHeight}%` }} title={`Expenses ${formatINR(entry.expenses)}`} />
                                                </div>
                                                <span className="text-xs font-medium uppercase tracking-wide text-[var(--text-muted)]">{chartMonthLabel(entry.month)}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    )}
                </PremiumCard>

                {!isAllProjectsView && (
                    /* Project details: only shown for a single selected project */
                    <PremiumCard className="min-w-0 overflow-hidden print:break-inside-avoid xl:col-span-2">
                        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
                            <div>
                                <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
                                    <Building2 className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                                    {isAllProjectsView ? 'Projects' : 'Project Details'}
                                </h2>
                                <p className="mt-1 text-xs text-[var(--text-muted)]">
                                    {isAllProjectsView ? 'Sorted by overdue payments and budget overruns.' : 'Operational details for the selected project.'}
                                </p>
                            </div>
                            {isAllProjectsView ? (
                                <button type="button" onClick={() => navigate('/projects')} className="shrink-0 rounded-md text-sm font-medium text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
                                    View all
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (selectedProjectRecord) navigate(`/projects/${selectedProjectRecord.id}`);
                                    }}
                                    className="shrink-0 rounded-md text-sm font-medium text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                                >
                                    Open project
                                </button>
                            )}
                        </div>

                        {isAllProjectsView ? (
                            <>
                                <div className="border-b border-[var(--border)] px-4 py-2.5">
                                    <div className="flex flex-wrap gap-2">
                                        {projectFilterOptions.map((option) => (
                                            <button
                                                key={option.value}
                                                type="button"
                                                onClick={() => setProjectFilter(option.value)}
                                                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${projectFilter === option.value ? 'bg-[var(--primary)] text-white' : 'bg-[var(--surface-muted)] text-[var(--text-secondary)] hover:bg-[var(--border)]'}`}
                                            >
                                                {option.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {loadingDashboard ? (
                                    <div className="divide-y divide-[var(--border)]" aria-busy="true" aria-label="Loading projects">
                                        {[0, 1, 2].map((i) => (
                                            <div key={i} className="flex items-center justify-between gap-4 px-4 py-3">
                                                <div className="space-y-2">
                                                    <SkeletonRow className="h-4 w-40" />
                                                    <SkeletonRow className="h-3 w-28" />
                                                </div>
                                                <SkeletonRow className="h-4 w-20" />
                                            </div>
                                        ))}
                                    </div>
                                ) : visibleProjectsSidebar.length === 0 ? (
                                    <div className="p-5">
                                        <EmptyState
                                            icon={<FolderKanban className="h-6 w-6" />}
                                            title="No projects found"
                                            description="No projects match this filter."
                                            action={
                                                <AppButton variant="secondary" onClick={openCreateProject}>
                                                    <Plus className="h-4 w-4" />
                                                    New project
                                                </AppButton>
                                            }
                                        />
                                    </div>
                                ) : (
                                    <ol className="divide-y divide-[var(--border)]">
                                        {visibleProjectsSidebar.map((project, index) => (
                                            <li key={project.id}>
                                                <button
                                                    type="button"
                                                    onClick={() => navigate(`/projects/${project.id}`)}
                                                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-soft)] focus-visible:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
                                                >
                                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-muted)] text-xs font-semibold text-[var(--text-secondary)]" aria-hidden="true">
                                                        {index + 1}
                                                    </span>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-2">
                                                            <p className="truncate text-sm font-semibold text-[var(--text)]">{project.name}</p>
                                                            {project.customerOutstanding > 0 && project.priority === 0 && <StatusPill label="Payment due" tone="warning" />}
                                                            {project.isOverBudget && <StatusPill label="Over budget" tone="warning" />}
                                                            {project.hasOverdueExpected && !project.isOverBudget && <StatusPill label="Delayed" tone="warning" />}
                                                        </div>
                                                        <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                                                            {project.projectTypeSnapshot || 'General'} • {formatStatus(project.status)}
                                                        </p>
                                                    </div>
                                                    <div className="hidden shrink-0 text-right sm:block">
                                                        <p className="text-xs text-[var(--text-muted)]">
                                                            {project.customerOutstanding > 0
                                                                ? `${formatCurrencyValue(project.customerOutstanding)} due`
                                                                : project.actualCost > 0
                                                                    ? `${formatCurrencyValue(project.actualCost)} spent`
                                                                    : 'No activity yet'}
                                                        </p>
                                                    </div>
                                                    <ChevronRight className="hidden h-4 w-4 shrink-0 text-[var(--text-subtle)] sm:block" aria-hidden="true" />
                                                </button>
                                            </li>
                                        ))}
                                    </ol>
                                )}
                            </>
                        ) : (
                            <div className="grid gap-2 p-4 sm:grid-cols-3">
                                <SnapshotRow
                                    icon={<FolderKanban className="h-4 w-4 text-[var(--primary)]" />}
                                    label="Project Type"
                                    value={selectedProjectRecord?.projectTypeSnapshot || 'General'}
                                />
                                <SnapshotRow
                                    icon={<CalendarClock className="h-4 w-4 text-[var(--primary)]" />}
                                    label="Expected Completion"
                                    value={selectedProjectSummary?.expectedEndDate ? formatDate(selectedProjectSummary.expectedEndDate) : 'Not set'}
                                />
                                <SnapshotRow
                                    icon={<Wallet className="h-4 w-4 text-[var(--warning-fg)]" />}
                                    label="Supplier Payments Due"
                                    value={formatCurrencyValue(visiblePendingSupplierPayments.reduce((sum, row) => sum + Number(row.outstanding ?? 0), 0))}
                                />
                            </div>
                        )}
                    </PremiumCard>
                )}
            </div>

            {/* ── G. Recent Transactions ── */}
            <PremiumCard className="overflow-hidden print:break-inside-avoid">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
                    <div>
                        <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text)]">
                            <ReceiptText className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                            Recent transactions
                        </h2>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">The date range applies to this list only. Selected-period activity: customer receipts, expense bills and investor contributions.</p>
                    </div>
                    <div className="flex flex-wrap items-end gap-2.5">
                        <div className="flex min-w-[144px] flex-col gap-1">
                            <label htmlFor="from-date" className="text-xs font-medium text-[var(--text-muted)]">From</label>
                            <input
                                id="from-date"
                                type="date"
                                value={from}
                                onChange={(e) => setFrom(e.target.value)}
                                className="input-shell !h-9 !min-h-0 !py-0"
                            />
                        </div>
                        <div className="flex min-w-[144px] flex-col gap-1">
                            <label htmlFor="to-date" className="text-xs font-medium text-[var(--text-muted)]">To</label>
                            <input
                                id="to-date"
                                type="date"
                                value={to}
                                onChange={(e) => setTo(e.target.value)}
                                className="input-shell !h-9 !min-h-0 !py-0"
                            />
                        </div>
                        <div className="flex gap-2">
                            <AppButton
                                className="h-9 min-w-[88px]"
                                variant="secondary"
                                onClick={handleApplyFilters}
                                loading={loadingTransactions}
                                disabled={!isDateRangeValid || !hasDateRangeChanged || loadingTransactions}
                            >
                                <CalendarClock className="h-4 w-4" aria-hidden="true" />
                                Apply
                            </AppButton>
                        </div>
                        {(from || to) && (
                            <button type="button" onClick={handleResetFilters} className="ml-2 font-medium text-[var(--primary)] hover:underline">
                                Reset dates
                            </button>
                        )}
                        <button type="button" onClick={() => navigate('/reports')} className="shrink-0 rounded-md text-sm font-medium text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
                            View all

                        </button>
                    </div>
                </div>

                {transactionError && (
                    <div role="alert" className="border-b border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2.5 text-sm text-[var(--danger-fg)]">{transactionError}</div>
                )}

                {loadingTransactions ? (
                    <div className="divide-y divide-[var(--border)] px-4 py-1.5" aria-busy="true" aria-label="Loading transactions">
                        {[0, 1, 2, 3].map((i) => (
                            <div key={i} className="flex items-center justify-between gap-4 py-2.5">
                                <div className="space-y-2">
                                    <SkeletonRow className="h-4 w-44" />
                                    <SkeletonRow className="h-3 w-28" />
                                </div>
                                <SkeletonRow className="h-4 w-20" />
                            </div>
                        ))}
                    </div>
                ) : recentTransactions.length === 0 ? (
                    <div className="p-5">
                        <EmptyState
                            icon={<Wallet className="h-6 w-6" />}

                            title="No transactions yet"
                            description="Record a new receipt or expense to populate this feed."
                            action={
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                    <AppButton variant="secondary" onClick={() => navigate('/reports')}>
                                        <BarChart3 className="h-4 w-4" />
                                        Open reports
                                    </AppButton>
                                    <AppButton onClick={() => navigate('/expenses')}>
                                        <WalletCards className="h-4 w-4" />
                                        Add expense
                                    </AppButton>
                                </div>
                            }
                        />
                    </div>
                ) : (
                    <ol className="divide-y divide-[var(--border)]">
                        {recentTransactions.map((row) => {
                            const kindLabel = row.kind === 'collection' ? 'Collection' : row.kind === 'investment' ? 'Investment' : 'Expense';
                            const isOut = row.kind === 'expense';
                            // Routine states ("Received", "Paid") are implied by the arrow; only unusual states get a pill.
                            const showStatus = row.kind !== 'investment' && row.statusLabel !== 'Received' && row.statusLabel !== 'Paid';
                            const hasTime = Boolean(row.occurredOn && row.occurredOn.includes('T'));
                            const iconTone = isOut
                                ? 'bg-[var(--danger-soft)] text-[var(--danger-fg)]'
                                : row.kind === 'investment'
                                    ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                                    : 'bg-[var(--success-soft)] text-[var(--success-fg)]';
                            return (
                                <li key={row.id}>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (row.projectId) {
                                                navigate(`/projects/${row.projectId}`);
                                                return;
                                            }
                                            navigate(row.kind === 'expense' ? '/expenses' : '/reports');
                                        }}
                                        className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left transition-colors hover:bg-[var(--surface-soft)] focus-visible:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
                                    >
                                        <div className="flex min-w-0 flex-1 items-center gap-3">
                                            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${iconTone}`}>
                                                {isOut ? <ArrowUpRight className="h-4 w-4" aria-hidden="true" /> : <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />}
                                                <span className="sr-only">{kindLabel}</span>
                                            </span>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <p className="truncate text-sm font-semibold text-[var(--text)]">{row.counterparty}</p>
                                                    {row.isCompanyLevel && <StatusPill label="Company-level" tone="neutral" />}
                                                    {dateValue(row.occurredOn) > Date.now() && <StatusPill label="Future date" tone="warning" />}
                                                </div>
                                                <p className="mt-0.5 truncate text-xs leading-4 text-[var(--text-muted)]">
                                                    {row.reference} • {row.projectName} • {row.occurredOn ? `${formatDate(row.occurredOn)}${hasTime ? ` ${formatTime(row.occurredOn)}` : ''}` : 'Date not set'}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-3">
                                            <div className="flex flex-col items-end gap-1 text-right">
                                                <p className={`text-sm font-semibold tabular-nums ${row.kind === 'investment' ? 'text-[var(--primary)]' : row.kind === 'collection' ? 'text-[var(--success-fg)]' : 'text-[var(--danger-fg)]'}`}>
                                                    {row.kind === 'expense' ? '-' : '+'} {formatINR(row.amount)}
                                                </p>
                                                {showStatus && <StatusPill label={row.statusLabel} tone={row.statusTone} />}
                                            </div>
                                            <ChevronRight className="hidden h-4 w-4 text-[var(--text-subtle)] sm:block" aria-hidden="true" />
                                        </div>
                                    </button>
                                </li>
                            );
                        })}
                    </ol>
                )}
            </PremiumCard>
        </div>
    );
}

function SnapshotRow({ icon, label, value }: { icon: ReactNode; label: string; value: string | null }) {
    return (
        <div className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3">
            <div className="flex min-w-0 items-center gap-2 text-sm text-[var(--text-secondary)]">
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">{icon}</span>
                <span className="truncate">{label}</span>
            </div>
            {value === null ? (
                <SkeletonRow className="h-4 w-16" />
            ) : (
                <span className="shrink-0 text-sm font-semibold tabular-nums text-[var(--text)]">{value}</span>
            )}
        </div>
    );
}

/** One budget bar (replaces three repeated budget rows in the single-project view). */
function BudgetMeter({ budget, spent, utilization, format }: {
    budget: number;
    spent: number;
    utilization: number | null;
    format: (value: number) => string;
}) {
    if (!(budget > 0)) {
        return (
            <p className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] px-3 py-3 text-sm text-[var(--text-muted)]">
                No budget set for this project yet.
            </p>
        );
    }
    const pct = utilization ?? (spent / budget) * 100;
    const clamped = Math.max(0, Math.min(100, pct));
    const over = pct > 100;
    const barTone = over ? 'bg-[var(--danger)]' : pct >= 80 ? 'bg-[var(--warning)]' : 'bg-[var(--primary)]';
    const remaining = budget - spent;

    return (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3.5">
            <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-[var(--text)]">Budget used</span>
                <span className={`font-semibold tabular-nums ${over ? 'text-[var(--danger-fg)]' : 'text-[var(--text)]'}`}>{pct.toFixed(1)}%</span>
            </div>
            <div
                className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]"
                role="progressbar"
                aria-valuenow={Math.round(clamped)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Budget used"
            >
                <div className={`h-full rounded-full ${barTone}`} style={{ width: `${clamped}%` }} />
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div>
                    <dt className="text-[var(--text-muted)]">Budget</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-[var(--text)]">{format(budget)}</dd>
                </div>
                <div>
                    <dt className="text-[var(--text-muted)]">Spent</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-[var(--text)]">{format(spent)}</dd>
                </div>
                <div>
                    <dt className="text-[var(--text-muted)]">{over ? 'Over by' : 'Remaining'}</dt>
                    <dd className={`mt-0.5 font-semibold tabular-nums ${over ? 'text-[var(--danger-fg)]' : 'text-[var(--text)]'}`}>{format(Math.abs(remaining))}</dd>
                </div>
            </dl>
        </div>
    );
}
