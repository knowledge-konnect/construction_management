import {
    CardLink,
    CompanyResultSummary,
    ComingUp,
    FlatSalesCard,
    MoneyOverview,
    NeedsAttention,
    PendingReconciliationNote,
    ProjectStatusStrip,
    SectionCard,
    WhoOwesYou,
    type ProjectStatusFilter,
} from '@/components/dashboard/DashboardPanels';
import GettingStarted from '@/components/dashboard/GettingStarted';
import PdfDetails from '@/components/dashboard/PdfDetails';
import DataTable, { CellStack, type Column } from '@/components/ui/DataTable';
import { AppButton, EmptyState, PageHeader, SkeletonRow, StatusPill } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { BUSINESS_MODEL_FORM_CONFIG } from '@/lib/businessModels';
import {
    activeProjectStats,
    buildAttentionItems,
    buildMoneySummary,
    formatCompactINR,
    isOverBudget,
    projectFlags,
    projectStatusCounts,
    reconcilePending,
    type AttentionItem,
} from '@/lib/dashboardSummary';
import { formatDate, formatINR, formatTime } from '@/lib/utils';
import {
    getAllInvestorContributions,
    getCollectionsReport,
    getCompanyReceipts,
    getDashboardFull,
    getExpensesReport,
    type CollectionReportRow,
    type CompanyReceiptRow,
    type DashboardFlatSales,
    type DashboardProjectSummary,
    type DashboardRecentInvoice,
    type DashboardReport,
    type DashboardUpcomingItem,
    type ExpenseReportRow,
    type InvestorContributionRow,
    type MonthlyFinancialEntry,
    type ProjectProgressSummary,
} from '@/services/report.service';
import { BarChart3, CalendarClock, ChevronRight, Plus, RefreshCcw, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

/** True below the md breakpoint, where project rows become tall cards. */
function useIsPhone() {
    const query = '(max-width: 767px)';
    const [matches, setMatches] = useState(() => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false));
    useEffect(() => {
        if (typeof window.matchMedia !== 'function') return undefined;
        const media = window.matchMedia(query);
        const onChange = () => setMatches(media.matches);
        media.addEventListener('change', onChange);
        return () => media.removeEventListener('change', onChange);
    }, []);
    return matches;
}
import { useNavigate } from 'react-router-dom';

const formatStatus = (status: string) => {
    const label = status.replace(/_/g, ' ');
    return label.charAt(0).toUpperCase() + label.slice(1);
};

const statusTone = (status: string) => (status === 'completed' ? 'success' : status === 'on_hold' || status === 'cancelled' ? 'warning' : 'info') as 'success' | 'warning' | 'info';

function greetingFor(date: Date) {
    const hour = date.getHours();
    return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

type ActivityKind = 'invoice' | 'collection' | 'expense' | 'investment';

type DashboardTransaction = {
    id: string;
    kind: ActivityKind;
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

const ACTIVITY_LABEL: Record<ActivityKind, string> = {
    invoice: 'Invoice issued',
    collection: 'Payment received',
    expense: 'Expense bill',
    investment: 'Investor contribution',
};

const ACTIVITY_AMOUNT_TONE: Record<ActivityKind, string> = {
    invoice: 'text-[var(--text)]',
    collection: 'text-[var(--success-fg)]',
    expense: 'text-[var(--danger-fg)]',
    investment: 'text-[var(--primary)]',
};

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

/**
 * The value a project is shown with, labelled by business model. Construction contract values and
 * property-development sales values are different things, so the label always travels with the number.
 */
function projectValue(summary: Pick<DashboardProjectSummary, 'businessModel' | 'contractValue' | 'projectedSalesValue'>) {
    const key = (summary.businessModel ?? 'contract_construction') as keyof typeof BUSINESS_MODEL_FORM_CONFIG;
    const config = BUSINESS_MODEL_FORM_CONFIG[key in BUSINESS_MODEL_FORM_CONFIG ? key : 'contract_construction'];
    const contract = Number(summary.contractValue ?? 0);
    const sales = Number(summary.projectedSalesValue ?? 0);
    if (summary.businessModel === 'property_development') {
        // Sales value of flats, never a construction contract amount. Falls back to a stored contract amount only if no sales value is set.
        return { label: 'Projected sales value', value: sales > 0 ? sales : contract };
    }
    return { label: config.contractValueLabel, value: contract };
}

export default function DashboardPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const [dashboard, setDashboard] = useState<DashboardReport | null>(null);
    const [projectProgress, setProjectProgress] = useState<ProjectProgressSummary[]>([]);
    const [upcoming, setUpcoming] = useState<DashboardUpcomingItem[] | null>(null);
    const [recentInvoices, setRecentInvoices] = useState<DashboardRecentInvoice[]>([]);
    const [flatSales, setFlatSales] = useState<DashboardFlatSales | null>(null);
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
    const [showDateFilter, setShowDateFilter] = useState(false);
    const [expenseRows, setExpenseRows] = useState<ExpenseReportRow[]>([]);
    const [collectionRows, setCollectionRows] = useState<CollectionReportRow[]>([]);
    const [companyOnlyReceipts, setCompanyOnlyReceipts] = useState<CompanyReceiptRow[]>([]);
    const [investorContributionRows, setInvestorContributionRows] = useState<InvestorContributionRow[]>([]);
    const [selectedProjectId, setSelectedProjectId] = useState<string | 'all'>('all');
    const [statusFilter, setStatusFilter] = useState<ProjectStatusFilter>('all');
    const [projectPage, setProjectPage] = useState(1);
    const [chartOpen, setChartOpen] = useState(false);
    const isPhone = useIsPhone();
    const projectPageSize = isPhone ? 3 : 5;

    const projectById = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);

    const resetDashboard = () => {
        setDashboard(null);
        setProjectProgress([]);
        setUpcoming(null);
        setRecentInvoices([]);
        setFlatSales(null);
        setProjects([]);
        setMonthlySeries([]);
    };

    // One merged fetch: financial report, progress, supplier payments, monthly series, project list, plus the
    // overdue / coming-up / flat-sales figures computed on the server.
    const loadDashboard = async (projectId: string | 'all' = selectedProjectId) => {
        setLoadingDashboard(true);
        setError(null);
        try {
            const result = await getDashboardFull(projectId === 'all' ? undefined : projectId);
            if (!result) {
                setError('Unable to load dashboard totals right now.');
                resetDashboard();
                return;
            }
            setDashboard(result.dashboard);
            setProjectProgress(result.projectProgress ?? []);
            setUpcoming(result.upcoming ?? null);
            setRecentInvoices(result.recentInvoices ?? []);
            setFlatSales(result.flatSales ?? null);
            setMonthlySeries(result.monthly ?? []);
            setProjects(result.projects ?? []);
            setSyncedAt(new Date().toISOString());
        } catch (err) {
            console.error(err);
            setError('Unable to load dashboard totals right now.');
            resetDashboard();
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
            setTransactionError('Unable to load recent activity right now.');
            setExpenseRows([]);
            setCollectionRows([]);
            setCompanyOnlyReceipts([]);
        } finally {
            setLoadingTransactions(false);
        }
    };

    useEffect(() => {
        void Promise.all([loadDashboard(selectedProjectId), loadTransactions({ from, to })]);
    }, [selectedProjectId]);

    // One call for all investor contributions, not one per project and investor.
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const rows = await getAllInvestorContributions();
                if (!cancelled) setInvestorContributionRows(rows);
            } catch (err) {
                console.error(err);
                if (!cancelled) setInvestorContributionRows([]);
            }
        })();
        return () => { cancelled = true; };
    }, []);

    const isAllProjectsView = selectedProjectId === 'all';
    const summaries = dashboard?.projectSummaries ?? [];
    const selectedSummary = isAllProjectsView ? null : (summaries.find((s) => s.projectId === selectedProjectId) ?? null);
    const selectedRecord = isAllProjectsView ? null : projectById.get(selectedProjectId) ?? null;

    const today = useMemo(() => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        return d;
    }, []);

    const progressById = useMemo(() => new Map(projectProgress.map((row) => [row.projectId, row])), [projectProgress]);
    const visibleProgress = useMemo(
        () => (isAllProjectsView ? projectProgress : projectProgress.filter((row) => row.projectId === selectedProjectId)),
        [projectProgress, isAllProjectsView, selectedProjectId],
    );

    const money = useMemo(() => (dashboard ? buildMoneySummary(dashboard) : null), [dashboard]);
    const stats = useMemo(() => activeProjectStats(summaries), [summaries]);

    const attentionItems = useMemo(
        () => buildAttentionItems({
            dashboard,
            summaries,
            progress: visibleProgress,
            today,
            formatAmount: formatCompactINR,
            flatOverdue: flatSales?.overdue ?? null,
        }),
        [dashboard, summaries, visibleProgress, today, flatSales],
    );

    const scopedPath = (path: '/invoices' | '/reports') => (isAllProjectsView ? path : `${path}?projectId=${encodeURIComponent(selectedProjectId)}`);

    const openAttention = (item: AttentionItem) => {
        const target = item.target;
        if (target === 'invoices') navigate(scopedPath('/invoices'));
        else if (target === 'expenses') navigate('/expenses');
        else if (target === 'projects') navigate('/projects');
        else if (target === 'bookings') navigate('/client-receipts');
        else navigate(`/projects/${target.projectId}`);
    };

    const openUpcoming = (item: DashboardUpcomingItem) => {
        if (item.kind === 'customer_invoice') navigate(scopedPath('/invoices'));
        else if (item.kind === 'supplier_bill') navigate('/expenses');
        else if (item.kind === 'flat_instalment') navigate('/client-receipts');
        else navigate(item.projectId ? `/projects/${item.projectId}` : '/projects');
    };

    /* ----------------------------- projects table ----------------------------- */

    type ProjectRow = DashboardProjectSummary & { valueLabel: string; displayValue: number; flags: string[] };
    const projectRows = useMemo<ProjectRow[]>(() => summaries.map((summary) => {
        const { label, value } = projectValue(summary);
        return { ...summary, valueLabel: label, displayValue: value, flags: projectFlags(summary, progressById.get(summary.projectId), today) };
    }), [summaries, progressById, today]);

    const statusCounts = useMemo(() => projectStatusCounts(summaries), [summaries]);
    const filteredProjectRows = useMemo(
        () => (statusFilter === 'all' ? projectRows : projectRows.filter((row) => row.status === statusFilter)),
        [projectRows, statusFilter],
    );
    // The footer only matters when the Pending column does not add up to the headline, and only for the full list.
    const pendingReconciliation = useMemo(
        () => (money && statusFilter === 'all' ? reconcilePending(projectRows.reduce((sum, row) => sum + Number(row.outstanding ?? 0), 0), money.customers) : null),
        [money, projectRows, statusFilter],
    );
    const changeStatusFilter = (filter: ProjectStatusFilter) => {
        setStatusFilter(filter);
        setProjectPage(1);
    };

    const projectColumns: Column<ProjectRow>[] = useMemo(() => [
        {
            key: 'project',
            header: 'Project',
            width: 'w-[22%]',
            sortValue: (p) => p.projectName,
            cell: (p) => (
                <CellStack
                    title={<span className="block truncate" title={p.projectName}>{p.projectName}</span>}
                    subtitle={p.flags.length > 0 ? <span className="text-[var(--warning-fg)]">{p.flags[0]}{p.flags.length > 1 ? ` +${p.flags.length - 1}` : ''}</span> : formatStatus(p.status)}
                />
            ),
        },
        {
            key: 'progress',
            header: 'Progress',
            width: 'w-[14%]',
            sortValue: (p) => {
                const prog = progressById.get(p.projectId);
                return typeof prog?.progressPercent === 'number' ? prog.progressPercent : -1;
            },
            cell: (p) => {
                const prog = progressById.get(p.projectId);
                if (!prog || typeof prog.progressPercent !== 'number') return <span className="text-xs text-[var(--text-muted)]">No progress yet</span>;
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
            width: 'w-[13%]',
            sortValue: (p) => p.displayValue,
            cell: (p) => (
                <div className="text-right">
                    <span className="whitespace-nowrap tabular-nums text-[var(--text)]" title={p.displayValue > 0 ? formatINR(p.displayValue) : undefined}>{p.displayValue > 0 ? formatCompactINR(p.displayValue) : '—'}</span>
                    <span className="block truncate text-xs text-[var(--text-muted)]" title={p.valueLabel}>{p.valueLabel}</span>
                </div>
            ),
        },
        {
            key: 'collected',
            header: 'Received',
            align: 'right',
            width: 'w-[10%]',
            sortValue: (p) => p.collected,
            cell: (p) => <span className="whitespace-nowrap tabular-nums text-[var(--text)]" title={formatINR(p.collected)}>{formatCompactINR(p.collected)}</span>,
        },
        {
            key: 'pending',
            header: 'Pending before advances',
            align: 'right',
            width: 'w-[17%]',
            sortValue: (p) => p.outstanding,
            cell: (p) => {
                const pending = p.outstanding;
                return <span className={`whitespace-nowrap tabular-nums ${pending > 0 ? 'font-medium text-[var(--warning-fg)]' : 'text-[var(--text)]'}`} title={formatINR(pending)}>{formatCompactINR(pending)}</span>;
            },
        },
        {
            key: 'expenses',
            header: 'Expenses vs budget',
            align: 'right',
            width: 'w-[24%]',
            sortValue: (p) => p.expenses,
            cell: (p) => {
                const over = isOverBudget(p);
                return (
                    <div className="text-right">
                        <span className="whitespace-nowrap tabular-nums text-[var(--text)]" title={formatINR(p.expenses)}>{formatCompactINR(p.expenses)}</span>
                        <span className={`block text-xs tabular-nums ${over ? 'font-medium text-[var(--danger-fg)]' : 'text-[var(--text-muted)]'}`}>
                            {p.projectBudget > 0
                                ? over
                                    ? `${formatCompactINR(p.expenses - p.projectBudget)} over ${formatCompactINR(p.projectBudget)} budget`
                                    : `${formatCompactINR(p.projectBudget - p.expenses)} left of ${formatCompactINR(p.projectBudget)}`
                                : 'No budget set'}
                        </span>
                    </div>
                );
            },
        },
    ], [progressById]);

    /* ----------------------------- recent activity ----------------------------- */

    const recentTransactions = useMemo<DashboardTransaction[]>(() => {
        const invoiceTransactions = recentInvoices
            .filter((row) => inDateWindow(row.date, from, to))
            .map((row) => ({
                id: `invoice-${row.id}`,
                kind: 'invoice' as const,
                amount: Number(row.amount ?? 0),
                occurredOn: row.date,
                reference: row.number ?? 'Invoice',
                statusLabel: 'Issued',
                statusTone: 'info' as const,
                projectId: row.projectId,
                projectName: (row.projectId && projectById.get(row.projectId)?.name) || 'Invoice',
                counterparty: row.customerName || 'Customer',
                isCompanyLevel: false,
            }));

        const collectionTransactions = collectionRows.map((row) => ({
            id: `collection-${row.id}`,
            kind: 'collection' as const,
            amount: Number(row.amount ?? 0),
            occurredOn: row.received_date ?? row.created_at ?? null,
            reference: row.receipt_number ?? 'Customer receipt',
            statusLabel: row.voided_at ? 'Cancelled' : 'Received',
            statusTone: row.voided_at ? 'warning' as const : 'success' as const,
            projectId: row.project_id ?? null,
            projectName: (row.project_id && projectById.get(row.project_id)?.name) || 'Project receipt',
            counterparty: 'Customer payment',
            isCompanyLevel: false,
        }));

        const companyCollectionTransactions = isAllProjectsView ? companyOnlyReceipts.map((row) => ({
            id: `company-collection-${row.id}`,
            kind: 'collection' as const,
            amount: Number(row.amount ?? 0),
            occurredOn: row.receivedDate ?? row.createdAt ?? null,
            reference: row.receiptNumber || 'Company receipt',
            statusLabel: row.voidedAt ? 'Cancelled' : 'Received',
            statusTone: row.voidedAt ? 'warning' as const : 'success' as const,
            projectId: null,
            projectName: 'Company-level',
            counterparty: row.customer?.name || 'Customer payment',
            isCompanyLevel: true,
        })) : [];

        const expenseTransactions = expenseRows.map((row) => {
            const label = String(row.status ?? 'unpaid');
            return {
                id: `expense-${row.id}`,
                kind: 'expense' as const,
                amount: Number(row.bill_amount ?? 0),
                occurredOn: row.bill_date ?? row.created_at ?? null,
                reference: row.supplier_bill_number ?? row.description ?? 'Supplier expense',
                statusLabel: label === 'void' ? 'Cancelled' : formatStatus(label),
                statusTone: label === 'paid' ? 'success' as const : label === 'void' ? 'warning' as const : 'info' as const,
                projectId: row.project_id ?? null,
                projectName: (row.project_id && projectById.get(row.project_id)?.name) || 'Project expense',
                counterparty: row.supplier_name || row.category || 'Expense',
                isCompanyLevel: false,
            };
        });

        const investmentTransactions = investorContributionRows
            .filter((row) => (isAllProjectsView || row.projectId === selectedProjectId) && inDateWindow(row.contributionDate, from, to))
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

        // Flat-booking payments are deliberately not in this list: they are not receipts or invoices (see Flat sales).
        return [...invoiceTransactions, ...collectionTransactions, ...companyCollectionTransactions, ...expenseTransactions, ...investmentTransactions]
            .sort((a, b) => dateValue(b.occurredOn) - dateValue(a.occurredOn))
            .slice(0, 6);
    }, [recentInvoices, collectionRows, companyOnlyReceipts, expenseRows, investorContributionRows, projectById, isAllProjectsView, selectedProjectId, from, to]);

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

    /* -------------------------------- monthly chart -------------------------------- */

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
            const entry = lookup.get(month);
            return { month, billed: Number(entry?.billed ?? 0), collected: Number(entry?.collected ?? 0), expenses: Number(entry?.expenses ?? 0) };
        });
    }, [monthlySeries]);

    const maxMonthlyValue = monthlyChartData.reduce((max, entry) => Math.max(max, entry.billed, entry.collected, entry.expenses), 0);
    const chartMonthLabel = (value: string) => {
        const date = new Date(`${value}-01T00:00:00`);
        return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: 'short' });
    };

    /* ---------------------------------- header ---------------------------------- */

    const openCreateProject = () => navigate('/projects', { state: { openCreate: true } });
    const firstName = user?.userName?.trim().split(/\s+/)[0];
    const selectedValue = selectedSummary ? projectValue(selectedSummary) : selectedRecord ? projectValue({ businessModel: selectedRecord.businessModel, contractValue: selectedRecord.contractAmount, projectedSalesValue: selectedRecord.projectedSalesValue }) : null;

    const headerStats = (() => {
        if (loadingDashboard || !dashboard) return null;
        if (isAllProjectsView) {
            // Project counts live in the Projects section; the header carries only what is not repeated there.
            if (stats.constructionContractValue <= 0) return null;
            return <span title={stats.hasPropertyDevelopment ? 'Active construction contracts only. Property-development sales are shown under Flat sales.' : 'Active construction contracts'}>{formatCompactINR(stats.constructionContractValue)} active contract value</span>;
        }
        if (!selectedSummary) return null;
        return (
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                <StatusPill label={formatStatus(selectedSummary.status)} tone={statusTone(selectedSummary.status)} />
                {selectedValue && selectedValue.value > 0 && <span title={formatINR(selectedValue.value)}>{selectedValue.label} {formatCompactINR(selectedValue.value)}</span>}
            </span>
        );
    })();

    const showFlatSales = !loadingDashboard && flatSales !== null;
    const showComingUp = upcoming !== null || loadingDashboard;

    return (
        <div className="space-y-4 print:space-y-2 lg:space-y-5">
            <PageHeader
                compact
                title={isAllProjectsView ? 'Dashboard' : (selectedSummary?.projectName ?? 'Dashboard')}
                eyebrow={firstName ? `${greetingFor(new Date())}, ${firstName}` : undefined}
                description={
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-sm">
                        {headerStats ?? <span>Your projects, money and what needs attention.</span>}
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
                                className="input-shell !h-10 !min-h-0 !w-auto min-w-[150px] max-w-[220px] !py-0 md:!h-9"
                            >
                                <option value="all">All projects</option>
                                {projects.map((p) => (
                                    <option key={p.id} value={p.id}>{p.name}</option>
                                ))}
                            </select>
                        </div>
                        <AppButton className="h-10 px-3 md:h-9" variant="secondary" onClick={() => void Promise.all([loadDashboard(selectedProjectId), loadTransactions({ from, to })])} loading={loadingDashboard || loadingTransactions} loadingText="Refreshing…">
                            <RefreshCcw className="h-4 w-4" />
                            Refresh
                        </AppButton>
                        <AppButton className="hidden h-9 px-3 sm:inline-flex" variant="secondary" onClick={() => navigate(scopedPath('/reports'))}>
                            <BarChart3 className="h-4 w-4" />
                            Open reports
                        </AppButton>
                        <AppButton className="h-10 px-3 md:h-9" onClick={openCreateProject}>
                            <Plus className="h-4 w-4" />
                            New project
                        </AppButton>
                    </>
                }
            />

            {error && (
                <div role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-fg)]">{error}</div>
            )}

            {isAllProjectsView && <GettingStarted />}
            {isAllProjectsView && <PdfDetails />}

            {/* 1. Money: customers, suppliers, cash. Three separate questions, never added together. */}
            {(loadingDashboard || dashboard) && (
                <MoneyOverview
                    summary={money}
                    loading={loadingDashboard}
                    onOpen={(target) => navigate(target === 'invoices' ? scopedPath('/invoices') : target === 'reports' ? scopedPath('/reports') : '/expenses')}
                />
            )}

            {/* 2. What to do next */}
            {(loadingDashboard || dashboard) && (
                <div className={`grid items-start gap-4 ${showComingUp ? 'lg:grid-cols-2' : ''}`}>
                    <NeedsAttention items={attentionItems} loading={loadingDashboard} onOpen={openAttention} />
                    {showComingUp && <ComingUp items={upcoming ?? []} loading={loadingDashboard} onOpen={openUpcoming} />}
                </div>
            )}

            {/* 3. Projects */}
            {isAllProjectsView ? (
                <SectionCard
                    title="Projects"
                    subtitle="Progress, value, money received and pending, and expenses against budget"
                    action={<CardLink onClick={() => navigate('/projects')}>All projects</CardLink>}
                >
                    {!loadingDashboard && statusCounts.total > 0 && (
                        <ProjectStatusStrip counts={statusCounts} active={statusFilter} onChange={changeStatusFilter} />
                    )}
                    <DataTable
                        bare
                        dense
                        mobileLayout="cards"
                        className="project-summary-table"
                        caption="Projects"
                        columns={projectColumns}
                        rows={filteredProjectRows}
                        rowKey={(p) => p.projectId}
                        loading={loadingDashboard}
                        onRowClick={(p) => navigate(`/projects/${p.projectId}`)}
                        pagination={filteredProjectRows.length > projectPageSize ? { page: projectPage, pageSize: projectPageSize, onPageChange: setProjectPage } : undefined}
                        empty={statusCounts.total > 0
                            ? { title: 'No projects with this status', description: 'Choose another status above, or Total projects to see them all.' }
                            : {
                                title: 'No projects added yet',
                                description: 'Project value, expenses and payments received will appear here once you add projects.',
                                action: <AppButton onClick={openCreateProject}><Plus className="h-4 w-4" />New project</AppButton>,
                            }}
                    />
                    {pendingReconciliation && !loadingDashboard && <PendingReconciliationNote reconciliation={pendingReconciliation} />}
                </SectionCard>
            ) : (
                <SectionCard
                    title="Project overview"
                    subtitle="Progress, budget and key dates"
                    action={selectedRecord ? <CardLink onClick={() => navigate(`/projects/${selectedRecord.id}`)}>Open project</CardLink> : undefined}
                >
                    {loadingDashboard ? (
                        <div className="space-y-3 p-4" aria-busy="true"><SkeletonRow className="h-5 w-48" /><SkeletonRow className="h-16 w-full" /></div>
                    ) : selectedSummary ? (
                        <ProjectOverview
                            summary={selectedSummary}
                            valueLabel={selectedValue?.label ?? 'Project value'}
                            value={selectedValue?.value ?? 0}
                            progress={progressById.get(selectedSummary.projectId)}
                            projectType={selectedRecord?.projectTypeSnapshot ?? null}
                            flags={projectFlags(selectedSummary, progressById.get(selectedSummary.projectId), today)}
                        />
                    ) : (
                        <div className="p-5">
                            <EmptyState title="Project summary unavailable" description="This project does not have enough data to render an overview yet." />
                        </div>
                    )}
                </SectionCard>
            )}

            {/* 4. People and activity */}
            <div className="grid items-start gap-4 lg:grid-cols-2">
                <WhoOwesYou
                    defaulters={dashboard?.defaulters}
                    totalPending={money?.customers.pending ?? 0}
                    loading={loadingDashboard}
                    onOpenAll={() => navigate('/customers')}
                />
                <SectionCard
                    title="Recent activity"
                    subtitle={from || to ? 'Within the dates you chose' : 'Latest invoices, payments, expense bills and investor contributions'}
                    action={(
                        <button
                            type="button"
                            onClick={() => setShowDateFilter((v) => !v)}
                            aria-expanded={showDateFilter}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md px-1 py-1 text-sm font-semibold text-[var(--primary-fg)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                        >
                            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                            Dates
                        </button>
                    )}
                >
                    {(showDateFilter || from || to) && (
                        <div className="flex flex-wrap items-end gap-2.5 border-b border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3">
                            <div className="flex min-w-[128px] flex-1 flex-col gap-1">
                                <label htmlFor="from-date" className="text-xs font-medium text-[var(--text-muted)]">From</label>
                                <input id="from-date" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-shell !h-10 !min-h-0 !py-0 md:!h-9" />
                            </div>
                            <div className="flex min-w-[128px] flex-1 flex-col gap-1">
                                <label htmlFor="to-date" className="text-xs font-medium text-[var(--text-muted)]">To</label>
                                <input id="to-date" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-shell !h-10 !min-h-0 !py-0 md:!h-9" />
                            </div>
                            <AppButton className="h-10 md:h-9" variant="secondary" onClick={handleApplyFilters} loading={loadingTransactions} disabled={!isDateRangeValid || !hasDateRangeChanged || loadingTransactions}>
                                <CalendarClock className="h-4 w-4" aria-hidden="true" />
                                Apply
                            </AppButton>
                            {(from || to) && (
                                <button type="button" onClick={handleResetFilters} className="py-2 text-sm font-medium text-[var(--primary-fg)] hover:underline">Reset</button>
                            )}
                            {!isDateRangeValid && <p role="alert" className="w-full text-xs text-[var(--danger-fg)]">Start date cannot be later than end date.</p>}
                        </div>
                    )}

                    {transactionError && (
                        <div role="alert" className="border-b border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2.5 text-sm text-[var(--danger-fg)]">{transactionError}</div>
                    )}

                    {loadingTransactions || loadingDashboard ? (
                        <div className="divide-y divide-[var(--border)] px-4 py-1" aria-busy="true" aria-label="Loading recent activity">
                            {[0, 1, 2, 3].map((i) => (
                                <div key={i} className="flex items-center justify-between gap-4 py-3">
                                    <div className="space-y-2"><SkeletonRow className="h-4 w-44" /><SkeletonRow className="h-3 w-28" /></div>
                                    <SkeletonRow className="h-4 w-16" />
                                </div>
                            ))}
                        </div>
                    ) : recentTransactions.length === 0 ? (
                        <p className="px-4 py-5 text-sm text-[var(--text-muted)]">{from || to ? 'Nothing recorded in these dates.' : 'Nothing recorded yet. Invoices, receipts and expenses appear here as you add them.'}</p>
                    ) : (
                        <ol className="divide-y divide-[var(--border)]">
                            {recentTransactions.map((row, index) => {
                                const showStatus = row.statusLabel === 'Cancelled';
                                const sign = row.kind === 'expense' ? '− ' : row.kind === 'invoice' ? '' : '+ ';
                                return (
                                    <li key={row.id} className={index >= 5 ? 'hidden sm:block' : undefined}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (row.kind === 'invoice') navigate(scopedPath('/invoices'));
                                                else if (row.kind === 'expense') navigate('/expenses');
                                                else if (row.projectId) navigate(`/projects/${row.projectId}`);
                                                else navigate('/reports');
                                            }}
                                            className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-soft)] focus-visible:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]"
                                        >
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{ACTIVITY_LABEL[row.kind]}</span>
                                                <span className="flex flex-wrap items-center gap-x-2">
                                                    <span className="truncate text-sm font-semibold text-[var(--text)]">{row.counterparty}</span>
                                                    {row.isCompanyLevel && <StatusPill label="Company-level" tone="neutral" />}
                                                    {showStatus && <StatusPill label={row.statusLabel} tone={row.statusTone} />}
                                                </span>
                                                <span className="block truncate text-xs text-[var(--text-muted)]">
                                                    {row.reference} · {row.projectName} · {row.occurredOn ? formatDate(row.occurredOn) : 'Date not set'}
                                                </span>
                                            </span>
                                            <span className={`shrink-0 text-sm font-semibold tabular-nums ${row.statusLabel === 'Cancelled' ? 'text-[var(--text-muted)] line-through' : ACTIVITY_AMOUNT_TONE[row.kind]}`} title={formatINR(row.amount)}>
                                                {sign}{formatCompactINR(row.amount)}
                                            </span>
                                            <ChevronRight className="hidden h-4 w-4 shrink-0 text-[var(--text-subtle)] sm:block" aria-hidden="true" />
                                        </button>
                                    </li>
                                );
                            })}
                        </ol>
                    )}
                </SectionCard>
            </div>

            {/* 5. Trend, and flat sales for property development only */}
            <div className={`grid items-start gap-4 ${showFlatSales ? 'lg:grid-cols-2' : ''}`}>
                <SectionCard
                    title="Monthly income & expenses"
                    subtitle={isAllProjectsView ? 'Last 6 months, all projects' : 'Last 6 months, this project'}
                    action={<CardLink onClick={() => navigate(scopedPath('/reports'))}>View report</CardLink>}
                >
                    <button
                        type="button"
                        onClick={() => setChartOpen((v) => !v)}
                        aria-expanded={chartOpen}
                        className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold text-[var(--primary-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] sm:hidden"
                    >
                        {chartOpen ? 'Hide chart' : 'Show chart'}
                        <ChevronRight className={`h-4 w-4 transition-transform ${chartOpen ? 'rotate-90' : ''}`} aria-hidden="true" />
                    </button>
                    <div className={chartOpen ? '' : 'hidden sm:block'}>
                    {loadingDashboard ? (
                        <div className="p-5" aria-busy="true" aria-label="Loading monthly chart">
                            <div className="flex h-44 items-end gap-3">
                                {['35%', '60%', '45%', '80%', '55%', '70%'].map((h, i) => <div key={i} className="flex-1" style={{ height: h }}><SkeletonRow className="h-full w-full rounded-t-lg" /></div>)}
                            </div>
                        </div>
                    ) : (
                        <div className="p-4 sm:p-5">
                            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                                <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[var(--accent-light)]" />Invoiced</span>
                                <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[var(--chart-2)]" />Payments received</span>
                                <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[var(--chart-3)]" />Expenses</span>
                            </div>
                            {maxMonthlyValue === 0 && (
                                <p className="mb-3 text-xs text-[var(--text-muted)]">No invoices, payments received or expenses recorded in the last six months.</p>
                            )}
                            <div className="flex gap-3">
                                <div className="hidden h-48 w-14 shrink-0 flex-col justify-between pb-6 pt-1 text-right text-xs tabular-nums text-[var(--text-muted)] sm:flex" aria-hidden="true">
                                    {(maxMonthlyValue > 0 ? [maxMonthlyValue, maxMonthlyValue / 2, 0] : [0]).map((tick, index) => (
                                        <span key={index} title={formatINR(tick)}>{formatCompactINR(tick)}</span>
                                    ))}
                                </div>
                                <div className="relative flex h-48 min-w-0 flex-1 items-end gap-2 sm:gap-3">
                                    <span className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-[var(--border)]" aria-hidden="true" />
                                    <span className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--border)]" aria-hidden="true" />
                                    <span className="pointer-events-none absolute inset-x-0 bottom-6 border-t border-[var(--border)]" aria-hidden="true" />
                                    {monthlyChartData.map((entry) => {
                                        const h = (v: number) => (maxMonthlyValue > 0 ? (v / maxMonthlyValue) * 100 : 0);
                                        return (
                                            <div key={entry.month} className="z-[1] flex h-full min-w-0 flex-1 flex-col items-center gap-2">
                                                <div role="img" className="flex h-[calc(100%-1.5rem)] w-full items-end justify-center gap-0.5 sm:gap-1" aria-label={`${chartMonthLabel(entry.month)}: invoiced ${formatINR(entry.billed)}, payments received ${formatINR(entry.collected)}, expenses ${formatINR(entry.expenses)}`}>
                                                    <span className="block w-1/3 rounded-t-md bg-[var(--accent-light)]" style={{ height: `${h(entry.billed)}%` }} title={`Invoiced ${formatINR(entry.billed)}`} />
                                                    <span className="block w-1/3 rounded-t-md bg-[var(--chart-2)]" style={{ height: `${h(entry.collected)}%` }} title={`Payments received ${formatINR(entry.collected)}`} />
                                                    <span className="block w-1/3 rounded-t-md bg-[var(--chart-3)]" style={{ height: `${h(entry.expenses)}%` }} title={`Expenses ${formatINR(entry.expenses)}`} />
                                                </div>
                                                <span className="text-xs font-medium uppercase tracking-wide text-[var(--text-muted)]">{chartMonthLabel(entry.month)}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    )}
                    </div>
                </SectionCard>

                {showFlatSales && flatSales && (
                    <FlatSalesCard flatSales={flatSales} loading={loadingDashboard} onOpen={() => navigate('/client-receipts')} />
                )}
            </div>

            {/* 6. Company result: all-projects view only. Office & general expenses are never part of a project. */}
            {isAllProjectsView && !loadingDashboard && dashboard && dashboard.companyOverhead !== undefined && (
                <CompanyResultSummary figures={dashboard} />
            )}
        </div>
    );
}

function ProjectOverview({ summary, valueLabel, value, progress, projectType, flags }: {
    summary: DashboardProjectSummary;
    valueLabel: string;
    value: number;
    progress: ProjectProgressSummary | undefined;
    projectType: string | null;
    flags: string[];
}) {
    const pct = typeof progress?.progressPercent === 'number' ? Math.max(0, Math.min(100, progress.progressPercent)) : null;
    return (
        <div className="grid gap-5 p-4 lg:grid-cols-2">
            <div className="space-y-4">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    <div className="min-w-0">
                        <dt className="text-xs text-[var(--text-muted)]">{valueLabel}</dt>
                        <dd className="mt-0.5 font-semibold tabular-nums text-[var(--text)]" title={formatINR(value)}>{value > 0 ? formatCompactINR(value) : 'Not set'}</dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-xs text-[var(--text-muted)]">Expected completion</dt>
                        <dd className="mt-0.5 font-semibold text-[var(--text)]">{summary.expectedEndDate ? formatDate(summary.expectedEndDate) : 'Not set'}</dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-xs text-[var(--text-muted)]">Project type</dt>
                        <dd className="mt-0.5 truncate font-semibold text-[var(--text)]">{projectType || 'General'}</dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-xs text-[var(--text-muted)]">Current stage</dt>
                        <dd className="mt-0.5 truncate font-semibold text-[var(--text)]">{progress?.currentStageName ?? 'Not set'}</dd>
                    </div>
                </dl>
                {pct !== null ? (
                    <div>
                        <div className="flex items-center justify-between text-sm"><span className="font-medium text-[var(--text)]">Construction progress</span><span className="font-semibold tabular-nums text-[var(--text)]">{pct}%</span></div>
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Construction progress">
                            <div className={`h-full rounded-full ${pct >= 80 ? 'bg-[var(--success)]' : 'bg-[var(--primary)]'}`} style={{ width: `${pct}%` }} />
                        </div>
                    </div>
                ) : (
                    <p className="text-sm text-[var(--text-muted)]">No construction progress recorded yet.</p>
                )}
                {flags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">{flags.map((flag) => <StatusPill key={flag} label={flag} tone="warning" />)}</div>
                )}
            </div>
            <BudgetMeter budget={summary.projectBudget} spent={summary.expenses} utilization={summary.budgetUtilization ?? null} />
        </div>
    );
}

/** One budget bar: how much of the budget the project's expenses have used. */
function BudgetMeter({ budget, spent, utilization }: { budget: number; spent: number; utilization: number | null }) {
    if (!(budget > 0)) {
        return (
            <p className="self-start rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] px-3 py-3 text-sm text-[var(--text-muted)]">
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
        <div className="self-start rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3.5">
            <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-[var(--text)]">Budget used</span>
                <span className={`font-semibold tabular-nums ${over ? 'text-[var(--danger-fg)]' : 'text-[var(--text)]'}`}>{pct.toFixed(1)}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]" role="progressbar" aria-valuenow={Math.round(clamped)} aria-valuemin={0} aria-valuemax={100} aria-label="Budget used">
                <div className={`h-full rounded-full ${barTone}`} style={{ width: `${clamped}%` }} />
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div><dt className="text-[var(--text-muted)]">Budget</dt><dd className="mt-0.5 font-semibold tabular-nums text-[var(--text)]" title={formatINR(budget)}>{formatCompactINR(budget)}</dd></div>
                <div><dt className="text-[var(--text-muted)]">Spent</dt><dd className="mt-0.5 font-semibold tabular-nums text-[var(--text)]" title={formatINR(spent)}>{formatCompactINR(spent)}</dd></div>
                <div><dt className="text-[var(--text-muted)]">{over ? 'Over by' : 'Remaining'}</dt><dd className={`mt-0.5 font-semibold tabular-nums ${over ? 'text-[var(--danger-fg)]' : 'text-[var(--text)]'}`} title={formatINR(Math.abs(remaining))}>{formatCompactINR(Math.abs(remaining))}</dd></div>
            </dl>
        </div>
    );
}
