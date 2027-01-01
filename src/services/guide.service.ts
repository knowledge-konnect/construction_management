import { apiGet, apiPost } from './apiClient';

// What to do next: the payment plan of a project, and the start guide of a new company.

export type PlanStage = {
    id: string;
    name: string;
    percentage: number;
    amount: number;
    status: 'not_asked' | 'draft' | 'asked' | 'part_paid' | 'paid' | 'asked_elsewhere';
    paid: number;
    invoiceId: string | null;
    invoiceNumber: string | null;
    dueDate: string | null;
    extra?: true;
};

export type NextStep =
    | { kind: 'collect'; stageName: string | null; amount: number; dueDate: string | null; overdue: boolean }
    | { kind: 'ask_payment'; paymentStageId: string; stageName: string; amount: number }
    | { kind: 'start_work'; stageId: string; stageName: string; laterStages?: Array<{ id: string; name: string }> }
    | { kind: 'finish_work'; stageId: string; stageName: string }
    | { kind: 'close_project' };

export type GettingStarted = {
    done: { customer: boolean; quotation: boolean; project: boolean; payment: boolean };
    readyForProject: Array<{ quotationId: string; number: string; projectName: string | null; customerName: string | null }>;
};

export const getPaymentPlan = (projectId: string) => apiGet<{ stages: PlanStage[]; nextSteps: NextStep[] }>(`/api/projects/${projectId}/payment-plan`);
export const askForPayment = (projectId: string, paymentStageId: string, dueDate: string) => apiPost<{ invoice: any }>(`/api/projects/${projectId}/payment-plan/${paymentStageId}/ask`, { dueDate: dueDate || null });
export const getGettingStarted = () => apiGet<GettingStarted>('/api/getting-started');
