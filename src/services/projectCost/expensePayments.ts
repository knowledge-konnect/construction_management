import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import type { ServiceResult } from '@/services/serviceResult';
import { toServiceResult } from '@/services/serviceResult';
import { normalizeReceiptPaymentMethod } from './shared';
import { ProjectExpensePaymentRecord, ProjectReceiptPaymentMethod } from './types';

export function mapExpensePaymentRow(row: any): ProjectExpensePaymentRecord {
    return {
        id: row.id,
        projectExpenseId: row.project_expense_id,
        amount: Number(row.amount ?? 0),
        paymentDate: row.payment_date ?? null,
        paymentMethodId: row.payment_method_id ?? null,
        paymentMethod: normalizeReceiptPaymentMethod(row.payment_method),
        referenceNumber: row.reference_number ?? null,
        notes: row.notes ?? null,
        voidedAt: row.voided_at ?? null,
        voidReason: row.void_reason ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
    };
}
export async function listProjectExpensePayments(projectExpenseId: string): Promise<ProjectExpensePaymentRecord[]> {
    const { data, error } = await apiGet<{ payments?: any[] }>(`/api/project-expense-payments?projectExpenseId=${encodeURIComponent(projectExpenseId)}`);
    if (error || !data?.payments) {
        console.warn('Failed to load project expense payments', error);
        return [];
    }
    return data.payments.map(mapExpensePaymentRow);
}
export async function createProjectExpensePaymentResult(input: {
    projectExpenseId: string;
    amount: number;
    paymentDate?: string | null;
    paymentMethodId?: string | null;
    paymentMethod?: ProjectReceiptPaymentMethod;
    referenceNumber?: string | null;
    notes?: string | null;
}): Promise<ServiceResult<ProjectExpensePaymentRecord>> {
    const base = toServiceResult(await apiPost<{ payment?: any }>('/api/project-expense-payments', {
        payment: {
            projectExpenseId: input.projectExpenseId,
            amount: Number(input.amount ?? 0),
            paymentDate: input.paymentDate ?? null,
            paymentMethodId: input.paymentMethodId ?? null,
            paymentMethod: input.paymentMethod ?? 'cash',
            referenceNumber: input.referenceNumber ?? null,
            notes: input.notes ?? null,
        },
    }));

    if (!base.ok || !base.data?.payment) {
        console.warn('Failed to create project expense payment', base.ok ? undefined : base.error);
        return {
            ok: false,
            error: base.ok ? 'We could not record this supplier payment right now. Please try again.' : base.error,
            status: base.status,
        };
    }

    return { ok: true, data: mapExpensePaymentRow(base.data.payment), status: base.status };
}
export async function createProjectExpensePayment(input: {
    projectExpenseId: string;
    amount: number;
    paymentDate?: string | null;
    paymentMethodId?: string | null;
    paymentMethod?: ProjectReceiptPaymentMethod;
    referenceNumber?: string | null;
    notes?: string | null;
}): Promise<ProjectExpensePaymentRecord | null> {
    const result = await createProjectExpensePaymentResult(input);
    return result.ok ? result.data : null;
}
/** `reason` is required by the server whenever a recorded payment is changed. */
export async function updateProjectExpensePayment(id: string, input: Partial<ProjectExpensePaymentRecord>, reason?: string): Promise<ProjectExpensePaymentRecord | null> {
    const { data, error } = await apiPut<{ payment?: any }>(`/api/project-expense-payments/${id}`, {
        payment: {
            amount: input.amount,
            paymentDate: input.paymentDate,
            paymentMethodId: input.paymentMethodId,
            paymentMethod: input.paymentMethod,
            referenceNumber: input.referenceNumber,
            notes: input.notes,
            reason,
        },
    });

    if (error || !data?.payment) {
        console.warn('Failed to update project expense payment', error);
        return null;
    }
    return mapExpensePaymentRow(data.payment);
}
export async function deleteProjectExpensePayment(id: string, reason?: string): Promise<boolean> {
    const { error } = await apiDelete<{ ok: boolean }>(`/api/project-expense-payments/${id}`, reason ? { reason } : undefined);
    if (error) {
        console.warn('Failed to delete project expense payment', error);
        return false;
    }
    return true;
}
/** Changes a recorded supplier payment. The server requires a reason and refuses voided payments (409). */
export async function updateProjectExpensePaymentResult(
    id: string,
    input: Partial<Pick<ProjectExpensePaymentRecord, 'amount' | 'paymentDate' | 'paymentMethodId' | 'paymentMethod' | 'referenceNumber' | 'notes'>>,
    reason: string,
): Promise<ServiceResult<ProjectExpensePaymentRecord>> {
    const base = toServiceResult(await apiPut<{ payment?: any }>(`/api/project-expense-payments/${id}`, {
        payment: { ...input, reason },
    }));
    if (!base.ok || !base.data?.payment) {
        return {
            ok: false,
            error: base.ok ? 'We could not update this payment right now. Please try again.' : base.error,
            status: base.status,
        };
    }
    return { ok: true, data: mapExpensePaymentRow(base.data.payment), status: base.status };
}
/** Cancels (voids) a supplier payment. A reason is required; the payment stays in the history. */
export async function deleteProjectExpensePaymentResult(id: string, reason: string): Promise<ServiceResult<true>> {
    const base = toServiceResult(await apiDelete<{ ok: boolean }>(`/api/project-expense-payments/${id}`, { reason }));
    if (!base.ok) return { ok: false, error: base.error, status: base.status };
    return { ok: true, data: true, status: base.status };
}
