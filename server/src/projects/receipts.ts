import { supabaseAdmin } from '../auth.js';
import { fetchAllRows } from '../fetchAll.js';
import { normalizeProjectReceiptPaymentMethod, normalizeProjectReceiptVisibility } from './normalizers.js';
import { allocateDocumentNumber } from '../sequence.js';
import { deleteReceiptRow, updateReceiptRow } from '../receipts.js';
import type { VoidActor } from '../dbConflict.js';

export async function listProjectReceiptsForProject(projectId: string, companyId: string) {
    // Both reads start together to save a trip to the database. Rows are only given when the project is this company's.
    const owned = supabaseAdmin
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();
    const rows = fetchAllRows((from, to) => supabaseAdmin
        .from('project_receipts')
        .select('*', { count: 'exact' })
        .eq('project_id', projectId)
        .order('received_date', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to));
    const [{ data: project, error: projectError }, receipts] = await Promise.all([owned, rows]);
    if (projectError) throw projectError;
    if (!project) return [];
    return receipts;
}
// Clients and investors only see receipts the builder published, never voided ones or who entered or voided them.
export function receiptsVisibleToExternalViewer(rows: any[]): any[] {
    return (rows ?? [])
        .filter((row) => !row?.voided_at && row?.visibility_status === 'published')
        .map(({ created_by, voided_by, void_reason, voided_at, ...visible }) => visible);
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
        .select('id, company_id, deleted_at, customer_id, business_model')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) {
        const error: any = new Error('Project not found for this company.');
        error.statusCode = 404;
        throw error;
    }
    if (project.deleted_at) {
        const error: any = new Error('This project has been deleted. Choose an active project.');
        error.statusCode = 400;
        throw error;
    }

    // This older API has no customer field, so the receipt takes the project's customer,
    // except on apartment projects, where the project customer is not the flat buyer.
    const receiptPayload = {
        project_id: projectId,
        company_id: companyId,
        customer_id: project.business_model === 'property_development' ? null : project.customer_id ?? null,
        receipt_number: String(payload?.receiptNumber ?? '').trim() || (await allocateDocumentNumber(companyId, 'Receipt')),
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
// The older /api/project-receipts edit and void go through the same code as /api/receipts, so they get the
// same rules: no edits to voided or allocated receipts, positive amounts, active projects, customer/project
// match, and a recorded actor and reason on void. The response keeps this API's raw row shape.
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

    // This API never moved a receipt off its project or cleared its customer; an empty value is ignored.
    const changes: Record<string, unknown> = { ...(payload ?? {}) };
    if (!changes.projectId) delete changes.projectId;
    delete changes.project_id;
    delete changes.customerId;
    delete changes.customer_id;

    await updateReceiptRow(id, companyId, changes);

    const { data, error } = await supabaseAdmin
        .from('project_receipts')
        .select('*')
        .eq('id', id)
        .eq('company_id', companyId)
        .single();
    if (error) throw error;
    return data;
}
export async function voidProjectReceiptRow(id: string, companyId: string, actor?: VoidActor) {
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

    await deleteReceiptRow(id, companyId, actor);
}
