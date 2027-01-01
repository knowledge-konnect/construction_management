import { supabaseAdmin } from '../auth.js';
import { assertCustomerMatchesProject } from '../customerProjectMatch.js';
import { newClientInvitation } from './clientInvitations.js';
import { ensureExternalUserAccount } from './shared.js';

// Never return invitation_token_hash to a browser.
function withoutTokenHash<T extends Record<string, any>>(row: T): Omit<T, 'invitation_token_hash'> {
    const { invitation_token_hash: _hash, ...rest } = row;
    return rest;
}

export async function listProjectClientAccessForProject(projectId: string, companyId: string) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) return [];

    const { data, error } = await supabaseAdmin
        .from('project_client_access')
        .select('*')
        .eq('project_id', projectId)
        .order('invited_at', { ascending: false });

    if (error) throw error;
    return (data ?? []).map(withoutTokenHash);
}
/**
 * Gives a customer access to a project. An email that already has a customer account gets access at once. Any other email
 * gets an invitation link, returned once as `invitation`: the customer signs up through it. A pending row is re-invited.
 */
export async function createProjectClientAccessForProject(projectId: string, companyId: string, payload: any, userId: string) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id, company_id, business_model, customer_id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) {
        const error: any = new Error('Project not found for this company.');
        error.statusCode = 404;
        throw error;
    }

    // Outside apartment projects (which verify buyers by booking), the project's customer is who may be given access.
    if (project.business_model !== 'property_development' && !project.customer_id) {
        const error: any = new Error('Assign a customer to this project before granting client access.');
        error.statusCode = 400;
        throw error;
    }

    const email = String(payload?.email ?? '').trim().toLowerCase();
    if (!email) {
        const error: any = new Error('Client email is required.');
        error.statusCode = 400;
        throw error;
    }

    // The email must belong to one of this company's active customer contacts, and that customer must be
    // the project's customer (or, on an apartment project, hold a booking on it).
    const { data: customerContacts, error: contactLookupError } = await supabaseAdmin
        .from('parties')
        .select('id')
        .eq('company_id', companyId)
        .eq('is_customer', true)
        .eq('is_active', true)
        .eq('is_deleted', false)
        .ilike('email', email.replace(/[\\%_]/g, (ch) => `\\${ch}`));
    if (contactLookupError) throw contactLookupError;
    if ((customerContacts ?? []).length === 0) {
        const error: any = new Error('Client access can only be granted to an active customer contact of this company.');
        error.statusCode = 400;
        throw error;
    }

    const { data: customerRecords, error: customerLookupError } = await supabaseAdmin
        .from('customers')
        .select('id')
        .eq('company_id', companyId)
        .eq('is_deleted', false)
        .in('party_id', (customerContacts ?? []).map((row: any) => row.id));
    if (customerLookupError) throw customerLookupError;
    if ((customerRecords ?? []).length === 0) {
        const error: any = new Error('This contact has no customer record, so its project cannot be verified.');
        error.statusCode = 400;
        throw error;
    }

    let projectMatchError: any = null;
    for (const record of customerRecords ?? []) {
        try {
            await assertCustomerMatchesProject(companyId, projectId, String(record.id));
            projectMatchError = null;
            break;
        } catch (err: any) {
            if (err?.statusCode !== 400) throw err;
            projectMatchError = err;
        }
    }
    if (projectMatchError) throw projectMatchError;

    const existingUser = await ensureExternalUserAccount(email, 'client').catch((err: any) => {
        if (err?.statusCode === 409) return null;
        throw err;
    });

    const { data: existingAccess, error: lookupError } = await supabaseAdmin
        .from('project_client_access')
        .select('*')
        .eq('project_id', projectId)
        .eq('email', email)
        .maybeSingle();

    if (lookupError) throw lookupError;
    if (!existingUser && existingAccess?.invitation_status !== 'accepted') {
        const { invitation, columns } = newClientInvitation(userId);
        // user_id is kept on a revoked row (audit); access stays blocked until the invitation is accepted.
        const query = existingAccess
            ? supabaseAdmin.from('project_client_access').update(columns).eq('id', existingAccess.id)
            : supabaseAdmin.from('project_client_access').insert({ project_id: projectId, email, ...columns });
        const { data: invited, error: inviteError } = await query.select('*').single();
        if (inviteError) throw inviteError;
        return { ...withoutTokenHash(invited), invitation };
    }
    if (existingAccess && existingUser) {
        if (existingAccess.invitation_status === 'pending' || existingAccess.invitation_status === 'revoked' || existingAccess.invitation_status === 'expired') {
            const { data: updated, error: updateError } = await supabaseAdmin
                .from('project_client_access')
                .update({
                    user_id: existingUser.id,
                    invitation_status: 'accepted',
                    accepted_at: new Date().toISOString(),
                    revoked_at: null,
                    invitation_token_hash: null,
                    invitation_expires_at: null,
                    invited_by: userId,
                    invited_at: existingAccess.invited_at ?? new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                })
                .eq('id', existingAccess.id)
                .select('*')
                .single();

            if (updateError) throw updateError;
            return withoutTokenHash(updated);
        }
    }
    if (existingAccess || !existingUser) {
        const error: any = new Error('This client already has access to this project.');
        error.statusCode = 409;
        throw error;
    }

    const accessPayload = {
        project_id: projectId,
        email,
        user_id: existingUser.id,
        invitation_status: 'accepted',
        invited_by: userId,
        accepted_at: new Date().toISOString(),
    };

    const { data, error } = await supabaseAdmin
        .from('project_client_access')
        .insert(accessPayload)
        .select('*')
        .single();

    if (error) throw error;
    return withoutTokenHash(data);
}
export async function revokeProjectClientAccessRow(id: string, companyId: string) {
    const { data, error } = await supabaseAdmin
        .from('project_client_access')
        .select('*, projects!project_id(id, company_id)')
        .eq('id', id)
        .maybeSingle();

    if (error) throw error;
    if (!data) {
        const error: any = new Error('Client access record not found.');
        error.statusCode = 404;
        throw error;
    }

    const projectCompanyId = Array.isArray(data.projects) ? data.projects[0]?.company_id ?? null : data.projects?.company_id ?? null;
    if (projectCompanyId !== companyId) {
        const error: any = new Error('This client access belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const { error: updateError } = await supabaseAdmin
        .from('project_client_access')
        .update({
            invitation_status: 'revoked',
            invitation_token_hash: null,
            invitation_expires_at: null,
            revoked_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        })
        .eq('id', id);

    if (updateError) throw updateError;
}
