import { supabaseAdmin } from './auth.js';
import { fetchAllRows } from './fetchAll.js';
import { expenseChangeError, readReason } from './projects/expenseAudit.js';
import { validatePaymentMethodForCompany } from './projects/expensePayments.js';

// Company overhead (rent, salaries, utilities, ...): expenses that belong to no project. Kept apart from project
// costs: nothing in project summaries, project reports or dashboard project figures reads this table.
// Owner/admin only (enforced in routes/companyExpenses.ts). All writes go through apply_company_expense_change
// (migration 0052), which writes the row and its expense_audit_log entry in one transaction.

export const COMPANY_EXPENSE_PAYMENT_METHODS = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'] as const;
export type CompanyExpenseStatus = 'unpaid' | 'paid' | 'void';

function badRequest(message: string): Error {
    const err: any = new Error(message);
    err.statusCode = 400;
    return err;
}

function text(value: unknown, max = 500): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, max) : null;
}

const pick = (payload: any, ...keys: string[]) => {
    for (const key of keys) if (payload?.[key] !== undefined) return { present: true, value: payload[key] };
    return { present: false, value: undefined };
};

export function companyExpenseDate(value: unknown, label: string): string {
    const raw = String(value ?? '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) throw badRequest(`Enter a valid ${label}.`);
    return raw;
}

function today(): string {
    return new Date().toISOString().slice(0, 10);
}

async function validateCompanyCategory(companyId: string, categoryId: string | null) {
    if (!categoryId) return null;
    const { data, error } = await supabaseAdmin.from('expense_categories').select('*').eq('id', categoryId).maybeSingle();
    if (error) throw error;
    if (!data || data.is_active === false) throw badRequest('Selected category could not be found.');
    if (data.company_id && data.company_id !== companyId) {
        const err: any = new Error('Selected category belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }
    if (data.applies_to !== 'company' && data.applies_to !== 'both') throw badRequest('Selected category is for project expenses, not office & general expenses.');
    return data;
}

/**
 * Turns an API payload into the columns to write. On create every required field is checked; on update only the
 * fields sent are checked, against the stored row, so the result is always a valid paid or unpaid expense.
 */
export async function companyExpenseValues(companyId: string, payload: any, existing: Record<string, any> | null): Promise<Record<string, unknown>> {
    const creating = existing === null;
    const values: Record<string, unknown> = {};

    const categoryId = pick(payload, 'categoryId', 'category_id');
    if (categoryId.present) {
        const category = await validateCompanyCategory(companyId, (categoryId.value as string) || null);
        values.category_id = category?.id ?? null;
        if (category && !text(payload?.category)) values.category = category.name;
    }
    if (payload?.category !== undefined) {
        const category = text(payload.category, 120);
        if (!category) throw badRequest('Choose a category.');
        values.category = category;
    }
    if (payload?.description !== undefined) {
        const description = text(payload.description, 500);
        if (!description) throw badRequest('Enter what the expense was for.');
        values.description = description;
    }
    const amount = pick(payload, 'amount');
    if (amount.present) {
        const value = Number(amount.value);
        if (!Number.isFinite(value) || value <= 0) throw badRequest('Amount must be greater than 0.');
        values.amount = Math.round(value * 100) / 100;
    }
    const expenseDate = pick(payload, 'expenseDate', 'expense_date');
    if (expenseDate.present) values.expense_date = expenseDate.value ? companyExpenseDate(expenseDate.value, 'expense date') : today();
    const vendor = pick(payload, 'vendorName', 'vendor_name');
    if (vendor.present) values.vendor_name = text(vendor.value, 200);
    const reference = pick(payload, 'referenceNumber', 'reference_number');
    if (reference.present) values.reference_number = text(reference.value, 120);
    if (payload?.notes !== undefined) values.notes = text(payload.notes, 1000);

    const status = pick(payload, 'status');
    if (status.present) {
        if (status.value !== 'paid' && status.value !== 'unpaid') throw badRequest('Status must be paid or unpaid. Use the Cancel action to cancel an expense.');
        values.status = status.value;
    }

    if (creating) {
        if (!values.category) throw badRequest('Choose a category.');
        if (!values.description) throw badRequest('Enter what the expense was for.');
        if (values.amount === undefined) throw badRequest('Amount must be greater than 0.');
        values.expense_date = values.expense_date ?? today();
        values.status = values.status ?? 'unpaid';
    }

    const finalStatus = (values.status ?? existing?.status) as CompanyExpenseStatus;
    if (finalStatus === 'paid') {
        const paidDate = pick(payload, 'paidDate', 'paid_date');
        if (paidDate.present || existing?.status !== 'paid') {
            values.paid_date = paidDate.value ? companyExpenseDate(paidDate.value, 'paid date') : (existing?.paid_date ?? values.expense_date ?? today());
        }
        const methodId = pick(payload, 'paymentMethodId', 'payment_method_id');
        const method = pick(payload, 'paymentMethod', 'payment_method');
        if (method.present || methodId.present || existing?.status !== 'paid') {
            const nextMethodId = (methodId.present ? methodId.value : existing?.payment_method_id) as string | null | undefined;
            const rawMethod = method.present ? method.value : existing?.payment_method;
            if (!rawMethod && !nextMethodId) throw badRequest('Choose how it was paid.');
            const normalized = await validatePaymentMethodForCompany(companyId, nextMethodId || null, rawMethod ?? 'cash');
            if (!(COMPANY_EXPENSE_PAYMENT_METHODS as readonly string[]).includes(normalized)) throw badRequest('Choose how it was paid.');
            values.payment_method = normalized;
            values.payment_method_id = nextMethodId || null;
        }
    }
    // status 'unpaid' clears the paid details inside the database function.

    return values;
}

async function applyCompanyExpenseChange(args: { companyId: string; actorId: string | null; action: 'create' | 'update' | 'void'; id?: string; values?: Record<string, unknown>; reason?: string | null }) {
    const { data, error } = await supabaseAdmin.rpc('apply_company_expense_change', {
        p_company_id: args.companyId,
        p_actor_id: args.actorId,
        p_action: args.action,
        p_entity_id: args.id ?? null,
        p_values: args.values ?? {},
        p_reason: args.reason ?? null,
    });
    if (error) {
        if (error.code === '23514') throw badRequest('A paid expense needs a paid date and how it was paid.');
        throw expenseChangeError(error);
    }
    const result = data as { after?: Record<string, any> } | null;
    if (!result?.after) throw new Error('The office & general expense change returned no record.');
    return result.after;
}

export async function getCompanyExpenseRow(id: string) {
    const { data, error } = await supabaseAdmin.from('company_expenses').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data ?? null;
}

export type CompanyExpenseFilters = { from?: string | null; to?: string | null; status?: string | null; includeVoid?: boolean };

export async function listCompanyExpenses(companyId: string, filters: CompanyExpenseFilters = {}) {
    const from = filters.from ? companyExpenseDate(filters.from, 'start date') : null;
    const to = filters.to ? companyExpenseDate(filters.to, 'end date') : null;
    const status = filters.status === 'paid' || filters.status === 'unpaid' || filters.status === 'void' ? filters.status : null;

    const rows = await fetchAllRows((rangeFrom, rangeTo) => {
        let query = supabaseAdmin
            .from('company_expenses')
            .select('*', { count: 'exact' })
            .eq('company_id', companyId);
        if (from) query = query.gte('expense_date', from);
        if (to) query = query.lte('expense_date', to);
        if (status) query = query.eq('status', status);
        else if (!filters.includeVoid) query = query.neq('status', 'void');
        return query.order('expense_date', { ascending: false }).order('id', { ascending: true }).range(rangeFrom, rangeTo);
    });

    let total = 0;
    let paid = 0;
    let unpaid = 0;
    for (const row of rows) {
        if (row.status === 'void') continue;
        const amount = Number(row.amount ?? 0);
        total += amount;
        if (row.status === 'paid') paid += amount;
        else unpaid += amount;
    }
    const round = (n: number) => Math.round(n * 100) / 100;
    return { expenses: rows, summary: { total: round(total), paid: round(paid), unpaid: round(unpaid) } };
}

export async function listCompanyExpenseCategories(companyId: string) {
    const { data, error } = await supabaseAdmin
        .from('expense_categories')
        .select('id, company_id, code, name, sort_order, is_active, applies_to')
        .or(`company_id.eq.${companyId},company_id.is.null`)
        .in('applies_to', ['company', 'both'])
        .eq('is_active', true)
        .order('sort_order', { ascending: true });
    if (error) throw error;
    return data ?? [];
}

export async function createCompanyExpense(companyId: string, userId: string, payload: any) {
    const values = await companyExpenseValues(companyId, payload ?? {}, null);
    values.created_by = userId;
    return applyCompanyExpenseChange({ companyId, actorId: userId, action: 'create', values });
}

export async function updateCompanyExpense(id: string, companyId: string, userId: string, payload: any) {
    const existing = await getCompanyExpenseRow(id);
    if (!existing) {
        const err: any = new Error('Office & General expense not found.');
        err.statusCode = 404;
        throw err;
    }
    if (existing.company_id !== companyId) {
        const err: any = new Error('This expense belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }
    if (existing.status === 'void' || existing.voided_at) {
        const err: any = new Error('A cancelled office & general expense cannot be changed.');
        err.statusCode = 409;
        throw err;
    }
    const values = await companyExpenseValues(companyId, payload ?? {}, existing);
    if (Object.keys(values).length === 0) return existing;
    const reason = readReason(payload?.reason);
    if (existing.status === 'paid' && !reason) throw badRequest('Give a reason for changing an expense that is already paid.');
    return applyCompanyExpenseChange({ companyId, actorId: userId, action: 'update', id, values, reason });
}

export async function voidCompanyExpense(id: string, companyId: string, userId: string, reasonInput: unknown) {
    const existing = await getCompanyExpenseRow(id);
    if (!existing) {
        const err: any = new Error('Office & General expense not found.');
        err.statusCode = 404;
        throw err;
    }
    if (existing.company_id !== companyId) {
        const err: any = new Error('This expense belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }
    if (existing.status === 'void' || existing.voided_at) return existing;
    const reason = readReason(reasonInput);
    if (!reason) throw badRequest('Give a reason for cancelling this expense.');
    return applyCompanyExpenseChange({ companyId, actorId: userId, action: 'void', id, reason });
}
