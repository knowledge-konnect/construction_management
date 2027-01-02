import { supabaseAdmin } from '../auth.js';
import type { VoidActor } from '../dbConflict.js';
import { fetchAllRows } from '../fetchAll.js';
import { pageBounds, type PageRequest } from '../pagination.js';
import { normalizeProjectExpenseStatus, normalizeProjectExpenseType, normalizeProjectExpenseVisibility } from './normalizers.js';
import { ProjectExpenseType } from './types.js';
import { billGstError, expenseRuleError } from './projectRules.js';
import { hasBillGst } from './billGst.js';
import { applyExpenseChange, readReason } from './expenseAudit.js';

function expenseError(message: string, statusCode = 400) {
    const error: any = new Error(message);
    error.statusCode = statusCode;
    return error;
}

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
const EXPENSE_LIST_SELECT = '*, projects!project_id(id, project_number, name, company_id)';
function withExpenseProject(row: any) {
    return { ...row, project: Array.isArray(row.projects) ? row.projects[0] ?? null : row.projects ?? null };
}
export async function listProjectExpensesForCompany(companyId: string, projectId?: string | null, paging?: PageRequest | null) {
    let projectIds: string[] = [];

    if (!projectId && !paging) {
        // Whole company, unpaged: filter by the expense's own company_id and read every row.
        const rows = await fetchAllRows((from, to) => supabaseAdmin
            .from('project_expenses')
            .select(EXPENSE_LIST_SELECT, { count: 'exact' })
            .eq('company_id', companyId)
            .order('bill_date', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to));
        return rows.map(withExpenseProject);
    }

    // Every read below is limited to the company's own expenses, so the project needs no check of its own first.
    if (projectId) projectIds = [projectId];

    if (!paging) {
        const rows = await fetchAllRows((from, to) => supabaseAdmin
            .from('project_expenses')
            .select(EXPENSE_LIST_SELECT, { count: 'exact' })
            .eq('company_id', companyId)
            .in('project_id', projectIds)
            .order('bill_date', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to));
        return rows.map(withExpenseProject);
    }

    const { from, to } = pageBounds(paging);
    let pagedQuery = supabaseAdmin
        .from('project_expenses')
        .select(EXPENSE_LIST_SELECT, { count: 'exact' })
        .eq('company_id', companyId);
    if (projectId) pagedQuery = pagedQuery.in('project_id', projectIds);
    const { data, error, count } = await pagedQuery
        .order('bill_date', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to);
    if (error) throw error;
    paging.total = count ?? 0;
    return (data ?? []).map(withExpenseProject);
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
        .select('*')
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
    if (data.applies_to === 'company') {
        const err: any = new Error('Selected category is for office & general expenses, not project expenses.');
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

    const expenseType = inferProjectExpenseType(payload);
    const ruleError = expenseRuleError({ billAmount: payload?.billAmount, status: payload?.status, billDate: payload?.billDate, dueDate: payload?.dueDate, expenseType }, { creating: true });
    if (ruleError) throw expenseError(ruleError);
    const gstError = billGstError(payload?.gstAmount, payload?.billAmount);
    if (gstError) throw expenseError(gstError);
    if (Number(payload?.gstAmount) > 0 && !(await hasBillGst())) throw expenseError('GST on bills is not ready yet. Save this bill without it.', 409);

    const expensePayload = {
        project_id: projectId,
        company_id: companyId,
        expense_type: expenseType,
        category_id: categoryId,
        category: String(payload?.category ?? '').trim() || 'General',
        description: String(payload?.description ?? '').trim() || 'Supplier expense',
        supplier_id: supplierId,
        party_id: supplierPartyId ?? null,
        // Left out when there is none, so bills also save on a database without migration 0058.
        ...(payload?.purchaseOrderId && expenseType === 'supplier_bill' ? { purchase_order_id: payload.purchaseOrderId } : {}),
        // Left out when there is none, so bills also save on a database without migration 0062.
        ...(Number(payload?.gstAmount) > 0 ? { gst_amount: Number(payload.gstAmount), gst_claim: payload.gstClaim === true } : {}),
        supplier_name: String(payload?.supplierName ?? supplierParty?.name ?? supplier?.name ?? '').trim() || null,
        supplier_bill_number: payload?.supplierBillNumber ?? null,
        bill_date: payload?.billDate ?? null,
        due_date: payload?.dueDate ?? null,
        bill_amount: Number(payload?.billAmount ?? 0),
        // A supplier bill starts unpaid: paid and part-paid come from the payments recorded against it.
        status: expenseType === 'supplier_bill' ? 'unpaid' : normalizeProjectExpenseStatus(payload?.status ?? 'unpaid'),
        visibility_status: normalizeProjectExpenseVisibility(payload?.visibilityStatus ?? 'internal'),
        created_by: userId,
    };

    const { after } = await applyExpenseChange({
        companyId,
        actorId: userId,
        entity: 'project_expense',
        action: 'create',
        values: expensePayload,
    });
    return (await getProjectExpenseRowById(after.id as string)) ?? after;
}
/**
 * The photos of a bill go with it to its new project. The database keeps a photo in the project of its expense, so they
 * are let go first and tied again after the change. When the change is refused, they are tied to the old project again.
 */
async function moveWithBillPhotos(expenseId: string, from: string, to: string, change: () => Promise<unknown>) {
    const { data, error } = await supabaseAdmin.from('project_attachments').select('id').eq('expense_id', expenseId);
    if (error) throw error;
    const ids = (data ?? []).map((row: any) => String(row.id));
    if (ids.length === 0) return void (await change());
    const tie = async (values: Record<string, unknown>) => {
        const { error: tieError } = await supabaseAdmin.from('project_attachments').update(values).in('id', ids);
        if (tieError) throw tieError;
    };
    await tie({ expense_id: null });
    try {
        await change();
    } catch (err) {
        await tie({ project_id: from, expense_id: expenseId });
        throw err;
    }
    await tie({ project_id: to, expense_id: expenseId });
}
export async function updateProjectExpenseRow(id: string, companyId: string, payload: any, actorId?: string | null) {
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
        throw expenseError('A cancelled bill cannot be edited.', 409);
    }
    const requestedType = payload.expenseType !== undefined || payload.expense_type !== undefined
        ? normalizeProjectExpenseType(payload.expenseType ?? payload.expense_type)
        : null;
    const typeChanged = requestedType !== null && requestedType !== existing.expense_type;
    if (typeChanged) {
        // Any payment record, voided or not, is history that belongs to the current type: do not reinterpret it.
        const { count, error: paymentCountError } = await supabaseAdmin
            .from('project_expense_payments')
            .select('id', { count: 'exact', head: true })
            .eq('project_expense_id', id);
        if (paymentCountError) throw paymentCountError;
        if ((count ?? 0) > 0) {
            throw expenseError('The type of an expense that has payment records cannot be changed.', 409);
        }
    }
    const effectiveType = requestedType ?? existing.expense_type;
    const ruleError = expenseRuleError({
        billAmount: payload.billAmount,
        // A type change resets the status to unpaid, so a status sent with it is not validated against the old state.
        status: typeChanged ? undefined : payload.status,
        billDate: payload.billDate,
        dueDate: payload.dueDate,
        currentBillDate: existing.bill_date,
        currentDueDate: existing.due_date,
        expenseType: effectiveType,
        currentStatus: existing.status,
    }, { creating: false });
    if (ruleError) throw expenseError(ruleError);
    if (payload.billAmount !== undefined) {
        const { data: paidRows, error: paidError } = await supabaseAdmin
            .from('project_expense_payments')
            .select('amount, voided_at')
            .eq('project_expense_id', id);
        if (paidError) throw paidError;
        const paid = (paidRows ?? []).filter((row: any) => !row.voided_at).reduce((sum: number, row: any) => sum + Number(row.amount ?? 0), 0);
        if (Number(payload.billAmount) + 0.0001 < paid) {
            throw expenseError(`Bill amount cannot be less than the ${paid} already paid against it.`);
        }
    }

    const updates: Record<string, unknown> = {};
    if (payload.category !== undefined) updates.category = String(payload.category ?? '').trim() || 'General';
    if (payload.categoryId !== undefined || payload.category_id !== undefined) {
        const nextCategoryId = payload.categoryId ?? payload.category_id ?? null;
        await validateExpenseCategoryForCompany(companyId, nextCategoryId);
        updates.category_id = nextCategoryId;
    }
    if (payload.description !== undefined) updates.description = String(payload.description ?? '').trim() || 'Supplier expense';
    if (typeChanged) updates.expense_type = requestedType;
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
    const gstError = billGstError(payload.gstAmount ?? existing.gst_amount, payload.billAmount ?? existing.bill_amount);
    if (gstError) throw expenseError(gstError);
    if (Number(payload?.gstAmount) > 0 && !(await hasBillGst())) throw expenseError('GST on bills is not ready yet. Save this bill without it.', 409);
    if (payload.gstAmount !== undefined && Number(payload.gstAmount ?? 0) !== Number(existing.gst_amount ?? 0)) updates.gst_amount = Number(payload.gstAmount ?? 0);
    if (payload.gstClaim !== undefined && (payload.gstClaim === true) !== (existing.gst_claim === true)) updates.gst_claim = payload.gstClaim === true;
    // For a supplier bill the status follows its payments (recomputed below), so a manual status is only kept on direct expenses.
    if (typeChanged) updates.status = 'unpaid';
    else if (payload.status !== undefined && existing.expense_type !== 'supplier_bill') updates.status = normalizeProjectExpenseStatus(payload.status);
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

    if (Object.keys(updates).length === 0) return existing;

    // Edits need no reason (a reason sent with one is kept in the audit row). The status of a supplier bill
    // is recomputed inside the same database call when its amount changes.
    const change = () => applyExpenseChange({
        companyId,
        actorId,
        entity: 'project_expense',
        action: 'update',
        entityId: id,
        values: updates,
        reason: readReason(payload.reason),
    });
    if (updates.project_id && updates.project_id !== existing.project_id) await moveWithBillPhotos(id, existing.project_id, String(updates.project_id), change);
    else await change();
    return (await getProjectExpenseRowById(id)) ?? existing;
}
export async function voidProjectExpenseRow(id: string, companyId: string, actor?: VoidActor) {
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

    const reason = readReason(actor?.reason);
    if (!reason) {
        const error: any = new Error('Give a reason for cancelling this expense.');
        error.statusCode = 400;
        throw error;
    }

    await applyExpenseChange({
        companyId,
        actorId: actor?.userId ?? null,
        entity: 'project_expense',
        action: 'void',
        entityId: id,
        reason,
    });
}
