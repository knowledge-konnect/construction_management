import type { Quotation } from '@/lib/models';

export function getAvailableSourceQuotations(
    quotations: Quotation[],
    linkedQuotationIds: ReadonlySet<string>,
    customerId: string,
): Quotation[] {
    if (!customerId) return [];

    return quotations.filter((quotation) =>
        quotation.status === 'ACCEPTED'
        && quotation.customerId === customerId
        && !linkedQuotationIds.has(quotation.id),
    );
}
