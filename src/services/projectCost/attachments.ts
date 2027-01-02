import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import { toServiceResult, type ServiceResult } from '@/services/serviceResult';
import { ProjectAttachmentRecord } from './types';

export function mapAttachmentRow(row: any): ProjectAttachmentRecord {
    return {
        id: row.id,
        projectId: row.project_id,
        progressUpdateId: row.progress_update_id ?? null,
        expenseId: row.expense_id ?? null,
        storagePath: row.storage_path ?? '',
        originalFilename: row.original_filename ?? '',
        mimeType: row.mime_type ?? null,
        fileSizeBytes: row.file_size_bytes !== undefined && row.file_size_bytes !== null ? Number(row.file_size_bytes) : null,
        visibilityStatus: row.visibility_status === 'published' ? 'published' : 'internal',
        openUrl: row.open_url ?? null,
        createdAt: row.created_at ?? undefined,
    };
}
export async function listProjectAttachmentsResult(projectId: string): Promise<ServiceResult<ProjectAttachmentRecord[]>> {
    const result = toServiceResult(await apiGet<{ attachments?: any[] }>(`/api/project-attachments?projectId=${encodeURIComponent(projectId)}`));
    if (!result.ok) {
        console.warn('Failed to load project attachments', result.error);
        return result;
    }
    return { ok: true, data: (result.data?.attachments ?? []).map(mapAttachmentRow), status: result.status };
}
export async function listProjectAttachments(projectId: string): Promise<ProjectAttachmentRecord[]> {
    const result = await listProjectAttachmentsResult(projectId);
    return result.ok ? result.data : [];
}
export async function createProjectAttachmentResult(input: {
    projectId: string;
    progressUpdateId?: string | null;
    expenseId?: string | null;
    /** A link, or fileContent: a file in base64. */
    storagePath?: string;
    fileContent?: string;
    originalFilename?: string;
    mimeType?: string | null;
    fileSizeBytes?: number | null;
    visibilityStatus?: 'internal' | 'published';
}): Promise<ServiceResult<ProjectAttachmentRecord>> {
    const result = toServiceResult(await apiPost<{ attachment?: any }>('/api/project-attachments', {
        attachment: input,
    }));
    if (!result.ok || !result.data?.attachment) {
        console.warn('Failed to create project attachment', result.ok ? undefined : result.error);
        return { ok: false, error: result.ok ? 'Could not add this document right now. Check the link and try again.' : result.error, status: result.status };
    }
    return { ok: true, data: mapAttachmentRow(result.data.attachment), status: result.status };
}
export async function createProjectAttachment(input: Parameters<typeof createProjectAttachmentResult>[0]): Promise<ProjectAttachmentRecord | null> {
    const result = await createProjectAttachmentResult(input);
    return result.ok ? result.data : null;
}
export async function shareProjectAttachment(id: string, visibilityStatus: 'internal' | 'published'): Promise<ServiceResult<ProjectAttachmentRecord>> {
    const result = toServiceResult(await apiPut<{ attachment: any }>(`/api/project-attachments/${id}`, { visibilityStatus }));
    return result.ok ? { ok: true, data: mapAttachmentRow(result.data.attachment), status: result.status } : result;
}
export async function deleteProjectAttachmentResult(id: string): Promise<ServiceResult<true>> {
    const { error, status } = await apiDelete<{ ok: boolean }>(`/api/project-attachments/${id}`);
    if (error) {
        console.warn('Failed to delete project attachment', error);
        return { ok: false, error, status };
    }
    return { ok: true, data: true, status };
}
export async function deleteProjectAttachment(id: string): Promise<boolean> {
    return (await deleteProjectAttachmentResult(id)).ok;
}
