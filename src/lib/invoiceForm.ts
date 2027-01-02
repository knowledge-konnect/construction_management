import { computeInvoiceFinancials } from './invoiceMath';
import { CONSTRUCTION_SAC } from './constants';

// The work, GST and discount of the invoice form.

export type InvoiceLine = { key: number; description: string; hsn: string; quantity: string; unit: string; rate: string; gst: number };
export type DiscountKind = 'none' | 'percent' | 'amount';
export type InvoiceWork = { isGst: boolean; place: string; lines: InvoiceLine[]; discountKind: DiscountKind; discount: string };

const USUAL_WORK = 'Professional service / supply item';
let lastKey = 0;
const numberOf = (typed: string) => Number(typed) || 0;

export const newLine = (gst: number, hsn = CONSTRUCTION_SAC): InvoiceLine => ({ key: ++lastKey, description: '', hsn, quantity: '1', unit: 'nos', rate: '', gst });

/** A company with a GST number starts with GST, at its usual rate. Both can be changed. */
export function emptyWork(gstin: string | null | undefined, usualRate: number): InvoiceWork {
    const isGst = Boolean(gstin);
    return { isGst, place: isGst ? gstin!.slice(0, 2) : '', lines: [newLine(usualRate || 18)], discountKind: 'none', discount: '' };
}

/** Tax inside the prices, or tax without being a GST invoice: this form cannot show them, so the lines stay as saved. */
export const hasFixedLines = (invoice: any) => Boolean(invoice?.tax_inclusive) || (!invoice?.is_gst_invoice && Number(invoice?.tax_amount) > 0) || (invoice?.items ?? []).some((item: any) => item.tax_treatment && item.tax_treatment !== 'taxable');

export function workOf(invoice: any, usualRate: number, gstin?: string | null): InvoiceWork {
    const percent = Number(invoice.discount_percentage ?? 0);
    const amount = Number(invoice.discount_amount ?? 0);
    const isGst = Boolean(invoice.is_gst_invoice);
    return {
        isGst,
        place: invoice.place_of_supply_state_code ?? (gstin ? gstin.slice(0, 2) : ''),
        lines: (invoice.items ?? []).map((item: any): InvoiceLine => ({
            key: ++lastKey,
            description: item.description ?? '',
            hsn: item.hsn_sac_code ?? (isGst ? '' : CONSTRUCTION_SAC),
            quantity: String(Number(item.quantity ?? 1)),
            unit: item.unit ?? '',
            rate: String(Number(item.rate ?? 0)),
            // A plain invoice has no rate yet, so turning GST on starts with the usual one
            gst: isGst || Number(item.tax_percentage) > 0 ? Number(item.tax_percentage ?? 0) : usualRate || 18,
        })),
        discountKind: percent > 0 ? 'percent' : amount > 0 ? 'amount' : 'none',
        discount: percent > 0 ? String(percent) : amount > 0 ? String(amount) : '',
    };
}

/** What is sent to the server, which works out the same amounts again. */
export function toPayload(work: InvoiceWork) {
    return {
        is_gst_invoice: work.isGst,
        ...(work.isGst ? { place_of_supply_state_code: work.place } : {}),
        discount_percentage: work.discountKind === 'percent' ? numberOf(work.discount) : 0,
        discount_amount: work.discountKind === 'amount' ? numberOf(work.discount) : 0,
        items: work.lines.map((line) => ({
            description: line.description.trim() || USUAL_WORK,
            quantity: numberOf(line.quantity),
            unit: line.unit || null,
            rate: numberOf(line.rate),
            tax_percentage: work.isGst ? line.gst : 0,
            hsn_sac_code: work.isGst ? line.hsn.trim() || null : null,
        })),
    };
}

/** What is still missing or wrong, or null. */
export function problemOf(work: InvoiceWork): string | null {
    if (!work.lines.some((line) => numberOf(line.quantity) * numberOf(line.rate) > 0)) return 'Invoice amount must be greater than zero.';
    if (work.lines.length > 1 && work.lines.some((line) => !line.description.trim())) return 'Write what each line is for.';
    if (work.lines.some((line) => numberOf(line.quantity) <= 0)) return 'Every line needs a quantity.';
    if (work.lines.some((line) => numberOf(line.rate) < 0)) return 'A rate cannot be less than zero.';
    if (work.isGst && !/^\d{2}$/.test(work.place)) return 'Choose the place of supply.';
    if (work.discountKind === 'percent' && numberOf(work.discount) > 100) return 'The discount cannot be more than 100%.';
    const before = work.lines.reduce((sum, line) => sum + numberOf(line.quantity) * numberOf(line.rate), 0);
    if (work.discountKind === 'amount' && numberOf(work.discount) > before) return 'The discount is more than the amount.';
    return null;
}

/** The sums shown while typing. Another state than the company's means IGST. */
export function sumsOf(work: InvoiceWork, companyState: string) {
    const { items, discount_amount, discount_percentage } = toPayload(work);
    const inState = !companyState || work.place === companyState;
    try {
        return computeInvoiceFinancials(items, { discountAmount: discount_amount, discountPercentage: discount_percentage, supplyType: inState ? 'intra_state' : 'inter_state' });
    } catch {
        return null; // a discount above the amount, which problemOf explains
    }
}
