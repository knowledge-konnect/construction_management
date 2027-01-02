import { supabaseAdmin } from '../auth.js';
import { documentUrls, removeDocument, storeDocument } from '../projectDocuments.js';
import { isHttpUrl } from '../validation.js';
import { normalizeProjectAttachmentVisibility } from './normalizers.js';

/** withBills is false for staff: the photo of a bill shows its amount. */
export async function listProjectAttachmentsForProject(projectId: string, companyId: string, externalOnly = false, withBills = true) {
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
    if (!withBills) query = query.is('expense_id', null);

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) throw error;
    const urls = await documentUrls(data ?? []);
    return (data ?? []).map((row: any) => ({ ...row, open_url: urls.get(row.id) ?? null }));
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
    // A file from the phone or computer, or the address of a document that is kept elsewhere
    const hasFile = payload?.fileContent !== undefined && payload?.fileContent !== null;
    const storagePath = String(payload?.storagePath ?? '').trim();
    if (!hasFile && !storagePath) {
        const error: any = new Error('A document URL or storage path is required.');
        error.statusCode = 400;
        throw error;
    }
    // The link is opened in other users' browsers, so only web links are accepted.
    if (!hasFile && !isHttpUrl(storagePath)) {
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

    const stored = hasFile ? await storeDocument(companyId, projectId, documentName, payload.fileContent) : null;
    const attachmentPayload = {
        project_id: projectId,
        progress_update_id: payload?.progressUpdateId ?? null,
        expense_id: payload?.expenseId ?? null,
        storage_path: stored?.path ?? storagePath,
        original_filename: stored?.filename ?? documentName,
        mime_type: stored?.mime ?? payload?.mimeType ?? null,
        file_size_bytes: stored ? stored.size : payload?.fileSizeBytes !== undefined && payload?.fileSizeBytes !== null ? Number(payload.fileSizeBytes) : null,
        visibility_status: normalizeProjectAttachmentVisibility(payload?.visibilityStatus ?? 'internal'),
        uploaded_by: userId,
    };

    const { data, error } = await supabaseAdmin
        .from('project_attachments')
        .insert(attachmentPayload)
        .select('*')
        .single();

    if (error) {
        if (stored) await removeDocument(stored.path).catch(() => undefined);
        throw error;
    }
    const id = String(data?.id);
    return { ...data, open_url: (await documentUrls([{ id, storage_path: attachmentPayload.storage_path }])).get(id) ?? null };
}
async function ownAttachment(id: string, companyId: string) {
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
    return data;
}

/** Shows a document to the customer, or hides it again. */
export async function shareProjectAttachment(id: string, companyId: string, visibility: unknown) {
    if (visibility !== 'published' && visibility !== 'internal') throw Object.assign(new Error('Choose who can see this document.'), { statusCode: 400 });
    await ownAttachment(id, companyId);
    const { data, error } = await supabaseAdmin.from('project_attachments').update({ visibility_status: visibility }).eq('id', id).select('*').single();
    if (error) throw error;
    return { ...data, open_url: (await documentUrls([data])).get(data.id) ?? null };
}

export async function deleteProjectAttachmentRow(id: string, companyId: string) {
    const existing = await ownAttachment(id, companyId);
    const { error: deleteError } = await supabaseAdmin
        .from('project_attachments')
        .delete()
        .eq('id', id);

    if (deleteError) throw deleteError;
    // The row is gone, so nobody can open the file any more. A file left behind only takes space.
    await removeDocument(existing.storage_path).catch((err) => console.error('Could not remove a document file', err));
}
