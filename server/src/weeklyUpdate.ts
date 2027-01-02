import { supabaseAdmin } from './auth.js';
import { dashboardToday } from './dashboardInsights.js';
import { getPaymentPlan, type NextStep, type PlanStage } from './projects/paymentPlan.js';
import { projectError } from './projects/projectError.js';
import { computeStageProgress } from './projects/projectRules.js';
import { listProjectStagesForProject } from './projects/stages.js';
import type { ProgressForPdf } from './shared/progressPdf.js';
import { formatDate, formatINR } from './shared/utils.js';
import { listSiteUpdates } from './siteUpdates.js';

// "Send weekly update": the words for the customer and the photos of the last 7 days. Nothing is sent from here. The
// builder reads the message, chooses the photos, and sends it on WhatsApp.

const DAYS = 7;
const daysBefore = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

type Stage = { name: string; status: string; actual_end_date?: string | null; completion_percentage?: number | null };

export function weeklyMessage({ customer, project, company, stages, today, plan, nextSteps, link }: {
    customer: string | null;
    project: string;
    company: string;
    stages: Stage[];
    today: string;
    plan: PlanStage[];
    nextSteps: NextStep[];
    link: string | null;
}): string {
    const since = daysBefore(today, DAYS);
    const names = (rows: Stage[]) => rows.map((stage) => stage.name).join(', ');
    const finished = stages.filter((stage) => stage.status === 'completed' && stage.actual_end_date && stage.actual_end_date.slice(0, 10) > since);
    const running = stages.filter((stage) => stage.status === 'in_progress');
    const percent = computeStageProgress(stages as any[]).percent;

    const waiting = nextSteps.find((step) => step.kind === 'collect');
    const next = plan.find((stage) => stage.status === 'not_asked' && stage.amount > 0);
    const payment = waiting?.kind === 'collect'
        ? `Payment to make: ${formatINR(waiting.amount)}${waiting.stageName ? ` for ${waiting.stageName}` : ''}${waiting.dueDate ? `, due on ${formatDate(waiting.dueDate)}` : ''}.`
        : next ? `Next payment: ${formatINR(next.amount)} for ${next.name}.` : null;

    return [
        customer ? `Hello ${customer},` : 'Hello,',
        `This week at ${project}${percent ? ` (${percent}% done)` : ''}:`,
        ...(finished.length > 0 ? [`Finished: ${names(finished)}.`] : []),
        ...(running.length > 0 ? [`Going on: ${names(running)}.`] : []),
        ...(payment ? [payment] : []),
        ...(link ? [`Photos and papers: ${link}`] : []),
        company,
    ].join('\n');
}

/** The address of the website, for links in messages. The first one in ALLOWED_ORIGINS when APP_URL is not set. */
export function websiteUrl(): string | null {
    const origins = [process.env.APP_URL, ...(process.env.ALLOWED_ORIGINS ?? '').split(',')].map((one) => (one ?? '').trim().replace(/\/+$/, ''));
    return origins.find((one) => /^https:\/\/[^*]+$/.test(one)) ?? null;
}

export async function getWeeklyUpdate(projectId: string, companyId: string) {
    const [{ data: project, error }, plan, stages, photos, access] = await Promise.all([
        supabaseAdmin.from('projects').select('id, name, customers(name, mobile), companies(name)').eq('id', projectId).eq('company_id', companyId).is('deleted_at', null).maybeSingle(),
        getPaymentPlan(projectId, companyId),
        listProjectStagesForProject(projectId, companyId),
        listSiteUpdates(companyId, { projectId }),
        supabaseAdmin.from('project_client_access').select('id').eq('project_id', projectId).eq('invitation_status', 'accepted').limit(1),
    ]);
    if (error) throw error;
    if (!project) throw projectError('Project not found.', 404);
    if (access.error) throw access.error;
    const customer = [(project as any).customers].flat()[0] ?? null;
    const today = dashboardToday();
    const since = daysBefore(today, DAYS);
    const canOpen = (access.data ?? []).length > 0;
    const site = websiteUrl();

    return {
        customer: customer ? { name: customer.name ?? '', mobile: customer.mobile ?? '' } : null,
        /** The customer has joined, so the photos can be seen on their page. */
        canOpen,
        message: weeklyMessage({
            customer: customer?.name ?? null,
            project: (project as any).name,
            company: [(project as any).companies].flat()[0]?.name ?? '',
            stages,
            today,
            plan: plan.stages,
            nextSteps: plan.nextSteps,
            link: canOpen && site ? `${site}/login` : null,
        }),
        photos: photos.filter((photo) => String(photo.at).slice(0, 10) > since),
    };
}

/** Shows the chosen site updates to the customer. */
export async function shareSiteUpdates(projectId: string, companyId: string, ids: unknown) {
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string') || ids.length > 60) throw projectError('Choose the photos to share.', 400);
    const { data: project, error: projectFailure } = await supabaseAdmin.from('projects').select('id').eq('id', projectId).eq('company_id', companyId).is('deleted_at', null).maybeSingle();
    if (projectFailure) throw projectFailure;
    if (!project) throw projectError('Project not found.', 404);
    if (ids.length === 0) return;
    const { error } = await supabaseAdmin.from('project_progress_updates').update({ visibility_status: 'published' }).eq('project_id', projectId).in('id', ids);
    if (error) throw error;
}

const STAGE_WORDS: Record<string, string> = { pending: 'Not started', in_progress: 'Going on', completed: 'Finished', on_hold: 'Stopped for now' };
const MAX_PDF_PHOTOS = 12;

/** What the progress PDF shows, with links to the chosen photos. No amount is ever in it. */
export async function getProgress(projectId: string, companyId: string, photoIds: string[]): Promise<Omit<ProgressForPdf, 'photos'> & { photos: Array<Omit<ProgressForPdf['photos'][number], 'image'> & { url: string }> }> {
    if (photoIds.length > MAX_PDF_PHOTOS) throw projectError(`Choose up to ${MAX_PDF_PHOTOS} photos for the PDF.`, 400);
    const [{ data: project, error }, stages, updates] = await Promise.all([
        supabaseAdmin.from('projects').select('name, site_address, customers(name)').eq('id', projectId).eq('company_id', companyId).is('deleted_at', null).maybeSingle(),
        listProjectStagesForProject(projectId, companyId),
        photoIds.length ? listSiteUpdates(companyId, { projectId }) : [],
    ]);
    if (error) throw error;
    if (!project) throw projectError('Project not found.', 404);
    const chosen = updates.filter((one) => photoIds.includes(one.id));
    if (chosen.length < photoIds.length) throw projectError('A photo you chose is not there any more. Choose again.', 404);
    const work = (stages as any[]).filter((stage) => stage.status !== 'skipped');
    return {
        project: project.name ?? 'Project',
        address: project.site_address ?? null,
        customer: [(project as any).customers].flat()[0]?.name ?? null,
        percent: work.length ? computeStageProgress(work).percent ?? 0 : null,
        stages: work.map((stage) => ({
            name: stage.name,
            state: STAGE_WORDS[stage.status] ?? '',
            percent: stage.status === 'completed' ? 100 : Number(stage.completion_percentage ?? 0),
            finish: String((stage.status === 'completed' && stage.actual_end_date) || stage.planned_end_date || '').slice(0, 10) || null,
        })),
        photos: chosen.map((one) => ({ url: one.photoUrl!, title: one.stage || 'Site photo', note: one.note, day: String(one.at).slice(0, 10) })),
        madeOn: dashboardToday(),
    };
}
