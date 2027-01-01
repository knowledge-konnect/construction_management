import { apiDelete, apiGet, apiPost } from '@/services/apiClient';
import type { ServiceResult } from '@/services/serviceResult';
import { toServiceResult } from '@/services/serviceResult';
import { ProjectClientAccessRecord } from './types';

export function mapClientAccessRow(row: any): ProjectClientAccessRecord {
    return {
        id: row.id,
        projectId: row.project_id,
        email: row.email ?? '',
        invitationStatus: row.invitation_status ?? 'pending',
        invitedAt: row.invited_at ?? undefined,
        invitationExpiresAt: row.invitation_expires_at ?? null,
        revokedAt: row.revoked_at ?? null,
    };
}
export async function listProjectClientAccess(projectId: string): Promise<ProjectClientAccessRecord[]> {
    const { data, error } = await apiGet<{ access?: any[] }>(`/api/project-client-access?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.access) {
        console.warn('Failed to load project client access', error);
        return [];
    }
    return data.access.map(mapClientAccessRow);
}
export async function createProjectClientAccess(input: {
    projectId: string;
    email: string;
    invitationStatus?: 'pending' | 'accepted' | 'revoked' | 'expired';
    invitationExpiresAt?: string | null;
}): Promise<ProjectClientAccessRecord | null> {
    const result = await createProjectClientAccessResult(input);
    return result.ok ? result.data : null;
}
export async function createProjectClientAccessResult(input: {
    projectId: string;
    email: string;
    invitationStatus?: 'pending' | 'accepted' | 'revoked' | 'expired';
    invitationExpiresAt?: string | null;
}): Promise<ServiceResult<ProjectClientAccessRecord & { invitation?: { token: string; expiresAt: string } }>> {
    const base = toServiceResult(await apiPost<{ access?: any; invitation?: { token: string; expiresAt: string } }>('/api/project-client-access', {
        access: input,
    }));
    if (!base.ok || !base.data?.access) {
        console.warn('Failed to create project client access', base.ok ? undefined : base.error);
        return {
            ok: false,
            error: base.ok ? 'Could not grant customer access right now. Please try again.' : base.error,
            status: base.status,
        };
    }
    return { ok: true, data: { ...mapClientAccessRow(base.data.access), invitation: base.data.invitation }, status: base.status };
}
export async function revokeProjectClientAccess(id: string): Promise<boolean> {
    const result = await revokeProjectClientAccessResult(id);
    return result.ok;
}
export async function revokeProjectClientAccessResult(id: string): Promise<ServiceResult<true>> {
    const base = toServiceResult(await apiDelete<{ ok: boolean }>(`/api/project-client-access/${id}`));
    if (!base.ok) {
        console.warn('Failed to revoke project client access', base.error);
        return { ok: false, error: base.error, status: base.status };
    }
    return { ok: true, data: true, status: base.status };
}
