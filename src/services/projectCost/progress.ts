import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import { ProjectProgressUpdateRecord, ProjectProgressVisibility } from './types';

export function normalizeProgressVisibility(value: unknown): ProjectProgressVisibility {
    return value === 'draft' || value === 'published' ? (value as ProjectProgressVisibility) : 'draft';
}
export function mapProgressUpdateRow(row: any): ProjectProgressUpdateRecord {
    const stage = row?.project_stages ?? row?.stage ?? null;
    return {
        id: row.id,
        projectId: row.project_id,
        stageId: row.stage_id ?? null,
        stageName: stage?.name ?? null,
        title: row.title ?? 'Site update',
        description: row.description ?? null,
        progressPercentage: row.progress_percentage !== null && row.progress_percentage !== undefined ? Number(row.progress_percentage) : null,
        updateDate: row.update_date ?? null,
        visibilityStatus: normalizeProgressVisibility(row.visibility_status),
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
    };
}
export async function listProjectProgressUpdates(projectId: string): Promise<ProjectProgressUpdateRecord[]> {
    const { data, error } = await apiGet<{ updates?: any[] }>(`/api/project-progress-updates?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.updates) {
        console.warn('Failed to load project progress updates', error);
        throw new Error(error || 'Could not load site updates. Please try again.');
    }
    return data.updates.map(mapProgressUpdateRow);
}
export async function createProjectProgressUpdate(input: {
    projectId: string;
    stageId?: string | null;
    title?: string;
    description?: string | null;
    progressPercentage?: number | null;
    updateDate?: string | null;
    visibilityStatus?: ProjectProgressVisibility;
}): Promise<ProjectProgressUpdateRecord | null> {
    const { data, error } = await apiPost<{ update?: any }>('/api/project-progress-updates', {
        update: {
            projectId: input.projectId,
            stageId: input.stageId ?? null,
            title: input.title ?? 'Site update',
            description: input.description ?? null,
            progressPercentage: input.progressPercentage ?? null,
            updateDate: input.updateDate ?? null,
            visibilityStatus: input.visibilityStatus ?? 'draft',
        },
    });

    if (error || !data?.update) {
        console.warn('Failed to create project progress update', error);
        throw new Error(error || 'Could not create this site update. Please try again.');
    }
    return mapProgressUpdateRow(data.update);
}
export async function updateProjectProgressUpdate(id: string, input: Partial<ProjectProgressUpdateRecord> & { projectId?: string }): Promise<ProjectProgressUpdateRecord | null> {
    const { data, error } = await apiPut<{ update?: any }>(`/api/project-progress-updates/${id}`, {
        update: {
            projectId: input.projectId,
            stageId: input.stageId,
            title: input.title,
            description: input.description,
            progressPercentage: input.progressPercentage,
            updateDate: input.updateDate,
            visibilityStatus: input.visibilityStatus,
        },
    });

    if (error || !data?.update) {
        console.warn('Failed to update project progress update', error);
        throw new Error(error || 'Could not update this site update. Please try again.');
    }
    return mapProgressUpdateRow(data.update);
}
export async function deleteProjectProgressUpdate(id: string): Promise<boolean> {
    const { error } = await apiDelete<{ ok: boolean }>(`/api/project-progress-updates/${id}`);
    if (error) {
        console.warn('Failed to delete project progress update', error);
        throw new Error(error || 'Could not delete this site update. Please try again.');
    }
    return true;
}
