import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import { toServiceResult, type ServiceResult } from '@/services/serviceResult';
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
type StageCreateInput = {
    projectId: string;
    name?: string;
    sequenceNumber?: number;
    plannedStartDate?: string | null;
    plannedEndDate?: string | null;
    actualStartDate?: string | null;
    actualEndDate?: string | null;
    completionPercentage?: number;
    status?: ProjectStageStatus;
};

/** Like createProjectStage, but returns the server's message when the stage is refused. */
export async function createProjectStageResult(input: StageCreateInput): Promise<ServiceResult<ProjectStageRecord>> {
    const base = toServiceResult(await apiPost<{ stage?: any }>('/api/project-stages', {
        stage: {
            projectId: input.projectId,
            name: input.name ?? 'New stage',
            sequenceNumber: input.sequenceNumber,
            plannedStartDate: input.plannedStartDate ?? null,
            plannedEndDate: input.plannedEndDate ?? null,
            actualStartDate: input.actualStartDate,
            actualEndDate: input.actualEndDate,
            completionPercentage: input.completionPercentage ?? 0,
            status: input.status ?? 'pending',
        },
    }));
    if (!base.ok || !base.data?.stage) {
        console.warn('Failed to create project stage', base.ok ? undefined : base.error);
        return { ok: false, error: base.ok ? 'Could not create this stage right now. Please try again.' : base.error, status: base.status };
    }
    return { ok: true, data: mapStageRow(base.data.stage), status: base.status };
}
export async function createProjectStage(input: StageCreateInput): Promise<ProjectStageRecord | null> {
    const result = await createProjectStageResult(input);
    return result.ok ? result.data : null;
}
/** Like updateProjectStage, but returns the server's message when the change is refused. */
export async function updateProjectStageResult(id: string, input: Partial<ProjectStageRecord> & { projectId?: string }): Promise<ServiceResult<ProjectStageRecord>> {
    const base = toServiceResult(await apiPut<{ stage?: any }>(`/api/project-stages/${id}`, {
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
    }));
    if (!base.ok || !base.data?.stage) {
        console.warn('Failed to update project stage', base.ok ? undefined : base.error);
        return { ok: false, error: base.ok ? 'Could not update this stage right now. Please try again.' : base.error, status: base.status };
    }
    return { ok: true, data: mapStageRow(base.data.stage), status: base.status };
}
export async function updateProjectStage(id: string, input: Partial<ProjectStageRecord> & { projectId?: string }): Promise<ProjectStageRecord | null> {
    const result = await updateProjectStageResult(id, input);
    return result.ok ? result.data : null;
}
/** Like deleteProjectStage, but returns the server's reason when the stage cannot be deleted. */
export async function deleteProjectStageResult(id: string): Promise<ServiceResult<true>> {
    const base = toServiceResult(await apiDelete<{ ok: boolean }>(`/api/project-stages/${id}`));
    if (!base.ok) {
        console.warn('Failed to delete project stage', base.error);
        return { ok: false, error: base.error, status: base.status };
    }
    return { ok: true, data: true, status: base.status };
}
export async function deleteProjectStage(id: string): Promise<boolean> {
    return (await deleteProjectStageResult(id)).ok;
}
