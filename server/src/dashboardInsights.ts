/**
 * Dashboard-only figures built from rows the dashboard route has already loaded: overdue dues, the 14-day "coming up"
 * list and the flat-sales summary. Pure functions, no database access, so each rule is testable on its own.
 *
 * Dates are calendar days ('YYYY-MM-DD') compared as strings, in India time, so "overdue" does not depend on the
 * server's own timezone. A due date of today is not overdue.
 */
import type { PendingSupplierBill } from './projects/expenseMath.js';

const COMPANY_TIME_ZONE = 'Asia/Kolkata';

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const money = (value: unknown) => {
    const n = Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
};
const dayOf = (value: unknown): string | null => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);

/** Today's calendar date in India. */
export function dashboardToday(now: Date = new Date()): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: COMPANY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(isoDay: string, days: number): string {
    const date = new Date(`${isoDay}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

/* ------------------------------- Overdue ------------------------------- */

export interface OverdueFigure { amount: number; count: number }

/**
 * Overdue from customers. Only Issued invoices count (the caller passes those). For each invoice the balance is its
 * total less what valid receipts have been allocated to it; it is overdue when it still has a balance and its due date
 * is before `asOf`. An invoice with no due date is never overdue.
 * Customer advances are NOT payments: they are never set against an invoice here, so this is the gross overdue balance.
 * (The headline "pending from customers" does net advances, per BUSINESS_RULES; the dashboard shows the two apart.)
 */
export function summarizeOverdueReceivables(
    issuedInvoices: any[],
    appliedByInvoice: Map<string, number>,
    asOf: string,
): OverdueFigure {
    let amount = 0;
    let count = 0;
    for (const invoice of issuedInvoices ?? []) {
        const balance = Math.max(0, money(invoice.grand_total) - (appliedByInvoice.get(String(invoice.id)) ?? 0));
        if (balance <= 0) continue;
        const due = dayOf(invoice.due_date);
        if (!due || due >= asOf) continue;
        amount += balance;
        count += 1;
    }
    return { amount: round2(amount), count };
}

/** Overdue to suppliers: supplier bills that still have a balance and whose due date is before `asOf`. */
export function summarizeSupplierOverdue(pending: PendingSupplierBill[], asOf: string): OverdueFigure {
    let amount = 0;
    let count = 0;
    for (const bill of pending ?? []) {
        const due = dayOf(bill.dueDate);
        if (!due || due >= asOf || bill.outstanding <= 0) continue;
        amount += bill.outstanding;
        count += 1;
    }
    return { amount: round2(amount), count };
}

/* ------------------------------ Coming up ------------------------------ */

export type UpcomingKind = 'customer_invoice' | 'supplier_bill' | 'stage_end' | 'po_delivery' | 'flat_instalment';

export interface UpcomingItem {
    kind: UpcomingKind;
    date: string;
    title: string;
    subtitle: string | null;
    /** Money still to be received or paid; null for items that are not an amount (stage end, delivery). */
    amount: number | null;
    /** Stage completion for a stage item. */
    percent: number | null;
    projectId: string | null;
}

export interface UpcomingInput {
    asOf: string;
    days?: number;
    issuedInvoices: any[];
    appliedByInvoice: Map<string, number>;
    customerNames: Map<string, string>;
    /** Pending supplier bills joined with their expense row for the label. */
    supplierBills: Array<PendingSupplierBill & { label?: string | null }>;
    stages: any[];
    purchaseOrders: any[];
    bookings: any[];
    projectNames: Map<string, string>;
    /** Stages and deliveries are only listed for projects that are still running. */
    runningProjectIds: Set<string>;
}

const KIND_ORDER: Record<UpcomingKind, number> = { customer_invoice: 0, supplier_bill: 1, flat_instalment: 2, stage_end: 3, po_delivery: 4 };

export function bookingDetails(row: any) {
    return Array.isArray(row?.booking_receipt_details) ? row.booking_receipt_details[0] : row?.booking_receipt_details;
}
export function bookingSchedules(row: any): any[] {
    return Array.isArray(row?.payment_schedules) ? row.payment_schedules : [];
}
function isCancelled(row: any): boolean {
    return String(bookingDetails(row)?.booking_status ?? '').trim().toLowerCase() === 'cancelled';
}
export const isPaidSchedule = (schedule: any) => String(schedule?.status ?? '').trim().toLowerCase() === 'paid';

export function buildUpcomingItems(input: UpcomingInput): UpcomingItem[] {
    const end = addDays(input.asOf, input.days ?? 14);
    const inWindow = (day: string | null): day is string => !!day && day >= input.asOf && day <= end;
    const projectName = (id: string | null) => (id ? input.projectNames.get(id) ?? null : null);
    const items: UpcomingItem[] = [];

    for (const invoice of input.issuedInvoices ?? []) {
        const due = dayOf(invoice.due_date);
        if (!inWindow(due)) continue;
        const balance = Math.max(0, money(invoice.grand_total) - (input.appliedByInvoice.get(String(invoice.id)) ?? 0));
        if (balance <= 0) continue;
        const customer = invoice.customer_id ? input.customerNames.get(String(invoice.customer_id)) : null;
        items.push({
            kind: 'customer_invoice', date: due,
            title: [invoice.invoice_number, customer].filter(Boolean).join(' · ') || 'Customer invoice',
            subtitle: projectName(invoice.project_id ?? null),
            amount: round2(balance), percent: null, projectId: invoice.project_id ?? null,
        });
    }

    for (const bill of input.supplierBills ?? []) {
        const due = dayOf(bill.dueDate);
        if (!inWindow(due) || bill.outstanding <= 0) continue;
        items.push({
            kind: 'supplier_bill', date: due,
            title: bill.label || 'Supplier bill',
            subtitle: projectName(bill.projectId),
            amount: round2(bill.outstanding), percent: null, projectId: bill.projectId,
        });
    }

    for (const stage of input.stages ?? []) {
        if (stage.status === 'completed' || stage.status === 'skipped') continue;
        if (!input.runningProjectIds.has(String(stage.project_id))) continue;
        const due = dayOf(stage.planned_end_date);
        if (!inWindow(due)) continue;
        items.push({
            kind: 'stage_end', date: due, title: String(stage.name ?? 'Stage'),
            subtitle: projectName(String(stage.project_id)),
            amount: null, percent: Number.isFinite(Number(stage.completion_percentage)) ? Number(stage.completion_percentage) : null,
            projectId: String(stage.project_id),
        });
    }

    for (const po of input.purchaseOrders ?? []) {
        if (po.status !== 'approved') continue;
        if (!input.runningProjectIds.has(String(po.project_id))) continue;
        const due = dayOf(po.expected_delivery_date);
        if (!inWindow(due)) continue;
        items.push({
            kind: 'po_delivery', date: due, title: String(po.po_number ?? 'Purchase order'),
            subtitle: projectName(String(po.project_id)), amount: null, percent: null, projectId: String(po.project_id),
        });
    }

    for (const booking of input.bookings ?? []) {
        if (isCancelled(booking)) continue;
        const buyer = booking.customers?.name ?? null;
        for (const schedule of bookingSchedules(booking)) {
            if (isPaidSchedule(schedule)) continue;
            const due = dayOf(schedule.due_date);
            if (!inWindow(due)) continue;
            const amount = money(schedule.amount);
            if (amount <= 0) continue;
            items.push({
                kind: 'flat_instalment', date: due,
                title: [booking.document_number, buyer].filter(Boolean).join(' · ') || 'Flat booking',
                subtitle: [schedule.stage_name, projectName(booking.project_id ?? null)].filter(Boolean).join(' · ') || null,
                amount: round2(amount), percent: null, projectId: booking.project_id ?? null,
            });
        }
    }

    return items.sort((a, b) => a.date.localeCompare(b.date) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

/* ------------------------------ Flat sales ------------------------------ */

export interface FlatSalesSummary {
    bookings: number;
    agreementValue: number;
    paid: number;
    balanceDue: number;
    /**
     * Instalments not marked paid whose due date is before `asOf`, on confirmed or completed bookings. A draft booking is
     * not yet a commitment, so it raises no alert. Kept apart from customer invoice overdue.
     */
    overdue: OverdueFigure;
}

/**
 * Flat sales for property-development projects only. Same rule as the project Finance report: a cancelled booking is
 * left out; agreement value is the booking's agreement value (falling back to its grand total); paid is the sum of its
 * schedule rows marked Paid. Never mixed with invoices or receipts. Returns null when there is no property-development
 * project in scope, so the dashboard shows no flat-sales card at all.
 */
export function summarizeFlatSales(bookings: any[], propertyDevelopmentProjectIds: Set<string>, asOf: string): FlatSalesSummary | null {
    if (propertyDevelopmentProjectIds.size === 0) return null;
    let count = 0;
    let agreementValue = 0;
    let paid = 0;
    let balanceDue = 0;
    let overdueAmount = 0;
    let overdueCount = 0;
    for (const booking of bookings ?? []) {
        if (!propertyDevelopmentProjectIds.has(String(booking.project_id ?? ''))) continue;
        if (isCancelled(booking)) continue;
        const bookingPaid = bookingSchedules(booking).filter(isPaidSchedule).reduce((sum, schedule) => sum + money(schedule.amount), 0);
        const agreement = money(bookingDetails(booking)?.agreement_value ?? booking.grand_total);
        count += 1;
        agreementValue += agreement;
        paid += bookingPaid;
        balanceDue += Math.max(0, agreement - bookingPaid);

        if (String(bookingDetails(booking)?.booking_status ?? '').trim().toLowerCase() === 'draft') continue;
        for (const schedule of bookingSchedules(booking)) {
            const due = dayOf(schedule.due_date);
            const amountDue = money(schedule.amount);
            if (isPaidSchedule(schedule) || !due || due >= asOf || amountDue <= 0) continue;
            overdueAmount += amountDue;
            overdueCount += 1;
        }
    }
    return {
        bookings: count,
        agreementValue: round2(agreementValue),
        paid: round2(paid),
        balanceDue: round2(balanceDue),
        overdue: { amount: round2(overdueAmount), count: overdueCount },
    };
}
