import { supabaseAdmin } from '../auth.js';
import { isHttpUrl } from '../validation.js';
import { normalizeProjectAttachmentVisibility } from './normalizers.js';

export async function listProjectAttachmentsForProject(projectId: string, companyId: string, externalOnly = false) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) return [];

    let query = supabaseAdmin
        .from('project_attachments')
        .select('*')
        .eq('project_id', projectId)
        .is('deleted_at', null);

    if (externalOnly) {
        query = query.eq('visibility_status', 'published');
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) throw error;
    return data ?? [];
}
export async function createProjectAttachmentForProject(projectId: string, companyId: string, payload: any, userId: string) {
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

    const documentName = String(payload?.originalFilename ?? payload?.fileName ?? '').trim() || 'Project document';
    const storagePath = String(payload?.storagePath ?? '').trim();
    if (!storagePath) {
        const error: any = new Error('A document URL or storage path is required.');
        error.statusCode = 400;
        throw error;
    }
    // The link is opened in other users' browsers, so only web links are accepted.
    if (!isHttpUrl(storagePath)) {
        const error: any = new Error('Document link must start with http:// or https://.');
        error.statusCode = 400;
        throw error;
    }

    if (payload?.progressUpdateId) {
        const { data: progressRow, error: progressError } = await supabaseAdmin
            .from('project_progress_updates')
            .select('id, project_id')
            .eq('id', payload.progressUpdateId)
            .maybeSingle();
        if (progressError) throw progressError;
        if (!progressRow || progressRow.project_id !== projectId) {
            const error: any = new Error('Progress update does not belong to this project.');
            error.statusCode = 400;
            throw error;
        }
    }

    if (payload?.expenseId) {
        const { data: expenseRow, error: expenseError } = await supabaseAdmin
            .from('project_expenses')
            .select('id, project_id')
            .eq('id', payload.expenseId)
            .maybeSingle();
        if (expenseError) throw expenseError;
        if (!expenseRow || expenseRow.project_id !== projectId) {
            const error: any = new Error('Expense does not belong to this project.');
            error.statusCode = 400;
            throw error;
        }
    }

    const attachmentPayload = {
        project_id: projectId,
        progress_update_id: payload?.progressUpdateId ?? null,
        expense_id: payload?.expenseId ?? null,
        storage_path: storagePath,
        original_filename: documentName,
        mime_type: payload?.mimeType ?? null,
        file_size_bytes: payload?.fileSizeBytes !== undefined && payload?.fileSizeBytes !== null ? Number(payload.fileSizeBytes) : null,
        visibility_status: normalizeProjectAttachmentVisibility(payload?.visibilityStatus ?? 'internal'),
        uploaded_by: userId,
    };

    const { data, error } = await supabaseAdmin
        .from('project_attachments')
        .insert(attachmentPayload)
        .select('*')
        .single();

    if (error) throw error;
    return data;
}
export async function deleteProjectAttachmentRow(id: string, companyId: string) {
    const { data, error } = await supabaseAdmin
        .from('project_attachments')
        .select('*, projects!project_id(id, company_id)')
        .eq('id', id)
        .maybeSingle();

    if (error) throw error;
    if (!data) {
        const error: any = new Error('Document not found.');
        error.statusCode = 404;
        throw error;
    }

    const projectCompanyId = Array.isArray(data.projects) ? data.projects[0]?.company_id ?? null : data.projects?.company_id ?? null;
    if (projectCompanyId !== companyId) {
        const error: any = new Error('This document belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const { error: deleteError } = await supabaseAdmin
        .from('project_attachments')
        .delete()
        .eq('id', id);

    if (deleteError) throw deleteError;
}
