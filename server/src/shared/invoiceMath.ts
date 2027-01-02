// The amounts of an invoice. The server saves these; the invoice form on the website shows them while typing.

export type InvoiceSupplyType = 'intra_state' | 'inter_state';
export type InvoiceTaxTreatment = 'taxable' | 'zero_rated' | 'exempt' | 'nil_rated' | 'non_gst';

export interface InvoiceItemInput {
    id?: string | null;
    description?: string | null;
    quantity?: number | string | null;
    unit?: string | null;
    rate?: number | string | null;
    tax_percentage?: number | string | null;
    tax_amount?: number | string | null;
    total_amount?: number | string | null;
    display_order?: number | null;
    hsn_sac_code?: string | null;
    tax_treatment?: InvoiceTaxTreatment | string | null;
    cgst_rate?: number | string | null;
    sgst_rate?: number | string | null;
    igst_rate?: number | string | null;
    cgst_amount?: number | string | null;
    sgst_amount?: number | string | null;
    igst_amount?: number | string | null;
}

export interface InvoiceFinancialSummary {
    subtotal: number;
    discount_amount: number;
    tax_amount: number;
    grand_total: number;
    cgst_amount: number;
    sgst_amount: number;
    igst_amount: number;
    cgst_rate: number;
    sgst_rate: number;
    igst_rate: number;
    tax_breakup: Record<string, unknown>;
}

export interface InvoiceComputedLine {
    description: string;
    quantity: number;
    unit: string | null;
    rate: number;
    tax_percentage: number;
    tax_amount: number;
    total_amount: number;
    display_order: number;
    hsn_sac_code: string | null;
    tax_treatment: InvoiceTaxTreatment;
    cgst_rate: number;
    sgst_rate: number;
    igst_rate: number;
    cgst_amount: number;
    sgst_amount: number;
    igst_amount: number;
    taxable_amount: number;
}

export interface InvoiceComputationResult {
    financials: InvoiceFinancialSummary;
    lines: InvoiceComputedLine[];
}

const VALID_TAX_TREATMENTS: InvoiceTaxTreatment[] = ['taxable', 'zero_rated', 'exempt', 'nil_rated', 'non_gst'];
export const VALID_SUPPLY_TYPES: InvoiceSupplyType[] = ['intra_state', 'inter_state'];

export function parseNumber(value: unknown, fallback = 0): number {
    if (value === null || value === undefined || value === '') return fallback;
    const num = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(num) ? num : fallback;
}

export function roundCurrency(value: number): number {
    return Number(Math.round((value + Number.EPSILON) * 100) / 100);
}

export function getItemsSubtotal(items: InvoiceItemInput[] = []): number {
    return items.reduce((sum, item) => {
        const quantity = Math.max(0, parseNumber(item?.quantity, 0));
        const rate = Math.max(0, parseNumber(item?.rate, 0));
        return sum + quantity * rate;
    }, 0);
}

export function normalizeTaxTreatment(value: unknown): InvoiceTaxTreatment {
    return VALID_TAX_TREATMENTS.includes((value as InvoiceTaxTreatment) ?? '') ? (value as InvoiceTaxTreatment) : 'taxable';
}

export function normalizeInvoiceSupplyType(value: unknown): InvoiceSupplyType | null {
    return VALID_SUPPLY_TYPES.includes(value as InvoiceSupplyType) ? (value as InvoiceSupplyType) : null;
}

export function calculateInvoiceFinancials(
    items: InvoiceItemInput[] = [],
    options: {
        discountAmount?: unknown;
        discountPercentage?: unknown;
        taxInclusive?: boolean;
        supplyType?: unknown;
        defaultTaxRate?: unknown;
    } = {},
): InvoiceFinancialSummary {
    return computeInvoiceFinancials(items, options).financials;
}

export function computeInvoiceFinancials(
    items: InvoiceItemInput[] = [],
    options: {
        discountAmount?: unknown;
        discountPercentage?: unknown;
        taxInclusive?: boolean;
        supplyType?: unknown;
        defaultTaxRate?: unknown;
    } = {},
): InvoiceComputationResult {
    const itemRows = Array.isArray(items) ? items : [];
    const supplyType = normalizeInvoiceSupplyType(options.supplyType);
    const isTaxInclusive = Boolean(options.taxInclusive);

    const subtotalBeforeDiscount = getItemsSubtotal(itemRows);

    const discountAmountValue = parseNumber(options.discountAmount, 0);
    const discountPercentageValue = parseNumber(options.discountPercentage, 0);
    let discountAmount = Math.max(0, discountAmountValue);
    if (discountPercentageValue > 0 && subtotalBeforeDiscount > 0) {
        discountAmount = subtotalBeforeDiscount * (discountPercentageValue / 100);
    }

    if (discountAmount > subtotalBeforeDiscount) {
        throw new Error('Discount amount cannot exceed subtotal.');
    }

    const subtotalAfterDiscountGross = Math.max(0, subtotalBeforeDiscount - discountAmount);
    const discountScale = subtotalBeforeDiscount > 0 ? subtotalAfterDiscountGross / subtotalBeforeDiscount : 0;

    const lines: InvoiceComputedLine[] = itemRows.map((item, index) => {
        const quantity = Math.max(0, parseNumber(item?.quantity, 0));
        const rate = Math.max(0, parseNumber(item?.rate, 0));
        const lineGrossBeforeDiscount = quantity * rate;
        const lineGrossAfterDiscount = lineGrossBeforeDiscount * discountScale;

        const taxTreatment = normalizeTaxTreatment(item?.tax_treatment ?? 'taxable');
        const isTaxable = taxTreatment === 'taxable';
        const requestedRate = Math.max(0, parseNumber(item?.tax_percentage ?? options.defaultTaxRate ?? 0, 0));
        const taxRate = isTaxable ? requestedRate : 0;

        let taxableAmountRaw = lineGrossAfterDiscount;
        let taxAmountRaw = 0;

        if (taxRate > 0) {
            if (isTaxInclusive) {
                taxableAmountRaw = lineGrossAfterDiscount / (1 + taxRate / 100);
                taxAmountRaw = lineGrossAfterDiscount - taxableAmountRaw;
            } else {
                taxAmountRaw = taxableAmountRaw * (taxRate / 100);
            }
        }

        const taxableAmount = roundCurrency(Math.max(0, taxableAmountRaw));
        const taxAmount = roundCurrency(Math.max(0, taxAmountRaw));
        const totalAmount = roundCurrency(taxableAmount + taxAmount);

        let cgstRate = 0;
        let sgstRate = 0;
        let igstRate = 0;
        let cgstAmount = 0;
        let sgstAmount = 0;
        let igstAmount = 0;

        if (taxAmount > 0 && supplyType === 'intra_state') {
            cgstRate = roundCurrency(taxRate / 2);
            sgstRate = roundCurrency(taxRate - cgstRate);
            cgstAmount = roundCurrency(taxAmount / 2);
            sgstAmount = roundCurrency(taxAmount - cgstAmount);
        } else if (taxAmount > 0 && supplyType === 'inter_state') {
            igstRate = roundCurrency(taxRate);
            igstAmount = taxAmount;
        }

        return {
            description: String(item?.description ?? '').trim(),
            quantity,
            unit: item?.unit ?? null,
            rate,
            tax_percentage: roundCurrency(taxRate),
            tax_amount: taxAmount,
            total_amount: totalAmount,
            display_order: Number(item?.display_order ?? index),
            hsn_sac_code: item?.hsn_sac_code ?? null,
            tax_treatment: taxTreatment,
            cgst_rate: cgstRate,
            sgst_rate: sgstRate,
            igst_rate: igstRate,
            cgst_amount: cgstAmount,
            sgst_amount: sgstAmount,
            igst_amount: igstAmount,
            taxable_amount: taxableAmount,
        };
    });

    const subtotal = roundCurrency(lines.reduce((sum, row) => sum + row.taxable_amount, 0));
    const taxAmount = roundCurrency(lines.reduce((sum, row) => sum + row.tax_amount, 0));
    const grandTotal = roundCurrency(subtotal + taxAmount);
    const cgstAmount = roundCurrency(lines.reduce((sum, row) => sum + row.cgst_amount, 0));
    const sgstAmount = roundCurrency(lines.reduce((sum, row) => sum + row.sgst_amount, 0));
    const igstAmount = roundCurrency(lines.reduce((sum, row) => sum + row.igst_amount, 0));

    const taxableRows = new Map<number, { taxable: number; tax: number; cgst: number; sgst: number; igst: number }>();
    for (const row of lines) {
        const key = row.tax_percentage;
        const bucket = taxableRows.get(key) ?? { taxable: 0, tax: 0, cgst: 0, sgst: 0, igst: 0 };
        bucket.taxable += row.taxable_amount;
        bucket.tax += row.tax_amount;
        bucket.cgst += row.cgst_amount;
        bucket.sgst += row.sgst_amount;
        bucket.igst += row.igst_amount;
        taxableRows.set(key, bucket);
    }

    const rateBreakup: Array<Record<string, unknown>> = Array.from(taxableRows.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([rate, row]) => ({
            rate,
            taxable_amount: roundCurrency(row.taxable),
            tax_amount: roundCurrency(row.tax),
            cgst_amount: roundCurrency(row.cgst),
            sgst_amount: roundCurrency(row.sgst),
            igst_amount: roundCurrency(row.igst),
        }));

    const taxBreakup = {
        subtotal_before_discount: roundCurrency(subtotalBeforeDiscount),
        discount_amount: roundCurrency(discountAmount),
        subtotal,
        tax_amount: taxAmount,
        grand_total: grandTotal,
        cgst_amount: cgstAmount,
        sgst_amount: sgstAmount,
        igst_amount: igstAmount,
        rates: rateBreakup,
    };

    const invoiceTaxRate = taxAmount > 0 ? (taxAmount / Math.max(subtotal, 1)) * 100 : 0;
    return {
        financials: {
            subtotal,
            discount_amount: roundCurrency(discountAmount),
            tax_amount: taxAmount,
            grand_total: grandTotal,
            cgst_amount: cgstAmount,
            sgst_amount: sgstAmount,
            igst_amount: igstAmount,
            cgst_rate: supplyType === 'intra_state' ? Number(Math.min(100, invoiceTaxRate / 2).toFixed(2)) : 0,
            sgst_rate: supplyType === 'intra_state' ? Number(Math.min(100, invoiceTaxRate / 2).toFixed(2)) : 0,
            igst_rate: supplyType === 'inter_state' ? Number(Math.min(100, invoiceTaxRate).toFixed(2)) : 0,
            tax_breakup: taxBreakup,
        },
        lines,
    };
}
