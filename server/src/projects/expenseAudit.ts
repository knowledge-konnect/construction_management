import { supabaseAdmin } from '../auth.js';

export type ExpenseAuditEntity = 'project_expense' | 'project_expense_payment';
export type ExpenseAuditAction = 'create' | 'update' | 'void';

/** The reason sent with a change or cancellation, trimmed and capped; null when blank. */
export function readReason(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim().slice(0, 500) : null;
}

/** Maps the errors raised by apply_expense_change to API errors (see migration 0051). */
export function expenseChangeError(error: { code?: string; message?: string }): any {
    const known: Record<string, number> = { P0002: 404, '22023': 400, P0001: 409 };
    const status = error.code ? known[error.code] : undefined;
    if (!status || !error.message?.trim()) return error;
    const err: any = new Error(error.message.trim());
    err.statusCode = status;
    return err;
}

export type ExpenseChange = {
    companyId: string;
    actorId: string | null | undefined;
    entity: ExpenseAuditEntity;
    action: ExpenseAuditAction;
    entityId?: string;
    values?: Record<string, unknown>;
    reason?: string | null;
};

/**
 * Creates, edits or cancels an expense or a supplier payment, recomputes the supplier bill status and writes the
 * audit row (action, reason, before and after, actor) in ONE database call. It is a single transaction: if the
 * write, the status update or the audit insert fails, none of them is kept. Authorization and business rules are
 * checked by the caller first; the database balance triggers still apply.
 */
export async function applyExpenseChange(change: ExpenseChange): Promise<{ before: Record<string, any> | null; after: Record<string, any> }> {
    const { data, error } = await supabaseAdmin.rpc('apply_expense_change', {
        p_company_id: change.companyId,
        p_actor_id: change.actorId ?? null,
        p_entity: change.entity,
        p_action: change.action,
        p_entity_id: change.entityId ?? null,
        p_values: change.values ?? {},
        p_reason: change.reason ?? null,
    });
    if (error) throw expenseChangeError(error);
    const result = data as { before?: Record<string, any> | null; after?: Record<string, any> } | null;
    if (!result?.after) throw new Error('The expense change returned no record.');
    return { before: result.before ?? null, after: result.after };
}
