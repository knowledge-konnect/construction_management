import { PremiumCard, SkeletonRow, StatusPill } from '@/components/ui/DesignSystem';
import { BUSINESS_MODEL_OPTIONS, calculateProjectedMargin } from '@/lib/businessModels';
import { formatDate, formatINR } from '@/lib/utils';
import { listParties, type PartyRecord } from '@/services/party.service';
import { type ProjectRecord } from '@/services/project.service';
import { listMaterialReceipts, listProjectExpenses, listProjectProgressUpdates, listProjectReceipts, listProjectStages, listPurchaseOrdersForProject } from '@/services/projectCost.service';
import { ArrowUpRight, Link2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

const statusLabelMap: Record<string, string> = {
    planned: 'Planned',
    in_progress: 'In progress',
    on_hold: 'On hold',
    completed: 'Completed',
    cancelled: 'Cancelled',
};
const statusToneMap: Record<string, 'neutral' | 'success' | 'warning' | 'danger' | 'info'> = {
    planned: 'neutral',
    in_progress: 'info',
    on_hold: 'warning',
    completed: 'success',
    cancelled: 'danger',
};
export function ProjectOverviewPanel({ project }: { project: ProjectRecord }) {
    const [loading, setLoading] = useState(true);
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
        currentStage: string | null;
        upcomingStages: string[];
        expectedCompletionDate: string | null;
    }>({
        overallCompletion: null,
        completedStages: 0,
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
            setLoading(true);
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
                    listProjectExpenses(project.id),
                    listProjectReceipts(project.id),
                    listProjectProgressUpdates(project.id),
                ]);

                if (project.businessModel === 'property_development' && project.developmentArrangement === 'joint_development' && project.landownerPartyId) {
                    const parties = await listParties();
                    nextLandowner = parties.find((party) => party.id === project.landownerPartyId) ?? null;
                }

                if (project.businessModel === 'material_supply') {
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

                    const totalAcceptedQuantity = materialReceipts.reduce(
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
                const overallCompletion = orderedStages.length > 0
                    ? Math.round(orderedStages.reduce((sum, row) => sum + Number(row.completionPercentage ?? 0), 0) / orderedStages.length)
                    : null;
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
                        description: `${receipt.paymentMethod} • ${formatINR(Number(receipt.amount ?? 0))}`,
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
                    completedStages: orderedStages.filter((row) => row.status === 'completed' || row.status === 'skipped').length,
                    currentStage: currentStage ? currentStage.name : null,
                    upcomingStages,
                    expectedCompletionDate,
                });
                setRecentActivity(activity);
            } catch (err) {
                console.error(err);
                if (!active) return;
                setError('Could not load overview summary right now.');
            } finally {
                if (active) setLoading(false);
            }
        };

        void load();
        return () => {
            active = false;
        };
    }, [project.id, project.businessModel, project.developmentArrangement, project.expectedEndDate, project.landownerPartyId]);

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

    const formatCurrencyValue = (value: number | null | undefined) => {
        if (value === null || value === undefined) return 'N/A';
        return formatINR(Number(value));
    };

    const formatCountValue = (value: number | null | undefined) => {
        if (value === null || value === undefined) return 'N/A';
        return String(value);
    };

    const kpiCards = useMemo(() => {
        switch (project.businessModel) {
            case 'property_development': {
                const commonPropertyCards = [
                    { label: 'Total Project Flats', value: formatCountValue(project.totalProjectFlats), tone: 'Projected baseline' },
                    { label: 'Estimated Construction Cost', value: project.budgetAmount == null ? 'N/A' : formatCurrencyValue(project.budgetAmount), tone: 'Projected' },
                    { label: 'Projected Profit', value: projectedProfit === null ? 'N/A' : formatCurrencyValue(projectedProfit), tone: 'Projected' },
                ];

                if (project.developmentArrangement === 'joint_development') {
                    return [
                        { label: 'Builder Share Flats', value: formatCountValue(project.builderShareUnits), tone: 'Allocation' },
                        { label: 'Landowner Share Flats', value: formatCountValue(project.landownerShareUnits), tone: 'Allocation' },
                        { label: 'Builder Share Expected Sales Value', value: formatCurrencyValue(project.projectedSalesValue), tone: 'Projected revenue' },
                        ...commonPropertyCards,
                    ];
                }

                return [
                    { label: 'Expected Sales Value', value: formatCurrencyValue(project.projectedSalesValue), tone: 'Projected revenue' },
                    { label: 'Land Purchase Cost', value: formatCurrencyValue(project.landCost), tone: 'Projected cost' },
                    ...commonPropertyCards,
                ];
            }
            case 'civil_works_contract':
                return [
                    { label: 'Contract Amount', value: formatCurrencyValue(project.contractAmount), tone: 'Projected revenue' },
                    { label: 'Project Budget', value: project.budgetAmount == null ? 'N/A' : formatCurrencyValue(project.budgetAmount), tone: 'Projected cost' },
                    { label: 'Projected Profit', value: projectedProfit === null ? 'N/A' : formatCurrencyValue(projectedProfit), tone: 'Projected' },
                ];
            case 'material_supply':
                return [
                    { label: 'Order Value', value: materialSupplySnapshot.orderValue == null ? 'N/A' : formatCurrencyValue(materialSupplySnapshot.orderValue), tone: 'Order summary' },
                    { label: 'Delivery Status', value: materialSupplySnapshot.deliveryStatus ?? 'N/A', tone: 'Execution' },
                    { label: 'Pending Delivery', value: materialSupplySnapshot.pendingDeliveryQuantity == null ? 'N/A' : `${materialSupplySnapshot.pendingDeliveryQuantity} units`, tone: 'Execution' },
                ];
            case 'contract_construction':
            default:
                return [
                    { label: 'Contract Value', value: formatCurrencyValue(project.contractAmount), tone: 'Projected revenue' },
                    { label: 'Project Budget', value: project.budgetAmount == null ? 'N/A' : formatCurrencyValue(project.budgetAmount), tone: 'Projected cost' },
                    { label: 'Projected Profit', value: projectedProfit === null ? 'N/A' : formatCurrencyValue(projectedProfit), tone: 'Projected' },
                ];
        }
    }, [materialSupplySnapshot.deliveryStatus, materialSupplySnapshot.orderValue, materialSupplySnapshot.pendingDeliveryQuantity, project.budgetAmount, project.builderShareUnits, project.businessModel, project.contractAmount, project.developmentArrangement, project.landCost, project.landownerShareUnits, project.projectedSalesValue, project.totalProjectFlats, projectedProfit]);

    const overviewFields = [
        { label: 'Project number', value: project.projectNumber || 'Pending' },
        { label: 'Project category', value: project.projectTypeSnapshot || 'Not selected' },
        { label: 'Business type', value: businessTypeLabel },
        { label: 'Development type', value: developmentTypeLabel },
        { label: 'Project address', value: project.siteAddress || 'Address pending' },
        { label: 'Status', value: statusLabelMap[project.status] ?? project.status },
        { label: 'Start date', value: project.startDate ? formatDate(project.startDate) : 'Pending' },
        { label: 'Expected completion', value: project.expectedEndDate ? formatDate(project.expectedEndDate) : 'Pending' },
    ];

    const quickNavigation = [
        { label: 'Execution', href: `?tab=Execution`, helper: 'Stages and updates' },
        { label: 'Finance', href: `?tab=Finance`, helper: 'Costs and receipts' },
        ...(project.businessModel === 'property_development' ? [{ label: 'Inventory', href: `?tab=Inventory`, helper: 'Units and allocation' }] : []),
        { label: 'Documents', href: `?tab=Documents`, helper: 'Files and attachments' },
    ];

    return (
        <div className="space-y-6">
            {error && <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-fg)]">{error}</div>}

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {kpiCards.map((item) => (
                    <PremiumCard key={item.label} className="p-5">
                        <div className="flex items-start justify-between gap-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">{item.label}</p>
                            <span className="rounded-full border border-[var(--info-border)] bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.08em] text-[var(--primary)]">
                                {item.tone}
                            </span>
                        </div>
                        {loading ? <SkeletonRow className="mt-4 h-7 w-24" /> : <p className="mt-4 text-xl font-semibold text-[var(--text)]">{item.value}</p>}
                    </PremiumCard>
                ))}
            </div>

            <div className="grid gap-4 xl:grid-cols-[1.5fr_0.9fr]">
                <PremiumCard className="p-5">
                    <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">Project overview</p>
                        <StatusPill label={statusLabelMap[project.status] ?? project.status} tone={statusToneMap[project.status] ?? 'neutral'} />
                    </div>
                    <h2 className="mt-3 text-2xl font-bold tracking-[-0.04em] text-[var(--text)]">{project.name}</h2>
                    <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {overviewFields.map((field) => (
                            <div key={field.label} className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                                <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">{field.label}</dt>
                                <dd className="mt-1 text-sm font-medium text-[var(--text)]">{field.value}</dd>
                            </div>
                        ))}
                    </dl>
                    <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Project notes</p>
                        <p className="mt-2 text-xs text-[var(--text-secondary)]">{project.description || 'No notes yet.'}</p>
                    </div>
                </PremiumCard>

                <PremiumCard className="p-5">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">Quick navigation</p>
                    <div className="mt-4 space-y-2">
                        {quickNavigation.map((item) => (
                            <a key={item.label} href={item.href} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-left transition hover:border-[var(--primary)] hover:bg-[var(--primary-soft)]">
                                <div>
                                    <p className="text-sm font-semibold text-[var(--text)]">{item.label}</p>
                                    <p className="text-xs text-[var(--text-muted)]">{item.helper}</p>
                                </div>
                                <ArrowUpRight className="h-4 w-4 text-[var(--primary)]" />
                            </a>
                        ))}
                    </div>
                </PremiumCard>
            </div>

            <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
                <PremiumCard className="p-5">
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-base font-semibold text-[var(--text)]">Project progress</p>
                        {projectProgress.overallCompletion !== null ? (
                            <div className="rounded-full border border-[var(--info-border)] bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--primary)]">
                                {projectProgress.overallCompletion}% complete
                            </div>
                        ) : null}
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Completed</p>
                            <p className="mt-2 text-xl font-semibold text-[var(--text)]">{projectProgress.completedStages}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Current stage</p>
                            <p className="mt-2 text-sm font-semibold text-[var(--text)]">{projectProgress.currentStage || 'Not started'}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Expected completion</p>
                            <p className="mt-2 text-sm font-semibold text-[var(--text)]">{projectProgress.expectedCompletionDate ? formatDate(projectProgress.expectedCompletionDate) : (project.expectedEndDate ? formatDate(project.expectedEndDate) : 'Pending')}</p>
                        </div>
                    </div>

                    <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Upcoming stages</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                            {projectProgress.upcomingStages.length > 0 ? (
                                projectProgress.upcomingStages.map((stage) => (
                                    <span key={stage} className="rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-xs font-medium text-[var(--text)]">{stage}</span>
                                ))
                            ) : (
                                <span className="text-sm text-[var(--text-muted)]">No upcoming stages pending.</span>
                            )}
                        </div>
                    </div>
                </PremiumCard>

                <PremiumCard className="p-5">
                    <p className="text-base font-semibold text-[var(--text)]">Recent activity</p>
                    <div className="mt-4 space-y-3">
                        {recentActivity.length > 0 ? (
                            recentActivity.map((item) => (
                                <a key={item.id} href={item.href} className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3 text-left hover:border-[var(--primary)]">
                                    <div>
                                        <p className="text-sm font-semibold text-[var(--text)]">{item.label}</p>
                                        <p className="mt-1 text-xs text-[var(--text-muted)]">{item.description}</p>
                                    </div>
                                    <div className="flex flex-col items-end gap-2">
                                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.08em] ${item.tone === 'success' ? 'border border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success-fg)]' : item.tone === 'warning' ? 'border border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning-fg)]' : 'border border-[var(--info-border)] bg-[var(--primary-soft)] text-[var(--primary)]'}`}>
                                            {item.tone}
                                        </span>
                                        <span className="text-xs text-[var(--text-muted)]">{item.date ? formatDate(item.date) : 'Recent'}</span>
                                    </div>
                                </a>
                            ))
                        ) : (
                            <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-soft)] p-3 text-sm text-[var(--text-muted)]">
                                No recent activity is available yet for this project.
                            </div>
                        )}
                    </div>
                </PremiumCard>
            </div>

            {project.businessModel === 'property_development' && project.developmentArrangement === 'joint_development' && (
                <PremiumCard className="p-5">
                    <p className="text-base font-semibold text-[var(--text)]">Joint development details</p>
                    <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Landowner</p>
                            <p className="mt-1 text-sm font-medium text-[var(--text)]">{landownerParty?.name || 'Not assigned'}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Total flats</p>
                            <p className="mt-1 text-sm font-medium text-[var(--text)]">{project.totalProjectFlats ?? 'N/A'}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Builder's flats</p>
                            <p className="mt-1 text-sm font-medium text-[var(--text)]">{project.builderShareUnits ?? 'N/A'}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft] px-3 py-2.5">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Landowner's flats</p>
                            <p className="mt-1 text-sm font-medium text-[var(--text)]">{project.landownerShareUnits ?? 'N/A'}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">JDA agreement number</p>
                            <p className="mt-1 text-sm font-medium text-[var(--text)]">{project.jdaAgreementReference || 'N/A'}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">JDA agreement date</p>
                            <p className="mt-1 text-sm font-medium text-[var(--text)]">{project.jdaAgreementDate ? formatDate(project.jdaAgreementDate) : 'N/A'}</p>
                        </div>
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 md:col-span-2 xl:col-span-2">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">JDA document link</p>
                            {project.jdaAgreementDocumentUrl ? (
                                <a href={project.jdaAgreementDocumentUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-[var(--primary)] underline-offset-2 hover:underline">
                                    {project.jdaAgreementDocumentUrl}
                                    <Link2 className="h-3.5 w-3.5" />
                                </a>
                            ) : (
                                <p className="mt-1 text-sm font-medium text-[var(--text)]">N/A</p>
                            )}
                        </div>
                    </div>
                </PremiumCard>
            )}
        </div>
    );
}
