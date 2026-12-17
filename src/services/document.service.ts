/**
 * Document (quotation) service — talks to the Fastify backend
 * (/api/quotations/*) exclusively. There is no direct Supabase fallback here
 * anymore: business/company data must always go through the authorized
 * backend (see server/src/index.ts + server/src/authz.ts), never straight
 * from the browser with the anon key.
 *
 * localStorage is used ONLY as a client-side recovery/autosave cache — it
 * is written on every successful save and read only if the backend request
 * itself fails (offline, network error, server down), never as a silent
 * substitute data source when the user is simply not the owner of something.
 * Keys are scoped per user + company (see src/lib/storage.ts) so one
 * person's cached drafts never leak into another person's session on a
 * shared browser.
 */
import { defaultQuestionnaire } from '@/lib/defaults';
import type { Quotation, Term } from '@/lib/models';
import { quotationRepo } from '@/lib/storage';
import { apiDelete, apiGet, apiPost } from '@/services/apiClient';
import { getCurrentUserIdFromToken } from '@/services/auth.service';

function currentStorageScope(companyId: string) {
    return { userId: getCurrentUserIdFromToken() ?? 'anonymous', companyId };
}

function parseNumber(value: unknown): number {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return Number(value) || 0;
    return 0;
}

function parseTerms(value: unknown): Term[] {
    if (!value) return [];
    try {
        if (Array.isArray(value)) {
            return value.map((item, index) => ({
                id: (item as any)?.id ?? `default-term-${index}`,
                text: String((item as any)?.text ?? item ?? ''),
                displayOrder: Number((item as any)?.displayOrder ?? index),
            }));
        }
        if (typeof value === 'string') {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed)
                ? parsed.map((item, index) => ({
                    id: (item as any)?.id ?? `default-term-${index}`,
                    text: String((item as any)?.text ?? item ?? ''),
                    displayOrder: Number((item as any)?.displayOrder ?? index),
                }))
                : [];
        }
    } catch {
        return [];
    }
    return [];
}

function mapStatusToDb(status: Quotation['status']): string {
    switch (status) {
        case 'DRAFT':
            return 'Draft';
        case 'GENERATED':
            return 'Generated';
        case 'SENT':
            return 'Sent';
        case 'ACCEPTED':
            return 'Accepted';
        case 'REJECTED':
            return 'Rejected';
        case 'EXPIRED':
            return 'Expired';
        default:
            return 'Draft';
    }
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

function parseDocumentRow(row: any): Quotation | null {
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
        ? row.document_sections.map((section: any) => ({
            id: section.id,
            title: section.section_name ?? '',
            displayOrder: section.display_order ?? 0,
            items: Array.isArray(section.document_items)
                ? section.document_items.map((item: any) => ({
                    id: item.id,
                    description: item.description ?? '',
                    quantity: parseNumber(item.quantity),
                    unit: item.unit ?? '',
                    rate: parseNumber(item.rate),
                    amount: parseNumber(item.amount),
                    displayOrder: item.display_order ?? 0,
                    rowType: item.row_type === 'note' ? 'note' : 'item',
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
            city: '',
            state: '',
        },
        questionnaire:
            row.questionnaire && typeof row.questionnaire === 'object'
                ? { ...defaultQuestionnaire(), ...row.questionnaire }
                : defaultQuestionnaire(),
        boqSections,
        specifications: Array.isArray(row.document_specifications)
            ? row.document_specifications.map((spec: any) => ({
                id: spec.id,
                title: spec.specification_type ?? '',
                description: spec.description ?? '',
                displayOrder: spec.display_order ?? 0,
            }))
            : [],
        inclusions: Array.isArray(row.document_inclusions) ? row.document_inclusions.map((item: any) => item.description ?? '') : [],
        exclusions: Array.isArray(row.document_exclusions) ? row.document_exclusions.map((item: any) => item.description ?? '') : [],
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
            applicable: parseNumber(row.tax_percentage) > 0,
            name: row.tax_name ?? 'GST',
            rate: parseNumber(row.tax_percentage),
        },
        paymentSchedule: Array.isArray(row.payment_schedules)
            ? row.payment_schedules.map((schedule: any) => ({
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
            ? row.document_terms.map((term: any) => ({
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
    };
}

export async function listDocumentsWithSource(
    companyId: string,
): Promise<{ quotations: Quotation[]; source: 'server' | 'cache' }> {
    try {
        const { data, error } = await apiGet<{ quotations: any[] }>('/api/quotations');
        if (!error && Array.isArray(data?.quotations)) {
            return {
                quotations: data.quotations.map(parseDocumentRow).filter(Boolean) as Quotation[],
                source: 'server',
            };
        }
        console.warn('Failed to load documents from the server, showing locally cached drafts', error);
    } catch (error) {
        console.warn('Failed to load documents from the server, showing locally cached drafts', error);
    }

    return { quotations: quotationRepo.list(currentStorageScope(companyId)), source: 'cache' };
}

export async function listDocuments(companyId: string): Promise<Quotation[]> {
    return (await listDocumentsWithSource(companyId)).quotations;
}

export async function getDocument(id: string, companyId?: string): Promise<Quotation | null> {
    const { data, error } = await apiGet<{ quotation: any }>(`/api/quotations/${id}`);
    if (!error && data?.quotation) {
        return parseDocumentRow(data.quotation);
    }

    console.warn('Failed to load document from the server, checking locally cached drafts', error);
    if (!companyId) return null;
    return quotationRepo.get(currentStorageScope(companyId), id);
}

/**
 * Reads the quotation exactly as the server has it. Unlike getDocument(), this never falls back to a
 * locally cached draft, so the version it returns is always the real current one. Used when resolving
 * a version conflict and before changing a status from the list.
 */
export async function fetchLatestFromServer(id: string): Promise<Quotation | null> {
    const { data, error } = await apiGet<{ quotation: Record<string, unknown> }>(`/api/quotations/${id}`);
    if (error || !data?.quotation) return null;
    return parseDocumentRow(data.quotation);
}

export interface SaveDocumentResult {
    ok: boolean;
    documentNumber?: string;
    /** Row version returned by save_quotation (see migrations/0022). Pass this back on
     *  the next save so a stale edit (another tab, another device) is rejected instead
     *  of silently overwriting someone else's changes. */
    version?: number;
    grandTotal?: number;
    error?: string;
    code?: string;
}

export async function saveDocument(quotation: Quotation, companyId: string, userId: string): Promise<SaveDocumentResult> {
    // Always cache the draft locally first — if the network request below
    // fails, the user's edits aren't lost and can be recovered on retry.
    quotationRepo.save(currentStorageScope(companyId), quotation);

    const { data, error, code } = await apiPost<{ ok: boolean; id: string; documentNumber?: string; version?: number; grandTotal?: number }>(
        '/api/quotations',
        { quotation, companyId, expectedVersion: quotation.version },
    );

    if (error || !data?.ok) {
        // A stale edit (someone else saved first) surfaces here with code VERSION_CONFLICT —
        // the caller should reload the quotation rather than retry the same payload.
        console.warn('Failed to save document to the server; it remains cached locally until the next successful save', error);
        return { ok: false, error, code };
    }

    return { ok: true, documentNumber: data.documentNumber, version: data.version, grandTotal: data.grandTotal };
}

export async function deleteDocument(id: string, companyId?: string): Promise<boolean> {
    const { error } = await apiDelete<{ ok: boolean }>('/api/quotations/' + id);
    if (!error) {
        if (companyId) quotationRepo.delete(currentStorageScope(companyId), id);
        return true;
    }

    console.warn('Failed to delete document on the server', error);
    return false;
}

export async function nextSequence(companyId: string): Promise<number> {
    const { data, error } = await apiGet<{ nextSequence: number }>(`/api/quotations/next-sequence?companyId=${encodeURIComponent(companyId)}`);
    if (!error && typeof data?.nextSequence === 'number') {
        return data.nextSequence;
    }

    console.warn('Failed to get sequence from the server, falling back to a local counter', error);
    return quotationRepo.nextSequence(currentStorageScope(companyId));
}

