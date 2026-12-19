import { supabaseAdmin } from '../auth.js';
import type { VoidActor } from '../dbConflict.js';
import { applyExpenseChange, readReason } from './expenseAudit.js';
import { getProjectExpenseRowById } from './expenses.js';
import { normalizeProjectReceiptPaymentMethod } from './normalizers.js';

export async function validatePaymentMethodForCompany(companyId: string, paymentMethodId: string | null | undefined, paymentMethod: unknown) {
    const normalized = normalizeProjectReceiptPaymentMethod(paymentMethod ?? 'cash');

    if (paymentMethodId) {
        const { data, error } = await supabaseAdmin
            .from('payment_methods')
            .select('id, company_id, is_active, code')
            .eq('id', paymentMethodId)
            .maybeSingle();

        if (error) throw error;
        if (!data) {
            const err: any = new Error('Selected payment method could not be found.');
            err.statusCode = 404;
            throw err;
        }
        if (!data.is_active) {
            const err: any = new Error('Selected payment method is inactive.');
            err.statusCode = 400;
            throw err;
        }
        if (data.company_id && data.company_id !== companyId) {
            const err: any = new Error('Selected payment method belongs to a different company.');
            err.statusCode = 403;
            throw err;
        }
        if (data.code && String(data.code).trim() && normalized !== String(data.code).trim()) {
            const err: any = new Error('Selected payment method does not match the payment type.');
            err.statusCode = 400;
            throw err;
        }
    }

    return normalized;
}
/** A payment date as YYYY-MM-DD; today when none is given. The column is NOT NULL, so null is never sent. */
export function normalizePaymentDate(value: unknown): string {
    if (value === undefined || value === null || value === '') return new Date().toISOString().slice(0, 10);
    const text = String(value).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) {
        const error: any = new Error('Enter a valid payment date.');
        error.statusCode = 400;
        throw error;
    }
    return text;
}
export async function getProjectExpenseOutstandingAmount(expenseId: string): Promise<number> {
    const expense = await getProjectExpenseRowById(expenseId);
    if (!expense) {
        const err: any = new Error('Supplier bill not found.');
        err.statusCode = 404;
        throw err;
    }

    const { data: payments, error } = await supabaseAdmin
        .from('project_expense_payments')
        .select('amount, voided_at')
        .eq('project_expense_id', expenseId);

    if (error) throw error;

    const paid = (payments ?? [])
        .filter((row: any) => !row.voided_at)
        .reduce((sum: number, row: any) => sum + Number(row.amount ?? 0), 0);

    return Math.max(0, Number(expense.bill_amount ?? 0) - paid);
}
export async function listProjectExpensePaymentsForExpense(expenseId: string, companyId: string) {
    const expense = await getProjectExpenseRowById(expenseId);
    if (!expense) return [];
    if (expense.project?.company_id !== companyId) return [];

    const { data, error } = await supabaseAdmin
        .from('project_expense_payments')
        .select('*')
        .eq('project_expense_id', expenseId)
        .order('payment_date', { ascending: false });
    if (error) throw error;
    return data ?? [];
}
export async function getProjectExpensePaymentRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('project_expense_payments')
        .select('*, project_expenses!project_expense_id(id, project_id, projects!project_id(id, company_id))')
        .eq('id', id)
        .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    const expense = Array.isArray(data.project_expenses) ? data.project_expenses[0] ?? null : data.project_expenses ?? null;
    const project = Array.isArray(expense?.projects) ? expense.projects[0] ?? null : expense?.projects ?? null;
    return { ...data, expense, project };
}
export async function createProjectExpensePaymentForExpense(expenseId: string, companyId: string, payload: any, userId: string) {
    const expense = await getProjectExpenseRowById(expenseId);
    if (!expense) {
        const error: any = new Error('Supplier bill not found.');
        error.statusCode = 404;
        throw error;
    }
    if (expense.project?.company_id !== companyId) {
        const error: any = new Error('This supplier bill belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }
    if (expense.status === 'void' || expense.voided_at) {
        const error: any = new Error('Payments cannot be recorded for a cancelled supplier bill.');
        error.statusCode = 400;
        throw error;
    }
    if (expense.expense_type !== 'supplier_bill') {
        const error: any = new Error('Payments can only be recorded against a supplier bill. A direct expense is paid in full when it is recorded.');
        error.statusCode = 400;
        throw error;
    }

    const paymentDate = normalizePaymentDate(payload?.paymentDate);

    const amount = Number(payload?.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
        const error: any = new Error('Payment amount must be greater than zero.');
        error.statusCode = 400;
        throw error;
    }

    const outstanding = await getProjectExpenseOutstandingAmount(expenseId);
    if (amount > outstanding + 0.0001) {
        const error: any = new Error('Payment amount exceeds the pending amount on the bill.');
        error.statusCode = 400;
        throw error;
    }

    const paymentMethodId = payload?.paymentMethodId ?? payload?.payment_method_id ?? null;
    const paymentMethod = await validatePaymentMethodForCompany(companyId, paymentMethodId, payload?.paymentMethod ?? 'cash');

    const { after } = await applyExpenseChange({
        companyId,
        actorId: userId,
        entity: 'project_expense_payment',
        action: 'create',
        values: {
            project_expense_id: expenseId,
            amount,
            payment_date: paymentDate,
            payment_method_id: paymentMethodId,
            payment_method: paymentMethod,
            reference_number: payload?.referenceNumber ?? null,
            notes: payload?.notes ?? null,
            created_by: userId,
        },
    });
    return after;
}
export async function updateProjectExpensePaymentRow(id: string, companyId: string, payload: any, actorId?: string | null) {
    const existing = await getProjectExpensePaymentRowById(id);
    if (!existing) {
        const error: any = new Error('Supplier payment not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This supplier payment belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }

    if (existing.voided_at) {
        const error: any = new Error('A cancelled supplier payment cannot be changed.');
        error.statusCode = 409;
        throw error;
    }

    const updates: Record<string, unknown> = {};
    if (payload.amount !== undefined) {
        const amount = Number(payload.amount ?? 0);
        if (!Number.isFinite(amount) || amount <= 0) {
            const error: any = new Error('Payment amount must be greater than zero.');
            error.statusCode = 400;
            throw error;
        }

        const otherPayments = await supabaseAdmin
            .from('project_expense_payments')
            .select('amount, voided_at')
            .eq('project_expense_id', existing.project_expense_id)
            .neq('id', id);

        if (otherPayments.error) throw otherPayments.error;

        const otherPaid = (otherPayments.data ?? [])
            .filter((row: any) => !row.voided_at)
            .reduce((sum: number, row: any) => sum + Number(row.amount ?? 0), 0);
        const billAmount = Number((await getProjectExpenseRowById(existing.project_expense_id))?.bill_amount ?? 0);
        const maxAllowed = Math.max(0, billAmount - otherPaid);

        if (amount > maxAllowed + 0.0001) {
            const error: any = new Error('Updated payment exceeds the pending amount on the bill.');
            error.statusCode = 400;
            throw error;
        }
        updates.amount = amount;
    }
    if (payload.paymentDate !== undefined) updates.payment_date = normalizePaymentDate(payload.paymentDate);
    if (payload.paymentMethodId !== undefined || payload.payment_method_id !== undefined) {
        updates.payment_method_id = payload.paymentMethodId ?? payload.payment_method_id ?? null;
    }
    if (payload.paymentMethod !== undefined) {
        const paymentMethodId = updates.payment_method_id ?? existing.payment_method_id ?? null;
        updates.payment_method = await validatePaymentMethodForCompany(companyId, paymentMethodId, payload.paymentMethod);
    }
    if (payload.referenceNumber !== undefined) updates.reference_number = payload.referenceNumber ?? null;
    if (payload.notes !== undefined) updates.notes = payload.notes ?? null;

    if (Object.keys(updates).length === 0) return existing;

    const reason = readReason(payload.reason);
    if (!reason) {
        const error: any = new Error('Give a reason for changing this payment.');
        error.statusCode = 400;
        throw error;
    }

    const { after } = await applyExpenseChange({
        companyId,
        actorId: actorId ?? null,
        entity: 'project_expense_payment',
        action: 'update',
        entityId: id,
        values: updates,
        reason,
    });
    return after;
}
export async function voidProjectExpensePaymentRow(id: string, companyId: string, actor?: VoidActor) {
    const existing = await getProjectExpensePaymentRowById(id);
    if (!existing) {
        const error: any = new Error('Supplier payment not found.');
        error.statusCode = 404;
        throw error;
    }
    if (existing.project?.company_id !== companyId) {
        const error: any = new Error('This supplier payment belongs to a different company.');
        error.statusCode = 403;
        throw error;
    }
    if (existing.voided_at) {
        return;
    }

    const reason = readReason(actor?.reason);
    if (!reason) {
        const error: any = new Error('Give a reason for cancelling this payment.');
        error.statusCode = 400;
        throw error;
    }

    await applyExpenseChange({
        companyId,
        actorId: actor?.userId ?? null,
        entity: 'project_expense_payment',
        action: 'void',
        entityId: id,
        reason,
    });
}
