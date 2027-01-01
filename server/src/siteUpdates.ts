import { supabaseAdmin } from './auth.js';
import { dashboardToday } from './dashboardInsights.js';
import { fetchAllRows, fetchAllRowsForIds } from './fetchAll.js';
import { computeStageProgress } from './projects/projectRules.js';

// For the mobile app: a project list without amounts, and site photos.
//
// A site photo is a normal site update (project_progress_updates, saved as draft so customers do not see it)
// plus one file in a private bucket. The file's path comes from the update's id, so no new table or column is needed.

export const PHOTO_BUCKET = 'site-photos';
const LINK_SECONDS = 60 * 60; // a photo link works for one hour
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const NEWEST = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLOSED_PROJECTS = '(completed,cancelled)';

const refuse = (message: string, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const photoPath = (companyId: string, projectId: string, updateId: string) => `${companyId}/${projectId}/${updateId}.jpg`;

/** Running projects with their stages. Never selects an amount, because staff use this list. */
export async function listMobileProjects(companyId: string) {
    const projects = await fetchAllRows((from, to) => supabaseAdmin
        .from('projects')
        .select('id, name, site_address, status', { count: 'exact' })
        .eq('company_id', companyId)
        .is('deleted_at', null)
        .not('status', 'in', CLOSED_PROJECTS)
        .order('updated_at', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to));
    const stages = await fetchAllRowsForIds(projects.map((row) => row.id), (ids, from, to) => supabaseAdmin
        .from('project_stages')
        .select('id, project_id, name, status, completion_percentage', { count: 'exact' })
        .in('project_id', ids)
        .order('sequence_number', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to));

    return projects.map(({ id, name, site_address, status }) => {
        const own = stages.filter((stage) => stage.project_id === id);
        return {
            id,
            name,
            siteAddress: site_address ?? null,
            status,
            percent: computeStageProgress(own).percent ?? 0,
            stages: own.map((stage) => ({ id: stage.id, name: stage.name, status: stage.status })),
        };
    });
}

let bucketReady: Promise<void> | undefined;

/** Creates the private bucket the first time it is needed. */
function readyBucket() {
    bucketReady ??= (async () => {
        const { error } = await supabaseAdmin.storage.createBucket(PHOTO_BUCKET, { public: false, fileSizeLimit: MAX_PHOTO_BYTES, allowedMimeTypes: ['image/jpeg'] });
        if (error && !/already exists/i.test(error.message)) throw error;
    })().catch((error) => {
        bucketReady = undefined; // try again with the next request
        throw error;
    });
    return bucketReady;
}

function readPhoto(value: unknown) {
    const photo = typeof value === 'string' ? Buffer.from(value, 'base64') : Buffer.alloc(0);
    const isJpeg = photo[0] === 0xff && photo[1] === 0xd8 && photo[2] === 0xff;
    if (!isJpeg) throw refuse('Add a photo first.');
    if (photo.length > MAX_PHOTO_BYTES) throw refuse('This photo is too large.');
    return photo;
}

/**
 * Saves a photo with its stage and note. The app makes the id, so sending the same photo again after a
 * lost answer does not save it twice.
 */
export async function createSiteUpdate(companyId: string, userId: string, payload: any) {
    const { id, projectId, stageId } = payload ?? {};
    if (!UUID.test(id) || !UUID.test(projectId) || (stageId && !UUID.test(stageId))) throw refuse('Choose the project and the work.');
    const note = String(payload.note ?? '').trim().slice(0, 500);
    const photo = readPhoto(payload.photo);

    const { data: project, error: projectError } = await supabaseAdmin.from('projects').select('id').eq('id', projectId).eq('company_id', companyId).is('deleted_at', null).maybeSingle();
    if (projectError) throw projectError;
    if (!project) throw refuse('Project not found.', 404);

    let title = 'Site photo';
    if (stageId) {
        const { data: stage, error } = await supabaseAdmin.from('project_stages').select('name').eq('id', stageId).eq('project_id', projectId).maybeSingle();
        if (error) throw error;
        if (!stage) throw refuse('This work is not in the project any more. Choose again.');
        title = stage.name;
    }

    // Was it saved already? Then it must be this person's own.
    const { data: saved, error: savedError } = await supabaseAdmin.from('project_progress_updates').select('project_id, created_by').eq('id', id).maybeSingle();
    if (savedError) throw savedError;
    if (saved) {
        if (saved.project_id !== projectId || saved.created_by !== userId) throw refuse('Could not save this photo. Take it again.', 409);
        return { id };
    }

    await readyBucket();
    const { error: uploadError } = await supabaseAdmin.storage.from(PHOTO_BUCKET).upload(photoPath(companyId, projectId, id), photo, { contentType: 'image/jpeg', upsert: true });
    if (uploadError) throw uploadError;

    const { error } = await supabaseAdmin.from('project_progress_updates').insert({
        id,
        project_id: projectId,
        stage_id: stageId ?? null,
        title,
        description: note || null,
        update_date: dashboardToday(),
        visibility_status: 'draft',
        created_by: userId,
    });
    if (error && error.code !== '23505') throw error; // 23505: the same photo was sent twice at once
    return { id };
}

/** Links to the photos of these site updates, by update id. An update written on the website has none. */
export async function sitePhotoUrls(updates: Array<{ id: string; project_id: string; company_id: string }>): Promise<Map<string, string>> {
    if (updates.length === 0) return new Map();
    await readyBucket();
    const idOf = new Map(updates.map((row) => [photoPath(row.company_id, row.project_id, row.id), row.id]));
    const { data, error } = await supabaseAdmin.storage.from(PHOTO_BUCKET).createSignedUrls([...idOf.keys()], LINK_SECONDS);
    if (error) throw error;
    const urls = new Map<string, string>();
    for (const link of data ?? []) {
        const id = link.path ? idOf.get(link.path) : undefined;
        if (!link.error && id && link.signedUrl) urls.set(id, link.signedUrl);
    }
    return urls;
}

/** The newest site photos of the company, of one project, or of one person. */
export async function listSiteUpdates(companyId: string, { projectId, userId }: { projectId?: string; userId?: string }) {
    if (projectId && !UUID.test(projectId)) return [];
    let query = supabaseAdmin
        .from('project_progress_updates')
        .select('id, project_id, stage_id, title, description, visibility_status, created_by, created_at, projects!project_id!inner(name, company_id, deleted_at)')
        .eq('projects.company_id', companyId)
        .is('projects.deleted_at', null);
    if (projectId) query = query.eq('project_id', projectId);
    if (userId) query = query.eq('created_by', userId);
    const { data, error } = await query.order('created_at', { ascending: false }).limit(NEWEST);
    if (error) throw error;
    const rows = (data ?? []) as any[];
    if (rows.length === 0) return [];

    const people = [...new Set(rows.map((row) => row.created_by).filter(Boolean))];
    const [photos, profiles] = await Promise.all([
        sitePhotoUrls(rows.map((row) => ({ id: row.id, project_id: row.project_id, company_id: companyId }))),
        supabaseAdmin.from('user_profiles').select('user_id, full_name').in('user_id', people),
    ]);
    if (profiles.error) throw profiles.error;
    const names = new Map((profiles.data ?? []).map((row: any) => [row.user_id, row.full_name]));

    return rows
        .map((row) => ({
            id: row.id,
            projectId: row.project_id,
            projectName: [row.projects].flat()[0]?.name ?? '',
            stageId: row.stage_id ?? null,
            stage: row.stage_id ? row.title : null,
            note: row.description ?? '',
            by: names.get(row.created_by) ?? '',
            at: row.created_at,
            shared: row.visibility_status === 'published',
            photoUrl: photos.get(row.id) ?? null,
        }))
        .filter((row) => row.photoUrl); // updates written on the website have no photo
}
