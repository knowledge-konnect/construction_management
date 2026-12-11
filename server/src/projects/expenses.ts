import { supabaseAdmin } from '../auth.js';
import { pageBounds, type PageRequest } from '../pagination.js';
import { normalizeProjectExpenseStatus, normalizeProjectExpenseType, normalizeProjectExpenseVisibility } from './normalizers.js';
import { ProjectExpenseType } from './types.js';

export function inferProjectExpenseType(payload: any): ProjectExpenseType {
    if (payload?.expenseType !== undefined || payload?.expense_type !== undefined) {
        return normalizeProjectExpenseType(payload?.expenseType ?? payload?.expense_type);
    }

    const hasSupplierFields = Boolean(
        payload?.supplierId
        || payload?.supplier_id
        || payload?.supplierPartyId
        || payload?.supplier_party_id
        || String(payload?.supplierName ?? '').trim()
        || String(payload?.supplierBillNumber ?? '').trim()
        || payload?.dueDate
        || payload?.due_date
    );

    return hasSupplierFields ? 'supplier_bill' : 'direct';
}
export async function listProjectExpensesForCompany(companyId: string, projectId?: string | null, paging?: PageRequest | null) {
    let projectIds: string[] = [];

    if (projectId) {
        const { data, error } = await supabaseAdmin
            .from('projects')
            .select('id')
            .eq('id', projectId)
            .eq('company_id', companyId)
            .maybeSingle();

        if (error) throw error;
        if (!data) return [];
        projectIds = [data.id];
    } else {
        const { data, error } = await supabaseAdmin
            .from('projects')
            .select('id')
            .eq('company_id', companyId);

        if (error) throw error;
        projectIds = (data ?? []).map((row) => row.id);
        if (projectIds.length === 0) return [];
    }

    let expenseQuery = supabaseAdmin
        .from('project_expenses')
        .select('*, projects!project_id(id, project_number, name, company_id)', paging ? { count: 'exact' } : undefined)
        .in('project_id', projectIds)
        .order('bill_date', { ascending: false })
        .order('id', { ascending: true });

    if (paging) {
        const { from, to } = pageBounds(paging);
        expenseQuery = expenseQuery.range(from, to);
    }

    const { data, error, count } = await expenseQuery;
    if (error) throw error;
    if (paging) paging.total = count ?? 0;
    return (data ?? []).map((row) => ({
        ...row,
        project: Array.isArray(row.projects) ? row.projects[0] ?? null : row.projects ?? null,
    }));
}
export async function getProjectExpenseRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('project_expenses')
        .select('*, projects!project_id(id, project_number, name, company_id)')
        .eq('id', id)
        .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
        ...data,
        project: Array.isArray(data.projects) ? data.projects[0] ?? null : data.projects ?? null,
    };
}
export async function validateExpenseCategoryForCompany(companyId: string, categoryId: string | null | undefined) {
    if (!categoryId) return null;

    const { data, error } = await supabaseAdmin
        .from('expense_categories')
        .select('id, company_id, is_active')
        .eq('id', categoryId)
        .maybeSingle();

    if (error) throw error;
    if (!data) {
        const err: any = new Error('Selected expense category could not be found.');
        err.statusCode = 404;
        throw err;
    }
    if (data.is_active === false) {
        const err: any = new Error('Selected expense category is inactive.');
        err.statusCode = 400;
        throw err;
    }
    if (data.company_id && data.company_id !== companyId) {
        const err: any = new Error('Selected expense category belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }

    return data;
}
export async function validateSupplierForCompany(companyId: string, supplierId: string | null | undefined) {
    if (!supplierId) return null;

    const { data, error } = await supabaseAdmin
        .from('suppliers')
        .select('id, company_id, name')
        .eq('id', supplierId)
        .maybeSingle();

    if (error) throw error;
    if (!data) {
        const err: any = new Error('Selected supplier could not be found.');
        err.statusCode = 404;
        throw err;
    }
    if (data.company_id !== companyId) {
        const err: any = new Error('Selected supplier belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }

    return data;
}
export async function validateSupplierPartyForCompany(companyId: string, supplierPartyId: string | null | undefined) {
    if (!supplierPartyId) return null;

    const { data, error } = await supabaseAdmin
        .from('parties')
        .select('id, company_id, name, is_supplier, is_active, is_deleted')
        .eq('id', supplierPartyId)
        .maybeSingle();

    if (error) throw error;
    if (!data) {
        const err: any = new Error('Selected supplier contact could not be found.');
        err.statusCode = 404;
        throw err;
    }
    if (data.company_id !== companyId) {
        const err: any = new Error('Selected supplier contact belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }
    if (!data.is_supplier || !data.is_active || data.is_deleted) {
        const err: any = new Error('Selected contact is not an active supplier for this company.');
        err.statusCode = 400;
        throw err;
    }

    return data;
}
export async function createProjectExpenseForProject(projectId: string, companyId: string, payload: any, userId: string) {
    const project = await supabaseAdmin
        .from('projects')
        .select('id, company_id')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (project.error) throw project.error;
    if (!project.data) {
        const error: any = new Error('Project not found for this company.');
        error.statusCode = 404;
        throw error;
    }

    const categoryId = payload?.categoryId ?? payload?.category_id ?? null;
    const supplierId = payload?.supplierId ?? payload?.supplier_id ?? null;
    const supplierPartyId = payload?.supplierPartyId ?? payload?.supplier_party_id ?? null;
    const supplierParty = supplierPartyId ? await validateSupplierPartyForCompany(companyId, supplierPartyId) : null;
    const supplier = supplierParty ? null : await validateSupplierForCompany(companyId, supplierId);
    await validateExpenseCategoryForCompany(companyId, categoryId);

    const expensePayload = {
        project_id: projectId,
        company_id: companyId,
        expense_type: inferProjectExpenseType(payload),
        category_id: categoryId,
        category: String(payload?.category ?? '').trim() || 'General',
        description: String(payload?.description ?? '').trim() || 'Supplier expense',
        supplier_id: supplierId,
        party_id: supplierPartyId ?? null,
        supplier_name: String(payload?.supplierName ?? supplierParty?.name ?? supplier?.name ?? '').trim() || null,
        supplier_bill_number: payload?.supplierBillNumber ?? null,
        bill_date: payload?.billDate ?? null,
        due_date: payload?.dueDate ?? null,
        bill_amount: Number(payload?.billAmount ?? 0),
        status: normalizeProjectExpenseStatus(payload?.status ?? 'unpaid'),
        visibility_status: normalizeProjectExpenseVisibility(payload?.visibilityStatus ?? 'internal'),
        created_by: userId,
    };

    const { data, error } = await supabaseAdmin
        .from('project_expenses')
        .insert(expensePayload)
        .select('*, projects!project_id(id, project_number, name, company_id)')
        .single();

    if (error) throw error;
    return {
        ...data,
        project: Array.isArray(data.projects) ? data.projects[0] ?? null : data.projects ?? null,
    };
}
export async function updateProjectExpenseRow(id: string, companyId: string, payload: any) {
    const existing = await getProjectExpenseRowById(id);
    if (!existing) {
        const error: any = new Error('Expense not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This expense belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    const updates: Record<string, unknown> = {};
    if (payload.category !== undefined) updates.category = String(payload.category ?? '').trim() || 'General';
    if (payload.categoryId !== undefined || payload.category_id !== undefined) {
        const nextCategoryId = payload.categoryId ?? payload.category_id ?? null;
        await validateExpenseCategoryForCompany(companyId, nextCategoryId);
        updates.category_id = nextCategoryId;
    }
    if (payload.description !== undefined) updates.description = String(payload.description ?? '').trim() || 'Supplier expense';
    if (payload.expenseType !== undefined || payload.expense_type !== undefined) {
        updates.expense_type = normalizeProjectExpenseType(payload.expenseType ?? payload.expense_type);
    }
    if (payload.supplierPartyId !== undefined || payload.supplier_party_id !== undefined) {
        const nextSupplierPartyId = payload.supplierPartyId ?? payload.supplier_party_id ?? null;
        const nextSupplierParty = await validateSupplierPartyForCompany(companyId, nextSupplierPartyId);
        updates.party_id = nextSupplierPartyId;
        if (payload.supplierName === undefined && nextSupplierParty) updates.supplier_name = nextSupplierParty.name ?? null;
    }
    if (payload.supplierId !== undefined || payload.supplier_id !== undefined) {
        const nextSupplierId = payload.supplierId ?? payload.supplier_id ?? null;
        const nextSupplier = await validateSupplierForCompany(companyId, nextSupplierId);
        updates.supplier_id = nextSupplierId;
        if (payload.supplierName === undefined && nextSupplier) updates.supplier_name = nextSupplier.name ?? null;
    }
    if (payload.supplierName !== undefined) updates.supplier_name = payload.supplierName ?? null;
    if (payload.supplierBillNumber !== undefined) updates.supplier_bill_number = payload.supplierBillNumber ?? null;
    if (payload.billDate !== undefined) updates.bill_date = payload.billDate ?? null;
    if (payload.dueDate !== undefined) updates.due_date = payload.dueDate ?? null;
    if (payload.billAmount !== undefined) updates.bill_amount = Number(payload.billAmount ?? 0);
    if (payload.status !== undefined) updates.status = normalizeProjectExpenseStatus(payload.status);
    if (payload.visibilityStatus !== undefined) updates.visibility_status = normalizeProjectExpenseVisibility(payload.visibilityStatus);
    if (payload.projectId !== undefined && payload.projectId) {
        const { data: project } = await supabaseAdmin
            .from('projects')
            .select('id, company_id')
            .eq('id', payload.projectId)
            .eq('company_id', companyId)
            .maybeSingle();
        if (!project) {
            const error: any = new Error('Selected project is not valid for this company.');
            error.statusCode = 400;
            throw error;
        }
        updates.project_id = payload.projectId;
    }

    const { data, error } = await supabaseAdmin
        .from('project_expenses')
        .update(updates)
        .eq('id', id)
        .select('*, projects!project_id(id, project_number, name, company_id)')
        .single();

    if (error) throw error;
    return {
        ...data,
        project: Array.isArray(data.projects) ? data.projects[0] ?? null : data.projects ?? null,
    };
}
export async function voidProjectExpenseRow(id: string, companyId: string) {
    const existing = await getProjectExpenseRowById(id);
    if (!existing) {
        const error: any = new Error('Expense not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This expense belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }
    if (existing.status === 'void' || existing.voided_at) {
        return;
    }

    const { error } = await supabaseAdmin
        .from('project_expenses')
        .update({
            status: 'void',
            voided_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        })
        .eq('id', id);

    if (error) throw error;
}
