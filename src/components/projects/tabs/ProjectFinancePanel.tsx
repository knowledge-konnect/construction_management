import { AppButton, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { formatINR } from '@/lib/utils';
import { getProject, type ProjectRecord } from '@/services/project.service';
import { listInvestorContributions, listProjectExpensePayments, listProjectExpenses, listProjectInvestors, listProjectReceipts } from '@/services/projectCost.service';
import { ArrowUpRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ProjectMaterialReceiptPanel } from './ProjectMaterialReceiptPanel';
import { ProjectExpensePanel } from './ProjectExpensePanel';
import { ProjectReceiptPanel } from './ProjectReceiptPanel';
import { ProjectInvestorsPanel } from './ProjectInvestorsPanel';

export function ProjectFinancePanel({
    projectId,
    customerMobile,
    projectName,
    contractValue = 0,
    projectBudget = 0,
    onManageExpenses,
    onManageInvoices,
    onManageReceipts,
}: {
    projectId: string;
    customerMobile?: string | null;
    projectName?: string;
    contractValue?: number | null;
    projectBudget?: number | null;
    onManageExpenses: () => void;
    onManageInvoices: () => void;
    onManageReceipts: () => void;
}) {
    const [loading, setLoading] = useState(true);
    const [summary, setSummary] = useState({
        businessModel: 'contract_construction' as NonNullable<ProjectRecord['businessModel']>,
        projectBudget: 0,
        hasProjectBudget: false,
        actualCost: 0,
        customerCollections: 0,
        supplierPayments: 0,
        hasInvestors: false,
        investorFunding: 0,
        budgetRemaining: 0,
        budgetUtilization: 0,
        netCashFlow: 0,
    });

    useEffect(() => {
        let active = true;

        const load = async () => {
            setLoading(true);
            try {
                const [projectRow, expenseRows, receiptRows, investorRows] = await Promise.all([
                    getProject(projectId),
                    listProjectExpenses(projectId),
                    listProjectReceipts(projectId),
                    listProjectInvestors(projectId),
                ]);

                const contributionLists = await Promise.all(investorRows.map(async (investor) => listInvestorContributions(investor.id)));
                const expensePaymentLists = await Promise.all(expenseRows.map(async (expense) => listProjectExpensePayments(expense.id)));
                const investorFunding = contributionLists.flat().reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
                const supplierPayments = expensePaymentLists
                    .flat()
                    .filter((row) => !row.voidedAt)
                    .reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
                const actualCost = expenseRows.filter((row) => row.status !== 'void').reduce((sum, row) => sum + Number(row.billAmount ?? 0), 0);
                const customerCollections = receiptRows.filter((row) => !row.voidedAt).reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
                const projectBudgetValue = Number(projectRow?.budgetAmount ?? projectBudget ?? 0);
                const businessModel = projectRow?.businessModel ?? 'contract_construction';
                const hasProjectBudget = projectRow?.budgetAmount !== null && projectRow?.budgetAmount !== undefined;
                const budgetRemaining = projectBudgetValue - actualCost;
                const budgetUtilization = projectBudgetValue > 0 ? (actualCost / projectBudgetValue) * 100 : 0;
                const netCashFlow = customerCollections - actualCost;

                if (!active) return;
                setSummary({
                    businessModel,
                    projectBudget: projectBudgetValue,
                    hasProjectBudget,
                    actualCost,
                    customerCollections,
                    supplierPayments,
                    hasInvestors: investorRows.length > 0,
                    investorFunding,
                    budgetRemaining,
                    budgetUtilization,
                    netCashFlow,
                });
            } catch (error) {
                console.error('Could not load project financial summary.', error);
                if (!active) return;
                setSummary({
                    businessModel: 'contract_construction',
                    projectBudget: 0,
                    hasProjectBudget: false,
                    actualCost: 0,
                    customerCollections: 0,
                    supplierPayments: 0,
                    hasInvestors: false,
                    investorFunding: 0,
                    budgetRemaining: 0,
                    budgetUtilization: 0,
                    netCashFlow: 0,
                });
            } finally {
                if (active) setLoading(false);
            }
        };

        void load();
        return () => {
            active = false;
        };
    }, [projectId, contractValue, projectBudget]);

    const actualCost = summary.actualCost;
    const budgetRemaining = summary.projectBudget - actualCost;
    const budgetUtilization = summary.projectBudget > 0 ? (actualCost / summary.projectBudget) * 100 : 0;
    const showBudget = summary.hasProjectBudget || summary.businessModel !== 'material_supply';
    const showInvestorFunding = summary.hasInvestors || summary.businessModel === 'property_development';
    const showNetCashFlow = summary.businessModel !== 'material_supply';

    const financialSummaryCards = [
        ...(showBudget ? [{ label: 'Project budget', value: formatINR(summary.projectBudget) }] : []),
        { label: 'Actual expenses', value: formatINR(summary.actualCost) },
        { label: 'Actual customer receipts', value: formatINR(summary.customerCollections) },
        { label: 'Actual supplier payments', value: formatINR(summary.supplierPayments) },
        ...(showInvestorFunding ? [{ label: 'Investor contributions', value: formatINR(summary.investorFunding) }] : []),
        ...(showNetCashFlow ? [{ label: 'Net cash flow', value: formatINR(summary.netCashFlow) }] : []),
    ];

    return (
        <div className="space-y-6">
            <PremiumCard className="p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-base font-semibold text-[var(--text)]">Financial summary</p>
                    <div className="flex flex-wrap gap-2">
                        <AppButton variant="secondary" onClick={onManageInvoices}>Open Invoices</AppButton>
                        <AppButton variant="secondary" onClick={onManageReceipts}>Open Receipts</AppButton>
                    </div>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-6">
                    {financialSummaryCards.map((item) => (
                        <div key={item.label} className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">{item.label}</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{loading ? '…' : item.value}</p>
                        </div>
                    ))}
                </div>
                <div className="mt-4 grid gap-3 lg:grid-cols-2">
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Budget remaining</p>
                        <p className="mt-2 text-base font-semibold text-[var(--text)]">{loading ? '…' : formatINR(budgetRemaining)}</p>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Supplier payments settled</p>
                        <p className="mt-2 text-base font-semibold text-[var(--text)]">{loading ? '…' : formatINR(summary.supplierPayments)}</p>
                    </div>
                </div>
                <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Budget status</p>
                            <p className="mt-1 text-sm text-[var(--text-secondary)]">{loading ? 'Loading budget summary…' : `${formatINR(Math.max(budgetRemaining, 0))} remaining against the project budget`}</p>
                        </div>
                        <StatusPill label={budgetRemaining >= 0 ? 'On track' : 'Over budget'} tone={budgetRemaining >= 0 ? 'success' : 'warning'} />
                    </div>
                    <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--border)]">
                        <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${summary.projectBudget > 0 ? Math.max(6, Math.min(100, budgetUtilization)) : 0}%` }} />
                    </div>
                    <p className="mt-2 text-xs text-[var(--text-muted)]">Budget utilization: {loading ? '…' : `${Math.min(100, Math.max(0, Math.round(budgetUtilization)))}%`}</p>
                </div>
            </PremiumCard>

            <PremiumCard className="p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                        <p className="text-sm font-semibold text-[var(--text)]">Supplier expenses</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                            <span className="rounded-md border border-[var(--border)] bg-[var(--surface-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">Read-only</span>
                            <span className="rounded-md border border-[var(--border)] bg-[var(--surface-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">Project records only</span>
                        </div>
                    </div>
                    <AppButton variant="secondary" onClick={onManageExpenses}>
                        <ArrowUpRight className="h-4 w-4" />
                        Open Expenses
                    </AppButton>
                </div>
                <ProjectExpensePanel projectId={projectId} readOnly />
            </PremiumCard>

            <PremiumCard className="p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                        <p className="text-sm font-semibold text-[var(--text)]">Customer receipts</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                            <span className="rounded-md border border-[var(--border)] bg-[var(--surface-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">Read-only</span>
                            <span className="rounded-md border border-[var(--border)] bg-[var(--surface-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">Project records only</span>
                        </div>
                    </div>
                    <AppButton variant="secondary" onClick={onManageReceipts}>
                        <ArrowUpRight className="h-4 w-4" />
                        Open Reports
                    </AppButton>
                </div>
                <ProjectReceiptPanel projectId={projectId} customerMobile={customerMobile} projectName={projectName} readOnly />
            </PremiumCard>

            <PremiumCard className="p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                        <p className="text-sm font-semibold text-[var(--text)]">Procurement and delivery</p>
                    </div>
                    <span className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)]">
                        Commitment only
                    </span>
                </div>
                <ProjectMaterialReceiptPanel projectId={projectId} />
            </PremiumCard>

            <PremiumCard className="p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                        <p className="text-sm font-semibold text-[var(--text)]">Investors and contributions</p>
                        <p className="text-xs text-[var(--text-muted)]">Investor funding linked to this project.</p>
                    </div>
                    <span className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)]">
                        Project-scoped module
                    </span>
                </div>
                <ProjectInvestorsPanel projectId={projectId} />
            </PremiumCard>
        </div>
    );
}
