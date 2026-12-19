import { supabaseAdmin } from './auth.js';

export interface ContactError extends Error {
    statusCode?: number;
}

export function contactError(message: string, statusCode: number): ContactError {
    const err: ContactError = new Error(message);
    err.statusCode = statusCode;
    return err;
}

export function normalizeEmailValue(value: unknown): string | null {
    const cleaned = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return cleaned || null;
}

export function normalizeGstinValue(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    return String(value).replace(/\s+/g, '').toUpperCase() || null;
}

/** First two digits of a GSTIN are the GST state code. */
export function gstStateCodeFromGstin(gstin: string | null | undefined): string | null {
    const code = gstin ? gstin.slice(0, 2) : '';
    return /^\d{2}$/.test(code) ? code : null;
}

/**
 * Strict mobile normalisation for saving: blank becomes null, exactly 10 digits is kept, anything else is
 * rejected. Never truncates, so "+91 98765 43210" cannot silently become a different number.
 */
export function normalizeMobileStrict(value: unknown): string | null {
    if (value === null || value === undefined || value === '') return null;
    const digits = String(value).replace(/\D/g, '');
    if (!digits) return null;
    if (digits.length !== 10) throw contactError('Mobile number must be 10 digits.', 400);
    return digits;
}

/** Lookup-only normalisation: a valid 10-digit number, otherwise null. Never truncates. */
export function normalizeMobileLoose(value: unknown): string | null {
    const digits = typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\D/g, '') : '';
    return digits.length === 10 ? digits : null;
}

/** Escapes LIKE wildcards so a name is matched literally by ilike. */
export function escapeLikePattern(value: string): string {
    return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * Makes a search term safe to place inside a PostgREST .or() expression: the characters that act as
 * separators, grouping or wildcards are replaced by spaces.
 */
export function sanitizeSearchTerm(value: unknown): string {
    return String(value ?? '').replace(/[,()"\\%_*]/g, ' ').replace(/\s+/g, ' ').trim();
}

export interface RoleFlags {
    is_customer: boolean;
    is_supplier: boolean;
    is_investor: boolean;
}

/**
 * A contact may hold several roles. Explicit is_customer / is_supplier / is_investor flags are used as sent.
 * Only when no flag is sent does the legacy party_type hint pick a single role ('general' means none).
 * Returns null when the payload says nothing about roles (so an update leaves roles untouched).
 */
export function resolveRoleFlags(payload: {
    party_type?: unknown;
    partyType?: unknown;
    is_customer?: unknown;
    is_supplier?: unknown;
    is_investor?: unknown;
}): RoleFlags | null {
    const hasFlag = [payload.is_customer, payload.is_supplier, payload.is_investor].some((flag) => flag !== undefined && flag !== null);
    if (hasFlag) {
        return {
            is_customer: Boolean(payload.is_customer),
            is_supplier: Boolean(payload.is_supplier),
            is_investor: Boolean(payload.is_investor),
        };
    }
    const hint = String(payload.party_type ?? payload.partyType ?? '').trim().toLowerCase();
    if (!hint) return null;
    return { is_customer: hint === 'customer', is_supplier: hint === 'supplier', is_investor: hint === 'investor' };
}

/** Returns an error message, or null when the investment percentage is acceptable. */
export function investmentPercentageError(value: unknown): string | null {
    if (value === null || value === undefined || value === '') return null;
    const percentage = Number(value);
    if (!Number.isFinite(percentage)) return 'Investment percentage must be a number.';
    if (percentage < 0 || percentage > 100) return 'Investment percentage must be between 0 and 100.';
    return null;
}

/** Returns an error message when the active investors of a project would hold more than 100% together. */
export function investmentTotalError(otherPercentages: Array<number | null | undefined>, next: number | null): string | null {
    if (next === null || !Number.isFinite(next)) return null;
    const total = otherPercentages.reduce<number>((sum, value) => sum + (Number(value) || 0), 0) + next;
    if (total > 100 + 1e-9) {
        return `Investor shares for this project would total ${Math.round(total * 100) / 100}%, which is more than 100%.`;
    }
    return null;
}

interface DuplicateQuery {
    table: 'parties' | 'customers' | 'suppliers';
    companyId: string;
    name?: string | null;
    email?: string | null;
    gstin?: string | null;
    excludeId?: string | null;
    skipDeletedFilter?: boolean;
}

/**
 * Finds an existing contact in the same company with the same name (case-insensitive, exact), email or GSTIN.
 * Mobile numbers are deliberately not an identity: family members and staff can share one. The role flags are
 * ignored, so a customer who is also a supplier is one contact with two roles, not two records.
 * Every value is bound as a parameter of its own query, never spliced into a filter string.
 */
export async function findDuplicateContact(query: DuplicateQuery): Promise<{ id: string; field: 'name' | 'email' | 'gstin' } | null> {
    const checks: Array<{ field: 'name' | 'email' | 'gstin'; apply: (q: any) => any }> = [];
    const name = (query.name ?? '').trim();
    if (name) checks.push({ field: 'name', apply: (q) => q.ilike('name', escapeLikePattern(name)) });
    if (query.email) checks.push({ field: 'email', apply: (q) => q.eq('email', query.email) });
    if (query.gstin) checks.push({ field: 'gstin', apply: (q) => q.eq('gstin', query.gstin) });

    for (const check of checks) {
        let builder: any = supabaseAdmin.from(query.table).select('id').eq('company_id', query.companyId);
        if (!query.skipDeletedFilter) builder = builder.eq('is_deleted', false);
        if (query.excludeId) builder = builder.neq('id', query.excludeId);
        builder = check.apply(builder).limit(1);
        const { data, error } = await builder;
        if (error) throw error;
        if (data && data.length > 0) return { id: String(data[0].id), field: check.field };
    }
    return null;
}

const DUPLICATE_LABEL: Record<'name' | 'email' | 'gstin', string> = { name: 'name', email: 'email', gstin: 'GSTIN' };

export function duplicateContactMessage(kind: string, field: 'name' | 'email' | 'gstin'): string {
    return `A ${kind} with the same ${DUPLICATE_LABEL[field]} already exists in this company. Open the existing record and add the role there instead of creating a second one.`;
}

/**
 * Two simultaneous saves can both pass the duplicate check; the unique indexes of migration 0054 then reject the
 * second one. Turns that database error into the same 409 the check would have given. Anything else is returned
 * untouched so the caller can rethrow it.
 */
export function uniqueViolationToConflict(error: any, kind: string): ContactError | null {
    if (error?.code !== '23505') return null;
    const constraint = String(error?.constraint ?? error?.message ?? '');
    if (/email/i.test(constraint)) return contactError(duplicateContactMessage(kind, 'email'), 409);
    if (/gstin/i.test(constraint)) return contactError(duplicateContactMessage(kind, 'gstin'), 409);
    return null;
}
