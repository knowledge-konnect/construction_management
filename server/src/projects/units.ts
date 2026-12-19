import { supabaseAdmin } from '../auth.js';
import { ProjectUnitShareType, ProjectUnitStatus } from './types.js';

export function normalizeProjectUnitShareType(value: unknown): ProjectUnitShareType | null {
    const normalized = String(value ?? '').trim().toLowerCase();
    if (normalized === 'builder') return 'builder';
    if (normalized === 'landowner') return 'landowner';
    return null;
}
export function normalizeProjectUnitStatus(value: unknown): ProjectUnitStatus {
    const normalized = String(value ?? '').trim().toLowerCase();
    if (normalized === 'allocated') return 'allocated';
    if (normalized === 'booked') return 'booked';
    return 'available';
}
export function validateProjectUnitStatusForShareType(shareType: ProjectUnitShareType | null, status: ProjectUnitStatus) {
    if (shareType === 'landowner' && status === 'available') {
        const error: any = new Error('Landowner units must be allocated or booked; available is not allowed.');
        error.statusCode = 400;
        throw error;
    }

    if (status === 'booked') {
        const error: any = new Error('Manual booking is not allowed here. Booking status is reserved for the booking workflow.');
        error.statusCode = 400;
        throw error;
    }
}
export function buildProjectUnitSummary(units: Array<{ share_type?: string | null; status?: string | null }>, project?: any) {
    const total = units.length;
    const builder = units.filter((row) => row.share_type === 'builder').length;
    const landowner = units.filter((row) => row.share_type === 'landowner').length;
    const available = units.filter((row) => row.status === 'available').length;
    const allocated = units.filter((row) => row.status === 'allocated').length;
    const booked = units.filter((row) => row.status === 'booked').length;
    const registered = total;

    const totalProjectFlats = Number(project?.total_project_flats ?? 0);
    const builderTarget = Number(project?.builder_share_units ?? 0);
    const landownerTarget = Number(project?.landowner_share_units ?? 0);
    const completionBase = totalProjectFlats > 0 ? totalProjectFlats : Math.max(builderTarget + landownerTarget, total);
    const completionPercent = completionBase > 0 ? Math.min(100, Math.round((total / completionBase) * 100)) : 0;

    return {
        total,
        builder,
        landowner,
        registered,
        available,
        allocated,
        booked,
        completionPercent,
        isComplete: totalProjectFlats > 0
            ? total === totalProjectFlats && builder === builderTarget && landowner === landownerTarget
            : total > 0,
    };
}
export function assertProjectUnitCountsWithinProject(project: any, rows: Array<{ share_type?: string | null; status?: string | null; id?: string; flat_no?: string | null }>) {
    if (!project || project.business_model !== 'property_development') {
        const error: any = new Error('Flats and units are only supported for property development projects.');
        error.statusCode = 400;
        throw error;
    }

    if (rows.some((row) => row.share_type === 'landowner' && row.status === 'available')) {
        const error: any = new Error('Landowner units must be allocated or booked; available is not allowed.');
        error.statusCode = 400;
        throw error;
    }

    if (project.development_arrangement === 'self') {
        if (rows.some((row) => row.share_type === 'landowner')) {
            const error: any = new Error('Self development flats and units must use builder share type only.');
            error.statusCode = 400;
            throw error;
        }
        return;
    }

    const totalProjectFlats = Number(project.total_project_flats ?? 0);
    const builderShareUnits = Number(project.builder_share_units ?? 0);
    const landownerShareUnits = Number(project.landowner_share_units ?? 0);

    if (!project.development_arrangement || project.development_arrangement !== 'joint_development') {
        return;
    }

    if (!Number.isFinite(totalProjectFlats) || totalProjectFlats <= 0) {
        const error: any = new Error('Joint development projects require total_project_flats before flats and units can be created.');
        error.statusCode = 400;
        throw error;
    }

    const builderCount = rows.filter((row) => row.share_type === 'builder').length;
    const landownerCount = rows.filter((row) => row.share_type === 'landowner').length;
    const totalCount = rows.length;

    if (totalCount > totalProjectFlats) {
        const error: any = new Error('Flats and units cannot exceed the agreed total project flats.');
        error.statusCode = 400;
        throw error;
    }
    if (builderCount > builderShareUnits || landownerCount > landownerShareUnits) {
        const error: any = new Error('Flats and units exceed the agreed builder or landowner flat distribution counts.');
        error.statusCode = 400;
        throw error;
    }
    if (builderCount + landownerCount !== totalCount) {
        const error: any = new Error('Flats and units count does not match the registered builder and landowner flat distribution.');
        error.statusCode = 400;
        throw error;
    }
    if (builderCount === builderShareUnits && landownerCount === landownerShareUnits && totalCount !== totalProjectFlats) {
        const error: any = new Error('Flats and units are complete only when both share counts exactly match the project flat distribution totals.');
        error.statusCode = 400;
        throw error;
    }
    if (totalCount === totalProjectFlats && (builderCount !== builderShareUnits || landownerCount !== landownerShareUnits)) {
        const error: any = new Error('Flats and units are incomplete or inconsistent with the project flat distribution counts.');
        error.statusCode = 400;
        throw error;
    }
}
export async function listProjectUnitsForProject(projectId: string, companyId: string) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id, company_id, business_model, development_arrangement, total_project_flats, builder_share_units, landowner_share_units')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) {
        return { units: [], summary: buildProjectUnitSummary([]) };
    }

    if (project.business_model !== 'property_development') {
        const error: any = new Error('Flats and units are only supported for property development projects.');
        error.statusCode = 400;
        throw error;
    }

    const { data, error } = await supabaseAdmin
        .from('project_units')
        .select('*')
        .eq('project_id', projectId)
        .eq('company_id', companyId)
        .order('block_tower', { ascending: true })
        .order('floor', { ascending: true })
        .order('flat_no', { ascending: true });

    if (error) throw error;
    const units = data ?? [];
    assertProjectUnitCountsWithinProject(project, units);

    return {
        units,
        summary: buildProjectUnitSummary(units, project),
    };
}
export async function getProjectUnitRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('project_units')
        .select('*, projects!project_id(id, company_id, business_model, development_arrangement, total_project_flats, builder_share_units, landowner_share_units)')
        .eq('id', id)
        .maybeSingle();

    if (error) throw error;
    if (!data) return null;
    return {
        ...data,
        project: Array.isArray(data.projects) ? data.projects[0] ?? null : data.projects ?? null,
    };
}
export async function assertProjectUnitNotLinkedToActiveBooking(unitId: string) {
    const { data, error } = await supabaseAdmin
        .from('booking_receipt_details')
        .select('document_id, booking_status, documents!document_id(is_deleted)')
        .eq('project_unit_id', unitId)
        .in('booking_status', ['Confirmed', 'Completed']);

    if (error) throw error;

    const activeBooking = (data ?? []).some((row: any) => {
        const document = Array.isArray(row.documents) ? row.documents[0] : row.documents;
        return document?.is_deleted !== true;
    });

    if (activeBooking) {
        const err: any = new Error('This unit is currently linked to an active booking and cannot be modified from the flats and units screen.');
        err.statusCode = 409;
        throw err;
    }
}
export async function createProjectUnitForProject(projectId: string, companyId: string, payload: any) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id, company_id, business_model, development_arrangement, total_project_flats, builder_share_units, landowner_share_units')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) {
        const error: any = new Error('Project not found for this company.');
        error.statusCode = 404;
        throw error;
    }

    if (project.business_model !== 'property_development') {
        const error: any = new Error('Project flats and units are only supported for property development projects.');
        error.statusCode = 400;
        throw error;
    }

    const flatNo = String(payload?.flatNo ?? payload?.flat_no ?? '').trim();
    if (!flatNo) {
        const error: any = new Error('Flat number is required.');
        error.statusCode = 400;
        throw error;
    }

    const shareType = normalizeProjectUnitShareType(payload?.shareType ?? payload?.share_type);
    if (!shareType) {
        const error: any = new Error('Share type must be builder or landowner.');
        error.statusCode = 400;
        throw error;
    }

    if (project.development_arrangement === 'self' && shareType !== 'builder') {
        const error: any = new Error('Self development flats and units must be assigned to builder share type only.');
        error.statusCode = 400;
        throw error;
    }

    const requestedStatus = normalizeProjectUnitStatus(payload?.status ?? 'available');
    validateProjectUnitStatusForShareType(shareType, requestedStatus);

    const { data: existingUnits, error: existingUnitsError } = await supabaseAdmin
        .from('project_units')
        .select('id, flat_no, share_type, status')
        .eq('project_id', projectId)
        .eq('company_id', companyId)
        .order('flat_no', { ascending: true });

    if (existingUnitsError) throw existingUnitsError;

    const duplicate = (existingUnits ?? []).some((row) => String(row.flat_no ?? '').trim().toLowerCase() === flatNo.toLowerCase());
    if (duplicate) {
        const error: any = new Error('This flat number already exists for this project.');
        error.statusCode = 409;
        throw error;
    }

    const nextUnits = [
        ...(existingUnits ?? []).map((row) => ({
            id: row.id,
            share_type: row.share_type,
            status: row.status,
            flat_no: row.flat_no,
        })),
        {
            id: 'new',
            share_type: shareType,
            status: normalizeProjectUnitStatus(payload?.status ?? 'available'),
            flat_no: flatNo,
        },
    ];
    assertProjectUnitCountsWithinProject(project, nextUnits);

    const projectUnitPayload = {
        company_id: companyId,
        project_id: projectId,
        flat_no: flatNo,
        floor: payload?.floor == null || payload?.floor === '' ? null : Number(payload?.floor),
        block_tower: payload?.blockTower ?? payload?.block_tower ?? null,
        share_type: shareType,
        status: requestedStatus,
    };

    const { data, error } = await supabaseAdmin
        .from('project_units')
        .insert(projectUnitPayload)
        .select('*')
        .single();

    if (error) throw error;
    return data;
}
export async function updateProjectUnitRow(id: string, companyId: string, payload: any) {
    const existing = await getProjectUnitRowById(id);
    if (!existing) {
        const error: any = new Error('Project unit not found.');
        error.statusCode = 404;
        throw error;
    }
    await assertProjectUnitNotLinkedToActiveBooking(id);
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This project unit belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const project = existing.project;
    const { data: projectUnits, error: projectUnitsError } = await supabaseAdmin
        .from('project_units')
        .select('id, flat_no, share_type, status')
        .eq('project_id', existing.project_id)
        .eq('company_id', companyId)
        .neq('id', id)
        .order('flat_no', { ascending: true });

    if (projectUnitsError) throw projectUnitsError;

    const nextFlatNo = payload.flatNo ?? payload.flat_no ?? existing.flat_no ?? '';
    const normalizedFlatNo = String(nextFlatNo).trim();
    if (!normalizedFlatNo) {
        const error: any = new Error('Flat number is required.');
        error.statusCode = 400;
        throw error;
    }

    const duplicate = (projectUnits ?? []).some((row) => String(row.flat_no ?? '').trim().toLowerCase() === normalizedFlatNo.toLowerCase());
    if (duplicate) {
        const error: any = new Error('This flat number already exists for this project.');
        error.statusCode = 409;
        throw error;
    }

    const nextShareType = normalizeProjectUnitShareType(payload.shareType ?? payload.share_type ?? existing.share_type);
    if (!nextShareType) {
        const error: any = new Error('Share type must be builder or landowner.');
        error.statusCode = 400;
        throw error;
    }
    if (project?.business_model !== 'property_development') {
        const error: any = new Error('Project flats and units are only supported for property development projects.');
        error.statusCode = 400;
        throw error;
    }
    if (project?.development_arrangement === 'self' && nextShareType !== 'builder') {
        const error: any = new Error('Self development flats and units must be assigned to builder share type only.');
        error.statusCode = 400;
        throw error;
    }

    const nextStatus = normalizeProjectUnitStatus(payload.status ?? existing.status);
    validateProjectUnitStatusForShareType(nextShareType, nextStatus);

    const candidateUnits = [
        ...(projectUnits ?? []).map((row) => ({
            id: row.id,
            share_type: row.share_type,
            status: row.status,
            flat_no: row.flat_no,
        })),
        {
            id: 'updated',
            share_type: nextShareType,
            status: nextStatus,
            flat_no: normalizedFlatNo,
        },
    ];
    assertProjectUnitCountsWithinProject(project, candidateUnits);

    const updates: Record<string, unknown> = {};
    if (payload.flatNo !== undefined || payload.flat_no !== undefined) updates.flat_no = normalizedFlatNo;
    if (payload.floor !== undefined || payload.floor === null) updates.floor = payload.floor == null || payload.floor === '' ? null : Number(payload.floor);
    if (payload.blockTower !== undefined || payload.block_tower !== undefined) updates.block_tower = payload.blockTower ?? payload.block_tower ?? null;
    if (payload.shareType !== undefined || payload.share_type !== undefined) updates.share_type = nextShareType;
    if (payload.status !== undefined) updates.status = nextStatus;

    const { data, error } = await supabaseAdmin
        .from('project_units')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

    if (error) throw error;
    return data;
}
export async function deleteProjectUnitRow(id: string, companyId: string) {
    const existing = await getProjectUnitRowById(id);
    if (!existing) {
        const error: any = new Error('Project unit not found.');
        error.statusCode = 404;
        throw error;
    }
    await assertProjectUnitNotLinkedToActiveBooking(id);
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This project unit belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const project = existing.project;
    if (project.business_model !== 'property_development') {
        const error: any = new Error('Project flats and units are only supported for property development projects.');
        error.statusCode = 400;
        throw error;
    }

    if (existing.status !== 'available') {
        const error: any = new Error('This unit cannot be deleted because it has a historical, allocated or booked state and is protected from removal.');
        error.statusCode = 400;
        throw error;
    }

    const { error } = await supabaseAdmin.from('project_units').delete().eq('id', id);
    if (error) throw error;
}
