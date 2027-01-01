import { apiDelete } from '@/services/apiClient';

/** Deletes the signed-in person's account. An owner's company is closed with it. */
export async function deleteAccount(password: string): Promise<{ ok: boolean; error?: string }> {
    const { error } = await apiDelete<{ ok: boolean }>('/api/me', { password });
    return error ? { ok: false, error } : { ok: true };
}
