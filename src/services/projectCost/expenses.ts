import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import type { ServiceResult } from '@/services/serviceResult';
import { toServiceResult } from '@/services/serviceResult';
import { ProjectExpenseRecord, ProjectExpenseStatus, ProjectExpenseType, ProjectExpenseVisibility } from './types';

export function normalizeExpenseStatus(value: unknown): ProjectExpenseStatus {
    return value === 'unpaid' || value === 'partially_paid' || value === 'paid' || value === 'void'
        ? (value as ProjectExpenseStatus)
        : 'unpaid';
}
export function normalizeExpenseType(value: unknown): ProjectExpenseType {
    return value === 'supplier_bill' || value === 'direct' ? (value as ProjectExpenseType) : 'direct';
}
export function normalizeExpenseVisibility(value: unknown): ProjectExpenseVisibility {
    return value === 'internal' || value === 'published' ? (value as ProjectExpenseVisibility) : 'internal';
}
export function mapExpenseRow(row: any): ProjectExpenseRecord {
    const hasSupplierFields = Boolean(
        row?.supplier_name
        || row?.supplier_bill_number
        || row?.due_date
        || row?.supplier_id
        || row?.party_id
    );
    const project = row?.project ?? row?.projects ?? null;
    return {
        id: row.id,
        projectId: row.project_id,
        projectName: project?.name ?? '',
        projectNumber: project?.project_number ?? '',
        categoryId: row.category_id ?? null,
        category: row.category ?? 'General',
        description: row.description ?? 'Supplier expense',
        supplierPartyId: row.party_id ?? null,
        purchaseOrderId: row.purchase_order_id ?? null,
        supplierName: row.supplier_name ?? null,
        supplierBillNumber: row.supplier_bill_number ?? null,
        billDate: row.bill_date ?? null,
        dueDate: row.due_date ?? null,
        billAmount: Number(row.bill_amount ?? 0),
        gstAmount: Number(row.gst_amount ?? 0),
        gstClaim: row.gst_claim === true,
        expenseType: normalizeExpenseType(row.expense_type ?? (hasSupplierFields ? 'supplier_bill' : 'direct')),
        status: normalizeExpenseStatus(row.status),
        visibilityStatus: normalizeExpenseVisibility(row.visibility_status),
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        voidedAt: row.voided_at ?? null,
        paidAmount: row.paid_amount === undefined || row.paid_amount === null ? undefined : Number(row.paid_amount),
        outstandingAmount: row.outstanding_amount === undefined || row.outstanding_amount === null ? undefined : Number(row.outstanding_amount),
    };
}
/** Every expense of the company. An error is told, so a check that needs them all does not pass by mistake. */
export async function listAllProjectExpensesResult(): Promise<ServiceResult<ProjectExpenseRecord[]>> {
    const result = toServiceResult(await apiGet<{ expenses?: any[] }>('/api/project-expenses'));
    return result.ok ? { ok: true, data: (result.data?.expenses ?? []).map(mapExpenseRow), status: result.status } : result;
}
export async function listProjectExpenses(projectId?: string): Promise<ProjectExpenseRecord[]> {
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
    const { data, error } = await apiGet<{ expenses?: any[] }>(`/api/project-expenses${query}`);
    if (error || !data?.expenses) {
        console.warn('Failed to load project expenses', error);
        return [];
    }
    return data.expenses.map(mapExpenseRow);
}
export async function createProjectExpenseResult(input: {
    projectId: string;
    expenseType?: ProjectExpenseType;
    categoryId?: string | null;
    category?: string;
    description?: string;
    supplierPartyId?: string | null;
    purchaseOrderId?: string | null;
    supplierName?: string | null;
    supplierBillNumber?: string | null;
    billDate?: string | null;
    dueDate?: string | null;
    billAmount: number;
    gstAmount?: number;
    gstClaim?: boolean;
    status?: ProjectExpenseStatus;
    visibilityStatus?: ProjectExpenseVisibility;
}): Promise<ServiceResult<ProjectExpenseRecord>> {
    const base = toServiceResult(await apiPost<{ expense?: any }>('/api/project-expenses', {
        expense: {
            projectId: input.projectId,
            expenseType: input.expenseType ?? 'direct',
            categoryId: input.categoryId ?? null,
            category: input.category ?? 'General',
            description: input.description ?? 'Supplier expense',
            supplierPartyId: input.supplierPartyId ?? null,
            purchaseOrderId: input.purchaseOrderId ?? undefined,
            supplierName: input.supplierName ?? null,
            supplierBillNumber: input.supplierBillNumber ?? null,
            billDate: input.billDate ?? null,
            dueDate: input.dueDate ?? null,
            billAmount: Number(input.billAmount ?? 0),
            gstAmount: input.gstAmount,
            gstClaim: input.gstClaim,
            status: input.status ?? 'unpaid',
            visibilityStatus: input.visibilityStatus ?? 'internal',
        },
    }));

    if (!base.ok || !base.data?.expense) {
        console.warn('Failed to create project expense', base.ok ? undefined : base.error);
        return {
            ok: false,
            error: base.ok ? 'We could not create this expense right now. Please try again.' : base.error,
            status: base.status,
        };
    }

    return { ok: true, data: mapExpenseRow(base.data.expense), status: base.status };
}
export async function createProjectExpense(input: {
    projectId: string;
    expenseType?: ProjectExpenseType;
    categoryId?: string | null;
    category?: string;
    description?: string;
    supplierPartyId?: string | null;
    purchaseOrderId?: string | null;
    supplierName?: string | null;
    supplierBillNumber?: string | null;
    billDate?: string | null;
    dueDate?: string | null;
    billAmount: number;
    gstAmount?: number;
    gstClaim?: boolean;
    status?: ProjectExpenseStatus;
    visibilityStatus?: ProjectExpenseVisibility;
}): Promise<ProjectExpenseRecord | null> {
    const result = await createProjectExpenseResult(input);
    return result.ok ? result.data : null;
}
export async function updateProjectExpenseResult(id: string, input: Partial<ProjectExpenseRecord> & { projectId?: string }): Promise<ServiceResult<ProjectExpenseRecord>> {
    const base = toServiceResult(await apiPut<{ expense?: any }>(`/api/project-expenses/${id}`, {
        expense: {
            projectId: input.projectId,
            expenseType: input.expenseType,
            categoryId: input.categoryId,
            category: input.category,
            description: input.description,
            supplierPartyId: input.supplierPartyId,
            supplierName: input.supplierName,
            supplierBillNumber: input.supplierBillNumber,
            billDate: input.billDate,
            dueDate: input.dueDate,
            billAmount: input.billAmount,
            gstAmount: input.gstAmount,
            gstClaim: input.gstClaim,
            status: input.status,
            visibilityStatus: input.visibilityStatus,
        },
    }));

    if (!base.ok || !base.data?.expense) {
        console.warn('Failed to update project expense', base.ok ? undefined : base.error);
        return {
            ok: false,
            error: base.ok ? 'We could not update this expense right now. Please try again.' : base.error,
            status: base.status,
        };
    }

    return { ok: true, data: mapExpenseRow(base.data.expense), status: base.status };
}
export async function updateProjectExpense(id: string, input: Partial<ProjectExpenseRecord> & { projectId?: string }): Promise<ProjectExpenseRecord | null> {
    const result = await updateProjectExpenseResult(id, input);
    return result.ok ? result.data : null;
}
export async function deleteProjectExpense(id: string, reason?: string): Promise<boolean> {
    const result = await deleteProjectExpenseResult(id, reason);
    return result.ok;
}
export async function deleteProjectExpenseResult(id: string, reason?: string): Promise<ServiceResult<true>> {
    const base = toServiceResult(await apiDelete<{ ok: boolean }>(`/api/project-expenses/${id}`, reason ? { reason } : undefined));
    if (!base.ok) {
        console.warn('Failed to delete project expense', base.error);
        return { ok: false, error: base.error, status: base.status };
    }
    return { ok: true, data: true, status: base.status };
}
