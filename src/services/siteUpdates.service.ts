import { apiGet, apiPost } from './apiClient';

export type SitePhoto = { id: string; projectId: string; stageId: string | null; stage: string | null; note: string; by: string; at: string; photoUrl: string; shared: boolean };

/** The newest photos that staff sent from the site, with links that work for one hour. */
export async function listSitePhotos(projectId: string): Promise<SitePhoto[]> {
    const { data } = await apiGet<{ updates: SitePhoto[] }>(`/api/mobile/site-updates?projectId=${encodeURIComponent(projectId)}`);
    return data?.updates ?? [];
}

export type WeeklyUpdate = { customer: { name: string; mobile: string } | null; canOpen: boolean; message: string; photos: SitePhoto[] };
export const getWeeklyUpdate = (projectId: string) => apiGet<WeeklyUpdate>(`/api/projects/${projectId}/weekly-update`);
/** Shows these photos on the customer's page. */
export const sharePhotos = (projectId: string, ids: string[]) => apiPost<{ ok: boolean }>(`/api/projects/${projectId}/share-photos`, { ids });
