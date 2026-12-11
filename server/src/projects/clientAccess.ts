import { supabaseAdmin } from '../auth.js';
import { ensureExternalUserAccount } from './shared.js';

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
    return data ?? [];
}
export async function createProjectClientAccessForProject(projectId: string, companyId: string, payload: any, userId: string) {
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

    const email = String(payload?.email ?? '').trim().toLowerCase();
    if (!email) {
        const error: any = new Error('Client email is required.');
        error.statusCode = 400;
        throw error;
    }

    const existingUser = await ensureExternalUserAccount(email, 'client');

    const { data: existingAccess, error: lookupError } = await supabaseAdmin
        .from('project_client_access')
        .select('*')
        .eq('project_id', projectId)
        .eq('email', email)
        .maybeSingle();

    if (lookupError) throw lookupError;
    if (existingAccess) {
        if (existingAccess.invitation_status === 'revoked' || existingAccess.invitation_status === 'expired') {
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
            return updated;
        }

        const error: any = new Error('This client already has access to this project.');
        error.statusCode = 409;
        throw error;
    }

    const accessPayload = {
        project_id: projectId,
        email,
        user_id: existingUser.id,
        invitation_token_hash: payload?.invitationTokenHash ?? null,
        invitation_expires_at: payload?.invitationExpiresAt ?? null,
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
    return data;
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
            revoked_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        })
        .eq('id', id);

    if (updateError) throw updateError;
}
