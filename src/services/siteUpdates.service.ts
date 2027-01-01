import { apiGet } from './apiClient';

export type SitePhoto = { id: string; projectId: string; stageId: string | null; stage: string | null; note: string; by: string; at: string; photoUrl: string; shared: boolean };

/** The newest photos that staff sent from the site, with links that work for one hour. */
export async function listSitePhotos(projectId: string): Promise<SitePhoto[]> {
    const { data } = await apiGet<{ updates: SitePhoto[] }>(`/api/mobile/site-updates?projectId=${encodeURIComponent(projectId)}`);
    return data?.updates ?? [];
}
