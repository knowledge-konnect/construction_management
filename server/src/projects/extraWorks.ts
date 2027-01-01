import { supabaseAdmin } from '../auth.js';
import { projectError } from './projectError.js';

// Extra work: the builder sends the work and its price, the customer approves or rejects it, and the answer is kept as
// proof. The database adds approved work to the project value (answer_extra_work in migration 0060).

const MAX_AMOUNT = 999_999_999_999;
type Row = Record<string, any>;
type Answer = 'approved' | 'rejected' | 'withdrawn';

export const toExtraWork = (row: Row) => ({
    id: row.id as string,
    title: row.title as string,
    description: (row.description ?? null) as string | null,
    amount: Number(row.amount),
    status: row.status as 'sent' | Answer,
    createdAt: row.created_at as string,
    decidedAt: (row.decided_at ?? null) as string | null,
    decidedBy: (row.decided_by_name ?? null) as string | null,
    decidedByCustomer: (row.decided_by_customer ?? null) as boolean | null,
    note: (row.decision_note ?? null) as string | null,
});

export async function listExtraWorksOfProjects(projectIds: string[], companyId?: string): Promise<Row[]> {
    if (projectIds.length === 0) return [];
    let query = supabaseAdmin.from('project_extra_works').select('*').in('project_id', projectIds);
    if (companyId) query = query.eq('company_id', companyId);
    const { data, error } = await query.order('created_at', { ascending: true });
    // Before migration 0060 there is no extra work, and the payment plan must still open
    if (error?.code === 'PGRST205' || error?.code === '42P01') return [];
    if (error) throw error;
    return data ?? [];
}
export const listExtraWorks = (projectId: string, companyId: string) => listExtraWorksOfProjects([projectId], companyId);

export async function createExtraWork(projectId: string, companyId: string, userId: string, payload: any) {
    const title = String(payload?.title ?? '').trim();
    const description = String(payload?.description ?? '').trim();
    const amount = Math.round(Number(payload?.amount) * 100) / 100;
    if (!title) throw projectError('Write the extra work.', 400);
    if (title.length > 150) throw projectError('Make the name shorter, and put the details in the notes.', 400);
    if (description.length > 1000) throw projectError('Make the notes shorter.', 400);
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) throw projectError('Enter the price.', 400);

    const { data: project, error: projectFailure } = await supabaseAdmin.from('projects').select('id, status, business_model, customer_id').eq('id', projectId).eq('company_id', companyId).is('deleted_at', null).maybeSingle();
    if (projectFailure) throw projectFailure;
    if (!project) throw projectError('Project not found.', 404);
    if (project.business_model === 'property_development') throw projectError('Extra work is for projects with one customer.', 400);
    if (!project.customer_id) throw projectError('Add a customer to this project first.', 400);
    if (project.status === 'completed' || project.status === 'cancelled') throw projectError('This project is closed.', 409);

    const { data, error } = await supabaseAdmin
        .from('project_extra_works')
        .insert({ project_id: projectId, company_id: companyId, title, description: description || null, amount, created_by: userId })
        .select('*')
        .single();
    if (error) throw error;
    return toExtraWork(data);
}

export async function answerExtraWork(id: string, companyId: string, answer: { status: Answer; userId: string; byCustomer: boolean; note?: unknown }) {
    const { data: person, error: personFailure } = await supabaseAdmin.from('users').select('email, user_profiles(full_name)').eq('id', answer.userId).maybeSingle();
    if (personFailure) throw personFailure;
    const name = [(person as any)?.user_profiles].flat()[0]?.full_name || person?.email;
    if (!name) throw projectError('Sign in again.', 401);

    const { data, error } = await supabaseAdmin.rpc('answer_extra_work', {
        p_company_id: companyId,
        p_id: id,
        p_status: answer.status,
        p_user_id: answer.userId,
        p_name: name,
        p_by_customer: answer.byCustomer,
        p_note: String(answer.note ?? '').trim().slice(0, 500) || null,
    });
    if (error?.code === 'P0002') throw projectError('This extra work was not found.', 404);
    if (error?.code === '55000') throw projectError(error.message, 409);
    if (error) throw error;
    return toExtraWork([data].flat()[0]);
}

/** The extra work, if it is on one of these projects. */
export async function findExtraWork(id: string, projectIds: string[]): Promise<Row | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id) || projectIds.length === 0) return null;
    const { data, error } = await supabaseAdmin.from('project_extra_works').select('*').eq('id', id).in('project_id', projectIds).maybeSingle();
    if (error) throw error;
    return data;
}
