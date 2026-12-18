// Quotation status rules enforced by the API (stored statuses, as saved in documents.status).
// The client keeps a copy of the table in src/lib/quotationStatus.ts; tests/quotation-phase2.test.ts keeps them equal.

export type QuotationDbStatus = 'Draft' | 'Generated' | 'Sent' | 'Accepted' | 'Rejected' | 'Expired';

const ALLOWED_NEXT: Record<QuotationDbStatus, QuotationDbStatus[]> = {
    Draft: ['Generated'],
    Generated: ['Draft', 'Sent', 'Accepted', 'Rejected'],
    Sent: ['Draft', 'Accepted', 'Rejected'],
    Accepted: [],
    Rejected: ['Draft'],
    Expired: ['Draft'],
};

/** Statuses the customer sees or has agreed to. These need a complete quotation, including a 100% payment schedule. */
export const CUSTOMER_FACING_STATUSES: QuotationDbStatus[] = ['Generated', 'Sent', 'Accepted'];

export function isCustomerFacingStatus(status: string): boolean {
    return (CUSTOMER_FACING_STATUSES as string[]).includes(status);
}

export function allowedNextStatuses(from: QuotationDbStatus): QuotationDbStatus[] {
    return ALLOWED_NEXT[from] ?? [];
}

export interface TransitionContext {
    /** Owner or admin of the company. */
    isManager: boolean;
    /** A project already uses this quotation as its source. */
    hasLinkedProject: boolean;
    /** Note typed with the status change (acceptance note or rejection reason). */
    statusNote?: string | null;
}

export type TransitionResult = { ok: true } | { ok: false; statusCode: number; message: string };

/**
 * `from` is null for a quotation that has never been saved. Saving without changing the status is always allowed.
 * An Accepted quotation can only go back to Sent, by an owner/admin, while no project uses it.
 */
export function checkStatusTransition(from: QuotationDbStatus | null, to: QuotationDbStatus, ctx: TransitionContext): TransitionResult {
    if (from === to) return { ok: true };

    if (from === null) {
        return to === 'Draft' || to === 'Generated'
            ? { ok: true }
            : { ok: false, statusCode: 409, message: `A new quotation cannot start as ${to}.` };
    }

    if (from === 'Accepted' && to === 'Sent') {
        if (!ctx.isManager) return { ok: false, statusCode: 403, message: 'Only an owner or admin can reopen an accepted quotation.' };
        if (ctx.hasLinkedProject) return { ok: false, statusCode: 409, message: 'This quotation is linked to a project and cannot be reopened.' };
        return { ok: true };
    }

    if (!allowedNextStatuses(from).includes(to)) {
        return { ok: false, statusCode: 409, message: `A ${from} quotation cannot be changed to ${to}.` };
    }

    if (to === 'Rejected' && !String(ctx.statusNote ?? '').trim()) {
        return { ok: false, statusCode: 400, message: 'Enter a reason for rejecting the quotation.' };
    }

    return { ok: true };
}

/** Today's date in India (yyyy-mm-dd). */
export function todayInIndia(now: Date = new Date()): string {
    return new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * A Generated or Sent quotation is expired once its valid-until date is before today in India.
 * The stored status is never changed; Accepted, Draft and Rejected never expire.
 */
export function isQuotationExpired(status: unknown, validUntil: unknown, today: string = todayInIndia()): boolean {
    const normalized = normalizeDbStatus(status);
    if (normalized === 'Expired') return true;
    if (normalized !== 'Generated' && normalized !== 'Sent') return false;
    const date = String(validUntil ?? '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date < today;
}

/** Stored statuses are Title case; the API receives the client's upper case names. */
export function normalizeDbStatus(value: unknown): QuotationDbStatus {
    switch (String(value ?? '').trim().toUpperCase()) {
        case 'GENERATED': return 'Generated';
        case 'SENT': return 'Sent';
        case 'ACCEPTED': return 'Accepted';
        case 'REJECTED': return 'Rejected';
        case 'EXPIRED': return 'Expired';
        default: return 'Draft';
    }
}

export const QUOTATION_NUMBER_MAX_LENGTH = 40;
