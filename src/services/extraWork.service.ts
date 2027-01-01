import { apiGet, apiPost } from './apiClient';

export type ExtraWork = {
    id: string;
    title: string;
    description: string | null;
    amount: number;
    status: 'sent' | 'approved' | 'rejected' | 'withdrawn';
    createdAt: string;
    decidedAt: string | null;
    decidedBy: string | null;
    decidedByCustomer: boolean | null;
    note: string | null;
};

export const listExtraWorks = (projectId: string) => apiGet<{ extraWorks: ExtraWork[] }>(`/api/projects/${projectId}/extra-works`);
export const createExtraWork = (projectId: string, work: { title: string; description: string; amount: string }) => apiPost<{ extraWork: ExtraWork }>(`/api/projects/${projectId}/extra-works`, work);
/** The builder takes it back, or writes down that the customer agreed. */
export const answerForCustomer = (id: string, status: 'withdrawn' | 'approved', note = '') => apiPost<{ extraWork: ExtraWork }>(`/api/extra-works/${id}/answer`, { status, note });
/** The customer's own answer. */
export const answerExtraWork = (id: string, status: 'approved' | 'rejected', note = '') => apiPost<{ extraWork: ExtraWork }>(`/api/external/extra-works/${id}/answer`, { status, note });
