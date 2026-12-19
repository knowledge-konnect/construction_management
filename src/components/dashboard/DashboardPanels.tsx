import CompanyResultPanel from '@/components/CompanyResultPanel';
import { EmptyState, PremiumCard, SkeletonRow, StatusPill } from '@/components/ui/DesignSystem';
import {
    formatCompactINR,
    topCustomersOwing,
    type AttentionItem,
    type MoneySummary,
    type PendingReconciliation,
    type ProjectStatusCounts,
} from '@/lib/dashboardSummary';
import { formatINR } from '@/lib/utils';
import type { CompanyResultFigures, DashboardFlatSales, DashboardReport, DashboardUpcomingItem, UpcomingKind } from '@/services/report.service';
import { ArrowRight, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';

/* ------------------------------ shared bits ------------------------------ */

export function SectionCard({ title, subtitle, action, children, className = '' }: {
    title: ReactNode;
    subtitle?: string;
    action?: ReactNode;
    children: ReactNode;
    className?: string;
}) {
    return (
        <PremiumCard className={`min-w-0 overflow-hidden print:break-inside-avoid ${className}`}>
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
                <div className="min-w-0">
                    <h2 className="text-base font-semibold text-[var(--text)]">{title}</h2>
                    {subtitle && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{subtitle}</p>}
                </div>
                {action}
            </div>
            {children}
        </PremiumCard>
    );
}

export function CardLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-1 py-1 text-sm font-semibold text-[var(--primary-fg)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
            {children}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
    );
}

function ListSkeleton({ rows = 3 }: { rows?: number }) {
    return (
        <div className="divide-y divide-[var(--border)] px-4 py-1" aria-busy="true">
            {Array.from({ length: rows }).map((_, i) => (
                <div key={i} className="flex items-center justify-between gap-4 py-3">
                    <div className="space-y-2">
                        <SkeletonRow className="h-4 w-44" />
                        <SkeletonRow className="h-3 w-28" />
                    </div>
                    <SkeletonRow className="h-4 w-16" />
                </div>
            ))}
        </div>
    );
}

const rowButton = 'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-soft)] focus-visible:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)]';

/* ------------------------------ money overview ------------------------------ */

function MoneyColumn({ label, headline, headlineTone = 'text-[var(--text)]', headlineLabel, overdue, sum, note, detail, linkLabel, onOpen, exact }: {
    label: string;
    headline: string;
    headlineTone?: string;
    headlineLabel: string;
    overdue?: ReactNode;
    sum?: ReactNode;
    note: string;
    /** The longer explanation, one tap away so it does not push the page down. */
    detail: string;
    linkLabel: string;
    onOpen: () => void;
    exact?: string;
}) {
    return (
        <section aria-label={label} className="flex min-w-0 flex-col p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">{label}</h3>
            <p className={`mt-2 text-3xl font-extrabold leading-none tabular-nums tracking-tight ${headlineTone}`} title={exact}>{headline}</p>
            <p className="mt-1.5 text-sm font-semibold text-[var(--text)]">{headlineLabel}</p>
            {overdue && <div className="mt-2">{overdue}</div>}
            {sum && <p className="mt-3 inline-flex max-w-full flex-wrap items-center gap-x-1.5 self-start rounded-lg bg-[var(--surface-soft)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)]">{sum}</p>}
            <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">{note}</p>
            <details className="group mt-1 text-xs leading-5 text-[var(--text-muted)]">
                <summary className="cursor-pointer select-none py-1 font-medium text-[var(--text-secondary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">How this is worked out</summary>
                <p className="pb-1">{detail}</p>
            </details>
            <button
                type="button"
                onClick={onOpen}
                className="mt-auto inline-flex items-center gap-1 self-start rounded-md pt-3 text-sm font-semibold text-[var(--primary-fg)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
                {linkLabel}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
        </section>
    );
}

const Amt = ({ value }: { value: number }) => <b className="font-semibold tabular-nums text-[var(--text)]" title={formatINR(value)}>{formatCompactINR(value)}</b>;

function OverdueChip({ figure, noun }: { figure: { amount: number; count: number } | null; noun: string }) {
    if (!figure) return null;
    if (figure.count === 0) return <span className="text-xs font-medium text-[var(--success-fg)]">Nothing overdue</span>;
    return <StatusPill tone="danger" label={`${formatCompactINR(figure.amount)} overdue · ${figure.count} ${noun}${figure.count === 1 ? '' : 's'}`} />;
}

export function MoneyOverview({ summary, loading, onOpen }: {
    summary: MoneySummary | null;
    loading: boolean;
    onOpen: (target: 'invoices' | 'expenses' | 'reports') => void;
}) {
    if (loading || !summary) {
        return (
            <PremiumCard className="grid divide-y divide-[var(--border)] md:grid-cols-3 md:divide-x md:divide-y-0" aria-busy="true" aria-label="Loading money overview">
                {[0, 1, 2].map((i) => (
                    <div key={i} className="space-y-3 p-5">
                        <SkeletonRow className="h-3 w-20" />
                        <SkeletonRow className="h-8 w-32" />
                        <SkeletonRow className="h-3 w-40" />
                        <SkeletonRow className="h-6 w-full" />
                    </div>
                ))}
            </PremiumCard>
        );
    }
    const { customers, suppliers, cash } = summary;
    return (
        <PremiumCard className="grid divide-y divide-[var(--border)] md:grid-cols-3 md:divide-x md:divide-y-0 print:break-inside-avoid">
            <MoneyColumn
                label="Customers"
                headline={formatCompactINR(customers.pending)}
                exact={formatINR(customers.pending)}
                headlineTone={customers.pending > 0 ? 'text-[var(--warning-fg)]' : 'text-[var(--text)]'}
                headlineLabel="Pending from customers"
                overdue={(
                    <div className="space-y-1">
                        <OverdueChip figure={customers.overdue} noun="invoice" />
                        {customers.unappliedAdvances > 0 && (
                            <p className="text-xs text-[var(--text-muted)]">
                                <b className="font-semibold tabular-nums text-[var(--text-secondary)]">{formatCompactINR(customers.unappliedAdvances)}</b> advances received, not applied to invoices. Overdue is shown before advances.
                            </p>
                        )}
                    </div>
                )}
                sum={(
                    <>
                        <Amt value={customers.invoiced} /> invoiced
                        <span aria-hidden="true">−</span>
                        <Amt value={customers.paidAgainstInvoices} /> paid against invoices
                        {customers.advancesSetOff > 0 && (<><span aria-hidden="true">−</span><Amt value={customers.advancesSetOff} /> advances</>)}
                    </>
                )}
                note="Issued invoices, including GST."
                detail="Issued invoices only, including GST. Cancelled receipts are left out. Pending is net of each customer's own advances. Overdue is the full balance of invoices past their due date; advances are not treated as payments against them."
                linkLabel="View invoices"
                onOpen={() => onOpen('invoices')}
            />
            <MoneyColumn
                label="Suppliers"
                headline={formatCompactINR(suppliers.pending)}
                exact={formatINR(suppliers.pending)}
                headlineLabel="Pending to suppliers"
                overdue={<OverdueChip figure={suppliers.overdue} noun="bill" />}
                sum={suppliers.paidOut === null ? undefined : (
                    <>
                        <Amt value={suppliers.billed} /> billed
                        <span aria-hidden="true">−</span>
                        <Amt value={suppliers.paidOut} /> paid
                        {suppliers.unpaidDirect > 0 && (
                            <>
                                <span aria-hidden="true">=</span>
                                <Amt value={suppliers.pending} /> suppliers
                                <span aria-hidden="true">+</span>
                                <Amt value={suppliers.unpaidDirect} /> unpaid direct expenses
                            </>
                        )}
                    </>
                )}
                note="Supplier bills less payments recorded."
                detail="Supplier bills less the payments recorded. A bill is not money out until it is paid. Direct expenses without a supplier bill are listed separately when unpaid."
                linkLabel="View expenses"
                onOpen={() => onOpen('expenses')}
            />
            <MoneyColumn
                label="Cash"
                headline={formatCompactINR(cash.net)}
                exact={formatINR(cash.net)}
                headlineTone={cash.net < 0 ? 'text-[var(--danger-fg)]' : 'text-[var(--success-fg)]'}
                headlineLabel="Cash in – cash out"
                overdue={<StatusPill tone="neutral" label="Project cash only" />}
                sum={cash.showSum && cash.paidOut !== null ? (
                    <>
                        <Amt value={cash.received} /> received
                        <span aria-hidden="true">−</span>
                        <Amt value={cash.paidOut} /> paid out
                    </>
                ) : undefined}
                note="Received minus paid out on projects. Not a bank balance."
                detail="Money received minus money paid on projects. Leaves out investor money, flat-booking payments and office & general expenses. Not a bank balance or cash in hand."
                linkLabel="Open reports"
                onOpen={() => onOpen('reports')}
            />
        </PremiumCard>
    );
}

/* ------------------------------ needs attention ------------------------------ */

const attentionDot = { danger: 'bg-[var(--danger)]', warning: 'bg-[var(--warning)]', info: 'bg-[var(--info)]' } as const;

export function NeedsAttention({ items, loading, onOpen }: {
    items: AttentionItem[];
    loading: boolean;
    onOpen: (item: AttentionItem) => void;
}) {
    return (
        <SectionCard
            title="Needs attention"
            subtitle="Things that need a decision or a follow-up"
            action={items.length > 0 ? <StatusPill label={String(items.length)} tone="warning" /> : undefined}
        >
            {loading ? (
                <ListSkeleton />
            ) : items.length === 0 ? (
                <div role="status" className="flex items-center gap-2 px-4 py-5 text-sm text-[var(--success-fg)]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span><b className="font-semibold">Nothing needs attention.</b> No overdue dues, budget overruns, late projects or missing progress updates.</span>
                </div>
            ) : (
                <ol className="divide-y divide-[var(--border)]">
                    {items.map((item) => (
                        <li key={item.key}>
                            <button type="button" onClick={() => onOpen(item)} className={rowButton}>
                                <span className={`h-2 w-2 shrink-0 rounded-full ${attentionDot[item.tone]}`} aria-hidden="true" />
                                <span className="min-w-0 flex-1 text-sm leading-5 text-[var(--text)]">
                                    <b className="font-semibold">{item.lead}</b>{item.text}
                                    {item.detail && <span className="mt-0.5 block text-xs text-[var(--text-muted)]">{item.detail}</span>}
                                </span>
                                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" aria-hidden="true" />
                            </button>
                        </li>
                    ))}
                </ol>
            )}
        </SectionCard>
    );
}

/* -------------------------------- coming up -------------------------------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const UPCOMING_LABEL: Record<UpcomingKind, string> = {
    customer_invoice: 'Customer invoice due',
    supplier_bill: 'Supplier bill due',
    stage_end: 'Stage planned to end',
    po_delivery: 'Material delivery expected',
    flat_instalment: 'Flat instalment due',
};
const UPCOMING_LIMIT = 5;

export function ComingUp({ items, loading, onOpen }: {
    items: DashboardUpcomingItem[];
    loading: boolean;
    onOpen: (item: DashboardUpcomingItem) => void;
}) {
    const shown = items.slice(0, UPCOMING_LIMIT);
    return (
        <SectionCard title="Coming up" subtitle="Next 14 days, from due dates already recorded">
            {loading ? (
                <ListSkeleton />
            ) : shown.length === 0 ? (
                <p className="px-4 py-5 text-sm text-[var(--text-muted)]">Nothing is due in the next 14 days.</p>
            ) : (
                <>
                    <ol className="divide-y divide-[var(--border)]">
                        {shown.map((item, index) => {
                            const [, month, day] = item.date.split('-');
                            const moneyIn = item.kind === 'customer_invoice' || item.kind === 'flat_instalment';
                            return (
                                <li key={`${item.kind}-${item.date}-${index}`}>
                                    <button type="button" onClick={() => onOpen(item)} className={rowButton}>
                                        <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] leading-none" aria-hidden="true">
                                            <span className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">{MONTHS[Number(month) - 1]}</span>
                                            <span className="mt-0.5 text-base font-bold tabular-nums text-[var(--text)]">{day}</span>
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{UPCOMING_LABEL[item.kind]}</span>
                                            <span className="block truncate text-sm font-semibold text-[var(--text)]">{item.title}</span>
                                            {item.subtitle && <span className="block truncate text-xs text-[var(--text-muted)]">{item.subtitle}</span>}
                                        </span>
                                        {item.amount !== null ? (
                                            <span className={`shrink-0 text-sm font-semibold tabular-nums ${moneyIn ? 'text-[var(--success-fg)]' : 'text-[var(--text)]'}`} title={formatINR(item.amount)}>{formatCompactINR(item.amount)}</span>
                                        ) : item.percent !== null ? (
                                            <span className="shrink-0 text-xs font-medium tabular-nums text-[var(--text-muted)]">{Math.round(item.percent)}% done</span>
                                        ) : null}
                                    </button>
                                </li>
                            );
                        })}
                    </ol>
                    {items.length > shown.length && (
                        <p className="border-t border-[var(--border)] px-4 py-2 text-xs text-[var(--text-muted)]">+{items.length - shown.length} more in the next 14 days</p>
                    )}
                </>
            )}
        </SectionCard>
    );
}

/* ------------------------------ who owes you most ------------------------------ */

export function WhoOwesYou({ defaulters, totalPending, loading, onOpenAll }: {
    defaulters: DashboardReport['defaulters'];
    totalPending: number;
    loading: boolean;
    onOpenAll: () => void;
}) {
    const { top, otherAmount } = topCustomersOwing(defaulters, totalPending, 3);
    return (
        <SectionCard title="Who owes you most" subtitle="Top customers by amount pending" action={<CardLink onClick={onOpenAll}>All customers</CardLink>}>
            {loading ? (
                <ListSkeleton />
            ) : top.length === 0 ? (
                <p className="px-4 py-5 text-sm text-[var(--text-muted)]">No customer has an amount pending.</p>
            ) : (
                <ul className="divide-y divide-[var(--border)]">
                    {top.map((row) => (
                        <li key={row.customerId} className="flex items-center justify-between gap-3 px-4 py-3">
                            <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-[var(--text)]">{row.name}</p>
                                <p className="text-xs text-[var(--text-muted)]">{row.invoices} unpaid invoice{row.invoices === 1 ? '' : 's'}</p>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1">
                                <span className="text-sm font-semibold tabular-nums text-[var(--text)]" title={formatINR(row.amount)}>{formatCompactINR(row.amount)}</span>
                                {row.overdueInvoices > 0 && <StatusPill tone="danger" label={`${row.overdueInvoices} overdue`} />}
                            </div>
                        </li>
                    ))}
                    {otherAmount > 0 && (
                        <li className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-[var(--text-secondary)]">
                            <span>Other customers</span>
                            <span className="font-semibold tabular-nums text-[var(--text)]" title={formatINR(otherAmount)}>{formatCompactINR(otherAmount)}</span>
                        </li>
                    )}
                </ul>
            )}
        </SectionCard>
    );
}

/* -------------------------------- flat sales -------------------------------- */

export function FlatSalesCard({ flatSales, loading, onOpen }: {
    flatSales: DashboardFlatSales;
    loading: boolean;
    onOpen: () => void;
}) {
    const pct = flatSales.agreementValue > 0 ? Math.min(100, (flatSales.paid / flatSales.agreementValue) * 100) : 0;
    return (
        <SectionCard title="Flat sales" subtitle="Property development bookings" action={<CardLink onClick={onOpen}>Flat bookings</CardLink>}>
            {loading ? (
                <ListSkeleton rows={2} />
            ) : flatSales.bookings === 0 ? (
                <div className="p-4">
                    <EmptyState title="No flat bookings yet" description="Bookings you record for your property-development projects will be totalled here." />
                </div>
            ) : (
                <div className="space-y-3 p-4">
                    <dl className="grid grid-cols-3 gap-3">
                        {([['Agreement value', flatSales.agreementValue], ['Paid', flatSales.paid], ['Balance due', flatSales.balanceDue]] as const).map(([label, value]) => (
                            <div key={label} className="min-w-0">
                                <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
                                <dd className="mt-0.5 truncate text-lg font-bold tabular-nums text-[var(--text)]" title={formatINR(value)}>{formatCompactINR(value)}</dd>
                            </div>
                        ))}
                    </dl>
                    <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Share of agreement value paid">
                        <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">{flatSales.bookings} booking{flatSales.bookings === 1 ? '' : 's'} · {Math.round(pct)}% of agreement value paid</p>
                    {flatSales.overdue && (
                        flatSales.overdue.count > 0 ? (
                            <p className="flex flex-wrap items-center gap-2 text-sm">
                                <StatusPill tone="danger" label={`${formatCompactINR(flatSales.overdue.amount)} overdue · ${flatSales.overdue.count} instalment${flatSales.overdue.count === 1 ? '' : 's'}`} />
                            </p>
                        ) : (
                            <p className="text-xs font-medium text-[var(--success-fg)]">No instalments overdue</p>
                        )
                    )}
                    <p className="border-t border-[var(--border)] pt-3 text-xs text-[var(--text-muted)]">Booking payments are kept separate. They are not part of the invoice and receipt figures on this page.</p>
                </div>
            )}
        </SectionCard>
    );
}

/* ------------------------------ company result ------------------------------ */

const money = (value: number | null | undefined) => (value == null ? 'Not available' : formatCompactINR(value));

/** The two bottom lines of the company result, with the full working one click away. All-projects view only. */
export function CompanyResultSummary({ figures }: { figures: CompanyResultFigures }) {
    const [open, setOpen] = useState(false);
    const toggle = (Icon: LucideIcon, label: string) => (
        <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-1 py-1 text-sm font-semibold text-[var(--primary-fg)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
        >
            {label}
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
    );
    if (open) {
        return (
            <div className="space-y-1">
                <CompanyResultPanel figures={figures} periodLabel="All dates" />
                <div className="flex justify-end">{toggle(ChevronUp, 'Hide working')}</div>
            </div>
        );
    }
    return (
        <PremiumCard className="print:break-inside-avoid">
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4">
                <div className="min-w-0 flex-1 basis-64">
                    <h2 className="text-base font-semibold text-[var(--text)]">Company result after office &amp; general expenses</h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">All dates. A management figure, not statutory profit. Office expenses are never added to a project.</p>
                </div>
                <dl className="flex gap-8">
                    <div>
                        <dt className="text-xs text-[var(--text-muted)]">Result</dt>
                        <dd className={`text-lg font-bold tabular-nums ${(figures.profitAfterOverhead ?? 0) < 0 ? 'text-[var(--danger-fg)]' : 'text-[var(--text)]'}`} title={figures.profitAfterOverhead == null ? undefined : formatINR(figures.profitAfterOverhead)}>{money(figures.profitAfterOverhead)}</dd>
                    </div>
                    <div>
                        <dt className="text-xs text-[var(--text-muted)]">Cash after office expenses</dt>
                        <dd className={`text-lg font-bold tabular-nums ${(figures.companyNetCashFlowAfterOverhead ?? 0) < 0 ? 'text-[var(--danger-fg)]' : 'text-[var(--text)]'}`} title={figures.companyNetCashFlowAfterOverhead == null ? undefined : formatINR(figures.companyNetCashFlowAfterOverhead)}>{money(figures.companyNetCashFlowAfterOverhead)}</dd>
                    </div>
                </dl>
                {toggle(ChevronDown, 'Show working')}
            </div>
        </PremiumCard>
    );
}

/* ------------------------- projects: status overview ------------------------- */

export type ProjectStatusFilter = 'all' | 'in_progress' | 'planned' | 'completed' | 'on_hold' | 'cancelled';

/** One line of counts above the project table. Each count also filters the table. On hold and cancelled appear only when there are some. */
export function ProjectStatusStrip({ counts, active, onChange }: {
    counts: ProjectStatusCounts;
    active: ProjectStatusFilter;
    onChange: (filter: ProjectStatusFilter) => void;
}) {
    const options: Array<{ key: ProjectStatusFilter; label: string; value: number; show: boolean }> = [
        { key: 'all', label: 'Total projects', value: counts.total, show: true },
        { key: 'in_progress', label: 'Active', value: counts.active, show: true },
        { key: 'planned', label: 'Planned', value: counts.planned, show: true },
        { key: 'completed', label: 'Completed', value: counts.completed, show: true },
        { key: 'on_hold', label: 'On hold', value: counts.onHold, show: counts.onHold > 0 },
        { key: 'cancelled', label: 'Cancelled', value: counts.cancelled, show: counts.cancelled > 0 },
    ];
    return (
        <div className="flex flex-wrap gap-2 border-b border-[var(--border)] px-4 py-3" role="group" aria-label="Filter projects by status">
            {options.filter((o) => o.show).map((o) => {
                const selected = active === o.key;
                return (
                    <button
                        key={o.key}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onChange(selected && o.key !== 'all' ? 'all' : o.key)}
                        className={`inline-flex items-baseline gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${selected ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]'}`}
                    >
                        <span className="text-sm font-bold tabular-nums">{o.value}</span>
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}

/** Shown under the project table only when its Pending column does not add up to the headline. */
export function PendingReconciliationNote({ reconciliation }: { reconciliation: PendingReconciliation }) {
    const { projectsTotal, advancesSetOff, headline, explained } = reconciliation;
    return (
        <p className="border-t border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-xs leading-5 text-[var(--text-secondary)]" role="note">
            {explained ? (
                <>
                    Projects total <b className="tabular-nums text-[var(--text)]" title={formatINR(projectsTotal)}>{formatCompactINR(projectsTotal)}</b> before advances, less{' '}
                    <b className="tabular-nums text-[var(--text)]" title={formatINR(advancesSetOff)}>{formatCompactINR(advancesSetOff)}</b> customer advances not yet applied ={' '}
                    <b className="tabular-nums text-[var(--text)]" title={formatINR(headline)}>{formatCompactINR(headline)}</b> pending from customers.
                </>
            ) : (
                <>
                    Projects total <b className="tabular-nums text-[var(--text)]" title={formatINR(projectsTotal)}>{formatCompactINR(projectsTotal)}</b> before advances. Pending from customers is{' '}
                    <b className="tabular-nums text-[var(--text)]" title={formatINR(headline)}>{formatCompactINR(headline)}</b> after each customer's advances, which can sit on a different project.
                </>
            )}
        </p>
    );
}
