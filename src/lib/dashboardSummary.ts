/**
 * Dashboard figures derived from what the dashboard API returns. Pure functions so every rule is testable and the
 * page stays presentation-only. Nothing here recalculates a financial total: it picks, labels and arranges the
 * API's own figures, and derives only differences the API's definitions make exact.
 */
import type { DashboardProjectSummary, DashboardReport, ProjectProgressSummary } from '../services/report.service';

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const num = (value: unknown) => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
};

/* ---------------------------- compact money ---------------------------- */

/** Short Indian-style amounts for tight spaces (₹48.2L, ₹3.2Cr). Full values stay in tooltips. */
export function formatCompactINR(value: number | null | undefined): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return 'N/A';
    const abs = Math.abs(value);
    const sign = value < 0 ? '-' : '';
    const trim = (n: number) => String(Number(n.toFixed(2)));
    if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)}Cr`;
    if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)}L`;
    return `${sign}₹${new Intl.NumberFormat('en-IN', { minimumFractionDigits: Number.isInteger(Number(abs.toFixed(2))) ? 0 : 2, maximumFractionDigits: 2 }).format(abs)}`;
}

/* ----------------------------- money panel ----------------------------- */

export interface OverdueFigure { amount: number; count: number }

export interface MoneySummary {
    customers: {
        /** Net of advances. This is what the existing "Pending from Customer" card showed. */
        pending: number;
        invoiced: number;
        /** Payments applied to issued invoices: invoiced less the gross balance. */
        paidAgainstInvoices: number;
        /** The part of the gross balance that customers' advances already cover. */
        advancesSetOff: number;
        overdue: OverdueFigure | null;
        /** Advances received but not applied to any invoice. Shown beside overdue, never set against it. */
        unappliedAdvances: number;
    };
    suppliers: {
        pending: number;
        billed: number;
        paidOut: number | null;
        /** Direct expenses (no supplier bill) that are still unpaid. Kept out of "pending to suppliers". */
        unpaidDirect: number;
        overdue: OverdueFigure | null;
    };
    cash: {
        net: number;
        received: number;
        paidOut: number | null;
        /** True when net is exactly received minus paid out, so the sum can be shown. */
        showSum: boolean;
    };
}

export function buildMoneySummary(d: DashboardReport): MoneySummary {
    const gross = num(d.totalOutstanding);
    const pending = num(d.netOutstanding ?? d.totalOutstanding);
    const paidOut = d.projectCashOut === undefined ? null : num(d.projectCashOut);
    const projectNet = d.projectNetCashFlow ?? d.netCashFlow;
    return {
        customers: {
            pending,
            invoiced: num(d.totalBilled),
            paidAgainstInvoices: round2(Math.max(0, num(d.totalBilled) - gross)),
            advancesSetOff: round2(Math.max(0, gross - pending)),
            overdue: d.customerOverdue ? { amount: num(d.customerOverdue.amount), count: num(d.customerOverdue.count) } : null,
            unappliedAdvances: num(d.totalUnappliedAdvances),
        },
        suppliers: {
            pending: num(d.supplierOutstanding),
            billed: num(d.totalExpenses),
            paidOut,
            unpaidDirect: num(d.unpaidDirectExpenses),
            overdue: d.supplierOverdue ? { amount: num(d.supplierOverdue.amount), count: num(d.supplierOverdue.count) } : null,
        },
        cash: {
            net: num(projectNet),
            received: num(d.totalCollected),
            paidOut,
            showSum: paidOut !== null && d.projectNetCashFlow !== undefined,
        },
    };
}

/* ----------------------------- projects ----------------------------- */

const isRunning = (status: string | null | undefined) => status !== 'completed' && status !== 'cancelled';

export function activeProjectStats(summaries: DashboardProjectSummary[] | null | undefined) {
    const active = (summaries ?? []).filter((s) => s.status === 'in_progress');
    return {
        activeCount: active.length,
        /** Construction contract values only. Property-development agreement and sales values are never added in. */
        constructionContractValue: round2(active.filter((s) => s.businessModel !== 'property_development').reduce((sum, s) => sum + num(s.contractValue), 0)),
        hasPropertyDevelopment: (summaries ?? []).some((s) => s.businessModel === 'property_development'),
    };
}

export interface ProjectStatusCounts {
    total: number;
    active: number;
    planned: number;
    completed: number;
    onHold: number;
    cancelled: number;
}

/** Counts by the project's own status. Total is every project; the rest are each status as recorded. */
export function projectStatusCounts(summaries: Array<{ status: string }> | null | undefined): ProjectStatusCounts {
    const counts: ProjectStatusCounts = { total: 0, active: 0, planned: 0, completed: 0, onHold: 0, cancelled: 0 };
    for (const row of summaries ?? []) {
        counts.total += 1;
        if (row.status === 'in_progress') counts.active += 1;
        else if (row.status === 'planned') counts.planned += 1;
        else if (row.status === 'completed') counts.completed += 1;
        else if (row.status === 'on_hold') counts.onHold += 1;
        else if (row.status === 'cancelled') counts.cancelled += 1;
    }
    return counts;
}

export interface PendingReconciliation {
    /** Sum of the project rows, each before advances. */
    projectsTotal: number;
    /** Advances set off against customers' balances in the headline. */
    advancesSetOff: number;
    /** The headline: pending from customers. */
    headline: number;
    /** True when projectsTotal - advancesSetOff equals the headline, so the full sentence can be shown. */
    explained: boolean;
}

/** Null when the project rows already add up to the headline, so no footer is needed. */
export function reconcilePending(projectsTotal: number, money: MoneySummary['customers']): PendingReconciliation | null {
    const total = round2(projectsTotal);
    if (Math.abs(total - money.pending) < 0.5) return null;
    return {
        projectsTotal: total,
        advancesSetOff: money.advancesSetOff,
        headline: money.pending,
        explained: Math.abs(total - money.advancesSetOff - money.pending) < 0.5,
    };
}

export const isOverBudget = (s: Pick<DashboardProjectSummary, 'projectBudget' | 'expenses'>) => num(s.projectBudget) > 0 && num(s.expenses) > num(s.projectBudget);

export function isPastExpectedEnd(s: Pick<DashboardProjectSummary, 'expectedEndDate' | 'status'>, today: Date): boolean {
    if (!s.expectedEndDate || !isRunning(s.status)) return false;
    const end = new Date(s.expectedEndDate);
    return !Number.isNaN(end.getTime()) && end < today;
}

/** An in-progress project where nothing happened on site for 30 days: no site update and no work stage started or finished. */
export function isStaleProgress(p: Pick<ProjectProgressSummary, 'status' | 'latestProgressDate' | 'lastActivityDate'>, today: Date): boolean {
    if (p.status !== 'in_progress') return false;
    const lastDate = p.lastActivityDate ?? p.latestProgressDate;
    if (!lastDate) return true;
    const last = new Date(lastDate);
    const cutoff = new Date(today);
    cutoff.setDate(cutoff.getDate() - 30);
    return !Number.isNaN(last.getTime()) && last < cutoff;
}

export function projectFlags(summary: DashboardProjectSummary, progress: ProjectProgressSummary | undefined, today: Date): string[] {
    const flags: string[] = [];
    if (isOverBudget(summary)) flags.push('Over budget');
    if (isPastExpectedEnd(summary, today)) flags.push('Past expected completion');
    if (progress && isStaleProgress(progress, today)) flags.push('No progress update in 30 days');
    return flags;
}

/* --------------------------- needs attention --------------------------- */

export type AttentionTone = 'danger' | 'warning' | 'info';
export type AttentionTarget = 'invoices' | 'expenses' | 'projects' | 'bookings' | { projectId: string };

export interface AttentionItem {
    key: string;
    tone: AttentionTone;
    /** Bold lead-in (a project name or a count), then the rest of the sentence. */
    lead: string;
    text: string;
    detail?: string;
    target: AttentionTarget;
}

export function buildAttentionItems(input: {
    dashboard: DashboardReport | null;
    summaries: DashboardProjectSummary[];
    progress: ProjectProgressSummary[];
    today: Date;
    formatAmount: (value: number) => string;
    /** Overdue flat instalments (property development). Kept apart from customer invoice overdue. */
    flatOverdue?: OverdueFigure | null;
}): AttentionItem[] {
    const { dashboard, summaries, progress, today, formatAmount, flatOverdue } = input;
    if (!dashboard) return [];
    const items: AttentionItem[] = [];
    const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

    const customerOverdue = dashboard.customerOverdue;
    if (customerOverdue && customerOverdue.count > 0) {
        items.push({
            key: 'customer-overdue', tone: 'danger',
            lead: plural(customerOverdue.count, 'customer invoice', 'customer invoices'),
            text: customerOverdue.count === 1 ? ' is overdue' : ' are overdue',
            detail: `${formatAmount(customerOverdue.amount)} overdue`,
            target: 'invoices',
        });
    }
    const supplierOverdue = dashboard.supplierOverdue;
    if (supplierOverdue && supplierOverdue.count > 0) {
        items.push({
            key: 'supplier-overdue', tone: 'danger',
            lead: plural(supplierOverdue.count, 'supplier bill', 'supplier bills'),
            text: supplierOverdue.count === 1 ? ' is overdue' : ' are overdue',
            detail: `${formatAmount(supplierOverdue.amount)} overdue`,
            target: 'expenses',
        });
    }

    if (flatOverdue && flatOverdue.count > 0) {
        items.push({
            key: 'flat-overdue', tone: 'danger',
            lead: plural(flatOverdue.count, 'flat instalment', 'flat instalments'),
            text: flatOverdue.count === 1 ? ' is overdue' : ' are overdue',
            detail: `${formatAmount(flatOverdue.amount)} overdue · flat bookings, separate from customer invoices`,
            target: 'bookings',
        });
    }

    const over = summaries.filter(isOverBudget);
    if (over.length === 1) {
        items.push({
            key: 'over-budget', tone: 'warning', lead: over[0].projectName, text: ' has exceeded its budget',
            detail: `${formatAmount(over[0].expenses)} spent of ${formatAmount(over[0].projectBudget)}`,
            target: { projectId: over[0].projectId },
        });
    } else if (over.length > 1) {
        items.push({ key: 'over-budget', tone: 'warning', lead: `${over.length} projects`, text: ' have exceeded their budget', target: 'projects' });
    }

    const late = summaries.filter((s) => isPastExpectedEnd(s, today));
    if (late.length === 1) {
        items.push({ key: 'past-end', tone: 'warning', lead: late[0].projectName, text: ' is past its expected completion date', target: { projectId: late[0].projectId } });
    } else if (late.length > 1) {
        items.push({ key: 'past-end', tone: 'warning', lead: `${late.length} projects`, text: ' are past their expected completion date', target: 'projects' });
    }

    const stale = progress.filter((p) => isStaleProgress(p, today));
    if (stale.length > 0) {
        items.push({
            key: 'stale-progress', tone: 'info',
            lead: plural(stale.length, 'active project', 'active projects'),
            text: ' with no construction progress update in 30 days',
            target: stale.length === 1 ? { projectId: stale[0].projectId } : 'projects',
        });
    }
    return items;
}

/* --------------------------- who owes you most --------------------------- */

export interface OwingCustomer {
    customerId: string;
    name: string;
    invoices: number;
    overdueInvoices: number;
    amount: number;
}

type DefaulterRow = NonNullable<DashboardReport['defaulters']>[number];

/** Top customers by net amount pending, plus whatever the rest owe so the list adds up to the headline. */
export function topCustomersOwing(defaulters: DefaulterRow[] | undefined, totalPending: number, limit = 3) {
    const rows: OwingCustomer[] = (defaulters ?? [])
        .map((row) => ({
            customerId: String(row.customerId),
            name: row.customerName || 'Unknown customer',
            invoices: num(row.invoices),
            overdueInvoices: num(row.dueInvoices),
            amount: num(row.netOutstanding ?? row.outstanding),
        }))
        .filter((row) => row.amount > 0)
        .sort((a, b) => b.amount - a.amount);
    const top = rows.slice(0, limit);
    const other = round2(Math.max(0, totalPending - top.reduce((sum, row) => sum + row.amount, 0)));
    return { top, otherAmount: other, hasMore: rows.length > top.length };
}
