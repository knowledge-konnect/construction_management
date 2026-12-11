import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import { ProjectStageRecord, ProjectStageStatus } from './types';

export function normalizeStageStatus(value: unknown): ProjectStageStatus {
    return value === 'pending' || value === 'in_progress' || value === 'completed' || value === 'on_hold' || value === 'skipped'
        ? (value as ProjectStageStatus)
        : 'pending';
}
export function mapStageRow(row: any): ProjectStageRecord {
    return {
        id: row.id,
        projectId: row.project_id,
        name: row.name ?? 'Stage',
        sequenceNumber: Number(row.sequence_number ?? 1),
        plannedStartDate: row.planned_start_date ?? null,
        plannedEndDate: row.planned_end_date ?? null,
        actualStartDate: row.actual_start_date ?? null,
        actualEndDate: row.actual_end_date ?? null,
        completionPercentage: Number(row.completion_percentage ?? 0),
        status: normalizeStageStatus(row.status),
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        projectStatusSuggestion: row.projectStatusSuggestion ?? null,
    };
}
export async function listProjectStages(projectId: string): Promise<ProjectStageRecord[]> {
    const { data, error } = await apiGet<{ stages?: any[] }>(`/api/project-stages?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.stages) {
        console.warn('Failed to load project stages', error);
        return [];
    }
    return data.stages.map(mapStageRow);
}
export async function createProjectStage(input: {
    projectId: string;
    name?: string;
    sequenceNumber?: number;
    plannedStartDate?: string | null;
    plannedEndDate?: string | null;
    actualStartDate?: string | null;
    actualEndDate?: string | null;
    completionPercentage?: number;
    status?: ProjectStageStatus;
}): Promise<ProjectStageRecord | null> {
    const { data, error } = await apiPost<{ stage?: any }>('/api/project-stages', {
        stage: {
            projectId: input.projectId,
            name: input.name ?? 'New stage',
            sequenceNumber: input.sequenceNumber,
            plannedStartDate: input.plannedStartDate ?? null,
            plannedEndDate: input.plannedEndDate ?? null,
            actualStartDate: input.actualStartDate ?? null,
            actualEndDate: input.actualEndDate ?? null,
            completionPercentage: input.completionPercentage ?? 0,
            status: input.status ?? 'pending',
        },
    });

    if (error || !data?.stage) {
        console.warn('Failed to create project stage', error);
        return null;
    }
    return mapStageRow(data.stage);
}
export async function updateProjectStage(id: string, input: Partial<ProjectStageRecord> & { projectId?: string }): Promise<ProjectStageRecord | null> {
    const { data, error } = await apiPut<{ stage?: any }>(`/api/project-stages/${id}`, {
        stage: {
            projectId: input.projectId,
            name: input.name,
            sequenceNumber: input.sequenceNumber,
            plannedStartDate: input.plannedStartDate,
            plannedEndDate: input.plannedEndDate,
            actualStartDate: input.actualStartDate,
            actualEndDate: input.actualEndDate,
            completionPercentage: input.completionPercentage,
            status: input.status,
        },
    });

    if (error || !data?.stage) {
        console.warn('Failed to update project stage', error);
        return null;
    }
    return mapStageRow(data.stage);
}
export async function deleteProjectStage(id: string): Promise<boolean> {
    const { error } = await apiDelete<{ ok: boolean }>(`/api/project-stages/${id}`);
    if (error) {
        console.warn('Failed to delete project stage', error);
        return false;
    }
    return true;
}
