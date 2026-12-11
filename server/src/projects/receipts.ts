import { supabaseAdmin } from '../auth.js';
import { normalizeProjectReceiptPaymentMethod, normalizeProjectReceiptVisibility } from './normalizers.js';

export async function listProjectReceiptsForProject(projectId: string, companyId: string) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) return [];

    const { data, error } = await supabaseAdmin
        .from('project_receipts')
        .select('*')
        .eq('project_id', projectId)
        .order('received_date', { ascending: false });

    if (error) throw error;
    return data ?? [];
}
export async function getProjectReceiptRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('project_receipts')
        .select('*, projects!project_id(id, company_id)')
        .eq('id', id)
        .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    return {
        ...data,
        project: Array.isArray(data.projects) ? data.projects[0] ?? null : data.projects ?? null,
    };
}
export async function createProjectReceiptForProject(projectId: string, companyId: string, payload: any, userId: string) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id, company_id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) {
        const error: any = new Error('Project not found for this company.');
        error.statusCode = 404;
        throw error;
    }

    const receiptPayload = {
        project_id: projectId,
        company_id: companyId,
        receipt_number: String(payload?.receiptNumber ?? '').trim() || `RCPT-${Date.now()}`,
        amount: Number(payload?.amount ?? 0),
        received_date: payload?.receivedDate ?? null,
        payment_method_id: payload?.paymentMethodId ?? payload?.payment_method_id ?? null,
        payment_method: normalizeProjectReceiptPaymentMethod(payload?.paymentMethod ?? 'cash'),
        reference_number: payload?.referenceNumber ?? null,
        notes: payload?.notes ?? null,
        visibility_status: normalizeProjectReceiptVisibility(payload?.visibilityStatus ?? 'internal'),
        created_by: userId,
    };

    const { data, error } = await supabaseAdmin
        .from('project_receipts')
        .insert(receiptPayload)
        .select('*')
        .single();

    if (error) throw error;
    return data;
}
export async function updateProjectReceiptRow(id: string, companyId: string, payload: any) {
    const existing = await getProjectReceiptRowById(id);
    if (!existing) {
        const error: any = new Error('Receipt not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This receipt belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const updates: Record<string, unknown> = {};
    if (payload.receiptNumber !== undefined) updates.receipt_number = String(payload.receiptNumber ?? '').trim() || `RCPT-${Date.now()}`;
    if (payload.amount !== undefined) updates.amount = Number(payload.amount ?? 0);
    if (payload.receivedDate !== undefined) updates.received_date = payload.receivedDate ?? null;
    if (payload.paymentMethodId !== undefined || payload.payment_method_id !== undefined) updates.payment_method_id = payload.paymentMethodId ?? payload.payment_method_id ?? null;
    if (payload.paymentMethod !== undefined) updates.payment_method = normalizeProjectReceiptPaymentMethod(payload.paymentMethod);
    if (payload.referenceNumber !== undefined) updates.reference_number = payload.referenceNumber ?? null;
    if (payload.notes !== undefined) updates.notes = payload.notes ?? null;
    if (payload.visibilityStatus !== undefined) updates.visibility_status = normalizeProjectReceiptVisibility(payload.visibilityStatus);
    if (payload.projectId !== undefined && payload.projectId) {
        const { data: project } = await supabaseAdmin
            .from('projects')
            .select('id, company_id')
            .eq('id', payload.projectId)
            .eq('company_id', companyId)
            .maybeSingle();
        if (!project) {
            const error: any = new Error('Selected project is not valid for this company.');
            error.statusCode = 400;
            throw error;
        }
        updates.project_id = payload.projectId;
    }

    const { data, error } = await supabaseAdmin
        .from('project_receipts')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

    if (error) throw error;
    return data;
}
export async function voidProjectReceiptRow(id: string, companyId: string) {
    const existing = await getProjectReceiptRowById(id);
    if (!existing) {
        const error: any = new Error('Receipt not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This receipt belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    // Guard: receipts with payment allocations cannot be voided.
    // The DB trigger enforce_project_receipt_allocation_balance also enforces this,
    // but checking here gives a clear user-facing error before hitting the DB.
    const { data: allocations, error: allocError } = await supabaseAdmin
        .from('payment_allocations')
        .select('id')
        .eq('receipt_id', id)
        .limit(1);
    if (allocError) throw allocError;
    if ((allocations ?? []).length > 0) {
        const error: any = new Error(
            'This receipt has been applied to an invoice and cannot be cancelled. ' +
            'Remove the invoice application first, then cancel the receipt.',
        );
        error.statusCode = 400;
        throw error;
    }

    // Soft-void: set voided_at so the record remains in history.
    // A hard DELETE was used here previously, which bypassed the DB trigger and
    // destroyed financial audit records.
    const { error } = await supabaseAdmin
        .from('project_receipts')
        .update({ voided_at: new Date().toISOString() })
        .eq('id', id);

    if (error) throw error;
}
