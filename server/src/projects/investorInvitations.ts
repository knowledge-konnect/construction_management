import crypto from 'node:crypto';
import { supabaseAdmin } from '../auth.js';
import { normalizeEmailValue } from '../contactRules.js';
import { isValidEmail } from '../validation.js';

// Investor portal invitations (migration 0056). The raw token is returned to the admin once and only its
// SHA-256 hash is stored, the same way password-reset tokens are (see tokens.ts).

export const INVESTOR_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INVALID_INVITATION = 'This invitation is invalid or has expired.';

export function generateInvitationToken(): string {
    return crypto.randomBytes(48).toString('hex');
}

export function hashInvitationToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
}

function fail(message: string, statusCode: number) {
    return Object.assign(new Error(message), { statusCode });
}

/**
 * Whether a project_investors row may give its holder portal access.
 *  - A revoked row never does (user_id is kept for the audit trail, so this check is what blocks it).
 *  - A row that is linked to a user but waiting on a re-invitation does not either, until it is accepted.
 *  - A row not yet linked (user_id null) keeps today's email-matched access while the fallback is enabled.
 */
export function investorRowGrantsAccess(row: { invitation_status?: string | null; user_id?: string | null }): boolean {
    const status = row.invitation_status ?? 'none';
    if (status === 'revoked') return false;
    if (status === 'pending' && row.user_id) return false;
    return true;
}

/** "ravi@example.com" -> "r***@example.com" */
export function maskEmail(email: string): string {
    const [local = '', domain = ''] = email.split('@');
    return `${local.slice(0, 1)}***@${domain}`;
}

async function getInvestorRow(id: string, companyId: string) {
    const { data, error } = await supabaseAdmin
        .from('project_investors')
        .select('*')
        .eq('id', id)
        .eq('company_id', companyId)
        .maybeSingle();
    if (error) throw error;
    if (!data) throw fail('Investor not found.', 404);
    return data;
}

/** An investor row without its invitation token hash, for any API response. */
export function publicInvitationRow(row: any) {
    const { invitation_token_hash: _hash, ...rest } = row;
    return rest;
}

/** Creates (or re-issues) the invitation. Returns the raw token once; any earlier token stops working. */
export async function inviteProjectInvestor(id: string, companyId: string, invitedBy: string) {
    const row = await getInvestorRow(id, companyId);
    if (row.is_active === false) throw fail('This investor has been removed from the project.', 400);

    const email = normalizeEmailValue(row.email);
    if (!email || !isValidEmail(email)) throw fail('Add a valid email address for this investor before inviting.', 400);

    const status = row.invitation_status ?? 'none';
    if (row.user_id && status !== 'revoked' && status !== 'pending') {
        throw fail('This investor already has portal access.', 409);
    }

    const token = generateInvitationToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVESTOR_INVITATION_TTL_MS).toISOString();
    // user_id is deliberately kept on a revoked row (audit); access stays blocked until the invitation is accepted.
    const { data, error } = await supabaseAdmin
        .from('project_investors')
        .update({
            invitation_status: 'pending',
            invitation_token_hash: hashInvitationToken(token),
            invitation_expires_at: expiresAt,
            invited_by: invitedBy,
            invited_at: now.toISOString(),
            accepted_at: null,
            revoked_at: null,
            updated_at: now.toISOString(),
        })
        .eq('id', id)
        .eq('company_id', companyId)
        .select('*')
        .single();
    if (error) throw error;
    return { token, expiresAt, investor: publicInvitationRow(data) };
}

/** Ends portal access. user_id is kept for the audit trail; the status blocks access. */
export async function revokeProjectInvestorAccess(id: string, companyId: string) {
    const row = await getInvestorRow(id, companyId);
    if ((row.invitation_status ?? 'none') === 'revoked') return publicInvitationRow(row);

    const now = new Date().toISOString();
    const { data, error } = await supabaseAdmin
        .from('project_investors')
        .update({
            invitation_status: 'revoked',
            invitation_token_hash: null,
            invitation_expires_at: null,
            revoked_at: now,
            updated_at: now,
        })
        .eq('id', id)
        .eq('company_id', companyId)
        .select('*')
        .single();
    if (error) throw error;
    return publicInvitationRow(data);
}

async function findPendingInvitation(token: string) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 256) return null;
    const { data, error } = await supabaseAdmin
        .from('project_investors')
        .select('*')
        .eq('invitation_token_hash', hashInvitationToken(token))
        .eq('invitation_status', 'pending')
        .maybeSingle();
    if (error) throw error;
    if (!data || data.is_active === false) return null;
    if (!data.invitation_expires_at || new Date(data.invitation_expires_at).getTime() <= Date.now()) return null;
    return data;
}

/** What the invitation page may show before sign-in. Nothing else about the investor or company. */
export async function getInvestorInvitationPreview(token: string) {
    const row = await findPendingInvitation(token);
    if (!row) throw fail(INVALID_INVITATION, 400);
    const { data: project, error } = await supabaseAdmin.from('projects').select('name').eq('id', row.project_id).maybeSingle();
    if (error) throw error;
    return { projectName: project?.name ?? 'Project', maskedEmail: maskEmail(String(row.email ?? '')), expiresAt: row.invitation_expires_at };
}

/**
 * Links the signed-in account to the invited investor row. The account email must equal the invited email
 * exactly; email_verified is not touched. A plain account without a company membership becomes an investor.
 * A bad, expired, used or revoked token gets one generic message, so tokens cannot be probed. Once the token is valid
 * and the caller is signed in, a refusal names the reason, which only concerns the caller's own account.
 */
export async function acceptInvestorInvitation(token: string, userId: string) {
    const row = await findPendingInvitation(token);
    if (!row) throw fail(INVALID_INVITATION, 400);

    const { data: user, error: userError } = await supabaseAdmin
        .from('users')
        .select('id, email, role, is_active')
        .eq('id', userId)
        .maybeSingle();
    if (userError) throw userError;
    if (!user || user.is_active === false) throw fail(INVALID_INVITATION, 400);
    // From here the caller is signed in and only learns about their own account, so the reason can be specific.
    if (normalizeEmailValue(user.email) !== normalizeEmailValue(row.email)) {
        throw fail('This invitation was sent to a different email address. Sign in with the email it was sent to.', 400);
    }
    if (user.role !== 'user' && user.role !== 'investor') {
        throw fail('This type of account cannot accept an investor invitation. Use a separate account with the invited email.', 400);
    }

    const { data: memberships, error: membershipError } = await supabaseAdmin
        .from('company_users')
        .select('id')
        .eq('user_id', userId)
        .limit(1);
    if (membershipError) throw membershipError;
    if ((memberships ?? []).length > 0) {
        throw fail('Company accounts cannot accept an investor invitation. Use a separate account with the invited email.', 400);
    }

    const now = new Date().toISOString();
    // Promote first: if the claim below then fails, the account is only an investor without access, and the token is not spent.
    if (user.role === 'user') {
        const { error: roleError } = await supabaseAdmin
            .from('users')
            .update({ role: 'investor', updated_at: now })
            .eq('id', userId)
            .eq('role', 'user');
        if (roleError) throw roleError;
    }

    // Claim the invitation, conditional on it still being pending, so one token links exactly once.
    const { data: claimed, error: claimError } = await supabaseAdmin
        .from('project_investors')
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
    if (claimError) {
        if ((claimError as any).code === '23505') throw fail('This account already has access to this project.', 409);
        throw claimError;
    }
    if (!claimed) throw fail(INVALID_INVITATION, 400);

    return { projectId: String(claimed.project_id) };
}
