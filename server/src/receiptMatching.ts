import { supabaseAdmin } from './auth.js';
import { fetchAllRows, fetchAllRowsForIds } from './fetchAll.js';
import { createReceiptAllocationForInvoice } from './receipts.js';

// Payments pay invoices by themselves: a new receipt pays the customer's oldest unpaid invoices, and a newly issued
// invoice first uses advances the customer already paid. Money received for a project pays only that project's
// invoices; money received without a project can pay any invoice of the customer. What is left stays an advance.
// Each amount goes through apply_receipt_allocation, which locks both rows and never pays more than is owed.

type Row = Record<string, any>;

const money = (value: unknown) => Math.round(Number(value ?? 0) * 100) / 100;
const oldestFirst = (day: (row: Row) => string | null) => (a: Row, b: Row) => (day(a) ?? '9999').localeCompare(day(b) ?? '9999') || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));

/** True when money received for `receiptProjectId` may pay an invoice of `invoiceProjectId`. */
export const canPay = (receiptProjectId: string | null, invoiceProjectId: string | null) => !receiptProjectId || receiptProjectId === invoiceProjectId;

/** Splits `amount` over the unpaid invoices, oldest due date first. */
export function planMatches(amount: number, invoices: Array<{ id: string; unpaid: number }>) {
    const matches: Array<{ id: string; amount: number }> = [];
    let left = money(amount);
    for (const invoice of invoices) {
        const part = money(Math.min(left, invoice.unpaid));
        if (part <= 0) continue;
        matches.push({ id: invoice.id, amount: part });
        left = money(left - part);
    }
    return matches;
}

async function allocatedBy(column: 'invoice_id' | 'receipt_id', ids: string[]) {
    const rows = await fetchAllRowsForIds(ids, (chunk, from, to) => supabaseAdmin
        .from('payment_allocations')
        .select('id, invoice_id, receipt_id, allocated_amount', { count: 'exact' })
        .in(column, chunk)
        .order('id', { ascending: true })
        .range(from, to));
    const totals = new Map<string, number>();
    for (const row of rows) totals.set(row[column], money((totals.get(row[column]) ?? 0) + Number(row.allocated_amount ?? 0)));
    return totals;
}

/** Uses a new receipt to pay the customer's unpaid invoices. */
export async function matchReceiptToInvoices(receiptId: string, companyId: string) {
    const { data: receipt, error } = await supabaseAdmin.from('project_receipts').select('*').eq('id', receiptId).eq('company_id', companyId).maybeSingle();
    if (error) throw error;
    if (!receipt?.customer_id || receipt.voided_at) return;

    const invoices = (await fetchAllRows((from, to) => supabaseAdmin
        .from('invoices')
        .select('*', { count: 'exact' })
        .eq('company_id', companyId)
        .eq('customer_id', receipt.customer_id)
        .eq('status', 'Issued')
        .order('id', { ascending: true })
        .range(from, to)))
        .filter((invoice) => canPay(receipt.project_id, invoice.project_id))
        .sort(oldestFirst((invoice) => invoice.due_date ?? invoice.invoice_date));
    if (invoices.length === 0) return;

    const [paid, used] = await Promise.all([allocatedBy('invoice_id', invoices.map((row) => row.id)), allocatedBy('receipt_id', [receiptId])]);
    const unpaid = invoices.map((row) => ({ id: row.id, unpaid: money(Number(row.grand_total) - (paid.get(row.id) ?? 0)) }));
    for (const match of planMatches(Number(receipt.amount) - (used.get(receiptId) ?? 0), unpaid)) {
        await createReceiptAllocationForInvoice(receiptId, match.id, companyId, match.amount);
    }
}

/** Uses the customer's advances to pay an invoice that was just issued. */
export async function matchAdvancesToInvoice(invoiceId: string, companyId: string) {
    const { data: invoice, error } = await supabaseAdmin.from('invoices').select('*').eq('id', invoiceId).eq('company_id', companyId).maybeSingle();
    if (error) throw error;
    if (!invoice || invoice.status !== 'Issued') return;

    const receipts = (await fetchAllRows((from, to) => supabaseAdmin
        .from('project_receipts')
        .select('*', { count: 'exact' })
        .eq('company_id', companyId)
        .eq('customer_id', invoice.customer_id)
        .is('voided_at', null)
        .order('id', { ascending: true })
        .range(from, to)))
        .filter((receipt) => canPay(receipt.project_id, invoice.project_id))
        .sort(oldestFirst((receipt) => receipt.received_date));
    if (receipts.length === 0) return;

    const [paid, used] = await Promise.all([allocatedBy('invoice_id', [invoiceId]), allocatedBy('receipt_id', receipts.map((row) => row.id))]);
    let unpaid = money(Number(invoice.grand_total) - (paid.get(invoiceId) ?? 0));
    for (const receipt of receipts) {
        const part = money(Math.min(unpaid, Number(receipt.amount) - (used.get(receipt.id) ?? 0)));
        if (part <= 0) continue;
        await createReceiptAllocationForInvoice(receipt.id, invoiceId, companyId, part);
        unpaid = money(unpaid - part);
    }
}

/**
 * Runs a match after the receipt or invoice is already saved. If it fails, the saved record stays correct and the
 * money shows as an advance, which can still be adjusted by hand, so the request itself does not fail.
 */
export async function matchSafely(work: () => Promise<void>, log: { warn: (error: unknown, message: string) => void }) {
    try {
        await work();
    } catch (error) {
        log.warn(error, 'Saved, but the payment could not be matched to invoices');
    }
}
