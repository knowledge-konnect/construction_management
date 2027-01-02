import { supabaseAdmin } from '../auth.js';
import { todayInIndia } from '../quotationRules.js';
import { moveInOrder, resolveStageUpdate, sequenceChanges } from './projectRules.js';

export async function listProjectStagesForProject(projectId: string, companyId: string) {
    // Both reads start together to save a trip to the database. Rows are only given when the project is this company's.
    const owned = supabaseAdmin
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();
    const rows = supabaseAdmin
        .from('project_stages')
        .select('*')
        .eq('project_id', projectId)
        .order('sequence_number', { ascending: true });

    const [{ data: project, error: projectError }, { data, error }] = await Promise.all([owned, rows]);
    if (projectError) throw projectError;
    if (!project) return [];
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
function stageError(message: string, statusCode: number) {
    const error: any = new Error(message);
    error.statusCode = statusCode;
    return error;
}

/**
 * Renumbers a project's stages to 1..n in the given order (default: the current order), closing any gap left by a
 * delete. Rows are first moved out of the way and then numbered, so the unique (project_id, sequence_number) key is
 * never hit. This is several single-row updates, not one transaction: if one fails the order can be left partly
 * changed, and the next create, move or delete renumbers it again.
 */
export async function resequenceProjectStages(projectId: string, wantedOrder?: (current: string[]) => string[]) {
    const { data, error } = await supabaseAdmin
        .from('project_stages')
        .select('id, sequence_number, created_at')
        .eq('project_id', projectId)
        .order('sequence_number', { ascending: true })
        .order('created_at', { ascending: true });
    if (error) throw error;

    const rows = data ?? [];
    const currentIds = rows.map((row) => String(row.id));
    const order = wantedOrder ? wantedOrder(currentIds) : currentIds;
    const currentSequence = new Map(rows.map((row) => [String(row.id), Number(row.sequence_number)] as const));
    const changes = sequenceChanges(order, currentSequence);
    if (changes.length === 0) return order;

    const highest = rows.reduce((max, row) => Math.max(max, Number(row.sequence_number ?? 0)), 0);
    const parking = highest + order.length + 1;
    for (const [index, change] of changes.entries()) {
        const { error: parkError } = await supabaseAdmin.from('project_stages').update({ sequence_number: parking + index }).eq('id', change.id);
        if (parkError) throw parkError;
    }
    for (const change of changes) {
        const { error: numberError } = await supabaseAdmin.from('project_stages').update({ sequence_number: change.sequence }).eq('id', change.id);
        if (numberError) throw numberError;
    }
    return order;
}

function parseRequestedSequence(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) throw stageError('Order number must be a whole number greater than 0.', 400);
    return parsed;
}

export async function createProjectStageForProject(projectId: string, companyId: string, payload: any, userId: string) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id, company_id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) throw stageError('Project not found for this company.', 404);

    const resolved = resolveStageUpdate(null, payload ?? {}, todayInIndia());
    if (!resolved.ok) throw stageError(resolved.error, 400);
    const requestedSequence = parseRequestedSequence(payload?.sequenceNumber);

    // Close any gap first, then add the stage at the end and move it to the requested place.
    const orderedIds = await resequenceProjectStages(projectId);
    const stagePayload = {
        status: 'pending',
        completion_percentage: 0,
        ...resolved.updates,
        project_id: projectId,
        sequence_number: orderedIds.length + 1,
        created_by: userId,
    };

    const { data, error } = await supabaseAdmin
        .from('project_stages')
        .insert(stagePayload)
        .select('*')
        .single();

    if (error) throw error;
    if (requestedSequence !== null && requestedSequence <= orderedIds.length) {
        await resequenceProjectStages(projectId, (ids) => moveInOrder(ids, String(data.id), requestedSequence));
    }
    await synchronizeProjectStatusAfterStageChange(projectId, companyId);
    const { data: saved, error: savedError } = await supabaseAdmin.from('project_stages').select('*').eq('id', data.id).single();
    if (savedError) throw savedError;
    return saved;
}
export async function updateProjectStageRow(id: string, companyId: string, payload: any) {
    const existing = await getProjectStageRowById(id);
    if (!existing) throw stageError('Stage not found.', 404);
    if (existing.project?.company_id !== companyId) throw stageError('This stage belongs to a different company.', 403);

    const resolved = resolveStageUpdate(existing, payload ?? {}, todayInIndia());
    if (!resolved.ok) throw stageError(resolved.error, 400);
    const requestedSequence = parseRequestedSequence(payload?.sequenceNumber);

    // The work on site is already at this stage, so the waiting stages before it are done. Their real dates are not known.
    if (payload?.finishEarlier === true && (resolved.updates.status === 'in_progress' || resolved.updates.status === 'completed')) {
        const earlier = (await listProjectStagesForProject(existing.project_id, companyId))
            .filter((stage) => stage.status === 'pending' && Number(stage.sequence_number) < Number(existing.sequence_number))
            .map((stage) => stage.id);
        if (earlier.length > 0) {
            const { error } = await supabaseAdmin.from('project_stages').update({ status: 'completed', completion_percentage: 100 }).in('id', earlier).eq('project_id', existing.project_id).eq('status', 'pending');
            if (error) throw error;
        }
    }

    if (requestedSequence !== null && requestedSequence !== Number(existing.sequence_number)) {
        await resequenceProjectStages(existing.project_id, (ids) => moveInOrder(ids, id, requestedSequence));
    }

    if (Object.keys(resolved.updates).length > 0) {
        const { error } = await supabaseAdmin.from('project_stages').update(resolved.updates).eq('id', id);
        if (error) throw error;
    }
    const suggestion = await synchronizeProjectStatusAfterStageChange(existing.project_id, companyId);
    const { data, error } = await supabaseAdmin.from('project_stages').select('*').eq('id', id).single();
    if (error) throw error;
    return { ...data, projectStatusSuggestion: suggestion };
}
export async function deleteProjectStageRow(id: string, companyId: string) {
    const existing = await getProjectStageRowById(id);
    if (!existing) throw stageError('Stage not found.', 404);
    if (existing.project?.company_id !== companyId) throw stageError('This stage belongs to a different company.', 403);

    const hasProgressHistory = Number(existing.completion_percentage ?? 0) > 0
        || existing.actual_start_date !== null
        || existing.actual_end_date !== null
        || existing.status === 'in_progress'
        || existing.status === 'completed';

    if (hasProgressHistory) {
        throw stageError('This stage has progress history or active/completed work and cannot be deleted. Mark it as skipped instead.', 409);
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
        throw stageError('This stage has linked site updates and cannot be deleted. Mark it as skipped instead.', 409);
    }

    const { error } = await supabaseAdmin.from('project_stages').delete().eq('id', id);
    if (error) throw error;
    // Close the gap so the remaining stages stay numbered 1..n and can be reordered.
    await resequenceProjectStages(existing.project_id);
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
