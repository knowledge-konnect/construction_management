import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import type { ServiceResult } from '@/services/serviceResult';
import { toServiceResult } from '@/services/serviceResult';

// Company expenses: overhead not tied to any project (rent, salaries, utilities...). Owner/admin only.
// Kept out of every project figure; see BUSINESS_RULES.md.

export type CompanyExpenseStatus = 'unpaid' | 'paid' | 'void';
export type CompanyExpensePaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other';

export interface CompanyExpenseRecord {
    id: string;
    categoryId: string | null;
    category: string;
    description: string;
    vendorName: string | null;
    referenceNumber: string | null;
    amount: number;
    expenseDate: string;
    status: CompanyExpenseStatus;
    paidDate: string | null;
    paymentMethod: CompanyExpensePaymentMethod | null;
    paymentMethodId: string | null;
    notes: string | null;
    voidedAt: string | null;
    voidReason: string | null;
    createdAt?: string;
    updatedAt?: string;
}

export interface CompanyExpenseCategory {
    id: string;
    code: string;
    name: string;
    companyId: string | null;
}

export interface CompanyExpenseSummary {
    total: number;
    paid: number;
    unpaid: number;
}

export interface CompanyExpenseInput {
    categoryId?: string | null;
    category?: string;
    description?: string;
    vendorName?: string | null;
    referenceNumber?: string | null;
    amount?: number;
    expenseDate?: string;
    status?: 'paid' | 'unpaid';
    paidDate?: string | null;
    paymentMethod?: CompanyExpensePaymentMethod | null;
    paymentMethodId?: string | null;
    notes?: string | null;
    /** Required when cancelling, and when changing an expense that is already paid. */
    reason?: string;
}

export function mapCompanyExpenseRow(row: any): CompanyExpenseRecord {
    return {
        id: row.id,
        categoryId: row.category_id ?? null,
        category: row.category ?? '',
        description: row.description ?? '',
        vendorName: row.vendor_name ?? null,
        referenceNumber: row.reference_number ?? null,
        amount: Number(row.amount ?? 0),
        expenseDate: row.expense_date ?? '',
        status: (row.status ?? 'unpaid') as CompanyExpenseStatus,
        paidDate: row.paid_date ?? null,
        paymentMethod: row.payment_method ?? null,
        paymentMethodId: row.payment_method_id ?? null,
        notes: row.notes ?? null,
        voidedAt: row.voided_at ?? null,
        voidReason: row.void_reason ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
    };
}

export async function listCompanyExpensesResult(filters: { from?: string; to?: string; status?: string; includeVoid?: boolean } = {}): Promise<ServiceResult<{ expenses: CompanyExpenseRecord[]; summary: CompanyExpenseSummary }>> {
    const params = new URLSearchParams();
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    if (filters.status) params.set('status', filters.status);
    if (filters.includeVoid) params.set('includeVoid', 'true');
    const query = params.toString();
    const base = toServiceResult(await apiGet<{ expenses?: any[]; summary?: CompanyExpenseSummary }>(`/api/company-expenses${query ? `?${query}` : ''}`));
    if (!base.ok) return base;
    return {
        ok: true,
        status: base.status,
        data: {
            expenses: (base.data.expenses ?? []).map(mapCompanyExpenseRow),
            summary: base.data.summary ?? { total: 0, paid: 0, unpaid: 0 },
        },
    };
}

export async function listCompanyExpenseCategories(): Promise<CompanyExpenseCategory[]> {
    const { data, error } = await apiGet<{ categories?: any[] }>('/api/company-expenses/categories');
    if (error || !data?.categories) return [];
    return data.categories.map((row) => ({ id: row.id, code: row.code, name: row.name, companyId: row.company_id ?? null }));
}

export async function createCompanyExpenseResult(input: CompanyExpenseInput): Promise<ServiceResult<CompanyExpenseRecord>> {
    const base = toServiceResult(await apiPost<{ expense?: any }>('/api/company-expenses', { expense: input }));
    if (!base.ok) return base;
    if (!base.data?.expense) return { ok: false, error: 'We could not save this expense right now. Please try again.', status: base.status };
    return { ok: true, data: mapCompanyExpenseRow(base.data.expense), status: base.status };
}

export async function updateCompanyExpenseResult(id: string, input: CompanyExpenseInput): Promise<ServiceResult<CompanyExpenseRecord>> {
    const base = toServiceResult(await apiPut<{ expense?: any }>(`/api/company-expenses/${id}`, { expense: input }));
    if (!base.ok) return base;
    if (!base.data?.expense) return { ok: false, error: 'We could not update this expense right now. Please try again.', status: base.status };
    return { ok: true, data: mapCompanyExpenseRow(base.data.expense), status: base.status };
}

export async function cancelCompanyExpenseResult(id: string, reason: string): Promise<ServiceResult<true>> {
    const base = toServiceResult(await apiDelete<{ ok: boolean }>(`/api/company-expenses/${id}`, { reason }));
    if (!base.ok) return base;
    return { ok: true, data: true, status: base.status };
}
