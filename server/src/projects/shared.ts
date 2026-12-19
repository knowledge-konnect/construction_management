import { supabaseAdmin } from '../auth.js';
import { DEFAULT_ENABLED_BUSINESS_MODELS, normalizeBusinessModel, normalizeBusinessModels } from '../businessModels.js';

export async function ensureExternalUserAccount(email: string, role: 'client' | 'investor') {
    const normalizedEmail = String(email ?? '').trim().toLowerCase();
    if (!normalizedEmail) {
        const error: any = new Error(`${role === 'client' ? 'Customer' : 'Investor'} email is required.`);
        error.statusCode = 400;
        throw error;
    }

    // One refusal for every case, so the answer does not reveal whether the email is registered, or as what.
    const refusal = () => {
        const error: any = new Error(`${normalizedEmail} cannot be added as a ${role}. It must belong to an existing ${role} account that is not a company member. Ask them to register one first.`);
        error.statusCode = 409;
        return error;
    };

    const { data: user, error: userError } = await supabaseAdmin
        .from('users')
        .select('id, email, role')
        .eq('email', normalizedEmail)
        .maybeSingle();

    if (userError) throw userError;
    // A user with another role, or who belongs to a company, is never converted: roles and memberships are not changed here.
    if (!user || user.role !== role) throw refusal();

    const { data: memberships, error: membershipError } = await supabaseAdmin
        .from('company_users')
        .select('id')
        .eq('user_id', user.id)
        .limit(1);
    if (membershipError) throw membershipError;
    if ((memberships ?? []).length > 0) throw refusal();

    return user;
}
/** A user id sent by the client is never trusted: it must be an existing, non-member investor account. */
export async function assertInvestorUserId(userId: string) {
    const refusal = () => Object.assign(new Error('The linked user must be an existing investor account that is not a company member.'), { statusCode: 400 });
    const { data: user, error: userError } = await supabaseAdmin
        .from('users')
        .select('id, role')
        .eq('id', userId)
        .maybeSingle();
    if (userError) throw userError;
    if (!user || user.role !== 'investor') throw refusal();

    const { data: memberships, error: membershipError } = await supabaseAdmin
        .from('company_users')
        .select('id')
        .eq('user_id', userId)
        .limit(1);
    if (membershipError) throw membershipError;
    if ((memberships ?? []).length > 0) throw refusal();
}
export type ProjectStageDraftInput = {
    name: string;
    sequenceNumber: number;
    plannedStartDate?: string | null;
    plannedEndDate?: string | null;
};
export function normalizeProjectStageDrafts(stageDrafts: unknown): ProjectStageDraftInput[] {
    if (!Array.isArray(stageDrafts)) return [];

    const normalized: ProjectStageDraftInput[] = [];
    for (let index = 0; index < stageDrafts.length; index += 1) {
        const row = stageDrafts[index] as any;
        const name = String(row?.name ?? '').trim();
        if (!name) continue;

        const rawSequence = Number(row?.sequenceNumber ?? index + 1);
        const sequenceNumber = Number.isFinite(rawSequence) && rawSequence > 0
            ? Math.floor(rawSequence)
            : index + 1;

        normalized.push({
            name,
            sequenceNumber,
            plannedStartDate: row?.plannedStartDate ?? null,
            plannedEndDate: row?.plannedEndDate ?? null,
        });
    }

    return normalized
        .sort((a, b) => a.sequenceNumber - b.sequenceNumber || a.name.localeCompare(b.name))
        .map((row, index) => ({
            ...row,
            sequenceNumber: index + 1,
        }));
}
export async function getCompanyEnabledBusinessModels(companyId: string): Promise<string[]> {
    const { data, error } = await supabaseAdmin
        .from('company_settings')
        .select('enabled_business_models')
        .eq('company_id', companyId)
        .maybeSingle();

    if (error) throw error;
    return normalizeBusinessModels(data?.enabled_business_models ?? DEFAULT_ENABLED_BUSINESS_MODELS);
}
export async function assertBusinessModelEnabled(companyId: string, businessModel: unknown) {
    const normalizedBusinessModel = normalizeBusinessModel(businessModel);
    if (!normalizedBusinessModel) return;

    const enabledBusinessModels = await getCompanyEnabledBusinessModels(companyId);
    if (!enabledBusinessModels.includes(normalizedBusinessModel)) {
        const error = new Error(`Business model "${normalizedBusinessModel}" is not enabled for this company.`) as Error & { statusCode?: number };
        error.statusCode = 403;
        throw error;
    }
}
export async function validateLandownerPartyForCompany(companyId: string, landownerPartyId: string | null | undefined) {
    if (!landownerPartyId) return null;

    const { data, error } = await supabaseAdmin
        .from('parties')
        .select('id, company_id, is_active, is_deleted, name')
        .eq('id', landownerPartyId)
        .maybeSingle();

    if (error) throw error;
    if (!data) {
        const err: any = new Error('Selected landowner party could not be found.');
        err.statusCode = 404;
        throw err;
    }
    if (data.company_id !== companyId) {
        const err: any = new Error('Selected landowner party belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }
    if (!data.is_active || data.is_deleted) {
        const err: any = new Error('Selected landowner party is not active for this company.');
        err.statusCode = 400;
        throw err;
    }

    return data;
}
export function normalizeProjectTypeCodeCandidate(value: string): string[] {
    const normalized = String(value ?? '').trim().toLowerCase();
    if (!normalized) return [];

    const slug = normalized
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .replace(/_+/g, '_');

    const candidates = new Set<string>([normalized, slug]);
    if (slug.endsWith('_construction')) {
        candidates.add(slug.slice(0, -'_construction'.length));
    }
    if (slug.endsWith('_development')) {
        candidates.add(slug.slice(0, -'_development'.length));
    }

    return Array.from(candidates).filter(Boolean);
}
export async function resolveProjectTypeIdForCreate(companyId: string, payload: any): Promise<string | null> {
    const existingId = typeof payload?.project_type_id === 'string' ? payload.project_type_id.trim() : '';
    if (existingId) return existingId;

    const snapshot = typeof payload?.project_type_snapshot === 'string' ? payload.project_type_snapshot.trim() : '';
    if (!snapshot) return null;

    const { data, error } = await supabaseAdmin
        .from('project_types')
        .select('id, company_id, code, name, is_active')
        .or(`company_id.eq.${companyId},company_id.is.null`)
        .eq('is_active', true);

    if (error) throw error;

    const rows = Array.isArray(data) ? data : [];
    if (rows.length === 0) return null;

    const snapshotLower = snapshot.toLowerCase();
    const codeCandidates = normalizeProjectTypeCodeCandidate(snapshot);

    const byPriority = rows
        .map((row) => ({
            row,
            sameCompany: row.company_id === companyId,
            nameExact: String(row.name ?? '').trim().toLowerCase() === snapshotLower,
            codeExact: codeCandidates.includes(String(row.code ?? '').trim().toLowerCase()),
        }))
        .filter((entry) => entry.nameExact || entry.codeExact)
        .sort((a, b) => {
            if (a.sameCompany !== b.sameCompany) return a.sameCompany ? -1 : 1;
            if (a.nameExact !== b.nameExact) return a.nameExact ? -1 : 1;
            if (a.codeExact !== b.codeExact) return a.codeExact ? -1 : 1;
            return 0;
        });

    return byPriority[0]?.row?.id ?? null;
}

function badRequest(message: string) {
    const error = new Error(message) as Error & { statusCode?: number };
    error.statusCode = 400;
    return error;
}

/** The customer must be an active customer of this company. A customer of another company is reported as not found. */
export async function assertCustomerBelongsToCompany(companyId: string, customerId: string) {
    const { data, error } = await supabaseAdmin
        .from('customers')
        .select('id')
        .eq('id', customerId)
        .eq('company_id', companyId)
        .eq('is_deleted', false)
        .maybeSingle();
    if (error) throw error;
    if (!data) throw badRequest('Selected customer was not found for this company.');
}

/** The project category must be active and either a company category or a built-in one. */
export async function assertProjectTypeAvailableToCompany(companyId: string, projectTypeId: string) {
    const { data, error } = await supabaseAdmin
        .from('project_types')
        .select('id, company_id, is_active')
        .eq('id', projectTypeId)
        .maybeSingle();
    if (error) throw error;
    if (!data || !data.is_active || (data.company_id !== null && data.company_id !== companyId)) {
        throw badRequest('Selected project category is not available for this company.');
    }
}
