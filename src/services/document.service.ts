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
import { parseDocumentRow } from '@/lib/quotationMapper';
import { calcValidUntil } from '@/lib/utils';
import type { Quotation, Term } from '@/lib/models';
import { quotationRepo } from '@/lib/storage';
import { apiDelete, apiGet, apiPost } from '@/services/apiClient';
import { getCurrentUserIdFromToken } from '@/services/auth.service';

function currentStorageScope(companyId: string) {
    return { userId: getCurrentUserIdFromToken() ?? 'anonymous', companyId };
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

export type SourceQuotationResult =
    | { state: 'ok'; quotation: Quotation }
    | { state: 'missing' }
    | { state: 'forbidden' }
    | { state: 'error' };

/**
 * Reads a project's source quotation from the server only (never a locally cached draft), and says why it is
 * unavailable: deleted, no access, or a load error.
 */
export async function fetchSourceQuotation(id: string): Promise<SourceQuotationResult> {
    const { data, error, status } = await apiGet<{ quotation: Record<string, unknown> | null }>(`/api/quotations/${id}`);
    if (!error && data?.quotation) return { state: 'ok', quotation: parseDocumentRow(data.quotation) as Quotation };
    if (status === 404) return { state: 'missing' };
    if (status === 403) return { state: 'forbidden' };
    return { state: 'error' };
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

export async function deleteDocumentResult(id: string, companyId?: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const { error } = await apiDelete<{ ok: boolean }>('/api/quotations/' + id);
    if (!error) {
        if (companyId) quotationRepo.delete(currentStorageScope(companyId), id);
        return { ok: true };
    }

    console.warn('Failed to delete document on the server', error);
    return { ok: false, error };
}

export async function deleteDocument(id: string, companyId?: string): Promise<boolean> {
    return (await deleteDocumentResult(id, companyId)).ok;
}

export async function nextSequence(companyId: string): Promise<number> {
    const { data, error } = await apiGet<{ nextSequence: number }>(`/api/quotations/next-sequence?companyId=${encodeURIComponent(companyId)}`);
    if (!error && typeof data?.nextSequence === 'number') {
        return data.nextSequence;
    }

    console.warn('Failed to get sequence from the server, falling back to a local counter', error);
    return quotationRepo.nextSequence(currentStorageScope(companyId));
}


export type CreateRevisionResult = { ok: true; id: string } | { ok: false; error: string };

/**
 * Starts a revision of an Accepted quotation: a new Draft copy with its own number, linked to the original.
 * The API checks that the original is Accepted and has no other revision in progress, and a revision uses no free-plan slot.
 */
export async function createRevisionDraft(source: Quotation, companyId: string, userId: string): Promise<CreateRevisionResult> {
    const latest = (await fetchLatestFromServer(source.id)) ?? source;
    if (latest.status !== 'ACCEPTED') return { ok: false, error: 'Only an accepted quotation can be revised.' };

    const now = new Date().toISOString();
    const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const copy: Quotation = {
        ...latest,
        id: crypto.randomUUID(),
        version: undefined,
        quotationNumber: '', // the server allocates the number on save
        status: 'DRAFT',
        revisionOf: latest.id,
        revisionNumber: (latest.revisionNumber ?? 1) + 1,
        acceptedAt: null,
        statusNote: '',
        generatedAt: null,
        quotationDate: today,
        validUntil: latest.validity ? calcValidUntil(today, latest.validity) : latest.validUntil,
        numberOverride: undefined,
        createdAt: now,
        updatedAt: now,
    };
    const result = await saveDocument(copy, companyId, userId);
    return result.ok ? { ok: true, id: copy.id } : { ok: false, error: result.error || 'We could not create the revision right now. Please try again.' };
}
