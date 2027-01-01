import type { Quotation } from '@/lib/models';

/**
 * Accepted quotations that can still become a project. A quotation and its revisions share one project: if any
 * version is linked, none of them is offered again. With a customer selected only that customer's quotations are
 * returned; with none selected, every eligible quotation is returned (choosing one then sets the customer).
 */
export function getAvailableSourceQuotations(
    quotations: Quotation[],
    linkedQuotationIds: ReadonlySet<string>,
    customerId: string,
): Quotation[] {
    const parentOf = new Map<string, string>();
    for (const quotation of quotations) if (quotation.revisionOf) parentOf.set(quotation.id, quotation.revisionOf);
    const rootOf = (id: string) => {
        const seen = new Set<string>();
        let current = id;
        while (parentOf.has(current) && !seen.has(current)) {
            seen.add(current);
            current = parentOf.get(current)!;
        }
        return current;
    };
    const linkedRoots = new Set([...linkedQuotationIds].map(rootOf));

    return quotations.filter((quotation) =>
        quotation.status === 'ACCEPTED'
        && Boolean(quotation.customerId)
        && (!customerId || quotation.customerId === customerId)
        && !linkedRoots.has(rootOf(quotation.id)),
    );
}

/** Project form fields that choosing a source quotation fills in. */
export interface QuotationPrefill {
    sourceQuotationId: string;
    customerId: string;
    name: string;
    siteAddress: string;
    contractAmount: string;
    projectTypeId: string;
    projectTypeSnapshot: string;
}

/**
 * What a project takes from its accepted quotation: customer, name, site address and the contract amount (the
 * quotation grand total, tax included when the quotation charges tax). Notes and business type are not taken from
 * the quotation. The quotation itself is never changed.
 */
export function buildProjectPrefillFromQuotation(quotation: Quotation): QuotationPrefill {
    return {
        sourceQuotationId: quotation.id,
        customerId: quotation.customerId ?? '',
        name: quotation.project.name ?? '',
        siteAddress: [quotation.project.address, quotation.project.city].map((part) => (part ?? '').trim()).filter(Boolean).join(', '),
        contractAmount: String(quotation.grandTotal ?? 0),
        projectTypeId: quotation.projectTypeId ?? '',
        projectTypeSnapshot: quotation.project.projectType ?? '',
    };
}

/** The details a user may already have typed, and that picking another quotation would overwrite. */
const EDITABLE_PREFILL_FIELDS = ['name', 'siteAddress', 'contractAmount', 'projectTypeId', 'projectTypeSnapshot'] as const;

/**
 * True when the form holds values that differ from `baseline` (the last prefill, or an empty form), i.e. choosing
 * a quotation now would silently replace something the user entered or edited.
 */
export function hasPrefillEdits(
    form: Partial<Record<(typeof EDITABLE_PREFILL_FIELDS)[number], string>>,
    baseline: Partial<Record<(typeof EDITABLE_PREFILL_FIELDS)[number], string>> | null,
): boolean {
    return EDITABLE_PREFILL_FIELDS.some((field) => (form[field] ?? '').trim() !== (baseline?.[field] ?? '').trim());
}
