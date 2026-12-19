import { supabaseAdmin } from './auth.js';
import { assertUnused, type UsageItem } from './partyDependencies.js';
import {
    contactError,
    duplicateContactMessage,
    findDuplicateContact,
    gstStateCodeFromGstin,
    normalizeGstinValue,
    normalizeMobileStrict,
    sanitizeSearchTerm,
} from './contactRules.js';

export interface SupplierPayload {
    name: string;
    mobile?: string | null;
    gstin?: string | null;
    gst_registration_type?: string | null;
    gst_state_code?: string | null;
}

export async function listSuppliersForCompany(
    companyId: string,
    options: { search?: string; page?: number; limit?: number } = {},
) {
    let query = supabaseAdmin
        .from('suppliers')
        .select('*')
        .eq('company_id', companyId);

    const search = sanitizeSearchTerm(options.search);
    if (search) {
        query = query.or(`name.ilike.%${search}%,mobile.ilike.%${search}%,gstin.ilike.%${search}%`);
    }

    query = query.order('created_at', { ascending: false });

    const page = Number(options.page ?? 1);
    const limit = Number(options.limit ?? 0);
    if (limit > 0 && Number.isFinite(page) && page > 0) {
        const start = (page - 1) * limit;
        query = query.range(start, start + limit - 1);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data ?? [];
}

export async function getSupplierRow(id: string) {
    const { data, error } = await supabaseAdmin
        .from('suppliers')
        .select('*')
        .eq('id', id)
        .maybeSingle();

    if (error) throw error;
    return data;
}

export async function createSupplierForCompany(companyId: string, payload: SupplierPayload) {
    const normalizedName = String(payload.name ?? '').trim();
    const normalizedMobile = normalizeMobileStrict(payload.mobile);
    const normalizedGstin = normalizeGstinValue(payload.gstin);

    if (!normalizedName) throw contactError('Supplier name is required.', 400);

    const duplicate = await findDuplicateContact({
        table: 'suppliers', companyId, name: normalizedName, gstin: normalizedGstin, skipDeletedFilter: true,
    });
    if (duplicate) throw contactError(duplicateContactMessage('supplier', duplicate.field), 409);

    const { data, error } = await supabaseAdmin
        .from('suppliers')
        .insert({
            company_id: companyId,
            name: normalizedName,
            mobile: normalizedMobile,
            gstin: normalizedGstin,
            gst_registration_type: payload.gst_registration_type ?? null,
            gst_state_code: payload.gst_state_code ?? gstStateCodeFromGstin(normalizedGstin),
        })
        .select('*')
        .single();

    if (error) throw error;
    return data;
}

export async function updateSupplierRow(id: string, payload: Partial<SupplierPayload>) {
    const { data: existing, error: existingError } = await supabaseAdmin
        .from('suppliers')
        .select('id, company_id, name, mobile, gstin')
        .eq('id', id)
        .maybeSingle();

    if (existingError) throw existingError;
    if (!existing) {
        const err: any = new Error('Supplier not found.');
        err.statusCode = 404;
        throw err;
    }

    const updates: Record<string, unknown> = {};
    if (payload.name !== undefined) updates.name = String(payload.name ?? '').trim();
    if (payload.mobile !== undefined) updates.mobile = normalizeMobileStrict(payload.mobile);
    if (payload.gstin !== undefined) updates.gstin = normalizeGstinValue(payload.gstin);
    if (payload.gst_registration_type !== undefined) updates.gst_registration_type = payload.gst_registration_type ?? null;
    if (payload.gst_state_code !== undefined) updates.gst_state_code = payload.gst_state_code ?? null;

    if (updates.name !== undefined && !String(updates.name).trim()) {
        throw contactError('Supplier name is required.', 400);
    }

    const changedName = updates.name !== undefined && String(updates.name).toLowerCase() !== String(existing.name ?? '').trim().toLowerCase();
    const changedGstin = updates.gstin !== undefined && updates.gstin !== (existing.gstin ?? null);
    if (changedName || changedGstin) {
        const duplicate = await findDuplicateContact({
            table: 'suppliers',
            companyId: existing.company_id,
            name: changedName ? String(updates.name) : null,
            gstin: changedGstin ? (updates.gstin as string | null) : null,
            excludeId: id,
            skipDeletedFilter: true,
        });
        if (duplicate) throw contactError(duplicateContactMessage('supplier', duplicate.field), 409);
    }

    const { data, error } = await supabaseAdmin
        .from('suppliers')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

    if (error) throw error;
    return data;
}

export async function deleteSupplierRow(id: string): Promise<void> {
    const existing = await getSupplierRow(id);
    if (!existing) throw contactError('Supplier not found.', 404);

    const { count, error: usageError } = await supabaseAdmin
        .from('project_expenses')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', existing.company_id)
        .eq('supplier_id', id)
        .is('voided_at', null)
        .neq('status', 'void');
    if (usageError) throw usageError;
    const usage: UsageItem[] = (count ?? 0) > 0
        ? [{ role: 'supplier', singular: 'expense or supplier bill', plural: 'expenses and supplier bills', count: count ?? 0 }]
        : [];
    assertUnused(usage, existing.name, 'be deleted', 'Cancel or reassign those records first.');

    const { error } = await supabaseAdmin
        .from('suppliers')
        .delete()
        .eq('id', id);

    if (error) throw error;
}
