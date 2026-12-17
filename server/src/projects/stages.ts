import { supabaseAdmin } from '../auth.js';
import { normalizeProjectStageStatus } from './normalizers.js';

export async function listProjectStagesForProject(projectId: string, companyId: string) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) return [];

    const { data, error } = await supabaseAdmin
        .from('project_stages')
        .select('*')
        .eq('project_id', projectId)
        .order('sequence_number', { ascending: true });

    if (error) throw error;
    return data ?? [];
}
export async function getProjectStageRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('project_stages')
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
export async function createProjectStageForProject(projectId: string, companyId: string, payload: any, userId: string) {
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

    const { data: existingStages, error: existingStagesError } = await supabaseAdmin
        .from('project_stages')
        .select('id, sequence_number')
        .eq('project_id', projectId)
        .order('sequence_number', { ascending: true });

    if (existingStagesError) throw existingStagesError;

    const stageRows = existingStages ?? [];
    const maxSequence = stageRows.length > 0
        ? stageRows.reduce((maxValue: number, row: any) => Math.max(maxValue, Number(row.sequence_number ?? 0)), 0)
        : 0;
    const requestedSequence = Number(payload?.sequenceNumber);
    const hasRequestedSequence = Number.isFinite(requestedSequence) && requestedSequence > 0;
    const nextSequence = hasRequestedSequence
        ? Math.min(Math.floor(requestedSequence), maxSequence + 1)
        : maxSequence + 1;

    if (stageRows.length > 0 && nextSequence <= maxSequence) {
        const { data: toShift, error: fetchShiftError } = await supabaseAdmin
            .from('project_stages')
            .select('id, sequence_number')
            .eq('project_id', projectId)
            .gte('sequence_number', nextSequence)
            .order('sequence_number', { ascending: false });

        if (fetchShiftError) throw fetchShiftError;

        for (const row of toShift ?? []) {
            const { error: shiftError } = await supabaseAdmin
                .from('project_stages')
                .update({ sequence_number: Number(row.sequence_number ?? 0) + 1 })
                .eq('id', row.id);
            if (shiftError) throw shiftError;
        }
    }

    const stagePayload = {
        project_id: projectId,
        name: String(payload?.name ?? '').trim() || 'New stage',
        sequence_number: nextSequence,
        planned_start_date: payload?.plannedStartDate ?? null,
        planned_end_date: payload?.plannedEndDate ?? null,
        actual_start_date: payload?.actualStartDate ?? null,
        actual_end_date: payload?.actualEndDate ?? null,
        completion_percentage: Number(payload?.completionPercentage ?? 0),
        status: normalizeProjectStageStatus(payload?.status ?? 'pending'),
        created_by: userId,
    };

    const { data, error } = await supabaseAdmin
        .from('project_stages')
        .insert(stagePayload)
        .select('*')
        .single();

    if (error) throw error;
    await synchronizeProjectStatusAfterStageChange(projectId, companyId);
    return data;
}
export async function updateProjectStageRow(id: string, companyId: string, payload: any) {
    const existing = await getProjectStageRowById(id);
    if (!existing) {
        const error: any = new Error('Stage not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This stage belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const updates: Record<string, unknown> = {};

    if (payload.sequenceNumber !== undefined) {
        const { data: projectStages, error: projectStagesError } = await supabaseAdmin
            .from('project_stages')
            .select('id, sequence_number')
            .eq('project_id', existing.project_id)
            .order('sequence_number', { ascending: true });

        if (projectStagesError) throw projectStagesError;

        const orderedStages = projectStages ?? [];
        const maxSequence = orderedStages.length;
        const currentSequence = Number(existing.sequence_number ?? 1);
        const requestedSequence = Number(payload.sequenceNumber ?? currentSequence);
        if (!Number.isFinite(requestedSequence) || requestedSequence <= 0) {
            const error: any = new Error('Sequence number must be greater than 0.');
            error.statusCode = 400;
            throw error;
        }

        const targetSequence = Math.min(Math.max(1, Math.floor(requestedSequence)), Math.max(maxSequence, 1));

        if (targetSequence !== currentSequence) {
            const temporarySequence = maxSequence + 1;
            const { error: tempMoveError } = await supabaseAdmin
                .from('project_stages')
                .update({ sequence_number: temporarySequence })
                .eq('id', id);
            if (tempMoveError) throw tempMoveError;

            if (targetSequence < currentSequence) {
                const { data: toShift, error: fetchShiftError } = await supabaseAdmin
                    .from('project_stages')
                    .select('id, sequence_number')
                    .eq('project_id', existing.project_id)
                    .gte('sequence_number', targetSequence)
                    .lt('sequence_number', currentSequence)
                    .order('sequence_number', { ascending: false });
                if (fetchShiftError) throw fetchShiftError;

                for (const row of toShift ?? []) {
                    const { error: shiftError } = await supabaseAdmin
                        .from('project_stages')
                        .update({ sequence_number: Number(row.sequence_number ?? 0) + 1 })
                        .eq('id', row.id);
                    if (shiftError) throw shiftError;
                }
            } else {
                const { data: toShift, error: fetchShiftError } = await supabaseAdmin
                    .from('project_stages')
                    .select('id, sequence_number')
                    .eq('project_id', existing.project_id)
                    .gt('sequence_number', currentSequence)
                    .lte('sequence_number', targetSequence)
                    .order('sequence_number', { ascending: true });
                if (fetchShiftError) throw fetchShiftError;

                for (const row of toShift ?? []) {
                    const { error: shiftError } = await supabaseAdmin
                        .from('project_stages')
                        .update({ sequence_number: Number(row.sequence_number ?? 0) - 1 })
                        .eq('id', row.id);
                    if (shiftError) throw shiftError;
                }
            }

            updates.sequence_number = targetSequence;
        }
    }

    if (payload.name !== undefined) updates.name = String(payload.name ?? '').trim() || 'New stage';
    if (payload.plannedStartDate !== undefined) updates.planned_start_date = payload.plannedStartDate ?? null;
    if (payload.plannedEndDate !== undefined) updates.planned_end_date = payload.plannedEndDate ?? null;
    if (payload.actualStartDate !== undefined) updates.actual_start_date = payload.actualStartDate ?? null;
    if (payload.actualEndDate !== undefined) updates.actual_end_date = payload.actualEndDate ?? null;
    if (payload.completionPercentage !== undefined) updates.completion_percentage = Number(payload.completionPercentage ?? 0);
    if (payload.status !== undefined) updates.status = normalizeProjectStageStatus(payload.status);

    const { data, error } = await supabaseAdmin
        .from('project_stages')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

    if (error) throw error;
    const suggestion = await synchronizeProjectStatusAfterStageChange(existing.project_id, companyId);
    return { ...data, projectStatusSuggestion: suggestion };
}
export async function deleteProjectStageRow(id: string, companyId: string) {
    const existing = await getProjectStageRowById(id);
    if (!existing) {
        const error: any = new Error('Stage not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This stage belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const hasProgressHistory = Number(existing.completion_percentage ?? 0) > 0
        || existing.actual_start_date !== null
        || existing.actual_end_date !== null
        || existing.status === 'in_progress'
        || existing.status === 'completed';

    if (hasProgressHistory) {
        const error: any = new Error('This stage has progress history or active/completed work and cannot be deleted. Mark it as skipped instead.');
        error.statusCode = 409;
        throw error;
    }

    const { data: stageUpdate, error: stageUpdateError } = await supabaseAdmin
        .from('project_progress_updates')
        .select('id')
        .eq('project_id', existing.project_id)
        .eq('stage_id', id)
        .limit(1)
        .maybeSingle();

    if (stageUpdateError) throw stageUpdateError;
    if (stageUpdate) {
        const error: any = new Error('This stage has linked site updates and cannot be deleted. Mark it as skipped instead.');
        error.statusCode = 409;
        throw error;
    }

    const { error } = await supabaseAdmin.from('project_stages').delete().eq('id', id);
    if (error) throw error;
    await synchronizeProjectStatusAfterStageChange(existing.project_id, companyId);
}

export async function synchronizeProjectStatusAfterStageChange(projectId: string, companyId: string): Promise<'completed' | null> {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id, status')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();
    if (projectError) throw projectError;
    if (!project) return null;

    const { data: stages, error: stagesError } = await supabaseAdmin
        .from('project_stages')
        .select('status, actual_start_date, completion_percentage')
        .eq('project_id', projectId);
    if (stagesError) throw stagesError;

    const stageRows = stages ?? [];
    const workStarted = stageRows.some((stage) => stage.status === 'in_progress'
        || stage.status === 'completed'
        || stage.actual_start_date
        || Number(stage.completion_percentage ?? 0) > 0);
    if (project.status === 'planned' && workStarted) {
        const { error } = await supabaseAdmin.from('projects').update({ status: 'in_progress' }).eq('id', projectId).eq('company_id', companyId);
        if (error) throw error;
    }

    const allStagesFinished = stageRows.length > 0
        && stageRows.every((stage) => stage.status === 'completed' || stage.status === 'skipped')
        && stageRows.some((stage) => stage.status === 'completed');
    return allStagesFinished ? 'completed' : null;
}
