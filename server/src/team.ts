import { createUser, createUserProfile, findUserByEmail, hashPassword, supabaseAdmin, updateUserPassword } from './auth.js';
import { ensureCompanyMembership, type CompanyRole } from './authz.js';
import { revokeAllRefreshTokensForUser } from './tokens.js';

const ADMIN_MANAGEMENT_MESSAGE = 'Only the company owner can add, change or deactivate admins.';
function ownerOnly(): never {
    throw Object.assign(new Error(ADMIN_MANAGEMENT_MESSAGE), { statusCode: 403 });
}

export interface TeamMember {
    userId: string;
    email: string;
    fullName: string | null;
    role: CompanyRole;
    isActive: boolean;
    createdAt: string;
}

export async function listTeamMembers(companyId: string): Promise<TeamMember[]> {
    const { data: memberships, error } = await supabaseAdmin
        .from('company_users')
        .select('user_id, role, is_active, created_at')
        .eq('company_id', companyId)
        .order('created_at', { ascending: true });

    if (error) throw error;
    if (!memberships || memberships.length === 0) return [];

    const userIds = memberships.map((m) => m.user_id);

    // company_users -> user_profiles isn't a direct FK PostgREST can embed in
    // one hop (user_profiles keys off users.id, not company_users.id), so
    // these are fetched separately and merged in JS rather than guessed at
    // via an embed syntax that might not match the live schema.
    const [{ data: users, error: usersError }, { data: profiles, error: profilesError }] = await Promise.all([
        supabaseAdmin.from('users').select('id, email').in('id', userIds),
        supabaseAdmin.from('user_profiles').select('user_id, full_name').in('user_id', userIds),
    ]);
    if (usersError) throw usersError;
    if (profilesError) throw profilesError;

    const emailById = new Map((users ?? []).map((u: any) => [u.id, u.email]));
    const nameById = new Map((profiles ?? []).map((p: any) => [p.user_id, p.full_name]));

    return memberships.map((m: any) => ({
        userId: m.user_id,
        email: emailById.get(m.user_id) ?? '',
        fullName: nameById.get(m.user_id) ?? null,
        role: m.role,
        isActive: m.is_active,
        createdAt: m.created_at,
    }));
}

export interface CreateOrLinkTeamMemberResult {
    userId: string;
    email: string;
    fullName: string | null;
    role: CompanyRole;
    isNewAccount: boolean;
}

/**
 * Admin/owner-only: adds a teammate to the company.
 * - If no account exists for the email yet, creates one with the
 *   admin-supplied password and flags it must_change_password so the new
 *   teammate is forced to set their own password on first login.
 * - If an account already exists for that email (e.g. they're already a
 *   member of another company), links it to THIS company via company_users
 *   without touching their existing password at all.
 */
export async function createOrLinkTeamMember(
    companyId: string,
    email: string,
    role: CompanyRole,
    password: string | undefined,
    fullName: string | null,
    actorRole: CompanyRole,
): Promise<CreateOrLinkTeamMemberResult> {
    // Admins manage staff only; granting the admin role is the owner's decision.
    if (role === 'admin' && actorRole !== 'owner') ownerOnly();

    const existing = await findUserByEmail(email);

    if (existing) {
        // External portal accounts are never converted into company members.
        if (existing.role === 'client' || existing.role === 'investor') {
            const err: any = new Error('This email belongs to a customer or investor account and cannot be added to the team.');
            err.statusCode = 409;
            throw err;
        }

        const existingMembership = await supabaseAdmin
            .from('company_users')
            .select('company_id')
            .eq('user_id', existing.id)
            .limit(2);

        if (existingMembership.error) throw existingMembership.error;

        const rows = existingMembership.data ?? [];
        if (rows.length > 1) {
            const err: any = new Error('This user is linked to multiple companies. Resolve memberships before linking.');
            err.statusCode = 409;
            throw err;
        }

        if (rows.length === 1 && rows[0].company_id !== companyId) {
            const err: any = new Error('This user already belongs to another company.');
            err.statusCode = 409;
            throw err;
        }

        // ensureCompanyMembership upserts, so linking an existing member here would silently overwrite
        // their role (the owner included) and reactivate them. Changing a member goes through updateTeamMember.
        if (rows.length === 1) {
            const err: any = new Error('This user is already a member of your company. Change their role or status from the team list.');
            err.statusCode = 409;
            throw err;
        }

        await ensureCompanyMembership(companyId, existing.id, role);
        return { userId: existing.id, email: existing.email, fullName: fullName ?? null, role, isNewAccount: false };
    }

    if (!password) {
        const err: any = new Error('A password is required to create a new account for this email.');
        err.statusCode = 400;
        throw err;
    }

    const passwordHash = await hashPassword(password);
    const created = await createUser(email, passwordHash, true);

    try {
        await createUserProfile(created.id, fullName ?? null);
    } catch {
        // Non-fatal — same as signup's own profile creation.
    }

    await ensureCompanyMembership(companyId, created.id, role);

    return { userId: created.id, email: created.email, fullName: fullName ?? null, role, isNewAccount: true };
}

/**
 * Admin/owner-only: changes a teammate's role or active status. Refuses to
 * touch an 'owner' row (ownership transfer isn't supported here) and refuses
 * to let a caller modify their own membership through this endpoint, to
 * avoid an admin accidentally locking themselves out.
 */
export async function updateTeamMember(
    companyId: string,
    targetUserId: string,
    updates: { role?: 'admin' | 'staff'; isActive?: boolean },
    actorRole: CompanyRole,
): Promise<void> {
    const { data: target, error: targetError } = await supabaseAdmin
        .from('company_users')
        .select('role')
        .eq('company_id', companyId)
        .eq('user_id', targetUserId)
        .maybeSingle();

    if (targetError) throw targetError;

    if (!target) {
        const err: any = new Error('Team member not found in this company.');
        err.statusCode = 404;
        throw err;
    }
    if (target.role === 'owner') {
        const err: any = new Error('The company owner\u2019s membership cannot be changed here.');
        err.statusCode = 400;
        throw err;
    }

    // An admin cannot touch another admin, or promote anyone to admin.
    if (actorRole !== 'owner' && (target.role === 'admin' || updates.role === 'admin')) ownerOnly();

    const patch: Record<string, unknown> = {};
    if (updates.role !== undefined && updates.role !== 'admin' && updates.role !== 'staff') {
        throw Object.assign(new Error('Role must be admin or staff.'), { statusCode: 400 });
    }
    if (updates.isActive !== undefined && typeof updates.isActive !== 'boolean') {
        throw Object.assign(new Error('Status must be true or false.'), { statusCode: 400 });
    }
    if (updates.role) patch.role = updates.role;
    if (updates.isActive !== undefined) patch.is_active = updates.isActive;

    if (Object.keys(patch).length === 0) {
        throw Object.assign(new Error('Nothing to update.'), { statusCode: 400 });
    }

    const { error } = await supabaseAdmin
        .from('company_users')
        .update(patch)
        .eq('company_id', companyId)
        .eq('user_id', targetUserId);
    if (error) throw error;

    // Authorization reads the membership on every request, so access stops at once. Revoking the refresh
    // tokens also stops the deactivated member from silently minting new access tokens.
    if (updates.isActive === false) await revokeAllRefreshTokensForUser(targetUserId);
}

/**
 * Gives a teammate who forgot their password a new one. They choose their own at the next login, and every phone or
 * browser they are logged in on is logged out. The same people as in updateTeamMember may do this.
 */
export async function setTeamMemberPassword(companyId: string, targetUserId: string, password: string, actorRole: CompanyRole): Promise<void> {
    const { data: target, error } = await supabaseAdmin
        .from('company_users')
        .select('role, is_active')
        .eq('company_id', companyId)
        .eq('user_id', targetUserId)
        .maybeSingle();
    if (error) throw error;
    if (!target || !target.is_active) throw Object.assign(new Error('Team member not found in this company.'), { statusCode: 404 });
    if (target.role === 'owner') throw Object.assign(new Error('The owner\u2019s password cannot be changed here.'), { statusCode: 400 });
    if (actorRole !== 'owner' && target.role === 'admin') ownerOnly();

    await updateUserPassword(targetUserId, await hashPassword(password));
    const { error: flagError } = await supabaseAdmin.from('users').update({ must_change_password: true }).eq('id', targetUserId);
    if (flagError) throw flagError;
    await revokeAllRefreshTokensForUser(targetUserId);
}
