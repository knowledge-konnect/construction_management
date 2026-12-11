import { apiDelete, apiGet, apiPost } from '@/services/apiClient';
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
        createdAt: row.created_at ?? undefined,
    };
}
export async function listProjectAttachments(projectId: string): Promise<ProjectAttachmentRecord[]> {
    const { data, error } = await apiGet<{ attachments?: any[] }>(`/api/project-attachments?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.attachments) {
        console.warn('Failed to load project attachments', error);
        return [];
    }
    return data.attachments.map(mapAttachmentRow);
}
export async function createProjectAttachment(input: {
    projectId: string;
    progressUpdateId?: string | null;
    expenseId?: string | null;
    storagePath: string;
    originalFilename?: string;
    mimeType?: string | null;
    fileSizeBytes?: number | null;
    visibilityStatus?: 'internal' | 'published';
}): Promise<ProjectAttachmentRecord | null> {
    const { data, error } = await apiPost<{ attachment?: any }>('/api/project-attachments', {
        attachment: input,
    });
    if (error || !data?.attachment) {
        console.warn('Failed to create project attachment', error);
        return null;
    }
    return mapAttachmentRow(data.attachment);
}
export async function deleteProjectAttachment(id: string): Promise<boolean> {
    const { error } = await apiDelete<{ ok: boolean }>(`/api/project-attachments/${id}`);
    if (error) {
        console.warn('Failed to delete project attachment', error);
        return false;
    }
    return true;
}
