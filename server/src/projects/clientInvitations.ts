import { supabaseAdmin } from '../auth.js';
import { normalizeEmailValue } from '../contactRules.js';
import { generateInvitationToken, hashInvitationToken, INVESTOR_INVITATION_TTL_MS, maskEmail } from './investorInvitations.js';

// Customer portal invitations. They follow the investor rules (see investorInvitations.ts): the raw token is returned
// once, only its hash is stored, and only the invited email can use it. The columns exist since migration 0001.

const INVALID_INVITATION = 'This invitation is invalid or has expired.';

function fail(message: string, statusCode: number) {
    return Object.assign(new Error(message), { statusCode });
}

/** The columns of a fresh invitation, and the raw token to show once. */
export function newClientInvitation(invitedBy: string) {
    const token = generateInvitationToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVESTOR_INVITATION_TTL_MS).toISOString();
    return {
        invitation: { token, expiresAt },
        columns: {
            invitation_status: 'pending',
            invitation_token_hash: hashInvitationToken(token),
            invitation_expires_at: expiresAt,
            invited_by: invitedBy,
            invited_at: now.toISOString(),
            accepted_at: null,
            revoked_at: null,
            updated_at: now.toISOString(),
        },
    };
}

async function findPendingClientInvitation(token: string) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 256) return null;
    const { data, error } = await supabaseAdmin
        .from('project_client_access')
        .select('*')
        .eq('invitation_token_hash', hashInvitationToken(token))
        .eq('invitation_status', 'pending')
        .maybeSingle();
    if (error) throw error;
    if (!data?.invitation_expires_at || new Date(data.invitation_expires_at).getTime() <= Date.now()) return null;
    return data;
}

/** What the invitation page may show before sign-in, or null when the token is not a customer invitation. */
export async function getClientInvitationPreview(token: string) {
    const row = await findPendingClientInvitation(token);
    if (!row) return null;
    const { data: project, error } = await supabaseAdmin.from('projects').select('name').eq('id', row.project_id).maybeSingle();
    if (error) throw error;
    return { kind: 'client' as const, projectName: project?.name ?? 'Project', maskedEmail: maskEmail(String(row.email ?? '')), expiresAt: row.invitation_expires_at };
}

/** Links the signed-in account to the invited customer row, or returns null when the token is not a customer invitation. */
export async function acceptClientInvitation(token: string, userId: string) {
    const row = await findPendingClientInvitation(token);
    if (!row) return null;

    const { data: user, error: userError } = await supabaseAdmin
        .from('users')
        .select('id, email, role, is_active')
        .eq('id', userId)
        .maybeSingle();
    if (userError) throw userError;
    if (!user || user.is_active === false) throw fail(INVALID_INVITATION, 400);
    if (normalizeEmailValue(user.email) !== normalizeEmailValue(row.email)) {
        throw fail('This invitation was sent to a different email address. Sign in with the email it was sent to.', 400);
    }
    if (user.role !== 'user' && user.role !== 'client') {
        throw fail('This type of account cannot accept a customer invitation. Use a separate account with the invited email.', 400);
    }

    const { data: memberships, error: membershipError } = await supabaseAdmin
        .from('company_users')
        .select('id')
        .eq('user_id', userId)
        .limit(1);
    if (membershipError) throw membershipError;
    if ((memberships ?? []).length > 0) {
        throw fail('Company accounts cannot accept a customer invitation. Use a separate account with the invited email.', 400);
    }

    const now = new Date().toISOString();
    // Promote first: if the claim below then fails, the account is only a client without access, and the token is not spent.
    if (user.role === 'user') {
        const { error: roleError } = await supabaseAdmin
            .from('users')
            .update({ role: 'client', updated_at: now })
            .eq('id', userId)
            .eq('role', 'user');
        if (roleError) throw roleError;
    }

    // Conditional on still being pending, so one token links exactly once.
    const { data: claimed, error: claimError } = await supabaseAdmin
        .from('project_client_access')
        .update({
            user_id: userId,
            invitation_status: 'accepted',
            invitation_token_hash: null,
            invitation_expires_at: null,
            accepted_at: now,
            revoked_at: null,
            updated_at: now,
        })
        .eq('id', row.id)
        .eq('invitation_status', 'pending')
        .eq('invitation_token_hash', hashInvitationToken(token))
        .select('id, project_id')
        .maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) throw fail(INVALID_INVITATION, 400);
    return { kind: 'client' as const, projectId: String(claimed.project_id) };
}
