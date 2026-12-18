// A database trigger rejected the change on a business rule (code P0001), for example a bill lower than its
// payments. The trigger messages are written for users, so surface them as a 409 instead of a generic 500.
export type VoidActor = { userId?: string | null; reason?: string | null };

// Reads the optional void reason sent with a DELETE body.
export function readVoidReason(body: unknown): string | null {
    const reason = (body as { reason?: unknown } | null | undefined)?.reason;
    return typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 500) : null;
}

export function voidAuditFields(actor?: VoidActor) {
    return {
        voided_by: actor?.userId ?? null,
        void_reason: actor?.reason ?? null,
    };
}

export function conflictFromDb(error: any): any {
    if (error?.code !== 'P0001' || typeof error?.message !== 'string' || !error.message.trim()) return error;
    const err: any = new Error(error.message.trim());
    err.statusCode = 409;
    return err;
}
