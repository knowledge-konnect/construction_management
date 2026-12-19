import { supabaseAdmin } from './auth.js';
import { assertUnused, getCustomerUsage } from './partyDependencies.js';
import {
    duplicateContactMessage,
    findDuplicateContact,
    gstStateCodeFromGstin,
    normalizeEmailValue,
    normalizeGstinValue,
    normalizeMobileLoose,
    normalizeMobileStrict,
    contactError,
    uniqueViolationToConflict,
    sanitizeSearchTerm,
} from './contactRules.js';

export interface CustomerPayload {
    name: string;
    party_id?: string | null;
    email?: string | null;
    mobile?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    gstin?: string | null;
    gst_registration_type?: string | null;
    gst_state_code?: string | null;
}

export async function listCustomersForCompany(
    companyId: string,
    options: { search?: string; page?: number; limit?: number; includeDeleted?: boolean } = {},
) {
    let query = supabaseAdmin
        .from('customers')
        .select('*')
        .eq('company_id', companyId);

    if (!options.includeDeleted) {
        query = query.eq('is_deleted', false);
    }

    const search = sanitizeSearchTerm(options.search);
    if (search) {
        query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%,mobile.ilike.%${search}%,gstin.ilike.%${search}%`);
    }

    query = query.order('updated_at', { ascending: false });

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

/** Returns the raw row (including company_id) so the caller can verify ownership before exposing it. */
export async function getCustomerRow(id: string, includeDeleted = false) {
    let query = supabaseAdmin
        .from('customers')
        .select('*')
        .eq('id', id);

    if (!includeDeleted) {
        query = query.eq('is_deleted', false);
    }

    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    return data;
}

export async function createCustomerForCompany(companyId: string, payload: CustomerPayload) {
    const normalizedEmail = normalizeEmailValue(payload.email);
    const normalizedMobile = normalizeMobileStrict(payload.mobile);
    const normalizedGstin = normalizeGstinValue(payload.gstin);
    const normalizedPartyId = payload.party_id ? String(payload.party_id).trim() || null : null;

    if (normalizedPartyId) {
        const { data: party, error: partyError } = await supabaseAdmin
            .from('parties')
            .select('id, company_id, is_customer, is_active, is_deleted')
            .eq('id', normalizedPartyId)
            .maybeSingle();

        if (partyError) throw partyError;
        if (!party) {
            const err: any = new Error('Selected customer contact could not be found.');
            err.statusCode = 404;
            throw err;
        }
        if (party.company_id !== companyId) {
            const err: any = new Error('Selected customer contact belongs to a different company.');
            err.statusCode = 403;
            throw err;
        }
        if (!party.is_customer || !party.is_active || party.is_deleted) {
            const err: any = new Error('Selected customer contact is not an active customer.');
            err.statusCode = 400;
            throw err;
        }

        const { data: existingCustomer, error: existingCustomerError } = await supabaseAdmin
            .from('customers')
            .select('*')
            .eq('company_id', companyId)
            .eq('party_id', normalizedPartyId)
            .eq('is_deleted', false)
            .maybeSingle();

        if (existingCustomerError) throw existingCustomerError;
        if (existingCustomer) return existingCustomer;
    }

    // A customer linked to a contact was already de-duplicated at the contact level, so only unlinked records are
    // checked here. Mobile numbers are never an identity: relatives and site staff can share one.
    if (!normalizedPartyId) {
        const duplicate = await findDuplicateContact({ table: 'customers', companyId, email: normalizedEmail, gstin: normalizedGstin });
        if (duplicate) throw contactError(duplicateContactMessage('customer', duplicate.field), 409);
    }

    const { data, error } = await supabaseAdmin
        .from('customers')
        .insert({
            company_id: companyId,
            party_id: normalizedPartyId,
            name: payload.name,
            email: normalizedEmail,
            mobile: normalizedMobile,
            address: payload.address ?? null,
            city: payload.city ?? null,
            state: payload.state ?? null,
            pincode: payload.pincode ?? null,
            gstin: normalizedGstin,
            gst_registration_type: payload.gst_registration_type ?? null,
            gst_state_code: payload.gst_state_code ?? gstStateCodeFromGstin(normalizedGstin),
            is_deleted: false,
        })
        .select('*')
        .single();

    if (error) throw uniqueViolationToConflict(error, 'customer') ?? error;
    return data;
}

export function normalizeCustomerMobile(value: unknown): string | null {
    return normalizeMobileLoose(value);
}

/** The active customer in this company with this mobile number, the same identity rule createCustomerForCompany uses for duplicates. */
export async function findCustomerByMobile(companyId: string, mobile: unknown) {
    const normalizedMobile = normalizeCustomerMobile(mobile);
    if (!normalizedMobile) return null;
    const { data, error } = await supabaseAdmin
        .from('customers')
        .select('*')
        .eq('company_id', companyId)
        .eq('mobile', normalizedMobile)
        .eq('is_deleted', false)
        .order('created_at', { ascending: true })
        .limit(1);
    if (error) throw error;
    return (data ?? [])[0] ?? null;
}

export async function updateCustomerRow(id: string, payload: Partial<CustomerPayload>) {
    const existingCustomer = await getCustomerRow(id, true);
    if (!existingCustomer) {
        const err: any = new Error('Customer not found.');
        err.statusCode = 404;
        throw err;
    }

    const updates: Record<string, unknown> = {};
    if (payload.name !== undefined) updates.name = payload.name;
    if (payload.party_id !== undefined) {
        const normalizedPartyId = payload.party_id ? String(payload.party_id).trim() || null : null;
        if (normalizedPartyId) {
            const { data: party, error: partyError } = await supabaseAdmin
                .from('parties')
                .select('id, company_id, is_customer, is_active, is_deleted')
                .eq('id', normalizedPartyId)
                .maybeSingle();

            if (partyError) throw partyError;
            if (!party) {
                const err: any = new Error('Selected customer contact could not be found.');
                err.statusCode = 404;
                throw err;
            }
            if (party.company_id !== existingCustomer.company_id) {
                const err: any = new Error('Selected customer contact belongs to a different company.');
                err.statusCode = 403;
                throw err;
            }
            if (!party.is_customer || !party.is_active || party.is_deleted) {
                const err: any = new Error('Selected customer contact is not an active customer.');
                err.statusCode = 400;
                throw err;
            }
            const { data: samePartyCustomer, error: samePartyError } = await supabaseAdmin
                .from('customers')
                .select('id')
                .eq('party_id', normalizedPartyId)
                .eq('company_id', existingCustomer.company_id)
                .neq('id', id)
                .maybeSingle();

            if (samePartyError) throw samePartyError;
            if (samePartyCustomer) {
                const err: any = new Error('This shared customer contact is already linked to another customer record.');
                err.statusCode = 409;
                throw err;
            }
        }
        updates.party_id = normalizedPartyId;
    }
    if (payload.email !== undefined) updates.email = normalizeEmailValue(payload.email);
    if (payload.mobile !== undefined) updates.mobile = normalizeMobileStrict(payload.mobile);
    if (payload.address !== undefined) updates.address = payload.address;
    if (payload.city !== undefined) updates.city = payload.city;
    if (payload.state !== undefined) updates.state = payload.state;
    if (payload.pincode !== undefined) updates.pincode = payload.pincode;
    if (payload.gstin !== undefined) updates.gstin = normalizeGstinValue(payload.gstin);
    if (payload.gst_registration_type !== undefined) updates.gst_registration_type = payload.gst_registration_type ?? null;
    if (payload.gst_state_code !== undefined) updates.gst_state_code = payload.gst_state_code ?? null;
    else if (updates.gstin) updates.gst_state_code = gstStateCodeFromGstin(updates.gstin as string);

    // Only a changed email or GSTIN is re-checked, so an old record is not blocked by an unrelated edit.
    const changedEmail = updates.email !== undefined && updates.email !== (existingCustomer.email ?? null);
    const changedGstin = updates.gstin !== undefined && updates.gstin !== (existingCustomer.gstin ?? null);
    const linkedPartyId = (updates.party_id !== undefined ? updates.party_id : existingCustomer.party_id) ?? null;
    if ((changedEmail || changedGstin) && !linkedPartyId) {
        const duplicate = await findDuplicateContact({
            table: 'customers',
            companyId: existingCustomer.company_id,
            email: changedEmail ? (updates.email as string | null) : null,
            gstin: changedGstin ? (updates.gstin as string | null) : null,
            excludeId: id,
        });
        if (duplicate) throw contactError(duplicateContactMessage('customer', duplicate.field), 409);
    }

    const { data, error } = await supabaseAdmin
        .from('customers')
        .update(updates)
        .eq('id', id)
        .eq('is_deleted', false)
        .select('*')
        .single();

    if (error) throw uniqueViolationToConflict(error, 'customer') ?? error;
    return data;
}

export async function deleteCustomerRow(id: string, deletedBy?: string | null): Promise<void> {
    const existing = await getCustomerRow(id);
    if (!existing) throw contactError('Customer not found.', 404);

    assertUnused(
        await getCustomerUsage(existing.company_id, [id]),
        existing.name,
        'be deleted',
        'Cancel or remove those records first.',
    );

    const { error } = await supabaseAdmin
        .from('customers')
        .update({
            is_deleted: true,
            deleted_at: new Date().toISOString(),
            deleted_by: deletedBy ?? null,
        })
        .eq('id', id)
        .eq('is_deleted', false);
    if (error) throw error;
}
