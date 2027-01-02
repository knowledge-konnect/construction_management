import { supabaseAdmin } from '../auth.js';
import { assertInvestorUserId } from './shared.js';
import {
    contactError,
    investmentPercentageError,
    investmentTotalError,
    normalizeEmailValue,
    normalizeMobileStrict,
} from '../contactRules.js';
import { isValidEmail } from '../validation.js';

/** Active investors of a project (optionally without one) so a new share can be checked against 100%. */
async function otherInvestorPercentages(projectId: string, companyId: string, excludeId?: string | null): Promise<Array<number | null>> {
    let query = supabaseAdmin
        .from('project_investors')
        .select('id, investment_percentage')
        .eq('project_id', projectId)
        .eq('company_id', companyId)
        .eq('is_active', true);
    if (excludeId) query = query.neq('id', excludeId);
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((row: any) => (row.investment_percentage === null ? null : Number(row.investment_percentage)));
}

async function assertInvestorTotal(projectId: string, companyId: string, percentage: number | null, excludeId?: string | null) {
    if (percentage === null) return;
    const message = investmentTotalError(await otherInvestorPercentages(projectId, companyId, excludeId), percentage);
    if (message) throw contactError(message, 400);
}

/**
 * An investor's email grants portal access, so it must come from a contact of this company: the linked contact's own
 * email, or (without a link) the email of an active investor contact. Nothing else can be typed in through the API.
 */
async function assertInvestorEmailAllowed(companyId: string, partyId: string | null, email: string | null) {
    if (!email) return;
    if (partyId) {
        const { data: party, error } = await supabaseAdmin
            .from('parties')
            .select('email')
            .eq('id', partyId)
            .eq('company_id', companyId)
            .maybeSingle();
        if (error) throw error;
        if (normalizeEmailValue(party?.email) !== email) throw contactError("The investor's email must match the linked contact's email.", 400);
        return;
    }
    const { data: contacts, error } = await supabaseAdmin
        .from('parties')
        .select('id')
        .eq('company_id', companyId)
        .eq('is_investor', true)
        .eq('is_active', true)
        .eq('is_deleted', false)
        .ilike('email', email.replace(/[\\%_]/g, (ch) => `\\${ch}`));
    if (error) throw error;
    if ((contacts ?? []).length === 0) throw contactError('Investor access can only be granted to an active investor contact of this company.', 400);
}

function parseInvestmentPercentage(value: unknown): number | null {
    const message = investmentPercentageError(value);
    if (message) throw contactError(message, 400);
    return value === null || value === undefined || value === '' ? null : Number(value);
}

import { voidAuditFields, type VoidActor } from '../dbConflict.js';

const MAX_CONTRIBUTION_AMOUNT = 999_999_999_999;

function badRequest(message: string) {
    const error: any = new Error(message);
    error.statusCode = 400;
    return error;
}

/** Positive amount rounded to paise, within the numeric(18,2) column. */
function parseContributionAmount(value: unknown): number {
    const amount = Number(value ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) throw badRequest('Contribution amount must be greater than zero.');
    const rounded = Math.round(amount * 100) / 100;
    if (rounded <= 0) throw badRequest('Contribution amount must be greater than zero.');
    if (rounded > MAX_CONTRIBUTION_AMOUNT) throw badRequest('Contribution amount is too large.');
    return rounded;
}

/** A real calendar date (YYYY-MM-DD), not in the future (1 day of slack for time zones). */
function parseContributionDate(value: unknown): string {
    const text = typeof value === 'string' ? value.trim() : '';
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    const parsed = match ? new Date(`${text}T00:00:00Z`) : null;
    if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
        throw badRequest('Contribution date must be a valid date.');
    }
    if (parsed.getTime() > Date.now() + 36 * 60 * 60 * 1000) throw badRequest('Contribution date cannot be in the future.');
    return text;
}

export async function listProjectInvestorsForProject(projectId: string, companyId: string) {
    // Both reads start together to save a trip to the database. Rows are only given when the project is this company's.
    const owned = supabaseAdmin
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();
    const rows = supabaseAdmin
        .from('project_investors')
        .select('*')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false });
    const [{ data: project, error: projectError }, { data, error }] = await Promise.all([owned, rows]);
    if (projectError) throw projectError;
    if (!project) return [];
    if (error) throw error;
    return data ?? [];
}
export async function getProjectInvestorRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('project_investors')
        .select('*')
        .eq('id', id)
        .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    let project: any = null;
    if (data.project_id) {
        const { data: projectRow, error: projectError } = await supabaseAdmin
            .from('projects')
            .select('id, company_id')
            .eq('id', data.project_id)
            .maybeSingle();
        if (projectError) throw projectError;
        project = projectRow ?? null;
    }

    return { ...data, project };
}
export async function getProjectInvestorCompanyIdById(id: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin
        .from('project_investors')
        .select('company_id')
        .eq('id', id)
        .maybeSingle();
    if (error) throw error;
    return data?.company_id ?? null;
}
export async function ensureInvestorMasterForCompany(companyId: string, payload: { name: string; email: string | null; phone: string | null }) {
    const normalizedName = String(payload.name ?? '').trim() || 'Investor';
    const normalizedEmail = payload.email ? String(payload.email).trim().toLowerCase() : null;
    const normalizedPhone = payload.phone ? String(payload.phone).trim() : null;

    let query = supabaseAdmin
        .from('investors')
        .select('id, company_id, name, email, phone')
        .eq('company_id', companyId);

    if (normalizedEmail) {
        query = query.eq('email', normalizedEmail);
    } else if (normalizedPhone) {
        query = query.eq('phone', normalizedPhone).eq('name', normalizedName);
    } else {
        query = query.eq('name', normalizedName);
    }

    const { data: existingRows, error: existingError } = await query.limit(1);
    if (existingError) throw existingError;
    const existing = existingRows?.[0] ?? null;
    if (existing?.id) return existing.id as string;

    const { data: created, error: createError } = await supabaseAdmin
        .from('investors')
        .insert({
            company_id: companyId,
            name: normalizedName,
            email: normalizedEmail,
            phone: normalizedPhone,
        })
        .select('id')
        .single();

    if (createError) throw createError;
    return String(created.id);
}
export async function createProjectInvestorForProject(projectId: string, companyId: string, payload: any, userId: string) {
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

    const pct = payload?.investmentPercentage !== undefined ? (parseInvestmentPercentage(payload.investmentPercentage) ?? 0) : null;
    if (payload?.email && !isValidEmail(String(payload.email).trim())) throw contactError('Invalid email address.', 400);

    const partyId = payload?.partyId ?? payload?.party_id ?? null;
    let inactivePartyInvestorId: string | null = null;
    if (partyId) {
        const { data: party, error: partyError } = await supabaseAdmin
            .from('parties')
            .select('id, company_id, is_investor, is_active, is_deleted')
            .eq('id', partyId)
            .eq('company_id', companyId)
            .maybeSingle();

        if (partyError) throw partyError;
        if (!party) {
            const error: any = new Error('Selected investor contact was not found for this company.');
            error.statusCode = 404;
            throw error;
        }
        if (party.is_deleted || !party.is_active || !party.is_investor) {
            const error: any = new Error('Selected investor contact must be an active investor contact for this company.');
            error.statusCode = 400;
            throw error;
        }

        const { data: existingPartyInvestor, error: existingPartyInvestorError } = await supabaseAdmin
            .from('project_investors')
            .select('id, is_active')
            .eq('project_id', projectId)
            .eq('company_id', companyId)
            .eq('party_id', partyId)
            .maybeSingle();

        if (existingPartyInvestorError) throw existingPartyInvestorError;
        if (existingPartyInvestor && existingPartyInvestor.is_active) {
            const error: any = new Error('This investor contact is already attached to this project.');
            error.statusCode = 409;
            throw error;
        }
        // A removed investor is only deactivated, and (project, party) is unique: bring that row back instead of inserting.
        if (existingPartyInvestor) inactivePartyInvestorId = String(existingPartyInvestor.id);
    }

    const name = String(payload?.name ?? '').trim();
    const email = normalizeEmailValue(payload?.email);
    await assertInvestorEmailAllowed(companyId, partyId ? String(partyId) : null, email);
    const phone = normalizeMobileStrict(payload?.phone);
    if (payload?.isActive !== false) await assertInvestorTotal(projectId, companyId, pct, null);
    const normalizedUserId = payload?.userId ? String(payload.userId) : null;
    if (normalizedUserId) await assertInvestorUserId(normalizedUserId);
    const isPartyLinkedInvestor = Boolean(partyId);

    // Adding an investor never requires an app account: portal access is granted later by an invitation,
    // which links the account when the investor accepts with this exact email.
    if (email && !isPartyLinkedInvestor) {
        const { data: existingInvestor, error: investorLookupError } = await supabaseAdmin
            .from('project_investors')
            .select('*')
            .eq('project_id', projectId)
            .eq('company_id', companyId)
            .eq('email', email)
            .maybeSingle();

        if (investorLookupError) throw investorLookupError;
        if (existingInvestor) {
            if (existingInvestor.is_active) {
                const error: any = new Error('This investor already has access to this project.');
                error.statusCode = 409;
                throw error;
            }

            const { data: updated, error: reactivateError } = await supabaseAdmin
                .from('project_investors')
                .update({
                    name,
                    email,
                    phone,
                    investment_percentage: pct !== null ? pct : existingInvestor.investment_percentage,
                    can_view_financials: Boolean(payload?.canViewFinancials ?? existingInvestor.can_view_financials),
                    can_approve_payments: Boolean(payload?.canApprovePayments ?? existingInvestor.can_approve_payments),
                    can_view_client_receipts: Boolean(payload?.canViewClientReceipts ?? existingInvestor.can_view_client_receipts),
                    is_active: true,
                    updated_at: new Date().toISOString(),
                })
                .eq('id', existingInvestor.id)
                .select('*')
                .single();

            if (reactivateError) throw reactivateError;
            return updated;
        }
    }

    if (inactivePartyInvestorId) {
        const { data: restored, error: restoreError } = await supabaseAdmin
            .from('project_investors')
            .update({
                name,
                email,
                phone,
                investment_percentage: pct,
                can_view_financials: Boolean(payload?.canViewFinancials),
                can_approve_payments: Boolean(payload?.canApprovePayments),
                can_view_client_receipts: Boolean(payload?.canViewClientReceipts),
                is_active: true,
                updated_at: new Date().toISOString(),
            })
            .eq('id', inactivePartyInvestorId)
            .eq('company_id', companyId)
            .select('*')
            .single();
        if (restoreError) throw restoreError;
        return restored;
    }

    const investorMasterId = await ensureInvestorMasterForCompany(companyId, {
        name,
        email,
        phone,
    });

    const { data, error } = await supabaseAdmin
        .from('project_investors')
        .insert({
            project_id: projectId,
            company_id: companyId,
            investor_id: investorMasterId,
            user_id: normalizedUserId,
            party_id: partyId || null,
            name,
            email,
            phone,
            investment_percentage: pct,
            can_view_financials: Boolean(payload?.canViewFinancials),
            can_approve_payments: Boolean(payload?.canApprovePayments),
            can_view_client_receipts: Boolean(payload?.canViewClientReceipts),
            is_active: payload?.isActive !== undefined ? Boolean(payload.isActive) : true,
            created_by: userId,
        })
        .select('*')
        .single();
    if (error) throw error;
    return data;
}
export async function updateProjectInvestorRow(id: string, companyId: string, payload: any) {
    const existing = await getProjectInvestorRowById(id);
    if (!existing) {
        const error: any = new Error('Investor not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This investor belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const updates: Record<string, unknown> = {};
    const nextPartyId = payload?.partyId ?? payload?.party_id;
    if (payload.name !== undefined) updates.name = String(payload.name ?? '').trim();
    // Contact details are re-validated only when they change, so an old record with a legacy format can still be saved.
    if (payload.email !== undefined) {
        const nextEmail = normalizeEmailValue(payload.email);
        if (String(nextEmail ?? '').toLowerCase() !== String(existing.email ?? '').toLowerCase()) {
            if (nextEmail && !isValidEmail(nextEmail)) throw contactError('Invalid email address.', 400);
            const linkedPartyId = nextPartyId !== undefined ? (nextPartyId ? String(nextPartyId) : null) : (existing.party_id ?? null);
            await assertInvestorEmailAllowed(companyId, linkedPartyId, nextEmail);
            updates.email = nextEmail;
        }
    }
    if (payload.phone !== undefined) {
        const rawPhone = payload.phone ? String(payload.phone).trim() : null;
        if (rawPhone !== (existing.phone ?? null)) updates.phone = normalizeMobileStrict(rawPhone);
    }
    if (payload.userId !== undefined) {
        const nextUserId = payload.userId ? String(payload.userId) : null;
        if (nextUserId && nextUserId !== (existing.user_id ?? null)) await assertInvestorUserId(nextUserId);
        updates.user_id = nextUserId;
    }
    if (nextPartyId !== undefined) {
        const normalizedPartyId = nextPartyId ? String(nextPartyId) : null;
        if (normalizedPartyId) {
            const { data: party, error: partyError } = await supabaseAdmin
                .from('parties')
                .select('id, company_id, is_investor, is_active, is_deleted')
                .eq('id', normalizedPartyId)
                .eq('company_id', companyId)
                .maybeSingle();

            if (partyError) throw partyError;
            if (!party) {
                const error: any = new Error('Selected investor contact was not found for this company.');
                error.statusCode = 404;
                throw error;
            }
            if (party.is_deleted || !party.is_active || !party.is_investor) {
                const error: any = new Error('Selected investor contact must be an active investor contact for this company.');
                error.statusCode = 400;
                throw error;
            }

            const { data: existingPartyInvestor, error: existingPartyInvestorError } = await supabaseAdmin
                .from('project_investors')
                .select('id')
                .eq('project_id', existing.project_id)
                .eq('company_id', companyId)
                .eq('party_id', normalizedPartyId)
                .neq('id', id)
                .maybeSingle();

            if (existingPartyInvestorError) throw existingPartyInvestorError;
            if (existingPartyInvestor) {
                const error: any = new Error('This investor contact is already attached to this project.');
                error.statusCode = 409;
                throw error;
            }
        }
        updates.party_id = normalizedPartyId;
    }
    if (payload.investmentPercentage !== undefined) {
        const nextPercentage = payload.investmentPercentage !== null ? (parseInvestmentPercentage(payload.investmentPercentage) ?? 0) : null;
        updates.investment_percentage = nextPercentage;
        const staysActive = payload.isActive !== undefined ? Boolean(payload.isActive) : existing.is_active !== false;
        if (staysActive && nextPercentage !== Number(existing.investment_percentage ?? NaN)) {
            await assertInvestorTotal(existing.project_id, companyId, nextPercentage, id);
        }
    }
    if (payload.canViewFinancials !== undefined) updates.can_view_financials = Boolean(payload.canViewFinancials);
    if (payload.canApprovePayments !== undefined) updates.can_approve_payments = Boolean(payload.canApprovePayments);
    if (payload.canViewClientReceipts !== undefined) updates.can_view_client_receipts = Boolean(payload.canViewClientReceipts);
    if (payload.isActive !== undefined) updates.is_active = Boolean(payload.isActive);

    const { data, error } = await supabaseAdmin
        .from('project_investors')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();
    if (error) throw error;
    return data;
}
export async function deleteProjectInvestorRow(id: string, companyId: string) {
    const ownerCompanyId = await getProjectInvestorCompanyIdById(id);
    if (!ownerCompanyId) {
        const error: any = new Error('Investor not found.');
        error.statusCode = 404;
        throw error;
    }
    if (ownerCompanyId !== companyId) {
        const error: any = new Error('This investor belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const { error } = await supabaseAdmin
        .from('project_investors')
        .update({
            is_active: false,
            updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('company_id', companyId);
    if (error) throw error;
}
export async function listInvestorContributionsForInvestor(investorId: string, companyId: string, includeVoided = false) {
    const investor = await getProjectInvestorRowById(investorId);
    if (!investor) return [];
    if (investor.project?.company_id !== companyId) return [];
    // Contributions of a removed investor are still received money and still count in reports, so they stay listed.

    const query = supabaseAdmin
        .from('project_investor_contributions')
        .select('*')
        .eq('project_investor_id', investorId)
        .eq('company_id', companyId)
        .order('contribution_date', { ascending: false });
    // Voided entries are audit material: only listed when asked for (owner/admin, see the route).
    const { data, error } = await (includeVoided ? query : query.is('voided_at', null));
    if (error) throw error;
    return data ?? [];
}
export async function getInvestorContributionRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('project_investor_contributions')
        .select('*')
        .eq('id', id)
        .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    const investor = await getProjectInvestorRowById(String(data.project_investor_id));
    const project = investor?.project ?? null;
    return { ...data, investor, project };
}
export async function createInvestorContributionForInvestor(investorId: string, companyId: string, payload: any, userId: string) {
    const normalizedInvestorId = typeof investorId === 'string' ? investorId.trim() : '';
    if (!normalizedInvestorId) {
        const error: any = new Error('Investor is required.');
        error.statusCode = 400;
        throw error;
    }

    const investor = await getProjectInvestorRowById(normalizedInvestorId);
    if (!investor) {
        const error: any = new Error('Investor not found.');
        error.statusCode = 404;
        throw error;
    }
    if (investor.project?.company_id !== companyId) {
        const error: any = new Error('This investor belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    if (investor.is_active === false) throw badRequest('This investor has been removed from the project. Re-add the investor to record new contributions.');

    const amount = parseContributionAmount(payload?.amount);
    const hasDate = payload?.contributionDate !== undefined && payload?.contributionDate !== null && String(payload.contributionDate).trim() !== '';
    const contributionDate = hasDate ? parseContributionDate(payload.contributionDate) : null;

    try {
        const { data, error } = await supabaseAdmin
            .from('project_investor_contributions')
            .insert({
                project_investor_id: normalizedInvestorId,
                project_id: investor.project_id,
                company_id: investor.company_id,
                amount,
                ...(contributionDate ? { contribution_date: contributionDate } : {}),
                reference_number: payload?.referenceNumber ?? null,
                notes: payload?.notes ?? null,
                created_by: userId,
            })
            .select('*')
            .single();
        if (error) throw error;
        return data;
    } catch (error: any) {
        const message = String(error?.message ?? '');
        if (error?.code === '23503' || /foreign key|violates/i.test(message)) {
            const fkError: any = new Error('Selected investor is not valid for this project/company.');
            fkError.statusCode = 400;
            throw fkError;
        }
        throw error;
    }
}
export async function updateInvestorContributionRow(id: string, companyId: string, payload: any, userId?: string) {
    const existing = await getInvestorContributionRowById(id);
    if (!existing) {
        const error: any = new Error('Contribution not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This contribution belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }
    if (existing.voided_at) {
        const error: any = new Error('A cancelled contribution cannot be edited.');
        error.statusCode = 409;
        throw error;
    }

    const updates: Record<string, unknown> = {};
    if (payload.amount !== undefined) {
        updates.amount = parseContributionAmount(payload.amount);
    }
    if (payload.contributionDate !== undefined) updates.contribution_date = parseContributionDate(payload.contributionDate);
    if (payload.referenceNumber !== undefined) updates.reference_number = payload.referenceNumber ?? null;
    if (payload.notes !== undefined) updates.notes = payload.notes ?? null;

    const runUpdate = (values: Record<string, unknown>) => supabaseAdmin
        .from('project_investor_contributions')
        .update(values)
        .eq('id', id)
        .eq('company_id', companyId)
        .is('voided_at', null)
        .select('*')
        .single();

    // updated_by / updated_at come from migration 0055; until it is applied, edits still work (without the audit stamp).
    let { data, error } = await runUpdate({ ...updates, updated_at: new Date().toISOString(), updated_by: userId ?? null });
    if (error && error.code === '42703') ({ data, error } = await runUpdate(updates));
    if (error) throw error;
    return data;
}
// Contributions are voided, not deleted, so the investor's funding history keeps every entry.
export async function deleteInvestorContributionRow(id: string, companyId: string, actor?: VoidActor) {
    const existing = await getInvestorContributionRowById(id);
    if (!existing) {
        const error: any = new Error('Contribution not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This contribution belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    if (existing.voided_at) return;

    const { error } = await supabaseAdmin
        .from('project_investor_contributions')
        .update({ voided_at: new Date().toISOString(), ...voidAuditFields(actor) })
        .eq('id', id)
        .eq('company_id', companyId);
    if (error) throw error;
}

export type ContributionHistoryEvent = {
    type: 'created' | 'edited' | 'voided';
    at: string | null;
    by: string | null;
    changes?: Array<{ field: 'amount' | 'contributionDate' | 'referenceNumber' | 'notes'; from: string | number | null; to: string | number | null }>;
    reason?: string | null;
};

async function resolveActorNames(userIds: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return names;
    const [users, profiles] = await Promise.all([
        supabaseAdmin.from('users').select('id, email').in('id', ids),
        supabaseAdmin.from('user_profiles').select('user_id, full_name').in('user_id', ids),
    ]);
    if (users.error) throw users.error;
    if (profiles.error) throw profiles.error;
    for (const row of users.data ?? []) names.set(String(row.id), String(row.email ?? 'Unknown user'));
    for (const row of profiles.data ?? []) if (row.full_name) names.set(String(row.user_id), String(row.full_name));
    return names;
}

/** Who did what to a contribution, oldest first: recorded, each edit (old to new values) and the void. */
export async function getInvestorContributionHistory(id: string, companyId: string): Promise<ContributionHistoryEvent[]> {
    const existing = await getInvestorContributionRowById(id);
    if (!existing) throw Object.assign(new Error('Contribution not found.'), { statusCode: 404 });
    if (existing.project?.company_id !== companyId || existing.company_id !== companyId) {
        throw Object.assign(new Error('This contribution belongs to a different company.'), { statusCode: 403 });
    }

    const { data: edits, error: editsError } = await supabaseAdmin
        .from('project_investor_contribution_edits')
        .select('old_amount, new_amount, old_contribution_date, new_contribution_date, old_reference_number, new_reference_number, old_notes, new_notes, edited_by, edited_at')
        .eq('contribution_id', id)
        .eq('company_id', companyId)
        .order('edited_at', { ascending: true });
    if (editsError) throw editsError;

    const userIds = [existing.created_by, existing.voided_by, ...(edits ?? []).map((row: any) => row.edited_by)].filter(Boolean) as string[];
    const names = await resolveActorNames(userIds);
    const actor = (userId: string | null | undefined) => (userId ? names.get(userId) ?? 'Unknown user' : null);

    const events: ContributionHistoryEvent[] = [{ type: 'created', at: existing.created_at ?? null, by: actor(existing.created_by) }];
    for (const row of (edits ?? []) as any[]) {
        const changes: NonNullable<ContributionHistoryEvent['changes']> = [];
        if (Number(row.old_amount) !== Number(row.new_amount)) changes.push({ field: 'amount', from: Number(row.old_amount), to: Number(row.new_amount) });
        if (row.old_contribution_date !== row.new_contribution_date) changes.push({ field: 'contributionDate', from: row.old_contribution_date, to: row.new_contribution_date });
        if ((row.old_reference_number ?? null) !== (row.new_reference_number ?? null)) changes.push({ field: 'referenceNumber', from: row.old_reference_number ?? null, to: row.new_reference_number ?? null });
        if ((row.old_notes ?? null) !== (row.new_notes ?? null)) changes.push({ field: 'notes', from: row.old_notes ?? null, to: row.new_notes ?? null });
        events.push({ type: 'edited', at: row.edited_at ?? null, by: actor(row.edited_by), changes });
    }
    if (existing.voided_at) {
        events.push({ type: 'voided', at: existing.voided_at, by: actor(existing.voided_by), reason: existing.void_reason ?? null });
    }
    return events;
}
