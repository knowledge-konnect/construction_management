import { defaultQuestionnaire } from './defaults.js';
import type { Quotation } from './models.js';

// Pure mapping from a /api/quotations row to the client Quotation (kept free of network and storage code so it can be unit tested).

// The API returns child rows in no guaranteed order, so the saved display_order decides.
function sortByOrder<T extends { display_order?: number | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
}

function parseNumber(value: unknown): number {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return Number(value) || 0;
    return 0;
}

function mapStatusFromDb(status: string): Quotation['status'] {
    switch (status) {
        case 'Draft':
            return 'DRAFT';
        case 'Generated':
            return 'GENERATED';
        case 'Sent':
            return 'SENT';
        case 'Accepted':
            return 'ACCEPTED';
        case 'Rejected':
            return 'REJECTED';
        case 'Expired':
            return 'EXPIRED';
        default:
            return 'DRAFT';
    }
}

export function parseDocumentRow(row: any): Quotation | null {
    if (!row) return null;

    const customerData = row.customers ?? null;
    const customer = {
        name: customerData?.name ?? '',
        mobile: customerData?.mobile ?? '',
        email: customerData?.email ?? '',
        address: customerData?.address ?? '',
        city: customerData?.city ?? '',
        state: customerData?.state ?? '',
        pincode: customerData?.pincode ?? '',
    };

    const boqSections = Array.isArray(row.document_sections)
        ? sortByOrder(row.document_sections).map((section: any) => ({
            id: section.id,
            title: section.section_name ?? '',
            displayOrder: section.display_order ?? 0,
            items: Array.isArray(section.document_items)
                ? sortByOrder(section.document_items).map((item: any) => ({
                    id: item.id,
                    description: item.description ?? '',
                    quantity: parseNumber(item.quantity),
                    unit: item.unit ?? '',
                    rate: parseNumber(item.rate),
                    amount: parseNumber(item.amount),
                    displayOrder: item.display_order ?? 0,
                    rowType: item.row_type === 'note' ? ('note' as const) : ('item' as const),
                }))
                : [],
        }))
        : [];

    return {
        id: row.id,
        quotationNumber: row.document_number ?? '',
        customerId: row.customer_id ?? null,
        version: typeof row.version === 'number' ? row.version : Number(row.version) || undefined,
        customerPartyId: row.party_id ?? null,
        status: mapStatusFromDb(row.status ?? ''),
        projectTypeId: row.project_type_id ?? null,
        areaUnitId: row.area_unit_id ?? null,
        taxRateId: row.tax_rate_id ?? null,
        quotationDate: row.quotation_date ? String(row.quotation_date) : '',
        validUntil: row.valid_until ? String(row.valid_until) : '',
        validity: row.validity ?? '',
        customer,
        project: {
            name: row.project_name ?? '',
            projectType: row.project_type ?? '',
            builtupArea: String(row.builtup_area ?? ''),
            builtupAreaUnit: row.area_unit ?? '',
            floors: row.floors ?? '',
            address: row.project_location ?? '',
            city: row.project_city ?? '',
            state: row.project_state ?? '',
        },
        questionnaire:
            row.questionnaire && typeof row.questionnaire === 'object'
                ? { ...defaultQuestionnaire(), ...row.questionnaire }
                : defaultQuestionnaire(),
        boqSections,
        specifications: Array.isArray(row.document_specifications)
            ? sortByOrder(row.document_specifications).map((spec: any) => ({
                id: spec.id,
                title: spec.specification_type ?? '',
                description: spec.description ?? '',
                displayOrder: spec.display_order ?? 0,
            }))
            : [],
        inclusions: Array.isArray(row.document_inclusions) ? sortByOrder(row.document_inclusions).map((item: any) => item.description ?? '') : [],
        exclusions: Array.isArray(row.document_exclusions) ? sortByOrder(row.document_exclusions).map((item: any) => item.description ?? '') : [],
        additionalCharges: Array.isArray(row.additional_charge_items) && row.additional_charge_items.length > 0
            ? row.additional_charge_items.map((charge: any, index: number) => ({
                id: charge.id ?? `additional-${index + 1}`,
                description: charge.description ?? '',
                amount: parseNumber(charge.amount),
            }))
            : parseNumber(row.additional_charges) > 0
                ? [{ id: 'additional-1', description: 'Additional charges', amount: parseNumber(row.additional_charges) }]
                : [],
        discount: {
            type: row.discount_type ?? (parseNumber(row.discount) > 0 ? 'Fixed Amount' : 'None'),
            value: parseNumber(row.discount),
        },
        tax: {
            // Rows saved before migration 0041 have no stored flag; the column default backfilled them with rate > 0.
            applicable: typeof row.tax_applicable === 'boolean' ? row.tax_applicable : parseNumber(row.tax_percentage) > 0,
            name: row.tax_name ?? 'GST',
            rate: parseNumber(row.tax_percentage),
        },
        paymentSchedule: Array.isArray(row.payment_schedules)
            ? sortByOrder(row.payment_schedules).map((schedule: any) => ({
                id: schedule.id,
                name: schedule.stage_name ?? '',
                percentage: parseNumber(schedule.percentage),
                notes: schedule.notes ?? '',
                amount: parseNumber(schedule.amount),
                dueDate: schedule.due_date ?? null,
                status: schedule.status ?? null,
                displayOrder: schedule.display_order ?? 0,
            }))
            : [],
        terms: Array.isArray(row.document_terms)
            ? sortByOrder(row.document_terms).map((term: any) => ({
                id: term.id,
                text: term.description ?? '',
                displayOrder: term.display_order ?? 0,
            }))
            : [],
        customerNotes: row.notes ?? '',
        internalNotes: row.internal_notes ?? '',
        subtotal: parseNumber(row.subtotal),
        grandTotal: parseNumber(row.grand_total),
        createdAt: row.created_at ?? '',
        updatedAt: row.updated_at ?? '',
        generatedAt: null,
        acceptedAt: row.accepted_at ? String(row.accepted_at).slice(0, 10) : null,
        statusNote: row.status_note ?? '',
        revisionOf: row.revision_of ?? null,
        revisionNumber: Number(row.revision_number) || 1,
    };
}
