import { supabaseAdmin } from '../auth.js';
import { ensureExternalUserAccount } from './shared.js';
import { voidAuditFields, type VoidActor } from '../dbConflict.js';

export async function listProjectInvestorsForProject(projectId: string, companyId: string) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();
    if (projectError) throw projectError;
    if (!project) return [];

    const { data, error } = await supabaseAdmin
        .from('project_investors')
        .select('*')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false });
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

    const partyId = payload?.partyId ?? payload?.party_id ?? null;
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
    }

    const name = String(payload?.name ?? '').trim();
    const email = payload?.email ? String(payload.email).trim().toLowerCase() : null;
    const phone = payload?.phone ? String(payload.phone).trim() : null;
    const normalizedUserId = payload?.userId ?? null;
    const isPartyLinkedInvestor = Boolean(partyId);

    // Project-finance investor linking (party-based) must not require an app account.
    // Access-oriented flows can still provide userId/email and rely on account checks.
    if (email && !isPartyLinkedInvestor) {
        const existingUser = await ensureExternalUserAccount(email, 'investor');
        const { data: existingInvestor, error: investorLookupError } = await supabaseAdmin
            .from('project_investors')
            .select('*')
            .eq('project_id', projectId)
            .eq('company_id', companyId)
            .or(`email.eq.${email},user_id.eq.${existingUser.id}`)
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
                    user_id: existingUser.id,
                    name,
                    email,
                    phone,
                    investment_percentage: payload?.investmentPercentage !== undefined ? Number(payload.investmentPercentage ?? 0) : existingInvestor.investment_percentage,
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
            investment_percentage: payload?.investmentPercentage !== undefined ? Number(payload.investmentPercentage ?? 0) : null,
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
    if (payload.email !== undefined) updates.email = payload.email ?? null;
    if (payload.phone !== undefined) updates.phone = payload.phone ?? null;
    if (payload.userId !== undefined) updates.user_id = payload.userId ?? null;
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
    if (payload.investmentPercentage !== undefined) updates.investment_percentage = payload.investmentPercentage !== null ? Number(payload.investmentPercentage ?? 0) : null;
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
export async function listInvestorContributionsForInvestor(investorId: string, companyId: string) {
    const investor = await getProjectInvestorRowById(investorId);
    if (!investor) return [];
    if (investor.project?.company_id !== companyId) return [];
    if (investor.is_active === false) return [];

    const { data, error } = await supabaseAdmin
        .from('project_investor_contributions')
        .select('*')
        .eq('project_investor_id', investorId)
        .is('voided_at', null)
        .order('contribution_date', { ascending: false });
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

    const amount = Number(payload?.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
        const error: any = new Error('Contribution amount must be greater than zero.');
        error.statusCode = 400;
        throw error;
    }

    const contributionDate =
        typeof payload?.contributionDate === 'string' ? payload.contributionDate.trim() : payload?.contributionDate;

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
export async function updateInvestorContributionRow(id: string, companyId: string, payload: any) {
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
        const error: any = new Error('A voided contribution cannot be edited.');
        error.statusCode = 409;
        throw error;
    }

    const updates: Record<string, unknown> = {};
    if (payload.amount !== undefined) {
        const amount = Number(payload.amount ?? 0);
        if (!Number.isFinite(amount) || amount <= 0) {
            const error: any = new Error('Contribution amount must be greater than zero.');
            error.statusCode = 400;
            throw error;
        }
        updates.amount = amount;
    }
    if (payload.contributionDate !== undefined) updates.contribution_date = payload.contributionDate ?? null;
    if (payload.referenceNumber !== undefined) updates.reference_number = payload.referenceNumber ?? null;
    if (payload.notes !== undefined) updates.notes = payload.notes ?? null;

    const { data, error } = await supabaseAdmin
        .from('project_investor_contributions')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();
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
