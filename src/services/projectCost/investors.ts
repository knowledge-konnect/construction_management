import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import type { ServiceResult } from '@/services/serviceResult';
import { toServiceResult } from '@/services/serviceResult';
import { ContributionHistoryEvent, InvestorContributionRecord, ProjectInvestorRecord } from './types';

export function mapInvestorRow(row: any): ProjectInvestorRecord {
    return {
        id: row.id,
        projectId: row.project_id,
        companyId: row.company_id,
        userId: row.user_id ?? null,
        partyId: row.party_id ?? null,
        name: row.name ?? '',
        email: row.email ?? null,
        phone: row.phone ?? null,
        investmentPercentage: row.investment_percentage !== undefined && row.investment_percentage !== null ? Number(row.investment_percentage) : null,
        canViewFinancials: Boolean(row.can_view_financials),
        canApprovePayments: Boolean(row.can_approve_payments),
        canViewClientReceipts: Boolean(row.can_view_client_receipts),
        isActive: Boolean(row.is_active ?? true),
        invitationStatus: row.invitation_status ?? 'none',
        invitationExpiresAt: row.invitation_expires_at ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
    };
}
export function mapContributionRow(row: any): InvestorContributionRecord {
    return {
        id: row.id,
        investorId: row.project_investor_id,
        projectId: row.project_id,
        companyId: row.company_id,
        amount: Number(row.amount ?? 0),
        contributionDate: row.contribution_date ?? null,
        referenceNumber: row.reference_number ?? null,
        notes: row.notes ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        voidedAt: row.voided_at ?? null,
        voidReason: row.void_reason ?? null,
    };
}
export async function listProjectInvestors(projectId: string): Promise<ProjectInvestorRecord[]> {
    const { data, error } = await apiGet<{ investors?: any[] }>(`/api/project-investors?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.investors) {
        console.warn('Failed to load project investors', error);
        return [];
    }
    return data.investors.map(mapInvestorRow);
}
export async function createProjectInvestor(input: Omit<ProjectInvestorRecord, 'id' | 'companyId'>): Promise<ProjectInvestorRecord | null> {
    const result = await createProjectInvestorResult(input);
    return result.ok ? result.data : null;
}
export async function createProjectInvestorResult(input: Omit<ProjectInvestorRecord, 'id' | 'companyId'>): Promise<ServiceResult<ProjectInvestorRecord>> {
    const base = toServiceResult(await apiPost<{ investor?: any }>('/api/project-investors', { investor: input }));
    if (!base.ok || !base.data?.investor) {
        console.warn('Failed to create project investor', base.ok ? undefined : base.error);
        return {
            ok: false,
            error: base.ok ? 'Could not grant investor access right now. Please try again.' : base.error,
            status: base.status,
        };
    }
    return { ok: true, data: mapInvestorRow(base.data.investor), status: base.status };
}
export async function updateProjectInvestor(id: string, updates: Partial<ProjectInvestorRecord>): Promise<ProjectInvestorRecord | null> {
    const { data, error } = await apiPut<{ investor?: any }>(`/api/project-investors/${id}`, { investor: updates });
    if (error || !data?.investor) {
        console.warn('Failed to update project investor', error);
        return null;
    }
    return mapInvestorRow(data.investor);
}
export async function deleteProjectInvestor(id: string): Promise<boolean> {
    const result = await deleteProjectInvestorResult(id);
    return result.ok;
}
export async function deleteProjectInvestorResult(id: string): Promise<ServiceResult<true>> {
    const base = toServiceResult(await apiDelete<{ ok: boolean }>(`/api/project-investors/${id}`));
    if (!base.ok) {
        console.warn('Failed to delete project investor', base.error);
        return { ok: false, error: base.error, status: base.status };
    }
    return { ok: true, data: true, status: base.status };
}
export async function listInvestorContributions(investorId: string, includeVoided = false): Promise<InvestorContributionRecord[]> {
    const { data, error } = await apiGet<{ contributions?: any[] }>(`/api/investor-contributions?investorId=${encodeURIComponent(investorId)}${includeVoided ? '&includeVoided=true' : ''}`);
    if (error || !data?.contributions) {
        console.warn('Failed to load investor contributions', error);
        return [];
    }
    return data.contributions.map(mapContributionRow);
}
export async function createInvestorContribution(input: {
    investorId: string;
    amount: number;
    contributionDate?: string | null;
    referenceNumber?: string | null;
    notes?: string | null;
}): Promise<InvestorContributionRecord | null> {
    const { data, error } = await apiPost<{ contribution?: any }>('/api/investor-contributions', { contribution: input });
    if (error || !data?.contribution) {
        console.warn('Failed to create investor contribution', error);
        return null;
    }
    return mapContributionRow(data.contribution);
}
export async function updateInvestorContribution(id: string, updates: Partial<InvestorContributionRecord>): Promise<InvestorContributionRecord | null> {
    const { data, error } = await apiPut<{ contribution?: any }>(`/api/investor-contributions/${id}`, { contribution: updates });
    if (error || !data?.contribution) {
        console.warn('Failed to update investor contribution', error);
        return null;
    }
    return mapContributionRow(data.contribution);
}
export async function deleteInvestorContribution(id: string, reason?: string): Promise<boolean> {
    const result = await deleteInvestorContributionResult(id, reason);
    return result.ok;
}
export async function deleteInvestorContributionResult(id: string, reason?: string): Promise<ServiceResult<true>> {
    const base = toServiceResult(await apiDelete<{ ok: boolean }>(`/api/investor-contributions/${id}`, reason ? { reason } : undefined));
    if (!base.ok) {
        console.warn('Failed to void investor contribution', base.error);
        return { ok: false, error: base.error, status: base.status };
    }
    return { ok: true, data: true, status: base.status };
}
export async function getContributionHistory(id: string): Promise<ContributionHistoryEvent[] | null> {
    const { data, error } = await apiGet<{ history?: ContributionHistoryEvent[] }>(`/api/investor-contributions/${encodeURIComponent(id)}/history`);
    if (error || !data?.history) {
        console.warn('Failed to load contribution history', error);
        return null;
    }
    return data.history;
}

export type InvestorInvitationLink = { token: string; expiresAt: string };
export async function inviteProjectInvestor(id: string): Promise<ServiceResult<InvestorInvitationLink>> {
    const result = toServiceResult(await apiPost<{ invitation: InvestorInvitationLink }>(`/api/project-investors/${encodeURIComponent(id)}/invite`, {}));
    return result.ok ? { ok: true, data: result.data.invitation, status: result.status } : result;
}
export async function revokeProjectInvestorAccess(id: string): Promise<ServiceResult<true>> {
    const result = toServiceResult(await apiPost<{ investor: unknown }>(`/api/project-investors/${encodeURIComponent(id)}/revoke-access`, {}));
    return result.ok ? { ok: true, data: true, status: result.status } : result;
}
export type InvestorInvitationPreview = { kind?: 'client' | 'investor'; projectName: string; maskedEmail: string; expiresAt: string };
export async function getInvestorInvitationPreview(token: string): Promise<ServiceResult<InvestorInvitationPreview>> {
    return toServiceResult(await apiGet<InvestorInvitationPreview>(`/api/invitations/${encodeURIComponent(token)}`));
}
export async function acceptInvestorInvitation(token: string): Promise<ServiceResult<{ kind?: 'client' | 'investor'; projectId: string }>> {
    return toServiceResult(await apiPost<{ kind?: 'client' | 'investor'; projectId: string }>(`/api/invitations/${encodeURIComponent(token)}/accept`, {}));
}
