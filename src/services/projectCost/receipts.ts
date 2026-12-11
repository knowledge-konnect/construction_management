import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import { normalizeReceiptPaymentMethod } from './shared';
import { ProjectReceiptPaymentMethod, ProjectReceiptRecord, ProjectReceiptVisibility } from './types';

export function normalizeReceiptVisibility(value: unknown): ProjectReceiptVisibility {
    return value === 'internal' || value === 'published' ? (value as ProjectReceiptVisibility) : 'internal';
}
export function mapReceiptRow(row: any): ProjectReceiptRecord {
    return {
        id: row.id,
        projectId: row.project_id,
        receiptNumber: row.receipt_number ?? '',
        amount: Number(row.amount ?? 0),
        receivedDate: row.received_date ?? null,
        paymentMethodId: row.payment_method_id ?? null,
        paymentMethod: normalizeReceiptPaymentMethod(row.payment_method),
        referenceNumber: row.reference_number ?? null,
        notes: row.notes ?? null,
        visibilityStatus: normalizeReceiptVisibility(row.visibility_status),
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        voidedAt: row.voided_at ?? null,
    };
}
export async function listProjectReceipts(projectId: string): Promise<ProjectReceiptRecord[]> {
    const { data, error } = await apiGet<{ receipts?: any[] }>(`/api/project-receipts?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.receipts) {
        console.warn('Failed to load project receipts', error);
        return [];
    }
    return data.receipts.map(mapReceiptRow);
}
export async function createProjectReceipt(input: {
    projectId: string;
    receiptNumber?: string;
    amount: number;
    receivedDate?: string | null;
    paymentMethodId?: string | null;
    paymentMethod?: ProjectReceiptPaymentMethod;
    referenceNumber?: string | null;
    notes?: string | null;
    visibilityStatus?: ProjectReceiptVisibility;
}): Promise<ProjectReceiptRecord | null> {
    const { data, error } = await apiPost<{ receipt?: any }>('/api/project-receipts', {
        receipt: {
            projectId: input.projectId,
            receiptNumber: input.receiptNumber,
            amount: Number(input.amount ?? 0),
            receivedDate: input.receivedDate ?? null,
            paymentMethodId: input.paymentMethodId ?? null,
            paymentMethod: input.paymentMethod ?? 'cash',
            referenceNumber: input.referenceNumber ?? null,
            notes: input.notes ?? null,
            visibilityStatus: input.visibilityStatus ?? 'internal',
        },
    });

    if (error || !data?.receipt) {
        console.warn('Failed to create project receipt', error);
        return null;
    }
    return mapReceiptRow(data.receipt);
}
export async function updateProjectReceipt(id: string, input: Partial<ProjectReceiptRecord> & { projectId?: string }): Promise<ProjectReceiptRecord | null> {
    const { data, error } = await apiPut<{ receipt?: any }>(`/api/project-receipts/${id}`, {
        receipt: {
            projectId: input.projectId,
            receiptNumber: input.receiptNumber,
            amount: input.amount,
            receivedDate: input.receivedDate,
            paymentMethodId: input.paymentMethodId,
            paymentMethod: input.paymentMethod,
            referenceNumber: input.referenceNumber,
            notes: input.notes,
            visibilityStatus: input.visibilityStatus,
        },
    });

    if (error || !data?.receipt) {
        console.warn('Failed to update project receipt', error);
        return null;
    }
    return mapReceiptRow(data.receipt);
}
export async function deleteProjectReceipt(id: string): Promise<boolean> {
    const { error } = await apiDelete<{ ok: boolean }>(`/api/project-receipts/${id}`);
    if (error) {
        console.warn('Failed to delete project receipt', error);
        return false;
    }
    return true;
}
