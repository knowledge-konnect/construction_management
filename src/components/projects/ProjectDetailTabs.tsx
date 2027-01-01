import ConfirmDialog from '@/components/ConfirmDialog';
import ProjectMoneyNumbers from '@/components/projects/ProjectMoneyNumbers';
import ProjectNextSteps from '@/components/projects/ProjectNextSteps';
import ProjectPeopleCard from '@/components/projects/ProjectPeopleCard';
import SitePhotos from '@/components/projects/SitePhotos';
import SourceQuotationCard from '@/components/projects/SourceQuotationCard';
import { ProjectInvestorsPanel } from '@/components/projects/tabs/ProjectInvestorsPanel';
import DataTable, { CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import RowMenu from '@/components/ui/RowMenu';
import { AppButton, EmptyState, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { BUSINESS_MODEL_OPTIONS, calculateProjectedMargin } from '@/lib/businessModels';
import { type FlatBilling } from '@/lib/flatBilling';
import { type Quotation } from '@/lib/models';
import { safeHttpUrl } from '@/lib/safeUrl';
import { computeStageProgress } from '@/lib/stageProgress';
import { todayISODate } from '@/lib/defaults';
import { formatDate, formatINR } from '@/lib/utils';
import { getDocument } from '@/services/document.service';
import { listFlatBillings } from '@/services/flatBilling.service';
import { listSitePhotos, type SitePhoto } from '@/services/siteUpdates.service';
import { listParties, type PartyRecord } from '@/services/party.service';
import { getProject, updateProject, type ProjectRecord } from '@/services/project.service';
import {
    cancelPurchaseOrderResult,
    createMaterialReceiptResult,
    createProjectAttachmentResult,
    createProjectProgressUpdate,
    createProjectStageResult,
    createPurchaseOrderResult,
    deleteMaterialReceipt,
    deleteProjectAttachment,
    deleteProjectProgressUpdate,
    deleteProjectStageResult,
    listMaterialReceipts,
    listProjectAttachments,
    listProjectExpenses,
    listProjectInvestors,
    listProjectProgressUpdates,
    listProjectReceipts,
    listProjectStages,
    listPurchaseOrdersForProject,
    updateProjectProgressUpdate,
    updateProjectStageResult,
    updatePurchaseOrderStatus,
    type MaterialReceiptRecord,
    type ProjectAttachmentRecord,
    type ProjectExpenseRecord,
    type ProjectProgressUpdateRecord,
    type ProjectProgressVisibility,
    type ProjectReceiptRecord,
    type ProjectStageRecord,
    type ProjectStageStatus,
    type PurchaseOrderRecord
} from '@/services/projectCost.service';
import {
    createProjectUnitResult,
    deleteProjectUnitResult,
    listProjectUnits,
    updateProjectUnitResult,
    type ProjectUnitRecord,
    type ProjectUnitShareType,
    type ProjectUnitStatus,
    type ProjectUnitSummary,
} from '@/services/projectUnit.service';
import { getProjectFinancials } from '@/services/report.service';
import { paymentMethodLabel } from '@/lib/paymentMethods';
import { activeReceiptTotal, fourNumbers } from '@/lib/financeDisplay';
import { ArrowUpRight, CalendarClock, FileText, FolderKanban, Link2, Pencil, Plus, RefreshCcw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const stageStatuses: ProjectStageStatus[] = ['pending', 'in_progress', 'completed', 'on_hold', 'skipped'];
const progressVisibilityStatuses: ProjectProgressVisibility[] = ['draft', 'published'];

const inputClass = 'w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]';
const labelClass = 'mb-1.5 block text-sm font-medium text-[var(--text-secondary)]';
const tableEditButtonClass = '!px-2.5 !py-1.5 !bg-[var(--surface-muted)] hover:!bg-[var(--border)] !border !border-[var(--border)]';
const tableDeleteButtonClass = '!px-2.5 !text-[var(--danger-fg)] !py-1.5 !bg-[var(--danger-soft)] hover:!bg-red-200 !border !border-[var(--danger-border)]';

const asInputDate = (value?: string | null) => (value ? value.slice(0, 10) : '');

const parseNumber = (value: string) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};

const parseOptionalNumber = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    return parseNumber(trimmed);
};

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
    return (
        <label className="block">
            <span className={labelClass}>{label}{required ? <span className="text-[var(--danger-fg)]"> *</span> : null}</span>
            {children}
        </label>
    );
}

export const projectTabs = [
    'Overview',
    'Progress',
    'Budget',
    'Inventory',
    'Documents',
    'People',
] as const;

export type ProjectTab = (typeof projectTabs)[number];

const stageStatusLabelMap: Record<ProjectStageStatus, string> = {
    pending: 'Not Started',
    in_progress: 'In Progress',
    completed: 'Completed',
    on_hold: 'On Hold',
    skipped: 'Skipped',
};

/** showMoney is false for staff: the server does not give them amounts, so nothing about money is asked for or shown. */
export function ProjectOverviewPanel({ project, showMoney = true, onChanged }: { project: ProjectRecord; showMoney?: boolean; onChanged: () => Promise<void> | void }) {
    const [error, setError] = useState<string | null>(null);
    const [landownerParty, setLandownerParty] = useState<PartyRecord | null>(null);
    const [materialSupplySnapshot, setMaterialSupplySnapshot] = useState<{
        orderValue: number | null;
        pendingDeliveryQuantity: number | null;
        deliveryStatus: string | null;
    }>({
        orderValue: null,
        pendingDeliveryQuantity: null,
        deliveryStatus: null,
    });
    const [projectProgress, setProjectProgress] = useState<{
        overallCompletion: number | null;
        completedStages: number;
        countedStages: number;
        currentStage: string | null;
        upcomingStages: string[];
        expectedCompletionDate: string | null;
    }>({
        overallCompletion: null,
        completedStages: 0,
        countedStages: 0,
        currentStage: null,
        upcomingStages: [],
        expectedCompletionDate: null,
    });
    const [recentActivity, setRecentActivity] = useState<Array<{
        id: string;
        label: string;
        description: string;
        date: string | null;
        tone: 'info' | 'success' | 'warning';
        href: string;
    }>>([]);

    useEffect(() => {
        let active = true;

        const load = async () => {
            setError(null);
            try {
                let nextLandowner: PartyRecord | null = null;
                let nextMaterialSupplySnapshot = {
                    orderValue: null as number | null,
                    pendingDeliveryQuantity: null as number | null,
                    deliveryStatus: null as string | null,
                };

                const [stages, expenseRows, receiptRows, progressUpdates] = await Promise.all([
                    listProjectStages(project.id),
                    showMoney ? listProjectExpenses(project.id) : [],
                    showMoney ? listProjectReceipts(project.id) : [],
                    listProjectProgressUpdates(project.id),
                ]);

                if (project.businessModel === 'property_development' && project.developmentArrangement === 'joint_development' && project.landownerPartyId) {
                    const parties = await listParties();
                    nextLandowner = parties.find((party) => party.id === project.landownerPartyId) ?? null;
                }

                if (showMoney && project.businessModel === 'material_supply') {
                    const [purchaseOrders, materialReceipts] = await Promise.all([
                        listPurchaseOrdersForProject(project.id),
                        listMaterialReceipts(project.id),
                    ]);

                    const orderValue = purchaseOrders.length > 0
                        ? purchaseOrders.reduce((sum, row) => sum + Number(row.totalAmount ?? 0), 0)
                        : null;

                    const totalOrderedQuantity = purchaseOrders.reduce(
                        (sum, purchaseOrder) => sum + purchaseOrder.lineItems.reduce((lineSum, line) => lineSum + Number(line.quantity ?? 0), 0),
                        0,
                    );

                    const totalAcceptedQuantity = materialReceipts.filter((receipt) => receipt.status === 'accepted').reduce(
                        (sum, receipt) => sum + receipt.lineItems.reduce((lineSum, line) => lineSum + Number(line.acceptedQuantity ?? 0), 0),
                        0,
                    );

                    const pendingDeliveryQuantity = purchaseOrders.length > 0
                        ? Math.max(totalOrderedQuantity - totalAcceptedQuantity, 0)
                        : null;

                    let deliveryStatus: string | null = null;
                    if (purchaseOrders.length > 0) {
                        if (pendingDeliveryQuantity === 0 && totalOrderedQuantity > 0) {
                            deliveryStatus = 'Completed';
                        } else if (totalAcceptedQuantity > 0) {
                            deliveryStatus = 'In progress';
                        } else {
                            deliveryStatus = 'Not started';
                        }
                    }

                    nextMaterialSupplySnapshot = {
                        orderValue,
                        pendingDeliveryQuantity,
                        deliveryStatus,
                    };
                }

                const orderedStages = [...stages].sort((left, right) => Number(left.sequenceNumber ?? 0) - Number(right.sequenceNumber ?? 0));
                const currentStage = orderedStages.find((row) => row.status === 'in_progress')
                    ?? orderedStages.find((row) => row.status === 'pending')
                    ?? orderedStages.find((row) => row.status === 'on_hold')
                    ?? null;
                const upcomingStages = orderedStages
                    .filter((row) => row.status !== 'completed' && row.status !== 'skipped')
                    .slice(0, 2)
                    .map((row) => row.name);
                // Same rule as the Projects list and the Execution tab: completed = 100%, skipped stages left out.
                const stageProgress = computeStageProgress(orderedStages);
                const overallCompletion = stageProgress.percent;
                const plannedCompletionStages = orderedStages
                    .filter((row) => row.plannedEndDate)
                    .sort((left, right) => new Date(left.plannedEndDate ?? 0).getTime() - new Date(right.plannedEndDate ?? 0).getTime());
                const expectedCompletionDate = project.expectedEndDate ?? (plannedCompletionStages.length > 0 ? plannedCompletionStages[plannedCompletionStages.length - 1].plannedEndDate ?? null : null);

                const activity = [
                    ...progressUpdates.slice(0, 3).map((update) => ({
                        id: `progress-${update.id}`,
                        label: update.title || 'Site update',
                        description: update.description || 'Progress update recorded.',
                        date: update.updateDate ?? update.updatedAt ?? update.createdAt ?? null,
                        tone: 'info' as const,
                        href: `?tab=Execution`,
                    })),
                    ...expenseRows.slice(0, 2).map((expense) => ({
                        id: `expense-${expense.id}`,
                        label: expense.supplierName || 'Expense',
                        description: `${expense.category || 'Expense'} • ${formatINR(Number(expense.billAmount ?? 0))}`,
                        date: expense.createdAt ?? null,
                        tone: 'warning' as const,
                        href: `?tab=Finance`,
                    })),
                    ...receiptRows.slice(0, 2).map((receipt) => ({
                        id: `receipt-${receipt.id}`,
                        label: receipt.receiptNumber || 'Payment received',
                        description: `${paymentMethodLabel(receipt.paymentMethod)} • ${formatINR(Number(receipt.amount ?? 0))}`,
                        date: receipt.receivedDate ?? receipt.createdAt ?? null,
                        tone: 'success' as const,
                        href: `?tab=Finance`,
                    })),
                ]
                    .sort((left, right) => {
                        const leftDate = left.date ? new Date(left.date).getTime() : 0;
                        const rightDate = right.date ? new Date(right.date).getTime() : 0;
                        return rightDate - leftDate;
                    })
                    .slice(0, 5);

                if (!active) return;
                setLandownerParty(nextLandowner);
                setMaterialSupplySnapshot(nextMaterialSupplySnapshot);
                setProjectProgress({
                    overallCompletion: overallCompletion,
                    completedStages: stageProgress.completedStages,
                    countedStages: stageProgress.countedStages,
                    currentStage: currentStage ? currentStage.name : null,
                    upcomingStages,
                    expectedCompletionDate,
                });
                setRecentActivity(activity);
            } catch (err) {
                console.error(err);
                if (!active) return;
                setError('Could not load overview summary right now.');
            }
        };

        void load();
        return () => {
            active = false;
        };
    }, [project.id, project.businessModel, project.developmentArrangement, project.expectedEndDate, project.landownerPartyId, showMoney]);

    const businessTypeLabel = BUSINESS_MODEL_OPTIONS.find((option) => option.value === project.businessModel)?.label ?? 'Not selected';
    const developmentTypeLabel = project.businessModel === 'property_development'
        ? project.developmentArrangement === 'joint_development'
            ? 'Joint development'
            : 'Self'
        : 'N/A';

    const projectedProfit = calculateProjectedMargin({
        businessModel: (project.businessModel ?? 'contract_construction'),
        developmentArrangement: project.developmentArrangement ?? 'self',
        contractAmount: project.contractAmount,
        budgetAmount: project.budgetAmount ?? '',
        projectedSalesValue: project.projectedSalesValue,
        landCost: project.landCost,
    });

    const amountOrNothing = (value: number | null | undefined) => (value ? formatINR(Number(value)) : null);

    const customer = project.customer ?? null;
    const customerContact = [customer?.mobile, customer?.email].filter(Boolean).join(' • ');
    const customerPlace = [customer?.city, customer?.state].filter(Boolean).join(', ');
    const supply = showMoney && project.businessModel === 'material_supply' ? materialSupplySnapshot : null;
    // Only what is filled in. An empty field tells the builder nothing.
    const overviewFields = ([
        { label: 'Customer', value: customer?.name, detail: customerContact || customerPlace },
        { label: 'Site address', value: project.siteAddress || customer?.address },
        { label: 'Start date', value: project.startDate ? formatDate(project.startDate) : null },
        { label: 'Expected completion', value: project.expectedEndDate ? formatDate(project.expectedEndDate) : null },
        { label: 'Project category', value: project.projectTypeSnapshot },
        { label: 'Business type', value: businessTypeLabel, detail: project.businessModel === 'property_development' ? developmentTypeLabel : null },
        ...(showMoney ? [
            project.businessModel === 'property_development'
                ? { label: 'Expected sales value', value: amountOrNothing(project.projectedSalesValue) }
                : { label: 'Contract amount', value: amountOrNothing(project.contractAmount), detail: project.sourceDocumentId ? 'From the source quotation total' : null },
            { label: 'Project budget', value: amountOrNothing(project.budgetAmount) },
            { label: 'Expected profit', value: projectedProfit === null ? null : formatINR(projectedProfit) },
        ] : []),
        { label: 'Purchase value', value: amountOrNothing(supply?.orderValue) },
        { label: 'Delivery', value: supply?.deliveryStatus, detail: supply?.pendingDeliveryQuantity ? `${supply.pendingDeliveryQuantity} units still to come` : null },
        { label: 'Landowner', value: landownerParty?.name, detail: project.jdaAgreementReference ? `JDA ${project.jdaAgreementReference}` : null },
        { label: 'Project notes', value: project.description?.trim(), wide: true },
    ] as Array<{ label: string; value?: string | null; detail?: string | null; wide?: boolean }>).filter((field) => field.value);

    return (
        <div className="space-y-6">
            {error && <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-fg)]">{error}</div>}

            {showMoney ? (
                <>
                    <ProjectNextSteps project={project} onChanged={onChanged} />
                    <ProjectMoneyNumbers projectId={project.id} />
                </>
            ) : null}

            <div className={recentActivity.length > 0 ? 'grid gap-4 xl:grid-cols-[1.5fr_0.9fr]' : ''}>
                <PremiumCard className="p-5">
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-base font-semibold text-[var(--text)]">Project progress</p>
                        {projectProgress.overallCompletion !== null ? (
                            <span className="text-sm font-semibold text-[var(--info-fg)]">{projectProgress.overallCompletion}% complete</span>
                        ) : null}
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                        <div>
                            <p className="text-xs text-[var(--text-muted)]">Stages completed</p>
                            <p className="mt-1 text-xl font-semibold text-[var(--text)]">{projectProgress.completedStages}<span className="text-sm font-medium text-[var(--text-muted)]"> of {projectProgress.countedStages}</span></p>
                        </div>
                        <div>
                            <p className="text-xs text-[var(--text-muted)]">Current stage</p>
                            <p className="mt-1 text-sm font-semibold text-[var(--text)]">{projectProgress.currentStage || 'Not started'}</p>
                        </div>
                        {projectProgress.expectedCompletionDate ? (
                            <div>
                                <p className="text-xs text-[var(--text-muted)]">Expected completion</p>
                                <p className="mt-1 text-sm font-semibold text-[var(--text)]">{formatDate(projectProgress.expectedCompletionDate)}</p>
                            </div>
                        ) : null}
                    </div>
                </PremiumCard>

                {recentActivity.length > 0 ? (
                    <PremiumCard className="p-5">
                        <p className="text-base font-semibold text-[var(--text)]">Recent activity</p>
                        <div className="mt-3 space-y-2">
                            {recentActivity.slice(0, 4).map((item) => (
                                <a key={item.id} href={item.href} className="block rounded-lg border border-[var(--border)] px-3 py-2 hover:border-[var(--primary)]">
                                    <p className="text-sm font-medium text-[var(--text)]">{item.label}</p>
                                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">{item.description}</p>
                                </a>
                            ))}
                        </div>
                    </PremiumCard>
                ) : null}
            </div>

            {showMoney ? <ProjectPeopleCard project={project} /> : null}

            <PremiumCard className="p-5">
                <p className="text-base font-semibold text-[var(--text)]">Project information</p>
                <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                    {overviewFields.map((field) => (
                        <div key={field.label} className={`min-w-0 ${field.wide ? 'sm:col-span-2 lg:col-span-4' : ''}`}>
                            <dt className="text-xs font-medium text-[var(--text-muted)]">{field.label}</dt>
                            <dd className="mt-1 whitespace-pre-line break-words text-sm font-semibold text-[var(--text)]">{field.value}</dd>
                            {field.detail ? <dd className="mt-0.5 break-words text-xs text-[var(--text-muted)]">{field.detail}</dd> : null}
                        </div>
                    ))}
                </dl>
            </PremiumCard>

            {showMoney ? <SourceQuotationCard sourceDocumentId={project.sourceDocumentId} contractAmount={Number(project.contractAmount ?? 0)} /> : null}
        </div>
    );
}

export function ProjectExecutionPanel({ projectId, onProjectUpdated }: { projectId: string; onProjectUpdated?: () => Promise<void> | void }) {
    const [photos, setPhotos] = useState<SitePhoto[]>([]);
    useEffect(() => {
        let active = true;
        void listSitePhotos(projectId).then((rows) => { if (active) setPhotos(rows); });
        return () => { active = false; };
    }, [projectId]);

    return (
        <div className="space-y-4">
            <ProjectStagePanel projectId={projectId} photos={photos} onProjectUpdated={onProjectUpdated} />
            <ProjectProgressPanel projectId={projectId} photos={photos} />
        </div>
    );
}

export function ProjectFinancePanel({
    projectId,
    contractValue = 0,
    projectBudget = 0,
    onManageExpenses,
    onManageInvoices,
    onManageReceipts,
}: {
    projectId: string;
    contractValue?: number | null;
    projectBudget?: number | null;
    onManageExpenses: () => void;
    onManageInvoices: () => void;
    onManageReceipts: () => void;
}) {
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [hasInvestors, setHasInvestors] = useState(false);
    const [summary, setSummary] = useState({
        businessModel: 'contract_construction' as NonNullable<ProjectRecord['businessModel']>,
        contractValue: 0,
        projectBudget: 0,
        hasProjectBudget: false,
        actualCost: 0,
        customerCollections: 0,
        projectReceiptCollections: 0,
        bookingReceiptCollections: 0,
        bookingReceiptOutstanding: 0,
        billed: 0,
        invoiceOutstanding: 0,
        unappliedAdvances: 0,
        netOutstanding: 0,
        totalProjectExpenseOutstanding: 0,
        investorFunding: 0,
        expectedProjectMargin: null as number | null,
        budgetRemaining: 0,
        budgetUtilization: 0,
        netCashFlow: 0,
    });

    const loadSummary = async () => {
        setLoading(true);
        setError(null);
        try {
            const [projectRow, financial, investors] = await Promise.all([
                getProject(projectId),
                getProjectFinancials(projectId),
                listProjectInvestors(projectId),
            ]);
            setHasInvestors(investors.length > 0);
            if (!financial) throw new Error('Project financial API returned no data');

            const businessModel = projectRow?.businessModel ?? 'contract_construction';
            const budget = Number(projectRow?.budgetAmount ?? projectBudget ?? financial.projectBudget ?? 0);
            const hasProjectBudget = projectRow?.budgetAmount !== null && projectRow?.budgetAmount !== undefined && budget > 0;
            setSummary({
                businessModel,
                contractValue: businessModel === 'property_development'
                    ? Number(projectRow?.projectedSalesValue ?? 0)
                    : Number(projectRow?.contractAmount ?? contractValue ?? financial.contractValue ?? 0),
                projectBudget: budget,
                hasProjectBudget,
                actualCost: financial.actualCost,
                customerCollections: financial.customerCollections,
                projectReceiptCollections: financial.projectReceiptCollections,
                bookingReceiptCollections: financial.bookingReceiptCollections,
                bookingReceiptOutstanding: financial.bookingReceiptOutstanding,
                billed: financial.billed,
                invoiceOutstanding: financial.invoiceOutstanding,
                unappliedAdvances: financial.unappliedAdvances,
                netOutstanding: financial.netOutstanding,
                totalProjectExpenseOutstanding: financial.totalProjectExpenseOutstanding ?? 0,
                investorFunding: financial.investorContributions,
                expectedProjectMargin: financial.expectedProjectMargin,
                budgetRemaining: hasProjectBudget ? budget - financial.actualCost : 0,
                budgetUtilization: hasProjectBudget ? (financial.actualCost / budget) * 100 : 0,
                netCashFlow: financial.projectNetCashFlow ?? financial.netCashFlow,
            });
        } catch (loadError) {
            console.error('Could not load project financial summary.', loadError);
            setError('Unable to load financial totals. Refresh or open Expenses and Receipts to verify records.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadSummary();
    }, [projectId, contractValue, projectBudget]);

    const showBudget = summary.hasProjectBudget;
    const showInvestorFunding = summary.investorFunding > 0 || summary.businessModel === 'property_development';

    const financialSummaryCards = [
        ...fourNumbers(summary),
        { label: 'Cash in hand from this project', value: summary.netCashFlow, helper: 'Money received minus money paid. Not a bank balance.' },
        ...(showInvestorFunding ? [{ label: 'Investor funding', value: summary.investorFunding, helper: 'Not counted in the numbers above' }] : []),
    ];
    const invoiceCards = [
        { label: 'Invoiced', value: summary.billed, helper: 'Issued invoices' },
        { label: 'Not paid yet', value: summary.invoiceOutstanding, helper: 'Before using advances' },
        { label: 'Advance left', value: summary.unappliedAdvances, helper: 'Received, not used for an invoice yet' },
    ].filter((item) => item.value > 0);

    return (
        <div className="space-y-6">
            <PremiumCard className="p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Financial summary</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Money in, money out and the budget.</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <AppButton variant="secondary" onClick={() => void loadSummary()} loading={loading} loadingText="Refreshing…">
                            <RefreshCcw className="h-4 w-4" /> Refresh
                        </AppButton>
                        <AppButton variant="secondary" onClick={onManageInvoices}>Open invoices</AppButton>
                    </div>
                </div>

                {error && (
                    <div role="alert" className="mt-4 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-fg)]">{error}</div>
                )}

                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {financialSummaryCards.map((item) => (
                        <div key={item.label} className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-xs font-semibold text-[var(--text-muted)]">{item.label}</p>
                            <p className="mt-2 text-lg font-semibold tabular-nums text-[var(--text)]">{loading ? '…' : formatINR(item.value)}</p>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">{item.helper}</p>
                        </div>
                    ))}
                </div>

                {!loading && invoiceCards.length > 0 ? (
                    <div className="mt-3 grid gap-3 sm:grid-cols-3">
                        {invoiceCards.map((item) => (
                            <div key={item.label} className="rounded-xl border border-[var(--border)] p-3">
                                <p className="text-xs font-semibold text-[var(--text-muted)]">{item.label}</p>
                                <p className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">{formatINR(item.value)}</p>
                                <p className="mt-1 text-xs text-[var(--text-muted)]">{item.helper}</p>
                            </div>
                        ))}
                    </div>
                ) : null}

                {summary.businessModel === 'property_development' && (
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                        <div className="rounded-xl border border-[var(--border)] p-3">
                            <p className="text-xs font-semibold text-[var(--text-muted)]">Project receipts</p>
                            <p className="mt-1 text-base font-semibold text-[var(--text)]">{loading ? '…' : formatINR(summary.projectReceiptCollections)}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] p-3">
                            <p className="text-xs font-semibold text-[var(--text-muted)]">Flat booking installments paid (separate from receipts)</p>
                            <p className="mt-1 text-base font-semibold text-[var(--text)]">{loading ? '…' : formatINR(summary.bookingReceiptCollections)}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] p-3">
                            <p className="text-xs font-semibold text-[var(--text-muted)]">Pending from flat bookings</p>
                            <p className="mt-1 text-base font-semibold text-[var(--text)]">{loading ? '…' : formatINR(summary.bookingReceiptOutstanding)}</p>
                        </div>
                    </div>
                )}

                {showBudget && !loading ? (
                    <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                        <div className="flex items-center justify-between gap-3">
                            <p className="text-sm text-[var(--text)]">
                                {summary.budgetRemaining >= 0
                                    ? <><span className="font-semibold">{formatINR(summary.budgetRemaining)}</span> left of the {formatINR(summary.projectBudget)} budget</>
                                    : <><span className="font-semibold">{formatINR(-summary.budgetRemaining)}</span> over the {formatINR(summary.projectBudget)} budget</>}
                            </p>
                            <StatusPill label={summary.budgetRemaining >= 0 ? 'On track' : 'Over budget'} tone={summary.budgetRemaining >= 0 ? 'success' : 'warning'} />
                        </div>
                        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--border)]">
                            <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${Math.max(0, Math.min(100, summary.budgetUtilization))}%` }} />
                        </div>
                    </div>
                ) : null}

                {summary.expectedProjectMargin !== null && (
                    <p className="mt-3 text-sm text-[var(--text-muted)]">
                        Expected project margin: <span className="font-semibold text-[var(--text)]">{formatINR(summary.expectedProjectMargin)}</span>
                    </p>
                )}
            </PremiumCard>

            <PremiumCard className="p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                        <p className="text-sm font-semibold text-[var(--text)]">Project expenses</p>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">The latest ones. Add, pay or cancel on the Expenses page.</p>
                    </div>
                    <AppButton variant="secondary" onClick={onManageExpenses}><ArrowUpRight className="h-4 w-4" /> Open Expenses</AppButton>
                </div>
                <ProjectExpensePanel projectId={projectId} />
            </PremiumCard>

            <PremiumCard className="p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-[var(--text)]">Payments received</p>
                    <AppButton variant="secondary" onClick={onManageReceipts}><ArrowUpRight className="h-4 w-4" /> Open payments</AppButton>
                </div>
                <ProjectReceiptPanel projectId={projectId} />
            </PremiumCard>

            {hasInvestors ? (
                <section className="space-y-3">
                    <h2 className="text-sm font-semibold text-[var(--text)]">Investors and contributions</h2>
                    <ProjectInvestorsPanel projectId={projectId} />
                </section>
            ) : null}
        </div>
    );
}

export function ProjectInventoryPanel({ project }: { project: ProjectRecord }) {
    if (project.businessModel === 'material_supply') {
        return <ProjectMaterialReceiptPanel projectId={project.id} />;
    }

    if (project.businessModel === 'property_development') {
        return <ProjectUnitInventoryPanel projectId={project.id} />;
    }

    return (
        <PremiumCard className="p-5">
            <p className="text-base font-semibold text-[var(--text)]">Materials</p>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
                Detailed material records for this project type are not yet set up.
            </p>
        </PremiumCard>
    );
}

function ProjectUnitInventoryPanel({ projectId }: { projectId: string }) {
    const [units, setUnits] = useState<ProjectUnitRecord[]>([]);
    const [summary, setSummary] = useState<ProjectUnitSummary | null>(null);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<ProjectUnitRecord | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState<{
        flatNo: string;
        floor: string;
        blockTower: string;
        shareType: ProjectUnitShareType;
        status: ProjectUnitStatus;
    }>({
        flatNo: '',
        floor: '',
        blockTower: '',
        shareType: 'builder',
        status: 'available',
    });
    const { push } = useToast();

    const loadUnits = async () => {
        setLoading(true);
        const result = await listProjectUnits(projectId);
        setUnits(result.units);
        setSummary(result.summary);
        setLoading(false);
    };

    useEffect(() => {
        void loadUnits();
    }, [projectId]);

    const openCreate = () => {
        setEditing(null);
        setForm({
            flatNo: '',
            floor: '',
            blockTower: '',
            shareType: 'builder',
            status: 'available',
        });
        setModalOpen(true);
    };

    const openEdit = (unit: ProjectUnitRecord) => {
        setEditing(unit);
        setForm({
            flatNo: unit.flatNo,
            floor: unit.floor == null ? '' : String(unit.floor),
            blockTower: unit.blockTower ?? '',
            shareType: unit.shareType,
            status: unit.status,
        });
        setModalOpen(true);
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();

        if (!form.flatNo.trim()) {
            push('error', 'Unit number is required.');
            return;
        }

        const parsedFloor = parseOptionalNumber(form.floor);
        if (form.floor.trim() && (parsedFloor == null || !Number.isInteger(parsedFloor))) {
            push('error', 'Floor must be a whole number.');
            return;
        }

        setSaving(true);
        const payload = {
            flatNo: form.flatNo.trim(),
            floor: form.floor.trim() ? Number(form.floor) : null,
            blockTower: form.blockTower.trim() || null,
            shareType: form.shareType,
            status: form.status,
        };

        const result = editing
            ? await updateProjectUnitResult(projectId, editing.id, payload)
            : await createProjectUnitResult(projectId, payload);
        setSaving(false);

        if (!result.ok) {
            push('error', result.error || (editing ? 'Could not update this unit right now. Please try again.' : 'Could not add this unit right now. Please try again.'));
            return;
        }

        push('success', editing ? 'Unit updated successfully.' : 'Unit added successfully.');
        setModalOpen(false);
        await loadUnits();
    };

    const handleDelete = async () => {
        if (!deleteId) return;

        const deleted = await deleteProjectUnitResult(projectId, deleteId);
        setDeleteId(null);
        if (!deleted.ok) {
            push('error', deleted.error || 'Could not delete this unit right now. Please try again.');
            return;
        }

        push('success', 'Unit deleted successfully.');
        await loadUnits();
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading flats and units...</div>;

    const unitColumns: Column<(typeof units)[number]>[] = [
        {
            key: 'flatNo',
            header: 'Unit no',
            cell: (unit) => <span className="font-medium text-[var(--text)]">{unit.flatNo}</span>,
        },
        { key: 'floor', header: 'Floor', cell: (unit) => <CellText>{unit.floor ?? '-'}</CellText> },
        { key: 'blockTower', header: 'Tower/Block', cell: (unit) => <CellText>{unit.blockTower || '-'}</CellText> },
        {
            key: 'shareType',
            header: 'Share',
            cell: (unit) => <StatusPill label={unit.shareType === 'landowner' ? 'Landowner' : 'Builder'} tone={unit.shareType === 'landowner' ? 'info' : 'neutral'} />,
        },
        {
            key: 'status',
            header: 'Status',
            cell: (unit) => (
                <StatusPill
                    label={unit.status === 'available' ? 'Available' : unit.status === 'allocated' ? 'Allocated' : 'Booked'}
                    tone={unit.status === 'booked' ? 'success' : unit.status === 'allocated' ? 'warning' : 'neutral'}
                />
            ),
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (unit) => (
                <RowActions>
                    <RowActionButton label="Edit" icon={<Pencil className="h-4 w-4" />} onClick={() => openEdit(unit)} />
                    <RowActionButton label="Delete" tone="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleteId(unit.id)} />
                </RowActions>
            ),
        },
    ];

    return (
        <>
            <PremiumCard className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Flats & Units</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Add and maintain the flats and units of this project for the builder / landowner split and flat bookings.</p>
                    </div>
                    <AppButton variant="primary" onClick={openCreate}><Plus className="h-4 w-4" /> Add unit</AppButton>
                </div>

                {summary ? (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Registered</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{summary.registered} / {summary.total}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Builder share</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{summary.builder}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Landowner share</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text]">{summary.landowner}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Available</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{summary.available}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Booked</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{summary.booked}</p>
                        </div>
                    </div>
                ) : null}

                {units.length === 0 ? (
                    <div className="mt-4">
                        <EmptyState
                            icon={<FolderKanban className="h-5 w-5" />}
                            title="No units added yet"
                            description="Add your first unit to start tracking the flat distribution and bookings."
                        />
                    </div>
                ) : (
                    <DataTable className="mt-4" caption="Project units" columns={unitColumns} rows={units} rowKey={(unit) => String(unit.id)} />
                )}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Flats & Units" title={editing ? 'Edit unit' : 'Add unit'} onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Unit number" required>
                                <input className={inputClass} value={form.flatNo} onChange={(event) => setForm((prev) => ({ ...prev, flatNo: event.target.value }))} />
                            </Field>
                            <Field label="Floor">
                                <input type="number" step="1" className={inputClass} value={form.floor} onChange={(event) => setForm((prev) => ({ ...prev, floor: event.target.value }))} />
                            </Field>
                            <Field label="Tower/Block">
                                <input className={inputClass} value={form.blockTower} onChange={(event) => setForm((prev) => ({ ...prev, blockTower: event.target.value }))} />
                            </Field>
                            <Field label="Share type">
                                <select className={inputClass} value={form.shareType} onChange={(event) => {
                                    const shareType = event.target.value as ProjectUnitShareType;
                                    setForm((prev) => ({
                                        ...prev,
                                        shareType,
                                        status: shareType === 'landowner' ? 'allocated' : prev.status === 'allocated' ? 'allocated' : 'available',
                                    }));
                                }}>
                                    <option value="builder">Builder</option>
                                    <option value="landowner">Landowner</option>
                                </select>
                            </Field>
                            <Field label="Status">
                                <select className={inputClass} value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value as ProjectUnitStatus }))}>
                                    {form.shareType === 'builder' && <option value="available">Available</option>}
                                    <option value="allocated">Allocated</option>
                                </select>
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : editing ? 'Update unit' : 'Add unit'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Delete flat / unit?"
                message="This will permanently remove the selected flat / unit from this project."
                danger
                confirmLabel="Delete unit"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}

const purchaseOrderStatusLabels: Record<string, string> = { draft: 'Draft', approved: 'Approved', closed: 'Completed', cancelled: 'Cancelled' };
const emptyOrderLine = { description: '', quantity: '1', unit: '', rate: '' };
const emptyOrderForm = () => ({ supplierPartyId: '', poNumber: '', orderDate: todayISODate(), expectedDeliveryDate: '', taxAmount: '', notes: '', lines: [{ ...emptyOrderLine }] });
const orderLinesTotal = (lines: Array<typeof emptyOrderLine>) => lines.reduce((sum, line) => sum + Number(line.quantity || 0) * Number(line.rate || 0), 0);
const deliveryStatusLabels: Record<string, string> = { accepted: 'Accepted', rejected: 'Rejected', draft: 'Draft' };

export function ProjectMaterialReceiptPanel({ projectId }: { projectId: string }) {
    const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderRecord[]>([]);
    const [materialReceipts, setMaterialReceipts] = useState<MaterialReceiptRecord[]>([]);
    const [supplierContacts, setSupplierContacts] = useState<PartyRecord[]>([]);
    const [selectedPoId, setSelectedPoId] = useState<string>('');
    const [saving, setSaving] = useState(false);
    const [poSaving, setPoSaving] = useState(false);
    const [loading, setLoading] = useState(true);
    const [poModalOpen, setPoModalOpen] = useState(false);
    const [deleteReceiptId, setDeleteReceiptId] = useState<string | null>(null);
    const [lineInputs, setLineInputs] = useState<Record<string, { acceptedQuantity: string; rejectedQuantity: string; notes: string }>>({});
    const [poForm, setPoForm] = useState(emptyOrderForm);
    const [bills, setBills] = useState<ProjectExpenseRecord[]>([]);
    const navigate = useNavigate();
    const [form, setForm] = useState({
        receiptNumber: `MR-${Date.now()}`,
        receiptDate: '',
        deliveryReferenceNumber: '',
        notes: '',
    });
    const { push } = useToast();

    const loadData = async () => {
        setLoading(true);
        const [allPurchaseOrders, allReceipts, allExpenses] = await Promise.all([
            listPurchaseOrdersForProject(projectId),
            listMaterialReceipts(projectId),
            listProjectExpenses(projectId),
        ]);
        setBills(allExpenses.filter((expense) => expense.expenseType === 'supplier_bill' && expense.status !== 'void'));

        setPurchaseOrders(allPurchaseOrders);
        setMaterialReceipts(allReceipts);
        const hasSelectedPo = allPurchaseOrders.some((po) => po.id === selectedPoId);
        if (!allPurchaseOrders.length) {
            setSelectedPoId('');
        } else if (!selectedPoId || !hasSelectedPo) {
            setSelectedPoId(allPurchaseOrders[0].id);
        }
        setLoading(false);
    };

    useEffect(() => {
        void loadData();
    }, [projectId]);

    useEffect(() => {
        if (!poModalOpen) return;

        let active = true;
        const loadSupplierContacts = async () => {
            const contacts = await listParties(undefined, 'supplier', '', { activeOnly: true });
            if (!active) return;
            setSupplierContacts(contacts.filter((party) => party.isSupplier && party.isActive));
        };

        void loadSupplierContacts();
        return () => {
            active = false;
        };
    }, [poModalOpen]);

    const selectedPo = useMemo(
        () => purchaseOrders.find((po) => po.id === selectedPoId) ?? purchaseOrders[0] ?? null,
        [purchaseOrders, selectedPoId],
    );
    const selectedPoReceipts = useMemo(
        () => materialReceipts.filter((receipt) => (selectedPo ? receipt.purchaseOrderId === selectedPo.id : false)),
        [materialReceipts, selectedPo],
    );

    useEffect(() => {
        if (!selectedPo) {
            setLineInputs({});
            return;
        }

        const nextMap: Record<string, { acceptedQuantity: string; rejectedQuantity: string; notes: string }> = {};
        for (const line of selectedPo.lineItems) {
            const previous = selectedPoReceipts.reduce((sum, receipt) => {
                const matching = receipt.lineItems.find((item) => item.purchaseOrderLineId === line.id);
                return sum + Number(matching?.acceptedQuantity ?? 0);
            }, 0);
            nextMap[line.id] = {
                acceptedQuantity: String(Math.max(0, Number(line.quantity ?? 0) - previous)),
                rejectedQuantity: '0',
                notes: '',
            };
        }
        setLineInputs(nextMap);
    }, [selectedPo, selectedPoReceipts]);

    const updateLineInput = (lineId: string, field: 'acceptedQuantity' | 'rejectedQuantity' | 'notes', value: string) => {
        setLineInputs((prev) => ({
            ...prev,
            [lineId]: {
                ...(prev[lineId] ?? { acceptedQuantity: '0', rejectedQuantity: '0', notes: '' }),
                [field]: value,
            },
        }));
    };

    const currentLineInputs = lineInputs;

    const handleCreatePurchaseOrder = async (event: React.FormEvent) => {
        event.preventDefault();

        if (!poForm.supplierPartyId) {
            push('error', 'Select an active supplier before creating a purchase order.');
            return;
        }

        const lines = poForm.lines.filter((line) => line.description.trim() || line.rate);
        const taxAmount = Number(poForm.taxAmount || 0);
        if (lines.length === 0) {
            push('error', 'Add at least one item.');
            return;
        }
        for (const line of lines) {
            if (!line.description.trim()) { push('error', 'Enter the name of every item.'); return; }
            if (!(Number(line.quantity) > 0)) { push('error', `Enter a quantity above zero for ${line.description.trim()}.`); return; }
            if (!(Number(line.rate) >= 0) || line.rate === '') { push('error', `Enter the rate for ${line.description.trim()}.`); return; }
        }
        if (!(taxAmount >= 0)) {
            push('error', 'Tax amount must be zero or greater.');
            return;
        }

        setPoSaving(true);
        const created = await createPurchaseOrderResult({
            projectId,
            supplierPartyId: poForm.supplierPartyId,
            poNumber: poForm.poNumber.trim() || undefined,
            orderDate: poForm.orderDate || undefined,
            expectedDeliveryDate: poForm.expectedDeliveryDate || null,
            // Only owners and admins can create an order, so it needs no second approval.
            status: 'approved',
            taxAmount,
            notes: poForm.notes.trim() || null,
            lines: lines.map((line) => ({ description: line.description.trim(), quantity: Number(line.quantity), unit: line.unit.trim() || null, rate: Number(line.rate) })),
        });
        setPoSaving(false);

        if (!created.ok) {
            push('error', created.error);
            return;
        }

        push('success', 'Purchase order saved. Record the delivery here when the material comes.');
        setPoModalOpen(false);
        setPoForm(emptyOrderForm());
        await loadData();
        setSelectedPoId(created.data.id);
    };
    const updateOrderLine = (index: number, patch: Partial<typeof emptyOrderLine>) => setPoForm((prev) => ({ ...prev, lines: prev.lines.map((line, at) => (at === index ? { ...line, ...patch } : line)) }));

    const handlePoStatusChange = async (status: 'approved' | 'closed') => {
        if (!selectedPo) return;
        setPoSaving(true);
        const updated = await updatePurchaseOrderStatus(selectedPo.id, status);
        setPoSaving(false);
        if (!updated) {
            push('error', 'Could not update purchase order status right now. Please try again.');
            return;
        }
        push('success', `Purchase order marked as ${purchaseOrderStatusLabels[status] ?? status}.`);
        await loadData();
    };

    const handleCancelPo = async () => {
        if (!selectedPo) return;
        setPoSaving(true);
        const updated = await cancelPurchaseOrderResult(selectedPo.id);
        setPoSaving(false);
        if (!updated.ok) {
            push('error', updated.error);
            return;
        }
        push('success', 'Purchase order cancelled successfully.');
        await loadData();
    };

    const handleCreateReceipt = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!selectedPo) {
            push('error', 'Select a purchase order before recording a delivery.');
            return;
        }
        if (selectedPo.status === 'cancelled') {
            push('error', 'Cannot record a delivery for a cancelled purchase order.');
            return;
        }

        const lines = selectedPo.lineItems.map((line) => {
            const input = currentLineInputs[line.id] ?? { acceptedQuantity: '0', rejectedQuantity: '0', notes: '' };
            const acceptedQuantity = Number(input.acceptedQuantity ?? 0);
            const rejectedQuantity = Number(input.rejectedQuantity ?? 0);
            return {
                purchaseOrderLineId: line.id,
                acceptedQuantity,
                rejectedQuantity,
                notes: input.notes?.trim() || null,
            };
        }).filter((line) => Number(line.acceptedQuantity ?? 0) > 0 || Number(line.rejectedQuantity ?? 0) > 0);

        if (lines.length === 0) {
            push('error', 'At least one item must have an accepted or rejected quantity above zero.');
            return;
        }

        setSaving(true);
        const result = await createMaterialReceiptResult({
            projectId,
            purchaseOrderId: selectedPo.id,
            receiptNumber: form.receiptNumber.trim() || `MR-${Date.now()}`,
            receiptDate: form.receiptDate || new Date().toISOString().slice(0, 10),
            deliveryReferenceNumber: form.deliveryReferenceNumber.trim() || null,
            notes: form.notes.trim() || null,
            status: 'accepted',
            lines,
        });
        setSaving(false);

        if (!result.ok) {
            push('error', result.error);
            return;
        }

        push('success', 'Delivery recorded successfully.');
        setForm({ receiptNumber: `MR-${Date.now()}`, receiptDate: '', deliveryReferenceNumber: '', notes: '' });
        await loadData();
    };

    const handleDeleteReceipt = async () => {
        if (!deleteReceiptId) return;

        const ok = await deleteMaterialReceipt(deleteReceiptId);
        setDeleteReceiptId(null);
        if (!ok) {
            push('error', 'Could not delete this delivery record right now. Please try again.');
            return;
        }

        push('success', 'Delivery record deleted successfully.');
        await loadData();
    };

    const orderBills = selectedPo ? bills.filter((bill) => bill.purchaseOrderId === selectedPo.id) : [];
    const billed = orderBills.reduce((sum, bill) => sum + bill.billAmount, 0);
    const toBill = Math.max(0, Math.round(((selectedPo?.totalAmount ?? 0) - billed) * 100) / 100);
    const hasDelivery = selectedPoReceipts.some((receipt) => receipt.status === 'accepted');
    const canReceive = selectedPo?.status === 'approved';
    const enterSupplierBill = () => {
        if (!selectedPo) return;
        navigate(`/expenses?workflow=supplier&projectId=${projectId}`, {
            state: { newBill: { supplierPartyId: selectedPo.supplierPartyId, supplierName: selectedPo.supplierName ?? '', purchaseOrderId: selectedPo.id, billAmount: String(toBill), description: `${selectedPo.poNumber}: ${selectedPo.lineItems.map((line) => line.description).join(', ')}` } },
        });
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading purchase orders and deliveries...</div>;

    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
                <label className="block flex-1">
                    <span className={labelClass}>Purchase order</span>
                    <select className={inputClass} value={selectedPoId} onChange={(event) => setSelectedPoId(event.target.value)} disabled={purchaseOrders.length === 0}>
                        {purchaseOrders.length === 0 ? <option value="">No purchase orders yet</option> : null}
                        {purchaseOrders.map((po) => (
                            <option key={po.id} value={po.id}>{po.poNumber} • {po.supplierName || 'Supplier'}</option>
                        ))}
                    </select>
                </label>
                <div className="flex gap-2">
                    <AppButton variant="secondary" onClick={() => setPoModalOpen(true)}>
                        <Plus className="h-4 w-4" />
                        Add Purchase Order
                    </AppButton>
                </div>
            </div>

            {purchaseOrders.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">
                    No purchase orders yet. Add one when you order material, then record the delivery here when it comes.
                </div>
            ) : null}

            {selectedPo && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <p className="text-sm font-semibold text-[var(--text)]">{selectedPo.poNumber}</p>
                            <p className="text-xs text-[var(--text-muted)]">{selectedPo.supplierName || 'Supplier'} • {purchaseOrderStatusLabels[selectedPo.status] ?? selectedPo.status}</p>
                        </div>
                        <StatusPill label={purchaseOrderStatusLabels[selectedPo.status] ?? selectedPo.status} tone={selectedPo.status === 'closed' ? 'success' : selectedPo.status === 'cancelled' ? 'warning' : 'info'} />
                    </div>
                    <div className="mt-3 grid gap-3 md:grid-cols-3">
                        <div className="rounded-lg border border-[var(--border)] bg-white p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Order value</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{formatINR(selectedPo.totalAmount)}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-white p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Items ordered</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{selectedPo.lineItems.length}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-white p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Deliveries received</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{selectedPoReceipts.length}</p>
                        </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {selectedPo.status === 'draft' ? (
                            <AppButton variant="secondary" disabled={poSaving} onClick={() => void handlePoStatusChange('approved')}>
                                {poSaving ? 'Saving...' : 'Approve Purchase Order'}
                            </AppButton>
                        ) : null}
                        {selectedPo.status === 'approved' ? (
                            <AppButton variant="secondary" disabled={poSaving} onClick={() => void handlePoStatusChange('closed')}>
                                {poSaving ? 'Saving...' : 'Mark Completed'}
                            </AppButton>
                        ) : null}
                        {hasDelivery && toBill > 0 ? <AppButton onClick={enterSupplierBill}>Enter supplier bill</AppButton> : null}
                        {billed > 0 ? <p className="self-center text-sm text-[var(--text-secondary)]">Supplier bills entered: {formatINR(billed)} of {formatINR(selectedPo.totalAmount)}</p> : null}
                        {selectedPo.status !== 'cancelled' && selectedPo.status !== 'closed' && !hasDelivery ? (
                            <AppButton variant="danger" disabled={poSaving} onClick={() => void handleCancelPo()}>
                                {poSaving ? 'Saving...' : 'Cancel Purchase Order'}
                            </AppButton>
                        ) : null}
                    </div>
                </div>
            )}

            {selectedPo && canReceive && (
                <form onSubmit={handleCreateReceipt} className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
                    <div className="grid gap-3 md:grid-cols-3">
                        <Field label="Delivery record number" required>
                            <input className={inputClass} value={form.receiptNumber} onChange={(event) => setForm((prev) => ({ ...prev, receiptNumber: event.target.value }))} />
                        </Field>
                        <Field label="Delivery date" required>
                            <input type="date" className={inputClass} value={form.receiptDate || asInputDate(new Date().toISOString())} onChange={(event) => setForm((prev) => ({ ...prev, receiptDate: event.target.value }))} />
                        </Field>
                        <Field label="Delivery challan / note no.">
                            <input className={inputClass} value={form.deliveryReferenceNumber} onChange={(event) => setForm((prev) => ({ ...prev, deliveryReferenceNumber: event.target.value }))} />
                        </Field>
                    </div>

                    <Field label="Notes">
                        <input className={inputClass} value={form.notes} onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))} />
                    </Field>

                    {selectedPo && (
                        <div className="space-y-3">
                            <p className="text-sm font-semibold text-[var(--text)]">Items received</p>
                            {selectedPo.lineItems.map((line) => {
                                const previousAccepted = selectedPoReceipts.filter((receipt) => receipt.status === 'accepted').reduce((sum, receipt) => {
                                    const matching = receipt.lineItems.find((item) => item.purchaseOrderLineId === line.id);
                                    return sum + Number(matching?.acceptedQuantity ?? 0);
                                }, 0);
                                const remaining = Math.max(0, Number(line.quantity ?? 0) - previousAccepted);
                                const currentInput = currentLineInputs[line.id] ?? { acceptedQuantity: String(remaining), rejectedQuantity: '0', notes: '' };

                                return (
                                    <div key={line.id} className="rounded-xl border border-[var(--border)] p-3">
                                        <div className="mb-2 flex items-center justify-between gap-3">
                                            <div>
                                                <p className="font-medium text-[var(--text)]">{line.description}</p>
                                                <p className="text-xs text-[var(--text-muted)]">Ordered: {line.quantity} • Previously received: {previousAccepted} • Remaining: {remaining}</p>
                                            </div>
                                        </div>
                                        <div className="grid gap-3 md:grid-cols-3">
                                            <Field label="Accepted quantity">
                                                <input type="number" min="0" step="0.01" className={inputClass} value={currentInput.acceptedQuantity ?? '0'} onChange={(event) => updateLineInput(line.id, 'acceptedQuantity', event.target.value)} />
                                            </Field>
                                            <Field label="Rejected quantity">
                                                <input type="number" min="0" step="0.01" className={inputClass} value={currentInput.rejectedQuantity ?? '0'} onChange={(event) => updateLineInput(line.id, 'rejectedQuantity', event.target.value)} />
                                            </Field>
                                            <Field label="Item note">
                                                <input className={inputClass} value={currentInput.notes ?? ''} onChange={(event) => updateLineInput(line.id, 'notes', event.target.value)} />
                                            </Field>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                        <AppButton type="submit" disabled={saving}>
                            {saving ? 'Saving...' : 'Record delivery'}
                        </AppButton>
                    </div>
                </form>
            )}

            {selectedPo && materialReceipts.length > 0 && (
                <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
                    <p className="text-sm font-semibold text-[var(--text)]">Delivery history</p>
                    {materialReceipts.filter((receipt) => receipt.purchaseOrderId === (selectedPo?.id ?? '')).map((receipt) => (
                        <div key={receipt.id} className="rounded-xl border border-[var(--border)] p-3">
                            <div className="flex items-center justify-between gap-3">
                                <p className="font-medium text-[var(--text)]">{receipt.receiptNumber}</p>
                                <div className="flex items-center gap-2">
                                    <StatusPill label={deliveryStatusLabels[receipt.status] ?? receipt.status} tone={receipt.status === 'accepted' ? 'success' : 'warning'} />
                                    <AppButton variant="danger" className={tableDeleteButtonClass} onClick={() => setDeleteReceiptId(receipt.id)}>
                                        <Trash2 className="h-4 w-4" />
                                    </AppButton>
                                </div>
                            </div>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">{receipt.receiptDate ? formatDate(receipt.receiptDate) : 'No date'} • {receipt.deliveryReferenceNumber || 'No challan / note no.'}</p>
                            <div className="mt-2 space-y-2">
                                {receipt.lineItems.map((line) => (
                                    <div key={line.id} className="flex items-center justify-between gap-3 rounded-lg bg-[var(--surface-soft)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                                        <span>{line.purchaseOrderLineDescription}</span>
                                        <span>Accepted {line.acceptedQuantity} / Rejected {line.rejectedQuantity}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {poModalOpen && (
                <Modal eyebrow="Purchase order" title="Create purchase order" onClose={() => setPoModalOpen(false)} size="lg">
                    <form onSubmit={handleCreatePurchaseOrder} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Supplier" required>
                                <select
                                    className={inputClass}
                                    value={poForm.supplierPartyId}
                                    onChange={(event) => setPoForm((prev) => ({ ...prev, supplierPartyId: event.target.value }))}
                                >
                                    <option value="">Select active supplier</option>
                                    {supplierContacts.map((party) => (
                                        <option key={party.id} value={party.id}>{party.name}</option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Purchase order no.">
                                <input className={inputClass} placeholder="Made automatically" value={poForm.poNumber} onChange={(event) => setPoForm((prev) => ({ ...prev, poNumber: event.target.value }))} />
                            </Field>
                            <Field label="Order date">
                                <input type="date" className={inputClass} value={poForm.orderDate} onChange={(event) => setPoForm((prev) => ({ ...prev, orderDate: event.target.value }))} />
                            </Field>
                            <Field label="Expected delivery">
                                <input type="date" className={inputClass} value={poForm.expectedDeliveryDate} onChange={(event) => setPoForm((prev) => ({ ...prev, expectedDeliveryDate: event.target.value }))} />
                            </Field>
                            <Field label="Tax (GST) amount">
                                <input type="number" min="0" step="0.01" className={inputClass} placeholder="0" value={poForm.taxAmount} onChange={(event) => setPoForm((prev) => ({ ...prev, taxAmount: event.target.value }))} />
                            </Field>
                            <Field label="Notes">
                                <input className={inputClass} value={poForm.notes} onChange={(event) => setPoForm((prev) => ({ ...prev, notes: event.target.value }))} />
                            </Field>
                        </div>

                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="mb-3 text-sm font-semibold text-[var(--text)]">Items ordered</p>
                            <div className="space-y-3">
                                {poForm.lines.map((line, index) => (
                                    <div key={index} className="grid items-end gap-3 md:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_auto]">
                                        <Field label="Item" required>
                                            <input className={inputClass} placeholder="e.g. Cement" value={line.description} onChange={(event) => updateOrderLine(index, { description: event.target.value })} />
                                        </Field>
                                        <Field label="Quantity" required>
                                            <input type="number" min="0.01" step="0.01" className={inputClass} value={line.quantity} onChange={(event) => updateOrderLine(index, { quantity: event.target.value })} />
                                        </Field>
                                        <Field label="Unit">
                                            <input className={inputClass} placeholder="e.g. bag" value={line.unit} onChange={(event) => updateOrderLine(index, { unit: event.target.value })} />
                                        </Field>
                                        <Field label="Rate (₹)" required>
                                            <input type="number" min="0" step="0.01" className={inputClass} value={line.rate} onChange={(event) => updateOrderLine(index, { rate: event.target.value })} />
                                        </Field>
                                        {poForm.lines.length > 1 ? (
                                            <AppButton type="button" variant="danger" aria-label={`Remove item ${index + 1}`} className={tableDeleteButtonClass} onClick={() => setPoForm((prev) => ({ ...prev, lines: prev.lines.filter((_, at) => at !== index) }))}><Trash2 className="h-4 w-4" /></AppButton>
                                        ) : null}
                                    </div>
                                ))}
                            </div>
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                                <AppButton type="button" variant="secondary" onClick={() => setPoForm((prev) => ({ ...prev, lines: [...prev.lines, { ...emptyOrderLine }] }))}><Plus className="h-4 w-4" /> Add item</AppButton>
                                <p className="text-sm text-[var(--text-secondary)]">Total with tax: <span className="font-semibold tabular-nums text-[var(--text)]">{formatINR(orderLinesTotal(poForm.lines) + Number(poForm.taxAmount || 0))}</span></p>
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setPoModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={poSaving}>{poSaving ? 'Saving...' : 'Save purchase order'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteReceiptId}
                title="Delete delivery record?"
                message="This will remove the selected delivery record and recalculate the purchase order status."
                danger
                confirmLabel="Delete delivery record"
                onConfirm={handleDeleteReceipt}
                onCancel={() => setDeleteReceiptId(null)}
            />
        </div>
    );
}

export function ProjectStagePanel({ projectId, photos, onProjectUpdated }: { projectId: string; photos: SitePhoto[]; onProjectUpdated?: () => Promise<void> | void }) {
    const [stages, setStages] = useState<ProjectStageRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<ProjectStageRecord | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        name: '',
        sequenceNumber: '1',
        status: 'pending' as ProjectStageStatus,
        completionPercentage: '0',
        plannedStartDate: '',
        plannedEndDate: '',
    });
    const [completePromptOpen, setCompletePromptOpen] = useState(false);
    const { push } = useToast();

    const loadStages = async () => {
        setLoading(true);
        setStages(await listProjectStages(projectId));
        setLoading(false);
    };

    useEffect(() => {
        void loadStages();
    }, [projectId]);

    const openCreate = () => {
        setEditing(null);
        setForm({ name: '', sequenceNumber: String(stages.length + 1), status: 'pending', completionPercentage: '0', plannedStartDate: '', plannedEndDate: '' });
        setModalOpen(true);
    };

    const openEdit = (stage: ProjectStageRecord) => {
        setEditing(stage);
        setForm({
            name: stage.name,
            sequenceNumber: String(stage.sequenceNumber),
            status: stage.status,
            completionPercentage: String(stage.completionPercentage),
            plannedStartDate: asInputDate(stage.plannedStartDate),
            plannedEndDate: asInputDate(stage.plannedEndDate),
        });
        setModalOpen(true);
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!form.name.trim()) {
            push('error', 'Stage name is required.');
            return;
        }
        const sequenceNumber = parseNumber(form.sequenceNumber);
        const completionPercentage = parseNumber(form.completionPercentage);
        if (!sequenceNumber || sequenceNumber <= 0) {
            push('error', 'Order number must be greater than 0.');
            return;
        }
        if (completionPercentage === null || completionPercentage < 0 || completionPercentage > 100) {
            push('error', 'Completion must be between 0 and 100.');
            return;
        }

        setSaving(true);
        const payload = {
            name: form.name.trim(),
            sequenceNumber,
            status: form.status,
            completionPercentage,
            plannedStartDate: form.plannedStartDate || null,
            plannedEndDate: form.plannedEndDate || null,
        };

        const saved = editing
            ? await updateProjectStageResult(editing.id, payload)
            : await createProjectStageResult({ projectId, ...payload });
        setSaving(false);

        if (!saved.ok) {
            push('error', saved.error || (editing ? 'Could not update this stage right now. Please try again.' : 'Could not create this stage right now. Please try again.'));
            return;
        }
        const result = saved.data;

        push('success', editing ? 'Project stage updated successfully.' : 'Project stage created successfully.');
        setModalOpen(false);
        await loadStages();
        if (editing && result.projectStatusSuggestion === 'completed') {
            setCompletePromptOpen(true);
            return;
        }
        await onProjectUpdated?.();
    };

    const move = async (stage: ProjectStageRecord, status: ProjectStageStatus) => {
        setSaving(true);
        const saved = await updateProjectStageResult(stage.id, { status });
        setSaving(false);
        if (!saved.ok) {
            push('error', saved.error || 'Could not update this stage right now. Please try again.');
            return;
        }
        push('success', status === 'completed' ? `${stage.name} is finished.` : `${stage.name} has started.`);
        await loadStages();
        if (saved.data.projectStatusSuggestion === 'completed') setCompletePromptOpen(true);
        else await onProjectUpdated?.();
    };

    const handleMarkProjectCompleted = async () => {
        setCompletePromptOpen(false);
        const updatedProject = await updateProject(projectId, { status: 'completed' });
        if (updatedProject) push('success', 'Project marked as completed.');
        else push('error', 'Stages are complete, but the project status could not be updated.');
        await onProjectUpdated?.();
    };

    const handleKeepProjectOpen = async () => {
        setCompletePromptOpen(false);
        await onProjectUpdated?.();
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        const deleted = await deleteProjectStageResult(deleteId);
        setDeleteId(null);
        if (!deleted.ok) {
            push('error', deleted.error || 'Could not delete this stage right now. Please try again.');
            return;
        }
        push('success', 'Project stage deleted successfully.');
        await loadStages();
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading project stages...</div>;

    const stageProgress = computeStageProgress(stages);
    const stagesColumns: Column<(typeof stages)[number]>[] = [
        { key: 'stage', header: 'Stage', cell: (stage) => (
            <div>
                <span className="font-medium text-[var(--text)]">{stage.name}</span>
                <SitePhotos photos={photos.filter((photo) => photo.stageId === stage.id)} limit={3} />
            </div>
        ) },
        ...(stages.some((stage) => stage.plannedStartDate) ? [{ key: 'startdate', header: 'Start date', cell: (stage: ProjectStageRecord) => <CellText>{stage.plannedStartDate ? formatDate(stage.plannedStartDate) : '-'}</CellText> }] : []),
        ...(stages.some((stage) => stage.plannedEndDate) ? [{ key: 'expectedcompletion', header: 'Expected completion', cell: (stage: ProjectStageRecord) => <CellText>{stage.plannedEndDate ? formatDate(stage.plannedEndDate) : '-'}</CellText> }] : []),
        { key: 'status', header: 'Status', cell: (stage) => <StatusPill label={stageStatusLabelMap[stage.status] ?? stage.status} tone={stage.status === 'completed' ? 'success' : stage.status === 'skipped' ? 'warning' : stage.status === 'in_progress' ? 'info' : stage.status === 'on_hold' ? 'warning' : 'neutral'} /> },
        { key: 'completion', header: 'Completion', cell: (stage) => <CellText>{stage.status === 'skipped' ? '—' : `${stage.completionPercentage}%`}</CellText> },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (stage) => (
                <RowActions>
                    {stage.status === 'pending' || stage.status === 'on_hold' ? <AppButton variant="secondary" className="!min-h-[36px] !px-3 !py-1 text-xs" disabled={saving} onClick={() => void move(stage, 'in_progress')}>{stage.status === 'pending' ? 'Start' : 'Continue'}</AppButton> : null}
                    {stage.status === 'in_progress' ? <AppButton variant="primary" className="!min-h-[36px] !px-3 !py-1 text-xs" disabled={saving} onClick={() => void move(stage, 'completed')}>Finish</AppButton> : null}
                    <RowMenu
                        label={`More actions for ${stage.name}`}
                        items={[
                            { label: 'Edit', icon: <Pencil className="h-4 w-4" />, onSelect: () => openEdit(stage) },
                            { label: 'Delete', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setDeleteId(stage.id) },
                        ]}
                    />
                </RowActions>
            ),
        },
    ];

    return (
        <>
            <PremiumCard className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Work stages</p>
                        {stageProgress.percent !== null ? (
                            <p className="mt-1 text-sm font-medium text-[var(--text)]">
                                Overall progress: {stageProgress.percent}%
                                <span className="font-normal text-[var(--text-muted)]">
                                    {' '}· {stageProgress.completedStages} of {stageProgress.countedStages} stages completed
                                    {stageProgress.totalStages > stageProgress.countedStages ? ` (${stageProgress.totalStages - stageProgress.countedStages} skipped)` : ''}
                                </span>
                            </p>
                        ) : null}
                    </div>
                    <AppButton variant="primary" onClick={openCreate}><Plus className="h-4 w-4" /> Add stage</AppButton>
                </div>

                {stages.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<FolderKanban className="h-5 w-5" />} title="No stages created yet" description="This project has no stages, so its progress shows as not started everywhere. Stages are created automatically only for project types that have a template; add your own stages here to track progress." /></div>
                ) : (
                    <DataTable className="mt-4" caption="Stages" columns={stagesColumns} rows={stages} rowKey={(stage) => String(stage.id)} />
                )}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Stage" title={editing ? 'Edit stage' : 'Add stage'} onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Stage name" required>
                                <input className={inputClass} value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} />
                            </Field>
                            <Field label="Order" required>
                                <input type="number" min="1" className={inputClass} value={form.sequenceNumber} onChange={(event) => setForm((prev) => ({ ...prev, sequenceNumber: event.target.value }))} />
                            </Field>
                            <Field label="Status">
                                <select className={inputClass} value={form.status} onChange={(event) => setForm((prev) => {
                                    const status = event.target.value as ProjectStageStatus;
                                    // Completed means 100%, and a pending stage has no progress.
                                    const completionPercentage = status === 'completed' ? '100' : status === 'pending' ? '0' : prev.completionPercentage;
                                    return { ...prev, status, completionPercentage };
                                })}>
                                    {stageStatuses.map((status) => <option key={status} value={status}>{stageStatusLabelMap[status]}</option>)}
                                </select>
                            </Field>
                            <Field label="Completion %" required>
                                <input type="number" min="0" max="100" className={inputClass} value={form.completionPercentage} onChange={(event) => setForm((prev) => {
                                    const completionPercentage = event.target.value;
                                    const percent = Number(completionPercentage);
                                    // The percentage moves the status along, unless the stage is on hold or skipped.
                                    let status = prev.status;
                                    if (completionPercentage.trim() !== '' && Number.isFinite(percent) && status !== 'on_hold' && status !== 'skipped') {
                                        if (percent >= 100) status = 'completed';
                                        else if (percent > 0 && (status === 'pending' || status === 'completed')) status = 'in_progress';
                                        else if (percent === 0 && status === 'completed') status = 'in_progress';
                                    }
                                    return { ...prev, completionPercentage, status };
                                })} />
                            </Field>
                            <Field label="Planned start">
                                <input type="date" className={inputClass} value={form.plannedStartDate} onChange={(event) => setForm((prev) => ({ ...prev, plannedStartDate: event.target.value }))} />
                            </Field>
                            <Field label="Planned end">
                                <input type="date" className={inputClass} value={form.plannedEndDate} onChange={(event) => setForm((prev) => ({ ...prev, plannedEndDate: event.target.value }))} />
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Add stage'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={completePromptOpen}
                title="Mark the project as completed?"
                message="Every stage is now completed or skipped, and at least one is completed. Completing the project closes it to further status changes. Make sure site work, final billing and receipts are done before you continue."
                confirmLabel="Mark project completed"
                cancelLabel="Keep project open"
                onConfirm={handleMarkProjectCompleted}
                onCancel={handleKeepProjectOpen}
            />
            <ConfirmDialog
                open={!!deleteId}
                title="Delete stage?"
                message="This removes the selected stage from the project timeline. A stage that has progress or site updates cannot be deleted; mark it as Skipped instead."
                danger
                confirmLabel="Delete stage"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}

export function ProjectProgressPanel({ projectId, photos }: { projectId: string; photos: SitePhoto[] }) {
    const [updates, setUpdates] = useState<ProjectProgressUpdateRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<ProjectProgressUpdateRecord | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        title: '',
        description: '',
        progressPercentage: '',
        visibilityStatus: 'draft' as ProjectProgressVisibility,
        updateDate: '',
        stageId: '',
    });
    const [stageOptions, setStageOptions] = useState<ProjectStageRecord[]>([]);
    const { push } = useToast();

    useEffect(() => {
        let active = true;
        void listProjectStages(projectId).then((rows) => { if (active) setStageOptions(rows); });
        return () => { active = false; };
    }, [projectId]);

    const loadUpdates = async () => {
        setLoading(true);
        try {
            setUpdates(await listProjectProgressUpdates(projectId));
        } catch (error) {
            console.error('Failed to load site updates', error);
            push('error', error instanceof Error ? error.message : 'Could not load site updates. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadUpdates();
    }, [projectId]);

    const orderedUpdates = useMemo(() => {
        const asTime = (value?: string | null) => {
            if (!value) return 0;
            const parsed = new Date(value).getTime();
            return Number.isFinite(parsed) ? parsed : 0;
        };

        return [...updates].sort((a, b) => {
            const left = asTime(a.updateDate ?? a.updatedAt ?? a.createdAt ?? null);
            const right = asTime(b.updateDate ?? b.updatedAt ?? b.createdAt ?? null);
            return right - left;
        });
    }, [updates]);

    const openCreate = () => {
        setEditing(null);
        setForm({ title: '', description: '', progressPercentage: '', visibilityStatus: 'draft', updateDate: '', stageId: '' });
        setModalOpen(true);
    };

    const openEdit = (update: ProjectProgressUpdateRecord) => {
        setEditing(update);
        setForm({
            title: update.title,
            description: update.description || '',
            progressPercentage: update.progressPercentage !== null && update.progressPercentage !== undefined ? String(update.progressPercentage) : '',
            visibilityStatus: update.visibilityStatus,
            updateDate: asInputDate(update.updateDate),
            stageId: update.stageId ?? '',
        });
        setModalOpen(true);
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!form.title.trim()) {
            push('error', 'Title is required.');
            return;
        }
        const progressPercentage = parseOptionalNumber(form.progressPercentage);
        if (progressPercentage !== null && (progressPercentage < 0 || progressPercentage > 100)) {
            push('error', 'Progress must be between 0 and 100.');
            return;
        }

        setSaving(true);
        const payload = {
            title: form.title.trim(),
            description: form.description.trim() || null,
            progressPercentage,
            visibilityStatus: form.visibilityStatus,
            updateDate: form.updateDate || null,
            stageId: form.stageId || null,
        };

        try {
            const result = editing
                ? await updateProjectProgressUpdate(editing.id, payload)
                : await createProjectProgressUpdate({ projectId, ...payload });
            if (!result) throw new Error(editing ? 'Could not update this site update. Please try again.' : 'Could not create this site update. Please try again.');
            push('success', editing ? 'Site update saved successfully.' : 'Site update created successfully.');
            setModalOpen(false);
            await loadUpdates();
        } catch (error) {
            push('error', error instanceof Error ? error.message : 'Could not save this site update. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        try {
            await deleteProjectProgressUpdate(deleteId);
            setDeleteId(null);
            push('success', 'Site update deleted successfully.');
            await loadUpdates();
        } catch (error) {
            push('error', error instanceof Error ? error.message : 'Could not delete this site update. Please try again.');
        }
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading site updates...</div>;

    return (
        <>
            <PremiumCard className="p-4">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Site updates</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Photos and notes from the site.</p>
                    </div>
                    <AppButton variant="primary" onClick={openCreate}><Plus className="h-4 w-4" /> Add update</AppButton>
                </div>

                {orderedUpdates.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<CalendarClock className="h-5 w-5" />} title="No site updates yet" description="Capture the latest status, delays, and milestone notes for the project." /></div>
                ) : (
                    <div className="mt-4 space-y-3">
                        {orderedUpdates.map((update) => (
                            <div key={update.id} className="rounded-xl border border-[var(--border)] p-3">
                                <div className="flex items-center justify-between gap-3">
                                    <p className="font-semibold text-[var(--text)]">{update.title}</p>
                                    <div className="flex items-center gap-2">
                                        <StatusPill label={update.visibilityStatus === 'published' ? 'Customer sees this' : 'Only your team'} tone={update.visibilityStatus === 'published' ? 'success' : 'neutral'} />
                                        <AppButton variant="ghost" className={tableEditButtonClass} onClick={() => openEdit(update)}><Pencil className="h-4 w-4" /></AppButton>
                                        <AppButton variant="danger" className={tableDeleteButtonClass} onClick={() => setDeleteId(update.id)}><Trash2 className="h-4 w-4" /></AppButton>
                                    </div>
                                </div>
                                {update.description ? <p className="mt-2 text-sm text-[var(--text-muted)]">{update.description}</p> : null}
                                <SitePhotos photos={photos.filter((photo) => photo.id === update.id)} />
                                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[var(--text-muted)]">
                                    {update.stageName ? <span>Stage: {update.stageName}</span> : null}
                                    <span>{update.updateDate ? formatDate(update.updateDate) : 'Date pending'}</span>
                                    {update.progressPercentage !== null && update.progressPercentage !== undefined ? <span>{update.progressPercentage}% progress</span> : null}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Site update" title={editing ? 'Edit site update' : 'Add site update'} onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Title" required>
                                <input className={inputClass} value={form.title} onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))} />
                            </Field>
                            <Field label="Stage">
                                <select className={inputClass} value={form.stageId} onChange={(event) => setForm((prev) => ({ ...prev, stageId: event.target.value }))}>
                                    <option value="">Whole project (no specific stage)</option>
                                    {stageOptions.map((stage) => <option key={stage.id} value={stage.id}>{stage.sequenceNumber}. {stage.name}</option>)}
                                </select>
                            </Field>
                            <Field label="Progress % (note for this update)">
                                <input type="number" min="0" max="100" className={inputClass} value={form.progressPercentage} onChange={(event) => setForm((prev) => ({ ...prev, progressPercentage: event.target.value }))} />
                            </Field>
                            <Field label="Who can see this">
                                <select className={inputClass} value={form.visibilityStatus} onChange={(event) => setForm((prev) => ({ ...prev, visibilityStatus: event.target.value as ProjectProgressVisibility }))}>
                                    {progressVisibilityStatuses.map((status) => <option key={status} value={status}>{status === 'draft' ? 'Only your team' : 'The customer sees this'}</option>)}
                                </select>
                            </Field>
                            <Field label="Update date">
                                <input type="date" className={inputClass} value={form.updateDate} onChange={(event) => setForm((prev) => ({ ...prev, updateDate: event.target.value }))} />
                            </Field>
                            <Field label="Description" >
                                <textarea className={`${inputClass} min-h-[96px]`} value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
                            </Field>
                        </div>
                        <p className="-mt-2 text-xs text-[var(--text-muted)]">Project progress is calculated from the stages, not from this percentage.</p>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Add update'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Delete site update?"
                message="This removes the selected site update entry from the project timeline."
                danger
                confirmLabel="Delete site update"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}

/**
 * Read-only expense summary for the project Finance tab: totals and the latest expenses. Expenses are added,
 * paid, edited and voided on the Expenses page, which this panel links to.
 */
export function ProjectExpensePanel({ projectId, limit = 8 }: { projectId: string; limit?: number }) {
    const [expenses, setExpenses] = useState<ProjectExpenseRecord[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;
        setLoading(true);
        void listProjectExpenses(projectId).then((rows) => {
            if (!active) return;
            setExpenses(rows);
            setLoading(false);
        });
        return () => { active = false; };
    }, [projectId]);

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading expenses...</div>;

    const active = expenses.filter((expense) => expense.status !== 'void');
    // Paid and balance come from the server (same rules as the reports); a direct expense is paid in full or not at all.
    const paidOf = (expense: ProjectExpenseRecord) => expense.paidAmount ?? (expense.expenseType === 'direct' && expense.status === 'paid' ? Number(expense.billAmount ?? 0) : 0);
    const dueOf = (expense: ProjectExpenseRecord) => expense.outstandingAmount ?? Math.max(0, Number(expense.billAmount ?? 0) - paidOf(expense));
    const dateOf = (expense: ProjectExpenseRecord) => Date.parse(expense.billDate || expense.createdAt || '') || 0;
    const latest = [...active].sort((a, b) => dateOf(b) - dateOf(a)).slice(0, limit);

    const columns: Column<ProjectExpenseRecord>[] = [
        { key: 'date', header: 'Date', cell: (expense) => <CellText>{expense.billDate || expense.createdAt ? formatDate(expense.billDate || expense.createdAt || '') : ''}</CellText> },
        { key: 'type', header: 'Type', cell: (expense) => <StatusPill label={expense.expenseType === 'supplier_bill' ? 'Supplier bill' : 'Direct'} tone={expense.expenseType === 'supplier_bill' ? 'warning' : 'info'} /> },
        { key: 'what', header: 'Description', cell: (expense) => <CellText>{expense.supplierName ? `${expense.supplierName} · ${expense.description}` : expense.description}</CellText> },
        { key: 'amount', header: 'Amount', align: 'right', cell: (expense) => <>{formatINR(Number(expense.billAmount ?? 0))}</> },
        { key: 'due', header: 'Pending to Supplier', align: 'right', cell: (expense) => <>{formatINR(dueOf(expense))}</> },
        {
            key: 'status',
            header: 'Status',
            cell: (expense) => (
                <StatusPill
                    label={expense.status === 'paid' ? 'Paid' : expense.status === 'partially_paid' && expense.expenseType === 'supplier_bill' ? 'Partially paid' : 'Unpaid'}
                    tone={expense.status === 'paid' ? 'success' : expense.status === 'partially_paid' && expense.expenseType === 'supplier_bill' ? 'warning' : 'neutral'}
                />
            ),
        },
    ];

    if (active.length === 0) {
        return <EmptyState icon={<FileText className="h-5 w-5" />} title="No expenses logged" description="Expenses and supplier bills recorded on the Expenses page appear here." />;
    }

    return (
        <div className="space-y-4">
            <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                    Latest expenses{active.length > latest.length ? ` (${latest.length} of ${active.length})` : ''}
                </p>
                <DataTable caption="Latest expenses" columns={columns} rows={latest} rowKey={(expense) => String(expense.id)} />
            </div>
        </div>
    );
}

/** Read-only list of the customer payments. They are added and cancelled on the Invoices & Payments page. */
function ProjectReceiptPanel({ projectId }: { projectId: string }) {
    const [receipts, setReceipts] = useState<ProjectReceiptRecord[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;
        setLoading(true);
        void listProjectReceipts(projectId).then((rows) => {
            if (!active) return;
            setReceipts(rows);
            setLoading(false);
        });
        return () => { active = false; };
    }, [projectId]);

    if (loading) return <p className="text-sm text-[var(--text-muted)]">Loading payments…</p>;
    if (receipts.length === 0) return <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="No payments yet" description="Payments from the customer appear here." />;

    const columns: Column<ProjectReceiptRecord>[] = [
        {
            key: 'receipt',
            header: 'Receipt',
            cell: (receipt) => (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className={receipt.voidedAt ? 'font-medium text-[var(--text-muted)] line-through' : 'font-medium text-[var(--text)]'}>{receipt.receiptNumber}</span>
                    {receipt.voidedAt && <StatusPill label="Cancelled" tone="danger" />}
                </span>
            ),
        },
        { key: 'date', header: 'Date', cell: (receipt) => <CellText>{receipt.receivedDate ? formatDate(receipt.receivedDate) : '-'}</CellText> },
        { key: 'method', header: 'Method', cell: (receipt) => <CellText>{paymentMethodLabel(receipt.paymentMethod)}</CellText> },
        { key: 'amount', header: 'Amount', align: 'right', cell: (receipt) => <span className={receipt.voidedAt ? 'font-medium text-[var(--text-muted)] line-through' : 'font-medium text-[var(--text)]'}>{formatINR(Number(receipt.amount ?? 0))}</span> },
    ];

    return (
        <>
            <DataTable caption="Payments received" columns={columns} rows={receipts} rowKey={(receipt) => String(receipt.id)} />
            <p className="mt-3 text-right text-sm text-[var(--text-muted)]">
                Total received <span className="font-semibold tabular-nums text-[var(--text)]">{formatINR(activeReceiptTotal(receipts))}</span>
                {receipts.some((receipt) => receipt.voidedAt) ? ' · cancelled receipts are not counted' : ''}
            </p>
        </>
    );
}

export function ProjectAttachmentsPanel({ projectId, canManage, project }: { projectId: string; canManage: boolean; project: ProjectRecord }) {
    const [items, setItems] = useState<ProjectAttachmentRecord[]>([]);
    const [sourceQuotation, setSourceQuotation] = useState<Quotation | null>(null);
    const [bookingReceipts, setBookingReceipts] = useState<FlatBilling[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState<{ storagePath: string; originalFilename: string; mimeType: string; visibility: 'internal' | 'published' }>({ storagePath: '', originalFilename: '', mimeType: '', visibility: 'internal' });
    const { company } = useCompany();
    const { push } = useToast();

    const loadAttachments = async () => {
        setLoading(true);
        const [attachments, quotation, bookingRows] = await Promise.all([
            listProjectAttachments(projectId),
            canManage && company?.companyId && project.sourceDocumentId ? getDocument(project.sourceDocumentId, company.companyId) : Promise.resolve(null),
            canManage && company?.companyId ? listFlatBillings(company.companyId) : Promise.resolve([]),
        ]);
        setItems(attachments);
        setSourceQuotation(quotation);
        setBookingReceipts(bookingRows);
        setLoading(false);
    };

    useEffect(() => {
        void loadAttachments();
    }, [projectId, project.sourceDocumentId, company?.companyId]);

    const handleCreate = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!form.storagePath.trim()) {
            push('error', 'Document link is required.');
            return;
        }
        if (!safeHttpUrl(form.storagePath)) {
            push('error', 'Document link must start with http:// or https://.');
            return;
        }

        setSaving(true);
        const created = await createProjectAttachmentResult({
            projectId,
            storagePath: form.storagePath.trim(),
            originalFilename: form.originalFilename.trim() || 'Document',
            mimeType: form.mimeType.trim() || null,
            visibilityStatus: form.visibility,
        });
        setSaving(false);

        if (!created.ok) {
            push('error', created.error || 'Could not add this document right now. Check the link and try again.');
            return;
        }

        push('success', 'Document added successfully.');
        setModalOpen(false);
        setForm({ storagePath: '', originalFilename: '', mimeType: '', visibility: 'internal' });
        await loadAttachments();
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        const ok = await deleteProjectAttachment(deleteId);
        setDeleteId(null);
        if (!ok) {
            push('error', 'Could not delete this document right now. Please try again.');
            return;
        }
        push('success', 'Document deleted successfully.');
        await loadAttachments();
    };

    const isAttachmentInCategory = (item: ProjectAttachmentRecord, category: 'quotation' | 'booking' | 'agreement' | 'other') => {
        const text = `${item.originalFilename || ''} ${item.storagePath || ''}`.toLowerCase();
        const isQuotation = text.includes('quotation') || text.includes('quote');
        const isBooking = text.includes('booking') || text.includes('receipt');
        const isAgreement = text.includes('agreement') || text.includes('jda');
        if (category === 'quotation') return isQuotation;
        if (category === 'booking') return isBooking;
        if (category === 'agreement') return isAgreement;
        return !isQuotation && !isBooking && !isAgreement;
    };

    const quotationAttachments = items.filter((item) => isAttachmentInCategory(item, 'quotation'));
    const bookingAttachments = items.filter((item) => isAttachmentInCategory(item, 'booking'));
    const agreementAttachments = items.filter((item) => isAttachmentInCategory(item, 'agreement'));
    const otherAttachments = items.filter((item) => isAttachmentInCategory(item, 'other'));
    const recentBookingReceipts = [...bookingReceipts]
        .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime())
        .slice(0, 5);
    const quotationCount = (sourceQuotation ? 1 : 0) + quotationAttachments.length;
    const bookingCount = recentBookingReceipts.length + bookingAttachments.length;
    const agreementCount = agreementAttachments.length;
    const otherCount = otherAttachments.length;

    const renderAttachmentRows = (rows: ProjectAttachmentRecord[], emptyMessage: string) => {
        if (rows.length === 0) {
            return <div className="mt-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] p-3 text-sm text-[var(--text-muted)]">{emptyMessage}</div>;
        }

        return (
            <div className="mt-3 space-y-2">
                {rows.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-4 rounded-xl border border-[var(--border)] p-3">
                        <div>
                            <p className="font-medium text-[var(--text)]">{item.originalFilename || 'Document'} <span className="ml-1 align-middle"><StatusPill label={item.visibilityStatus === 'published' ? 'Customer-visible' : 'Internal'} tone={item.visibilityStatus === 'published' ? 'success' : 'neutral'} /></span></p>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">{item.mimeType || 'file'} - {item.createdAt ? formatDate(item.createdAt) : 'Recent'}</p>
                        </div>
                        <div className="flex items-center gap-2">
                            {safeHttpUrl(item.storagePath) ? (
                                <a href={safeHttpUrl(item.storagePath) ?? undefined} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]">
                                    <Link2 className="h-4 w-4" /> Open
                                </a>
                            ) : (
                                <span title="This stored link is not a web address, so it is not opened from here." className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] p-2 text-xs text-[var(--text-muted)]">
                                    <Link2 className="h-4 w-4" /> Link not openable
                                </span>
                            )}
                            {canManage ? <AppButton variant="danger" className={tableDeleteButtonClass} onClick={() => setDeleteId(item.id)}><Trash2 className="h-4 w-4" /></AppButton> : null}
                        </div>
                    </div>
                ))}
            </div>
        );
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading documents...</div>;

    return (
        <>
            <PremiumCard className="p-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Documents</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Project-linked files and references.</p>
                    </div>
                    {canManage ? <AppButton variant="primary" onClick={() => setModalOpen(true)}><Plus className="h-4 w-4" /> Add document</AppButton> : null}
                </div>

                {canManage ? (
                    <>
                        <div className="mt-4 grid gap-3 md:grid-cols-2">
                            <a href="/quotations" className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-soft)]">
                                Open quotations
                            </a>
                            <a href="/client-receipts" className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-soft)]">
                                Open flat bookings
                            </a>
                        </div>

                        <p className="mt-5 text-sm text-[var(--text-muted)]">
                            {project.sourceDocumentId ? 'The source quotation, its BOQ and payment schedule are shown on the Overview tab.' : 'No source quotation is linked to this project.'}
                        </p>

                        <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm text-[var(--text-secondary)]">
                            <p className="font-medium">Recent flat bookings</p>
                            {recentBookingReceipts.length === 0 ? (
                                <p className="mt-2 text-sm text-[var(--text-muted)]">No recent flat bookings.</p>
                            ) : (
                                <div className="mt-2 space-y-1">
                                    {recentBookingReceipts.map((receipt) => (
                                        <div key={receipt.id} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm">
                                            <div>
                                                <p className="font-medium text-[var(--text)]">{receipt.receiptNumber || 'Receipt'}</p>
                                                <p className="text-xs text-[var(--text-muted)]">{receipt.updatedAt ? formatDate(receipt.updatedAt) : 'Recent'}</p>
                                            </div>
                                            <span className="text-xs text-[var(--text-muted)]">{receipt.buyerName || 'Buyer pending'}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </>
                ) : null}

                <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm text-[var(--text-secondary)]">
                    <p className="font-medium">Agreements</p>
                    {project.businessModel === 'property_development' && project.developmentArrangement === 'joint_development' ? (
                        <div className="mt-2 grid gap-3 md:grid-cols-2">
                            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Joint Development Agreement (JDA) reference</p>
                                <p className="mt-1 text-sm text-[var(--text)]">{project.jdaAgreementReference || 'N/A'}</p>
                            </div>
                            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Joint Development Agreement (JDA) date</p>
                                <p className="mt-1 text-sm text-[var(--text)]">{project.jdaAgreementDate ? formatDate(project.jdaAgreementDate) : 'N/A'}</p>
                            </div>
                            <div className="rounded-xl border border-[var(--surface-soft)] px-3 py-2.5 md:col-span-2">
                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Joint Development Agreement (JDA) document</p>
                                {safeHttpUrl(project.jdaAgreementDocumentUrl) ? (
                                    <a href={safeHttpUrl(project.jdaAgreementDocumentUrl) ?? undefined} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-[var(--primary)] hover:underline">
                                        Open JDA document
                                        <Link2 className="h-3.5 w-3.5" />
                                    </a>
                                ) : (
                                    <p className="mt-1 text-sm text-[var(--text)]">N/A</p>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="mt-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] p-3 text-sm text-[var(--text-muted)]">No Joint Development Agreement (JDA) details for this project type.</div>
                    )}
                </div>

                <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm text-[var(--text-secondary)]">
                    <p className="font-medium">Other attachments</p>
                    {renderAttachmentRows(otherAttachments, 'No other attachments yet.')}
                </div>

                {items.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<FileText className="h-5 w-5" />} title="No project attachments yet" description="Add drawings, permits, or supporting files." /></div>
                ) : null}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Document" title="Add document" onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleCreate} className="space-y-4">
                        <div className="grid gap-3">
                            <Field label="Document link (https://…)" required>
                                <input className={inputClass} placeholder="https://" value={form.storagePath} onChange={(event) => setForm((prev) => ({ ...prev, storagePath: event.target.value }))} />
                            </Field>
                            <Field label="File name">
                                <input className={inputClass} value={form.originalFilename} onChange={(event) => setForm((prev) => ({ ...prev, originalFilename: event.target.value }))} />
                            </Field>
                            <Field label="Mime type">
                                <input className={inputClass} value={form.mimeType} onChange={(event) => setForm((prev) => ({ ...prev, mimeType: event.target.value }))} />
                            </Field>
                            <Field label="Who can see this">
                                <select className={inputClass} value={form.visibility} onChange={(event) => setForm((prev) => ({ ...prev, visibility: event.target.value as 'internal' | 'published' }))}>
                                    <option value="internal">Internal only — your team</option>
                                    <option value="published">Shared with the customer and investors who have portal access to this project</option>
                                </select>
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : 'Add document'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Delete document?"
                message="This will remove the selected document from the project."
                danger
                confirmLabel="Delete document"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}
