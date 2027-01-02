import { supabaseAdmin } from '../auth.js';
import { normalizeProjectProgressVisibility } from './normalizers.js';

export async function listProjectProgressUpdatesForProject(projectId: string, companyId: string, externalOnly = false) {
    // Both reads start together to save a trip to the database. Rows are only given when the project is this company's.
    const owned = supabaseAdmin
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();
    let query = supabaseAdmin
        .from('project_progress_updates')
        .select('*, project_stages!project_progress_updates_stage_id_fkey(name)')
        .eq('project_id', projectId);

    if (externalOnly) {
        query = query.eq('visibility_status', 'published');
    }

    const [{ data: project, error: projectError }, { data, error }] = await Promise.all([owned, query.order('update_date', { ascending: false })]);

    if (projectError) throw projectError;
    if (!project) return [];
    if (error) throw error;
    return data ?? [];
}
export async function getProjectProgressUpdateRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('project_progress_updates')
        .select('*, project_stages!project_progress_updates_stage_id_fkey(name), projects!project_id(id, company_id)')
        .eq('id', id)
        .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    return {
        ...data,
        stage: Array.isArray(data.project_stages) ? data.project_stages[0] ?? null : data.project_stages ?? null,
        project: Array.isArray(data.projects) ? data.projects[0] ?? null : data.projects ?? null,
    };
}
export async function createProjectProgressUpdateForProject(projectId: string, companyId: string, payload: any, userId: string) {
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

    if (payload?.stageId) {
        const { data: stage, error: stageError } = await supabaseAdmin
            .from('project_stages')
            .select('id, project_id')
            .eq('id', payload.stageId)
            .eq('project_id', projectId)
            .maybeSingle();

        if (stageError) throw stageError;
        if (!stage) {
            const error: any = new Error('Selected stage is not valid for this project.');
            error.statusCode = 400;
            throw error;
        }
    }

    const updatePayload = {
        project_id: projectId,
        stage_id: payload?.stageId ?? null,
        title: String(payload?.title ?? '').trim() || 'Site update',
        description: payload?.description ?? null,
        progress_percentage: payload?.progressPercentage !== undefined ? Number(payload.progressPercentage ?? 0) : null,
        update_date: payload?.updateDate ?? new Date().toISOString().slice(0, 10),
        visibility_status: normalizeProjectProgressVisibility(payload?.visibilityStatus ?? 'draft'),
        created_by: userId,
    };

    const { data, error } = await supabaseAdmin
        .from('project_progress_updates')
        .insert(updatePayload)
        .select('*, project_stages!project_progress_updates_stage_id_fkey(name)')
        .single();

    if (error) throw error;
    return data;
}
export async function updateProjectProgressUpdateRow(id: string, companyId: string, payload: any) {
    const existing = await getProjectProgressUpdateRowById(id);
    if (!existing) {
        const error: any = new Error('Progress update not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This update belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const updates: Record<string, unknown> = {};
    if (payload.title !== undefined) updates.title = String(payload.title ?? '').trim() || 'Site update';
    if (payload.description !== undefined) updates.description = payload.description ?? null;
    if (payload.progressPercentage !== undefined) updates.progress_percentage = payload.progressPercentage !== null ? Number(payload.progressPercentage ?? 0) : null;
    if (payload.updateDate !== undefined) updates.update_date = payload.updateDate ?? new Date().toISOString().slice(0, 10);
    if (payload.visibilityStatus !== undefined) updates.visibility_status = normalizeProjectProgressVisibility(payload.visibilityStatus);
    if (payload.stageId !== undefined) {
        const stageId = payload.stageId ?? null;
        if (stageId) {
            const { data: stage, error: stageError } = await supabaseAdmin
                .from('project_stages')
                .select('id, project_id')
                .eq('id', stageId)
                .eq('project_id', existing.project_id)
                .maybeSingle();
            if (stageError) throw stageError;
            if (!stage) {
                const error: any = new Error('Selected stage is not valid for this project.');
                error.statusCode = 400;
                throw error;
            }
        }
        updates.stage_id = stageId;
    }

    const { data, error } = await supabaseAdmin
        .from('project_progress_updates')
        .update(updates)
        .eq('id', id)
        .select('*, project_stages!project_progress_updates_stage_id_fkey(name)')
        .single();

    if (error) throw error;
    return data;
}
export async function deleteProjectProgressUpdateRow(id: string, companyId: string) {
    const existing = await getProjectProgressUpdateRowById(id);
    if (!existing) {
        const error: any = new Error('Progress update not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This update belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const { error } = await supabaseAdmin.from('project_progress_updates').delete().eq('id', id);
    if (error) throw error;
}
