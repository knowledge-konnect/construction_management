import CompanyResultPanel from '@/components/CompanyResultPanel';
import { InlineLoader, SkeletonLoader } from '@/components/loading/Loaders';
import { AppButton, PageHeader, PremiumCard, StatCard, StatusPill } from '@/components/ui/DesignSystem';
import { formatDate, formatINR } from '@/lib/utils';
import { listProjects, type ProjectRecord } from '@/services/project.service';
import {
    getCollectionsReport,
    getCompanyExpensesReport,
    getCompanySummary,
    getExpensesReport,
    getProjectsReport,
    getSupplierOutstandingReport,
    type CollectionReportRow,
    type CompanyExpensesReport,
    type CompanySummary,
    type ExpenseReportRow,
    type ProjectReportRow,
} from '@/services/report.service';
import { Download, Filter, RefreshCcw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

function toCsv(rows: Array<Array<string | number>>) {
    return rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
}

export default function ReportsPage() {
    const [searchParams, setSearchParams] = useSearchParams();
    const [projects, setProjects] = useState<ProjectRecord[]>([]);
    const [projectRows, setProjectRows] = useState<ProjectReportRow[]>([]);
    const [expenses, setExpenses] = useState<ExpenseReportRow[]>([]);
    const [receipts, setReceipts] = useState<CollectionReportRow[]>([]);
    const [outstanding, setOutstanding] = useState<any[]>([]);
    const [summary, setSummary] = useState<CompanySummary | null>(null);
    const [companyExpenses, setCompanyExpenses] = useState<CompanyExpensesReport | null>(null);
    const [resultPeriod, setResultPeriod] = useState('All dates');

    const [projectId, setProjectId] = useState(searchParams.get('projectId') ?? '');
    const [status, setStatus] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const load = async () => {
        setLoading(true);
        setError(null);

        const filters = {
            projectId: projectId || undefined,
            status: status || undefined,
            from: from || undefined,
            to: to || undefined,
        };

        const [projectList, projectReport, expenseReport, collectionReport, outstandingReport, companySummary, companyExpenseReport] = await Promise.all([
            listProjects(),
            getProjectsReport(filters),
            getExpensesReport(filters),
            getCollectionsReport(filters),
            getSupplierOutstandingReport(projectId || undefined),
            getCompanySummary({ from: filters.from, to: filters.to, projectId: filters.projectId }),
            // Overhead belongs to no project, so it is loaded only for the all-projects view.
            projectId ? null : getCompanyExpensesReport({ from: filters.from, to: filters.to }),
        ]);

        setProjects(projectList);
        setProjectRows(projectReport);
        setExpenses(expenseReport.expenses);
        setReceipts(collectionReport.receipts);
        setOutstanding(outstandingReport.outstanding);
        setSummary(companySummary);
        setCompanyExpenses(companyExpenseReport);
        setResultPeriod(from || to ? `${from ? formatDate(from) : 'Start'} to ${to ? formatDate(to) : 'today'}` : 'All dates');

        if (!companySummary || (!projectId && !companyExpenseReport)) setError('Some report data could not be loaded right now.');
        setLoading(false);
    };

    useEffect(() => { void load(); }, []); // load once on mount; subsequent loads are triggered by Apply filters button

    useEffect(() => {
        const fromQuery = searchParams.get('projectId') ?? '';
        if (fromQuery !== projectId) {
            setProjectId(fromQuery);
            // Trigger a load when the project filter arrives from the URL (e.g. navigating from dashboard)
            void load();
        }
    }, [searchParams]);

    useEffect(() => {
        const next = new URLSearchParams(searchParams);
        if (projectId) next.set('projectId', projectId);
        else next.delete('projectId');
        setSearchParams(next, { replace: true });
    }, [projectId]);

    const totals = useMemo(() => {
        const expenseTotal = expenses.filter((row) => row.status !== 'void').reduce((sum, row) => sum + Number(row.bill_amount ?? 0), 0);
        const receiptTotal = receipts.filter((row) => !row.voided_at).reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
        const outstandingTotal = outstanding.reduce((sum, row) => sum + Number(row.outstandingAmount ?? 0), 0);
        return { expenseTotal, receiptTotal, outstandingTotal };
    }, [expenses, receipts, outstanding]);

    const financialHealth = useMemo(() => {
        const contractTotal = projectRows.reduce((sum, row) => sum + Number(row.contract_amount ?? 0), 0);
        const budgetTotal = projectRows.reduce((sum, row) => sum + (Number(row.budget_amount ?? 0) || 0), 0);
        const remainingBudget = budgetTotal > 0 ? budgetTotal - totals.expenseTotal : 0;
        const budgetOverrun = budgetTotal > 0 ? Math.max(0, totals.expenseTotal - budgetTotal) : 0; // no budget entered, so nothing to compare with
        const collectionGap = Math.max(0, contractTotal - totals.receiptTotal);
        return {
            contractTotal,
            budgetTotal,
            remainingBudget,
            budgetOverrun,
            collectionGap,
            utilizationPct: budgetTotal > 0 ? Math.round((totals.expenseTotal / budgetTotal) * 100) : 0,
        };
    }, [projectRows, totals.expenseTotal, totals.receiptTotal]);

    const followUps = useMemo(() => {
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const inFiveDays = new Date(today);
        inFiveDays.setDate(inFiveDays.getDate() + 5);

        // Only this report has what is still to be paid on each bill
        const supplier = outstanding
            .filter((row) => Number(row.outstandingAmount ?? 0) > 0)
            .map((row) => {
                const dueDate = row.due_date ? new Date(row.due_date) : null;
                const outstandingAmount = Number(row.outstandingAmount ?? 0);
                const overdue = dueDate ? dueDate < today : false;
                const dueSoon = dueDate ? dueDate >= today && dueDate <= inFiveDays : false;
                return {
                    id: row.id,
                    type: 'supplier' as const,
                    label: row.supplier_name || row.supplier_bill_number || 'Supplier payment',
                    amount: outstandingAmount,
                    dueDate: row.due_date || null,
                    urgency: overdue ? 'Overdue' : dueSoon ? 'Due soon' : 'Upcoming',
                };
            })
            .sort((a, b) => Number(new Date(a.dueDate || '9999-12-31')) - Number(new Date(b.dueDate || '9999-12-31')));

        const client = projectRows
            .map((row) => {
                const received = receipts
                    .filter((receipt) => receipt.project_id === row.id && !receipt.voided_at)
                    .reduce((sum, receipt) => sum + Number(receipt.amount ?? 0), 0);
                const pending = Math.max(0, Number(row.contract_amount ?? 0) - received);
                if (pending <= 0) return null;
                const dueDate = row.expected_end_date ?? null;
                const due = dueDate ? new Date(dueDate) : null;
                const overdue = due ? due < today : false;
                const dueSoon = due ? due >= today && due <= inFiveDays : false;
                return {
                    id: row.id,
                    type: 'client' as const,
                    label: row.name,
                    amount: pending,
                    dueDate,
                    urgency: overdue ? 'Overdue' : dueSoon ? 'Due soon' : 'Upcoming',
                };
            })
            .filter((row): row is NonNullable<typeof row> => !!row)
            .sort((a, b) => Number(new Date(a.dueDate || '9999-12-31')) - Number(new Date(b.dueDate || '9999-12-31')));

        return {
            supplier: supplier.slice(0, 6),
            client: client.slice(0, 6),
        };
    }, [expenses, projectRows, receipts]);

    const handleExport = () => {
        const csvRows: Array<Array<string | number>> = [
            ['Section', 'Reference', 'Date', 'Value', 'Status'],
            ...projectRows.map((row) => ['Project', row.project_number ?? row.name ?? '-', row.start_date ?? row.created_at ?? '-', Number(row.contract_amount ?? 0), row.status ?? '-']),
            ...expenses.map((row) => ['Expense', row.supplier_bill_number ?? row.description ?? '-', row.bill_date ?? row.created_at ?? '-', Number(row.bill_amount ?? 0), row.status ?? '-']),
            ...receipts.map((row) => ['Payment received', row.receipt_number ?? '-', row.received_date ?? row.created_at ?? '-', Number(row.amount ?? 0), row.voided_at ? 'cancelled' : 'received']),
            ...(companyExpenses?.expenses ?? []).map((row) => ['Office & General expense', row.description || row.category, row.expenseDate, row.amount, row.status]),
        ];

        const blob = new Blob([toCsv(csvRows)], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'reports-export.csv';
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-6">
            <PageHeader
                title="Reports"
                description={loading ? <InlineLoader label="Refreshing report data…" /> : undefined}
                actions={
                    <div className="flex items-center gap-2">
                        <AppButton variant="secondary" onClick={() => void load()}>
                            <RefreshCcw className="h-4 w-4" />
                            Refresh
                        </AppButton>
                        <AppButton onClick={handleExport}>
                            <Download className="h-4 w-4" />
                            Export CSV
                        </AppButton>
                    </div>
                }
            />

            {error && <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-fg)]">{error}</div>}

            <PremiumCard className="p-5">
                <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[var(--text)]"><Filter className="h-4 w-4" /> Filters</div>
                <div className="grid gap-3 md:grid-cols-4">
                    <label className="block">
                        <span className="mb-1 block text-xs text-[var(--text-muted)]">Project</span>
                        <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]">
                            <option value="">All projects</option>
                            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                        </select>
                    </label>
                    <label className="block">
                        <span className="mb-1 block text-xs text-[var(--text-muted)]">Status</span>
                        <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]">
                            <option value="">All</option>
                            <option value="planned">Planned</option>
                            <option value="in_progress">In progress</option>
                            <option value="on_hold">On hold</option>
                            <option value="completed">Completed</option>
                            <option value="cancelled">Cancelled</option>
                        </select>
                    </label>
                    <label className="block">
                        <span className="mb-1 block text-xs text-[var(--text-muted)]">From</span>
                        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]" />
                    </label>
                    <label className="block">
                        <span className="mb-1 block text-xs text-[var(--text-muted)]">To</span>
                        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]" />
                    </label>
                </div>
                <div className="mt-4">
                    <AppButton onClick={() => void load()} loading={loading} loadingText="Applying filters…">Apply filters</AppButton>
                </div>
            </PremiumCard>

            <div className="grid gap-4 md:grid-cols-4">
                <Metric label="Accepted quotations" value={formatINR(summary?.quotationRevenue ?? 0)} />
                <Metric label="Project expenses" value={formatINR(summary?.expenseTotal ?? totals.expenseTotal)} />
                <Metric label="Payments received" value={formatINR(totals.receiptTotal)} />
                <Metric label="Pending to Supplier" value={formatINR(totals.outstandingTotal)} />
            </div>

            <div className="grid gap-4 md:grid-cols-4">
                <Metric label="Budgeted value" value={formatINR(financialHealth.budgetTotal)} />
                <Metric label="Budget remaining" value={formatINR(financialHealth.remainingBudget)} />
                <Metric label="Budget overrun" value={formatINR(financialHealth.budgetOverrun)} />
                <Metric label="Contract value left to receive" value={formatINR(financialHealth.collectionGap)} />
            </div>

            {summary && summary.companyOverhead !== undefined && <CompanyResultPanel figures={summary} periodLabel={resultPeriod} />}

            <PremiumCard className="p-5">
                <div className="flex items-center justify-between gap-2">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Budget vs actual</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Expense utilization against project budgets.</p>
                    </div>
                    <StatusPill
                        label={financialHealth.budgetTotal <= 0 ? 'No budget set' : financialHealth.budgetOverrun > 0 ? 'Over budget' : 'Within budget'}
                        tone={financialHealth.budgetTotal <= 0 ? 'neutral' : financialHealth.budgetOverrun > 0 ? 'warning' : 'success'}
                    />
                </div>
                {financialHealth.budgetTotal > 0 ? <>
                <div className="mt-4 h-3 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                    <div className={`h-full rounded-full ${financialHealth.utilizationPct > 100 ? 'bg-[var(--danger)]' : 'bg-[var(--primary)]'}`} style={{ width: `${Math.max(4, Math.min(financialHealth.utilizationPct, 100))}%` }} />
                </div>
                <p className="mt-2 text-xs text-[var(--text-muted)]">{financialHealth.utilizationPct}% of budget consumed by current expenses.</p>
                </> : <p className="mt-3 text-sm text-[var(--text-muted)]">Add the estimated cost in a project's Edit page to compare it with the expenses.</p>}
            </PremiumCard>

            <div className="grid gap-6 xl:grid-cols-2">
                <PremiumCard className="overflow-hidden">
                    <div className="border-b border-[var(--border)] px-5 py-4">
                        <h2 className="text-base font-semibold text-[var(--text)]">Contract value left to receive, by project</h2>
                    </div>
                    {followUps.client.length === 0 ? (
                        <div className="px-5 py-8 text-sm text-[var(--text-muted)]">Everything on the contracts is received.</div>
                    ) : (
                        <div className="divide-y divide-[var(--border)]">
                            {followUps.client.map((item) => (
                                <div key={item.id} className="flex items-center justify-between px-5 py-3">
                                    <div>
                                        <p className="text-sm font-semibold text-[var(--text)]">{item.label}</p>
                                        <p className="text-xs text-[var(--text-muted)]">Due {item.dueDate ? formatDate(item.dueDate) : 'date not set'}</p>
                                    </div>
                                    <div className="text-right">
                                        <p className="text-sm font-semibold text-[var(--text)]">{formatINR(item.amount)}</p>
                                        <StatusPill label={item.urgency} tone={item.urgency === 'Overdue' ? 'warning' : item.urgency === 'Due soon' ? 'info' : 'neutral'} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </PremiumCard>

                <PremiumCard className="overflow-hidden">
                    <div className="border-b border-[var(--border)] px-5 py-4">
                        <h2 className="text-base font-semibold text-[var(--text)]">Supplier follow-ups</h2>
                    </div>
                    {followUps.supplier.length === 0 ? (
                        <div className="px-5 py-8 text-sm text-[var(--text-muted)]">No pending supplier follow-ups.</div>
                    ) : (
                        <div className="divide-y divide-[var(--border)]">
                            {followUps.supplier.map((item) => (
                                <div key={item.id} className="flex items-center justify-between px-5 py-3">
                                    <div>
                                        <p className="text-sm font-semibold text-[var(--text)]">{item.label}</p>
                                        <p className="text-xs text-[var(--text-muted)]">Due {item.dueDate ? formatDate(item.dueDate) : 'date not set'}</p>
                                    </div>
                                    <div className="text-right">
                                        <p className="text-sm font-semibold text-[var(--text)]">{formatINR(item.amount)}</p>
                                        <StatusPill label={item.urgency} tone={item.urgency === 'Overdue' ? 'warning' : item.urgency === 'Due soon' ? 'info' : 'neutral'} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </PremiumCard>
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
                <PremiumCard className="overflow-hidden">
                    <div className="border-b border-[var(--border)] px-5 py-4">
                        <h2 className="text-base font-semibold text-[var(--text)]">Projects ({projectRows.length})</h2>
                    </div>
                    {loading ? (
                        <div className="px-5 py-4"><SkeletonLoader variant="table" rows={4} /></div>
                    ) : projectRows.length === 0 ? (
                        <div className="px-5 py-8 text-sm text-[var(--text-muted)]">No projects for selected filters.</div>
                    ) : (
                        <div className="divide-y divide-[var(--border)]">
                            {projectRows.slice(0, 8).map((row) => (
                                <div key={row.id} className="flex items-center justify-between px-5 py-3">
                                    <div>
                                        <p className="text-sm font-semibold text-[var(--text)]">{row.name}</p>
                                        <p className="text-xs text-[var(--text-muted)]">{row.project_number}</p>
                                    </div>
                                    <div className="text-right">
                                        <p className="text-sm font-semibold text-[var(--text)]">{formatINR(Number(row.contract_amount ?? 0))}</p>
                                        <StatusPill label={String(row.status ?? 'planned').replace('_', ' ')} tone={row.status === 'completed' ? 'success' : row.status === 'on_hold' ? 'warning' : 'info'} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </PremiumCard>

                <PremiumCard className="overflow-hidden">
                    <div className="border-b border-[var(--border)] px-5 py-4">
                        <h2 className="text-base font-semibold text-[var(--text)]">Payments received ({receipts.length})</h2>
                    </div>
                    {loading ? (
                        <div className="px-5 py-4"><SkeletonLoader variant="table" rows={4} /></div>
                    ) : receipts.length === 0 ? (
                        <div className="px-5 py-8 text-sm text-[var(--text-muted)]">No payments received for selected filters.</div>
                    ) : (
                        <div className="divide-y divide-[var(--border)]">
                            {receipts.slice(0, 8).map((row) => (
                                <div key={row.id} className="flex items-center justify-between px-5 py-3">
                                    <div>
                                        <p className="text-sm font-semibold text-[var(--text)]">{row.receipt_number ?? 'Receipt'}</p>
                                        <p className="text-xs text-[var(--text-muted)]">{row.received_date ? formatDate(row.received_date) : 'Date not set'}</p>
                                    </div>
                                    <p className="text-sm font-semibold text-[var(--text)]">{formatINR(Number(row.amount ?? 0))}</p>
                                </div>
                            ))}
                        </div>
                    )}
                </PremiumCard>
            </div>

            {companyExpenses && (
                <PremiumCard className="overflow-hidden">
                    <div className="border-b border-[var(--border)] px-5 py-4">
                        <h2 className="text-base font-semibold text-[var(--text)]">Office expenses by category</h2>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">
                            {formatINR(companyExpenses.summary.total)} in total, {formatINR(companyExpenses.summary.unpaid)} still to pay.
                        </p>
                    </div>
                    {companyExpenses.byCategory.length === 0 ? (
                        <div className="px-5 py-8 text-sm text-[var(--text-muted)]">No office & general expenses for selected filters.</div>
                    ) : (
                        <div className="divide-y divide-[var(--border)]">
                            {companyExpenses.byCategory.map((row) => (
                                <div key={row.category} className="flex items-center justify-between px-5 py-3 text-sm">
                                    <p className="font-semibold text-[var(--text)]">{row.category}</p>
                                    <p className="font-semibold tabular-nums text-[var(--text)]">{formatINR(row.amount)}</p>
                                </div>
                            ))}
                        </div>
                    )}
                </PremiumCard>
            )}
        </div>
    );
}

function Metric({ label, value }: { label: string; value: string }) {
    return (
        <StatCard
            label={label}
            value={value}
            sub="Updated from current report filters"
        />
    );
}
