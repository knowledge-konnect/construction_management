import { supabaseAdmin } from './auth.js';
import { assertUnused, getPartyUsage, type UsageRole } from './partyDependencies.js';
import {
    contactError,
    duplicateContactMessage,
    findDuplicateContact,
    uniqueViolationToConflict,
    normalizeEmailValue,
    normalizeGstinValue,
    normalizeMobileStrict,
    resolveRoleFlags,
    sanitizeSearchTerm,
} from './contactRules.js';

export type PartyEntityType = 'person' | 'business';
export type PartyRoleType = 'customer' | 'supplier' | 'investor' | 'general';

export interface PartyPayload {
    name: string;
    entity_type?: PartyEntityType | null;
    contact_person_name?: string | null;
    party_type?: PartyRoleType | null;
    partyType?: PartyRoleType | null;
    is_customer?: boolean | null;
    is_supplier?: boolean | null;
    is_investor?: boolean | null;
    email?: string | null;
    mobile?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    gstin?: string | null;
    gst_registration_type?: string | null;
    gst_state_code?: string | null;
    notes?: string | null;
    is_active?: boolean | null;
}

function normalizeText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

const normalizeEmail = normalizeEmailValue;
const normalizePhone = normalizeMobileStrict;
const normalizeGstin = normalizeGstinValue;

/** Roles are independent flags; with no role information at all a contact is a general contact. */
function normalizePartyType(payload: Partial<PartyPayload>): { is_customer: boolean; is_supplier: boolean; is_investor: boolean } {
    return resolveRoleFlags(payload) ?? { is_customer: false, is_supplier: false, is_investor: false };
}

export async function listPartiesForCompany(
    companyId: string,
    options: { search?: string; type?: string; page?: number; limit?: number; includeDeleted?: boolean; activeOnly?: boolean } = {},
) {
    let query = supabaseAdmin
        .from('parties')
        .select('*')
        .eq('company_id', companyId);

    if (!options.includeDeleted) {
        query = query.eq('is_deleted', false);
    }

    if (options.activeOnly) {
        query = query.eq('is_active', true);
    }

    const requestedType = (options.type ?? 'all').toLowerCase();
    if (requestedType === 'customer') query = query.eq('is_customer', true);
    if (requestedType === 'supplier') query = query.eq('is_supplier', true);
    if (requestedType === 'investor') query = query.eq('is_investor', true);
    if (requestedType === 'general') {
        query = query.eq('is_customer', false).eq('is_supplier', false).eq('is_investor', false);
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

/** A contact whose only role is investor. Staff do not see these; owners and admins do. */
export function isInvestorOnlyParty(party: { is_investor?: unknown; is_customer?: unknown; is_supplier?: unknown } | null | undefined): boolean {
    return Boolean(party?.is_investor) && !party?.is_customer && !party?.is_supplier;
}

/**
 * What staff may see of a contact: investor-only contacts are hidden, and the investor role is not shown on a
 * contact that is also a customer or supplier (so the customer and supplier views keep working for staff).
 */
export function partyForStaff<T extends { is_investor?: unknown; is_customer?: unknown; is_supplier?: unknown }>(party: T): T | null {
    if (isInvestorOnlyParty(party)) return null;
    return party.is_investor ? { ...party, is_investor: false } : party;
}

export async function getPartyRow(id: string, includeDeleted = false) {
    let query = supabaseAdmin
        .from('parties')
        .select('*')
        .eq('id', id);

    if (!includeDeleted) {
        query = query.eq('is_deleted', false);
    }

    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    return data;
}

export async function createPartyForCompany(companyId: string, payload: PartyPayload) {
    const name = normalizeText(payload.name);
    if (!name) {
        throw contactError('Party name is required.', 400);
    }

    const normalizedEmail = normalizeEmail(payload.email);
    const normalizedMobile = normalizePhone(payload.mobile);
    const normalizedGstin = normalizeGstin(payload.gstin);
    const roleState = normalizePartyType(payload);

    const duplicate = await findDuplicateContact({ table: 'parties', companyId, name, email: normalizedEmail, gstin: normalizedGstin });
    if (duplicate) throw contactError(duplicateContactMessage('contact', duplicate.field), 409);

    const { data, error } = await supabaseAdmin
        .from('parties')
        .insert({
            company_id: companyId,
            name,
            entity_type: payload.entity_type ?? 'person',
            contact_person_name: payload.contact_person_name ?? null,
            is_customer: roleState.is_customer,
            is_supplier: roleState.is_supplier,
            is_investor: roleState.is_investor,
            email: normalizedEmail,
            mobile: normalizedMobile,
            address: payload.address ?? null,
            city: payload.city ?? null,
            state: payload.state ?? null,
            pincode: payload.pincode ?? null,
            gstin: normalizedGstin,
            gst_registration_type: payload.gst_registration_type ?? null,
            gst_state_code: payload.gst_state_code ?? null,
            notes: payload.notes ?? null,
            is_active: payload.is_active ?? true,
            is_deleted: false,
        })
        .select('*')
        .single();

    if (error) throw uniqueViolationToConflict(error, 'contact') ?? error;
    return data;
}

export async function updatePartyRow(id: string, payload: Partial<PartyPayload>) {
    const existing = await getPartyRow(id);
    if (!existing) throw contactError('Contact not found.', 404);

    const updates: Record<string, unknown> = {};
    if (payload.name !== undefined) {
        updates.name = normalizeText(payload.name);
        if (!updates.name) throw contactError('Party name is required.', 400);
    }
    if (payload.entity_type !== undefined) updates.entity_type = payload.entity_type ?? 'person';
    const roleState = resolveRoleFlags(payload);
    if (roleState) {
        updates.is_customer = roleState.is_customer;
        updates.is_supplier = roleState.is_supplier;
        updates.is_investor = roleState.is_investor;
    }
    if (payload.contact_person_name !== undefined) updates.contact_person_name = payload.contact_person_name ?? null;
    if (payload.email !== undefined) updates.email = normalizeEmail(payload.email);
    if (payload.mobile !== undefined) updates.mobile = normalizePhone(payload.mobile);
    if (payload.address !== undefined) updates.address = payload.address ?? null;
    if (payload.city !== undefined) updates.city = payload.city ?? null;
    if (payload.state !== undefined) updates.state = payload.state ?? null;
    if (payload.pincode !== undefined) updates.pincode = payload.pincode ?? null;
    if (payload.gstin !== undefined) updates.gstin = normalizeGstin(payload.gstin);
    if (payload.gst_registration_type !== undefined) updates.gst_registration_type = payload.gst_registration_type ?? null;
    if (payload.gst_state_code !== undefined) updates.gst_state_code = payload.gst_state_code ?? null;
    if (payload.notes !== undefined) updates.notes = payload.notes ?? null;
    if (payload.is_active !== undefined) updates.is_active = Boolean(payload.is_active);

    // A role cannot be taken away while records still use the contact in that role.
    if (roleState) {
        const removed: UsageRole[] = [];
        if (existing.is_customer && !roleState.is_customer) removed.push('customer');
        if (existing.is_supplier && !roleState.is_supplier) removed.push('supplier');
        if (existing.is_investor && !roleState.is_investor) removed.push('investor');
        if (removed.length > 0) {
            assertUnused(
                await getPartyUsage(existing.company_id, id, removed),
                `The ${removed.join(' and ')} role of ${existing.name}`,
                'be removed',
                'Keep the role, or mark the contact inactive instead.',
            );
        }
    }

    // Only identity fields that actually change are re-checked, so saving an old record that already
    // shares a value with another one is not blocked by an unrelated edit.
    const changedName = updates.name !== undefined && String(updates.name).toLowerCase() !== String(existing.name ?? '').trim().toLowerCase();
    const changedEmail = updates.email !== undefined && updates.email !== (existing.email ?? null);
    const changedGstin = updates.gstin !== undefined && updates.gstin !== (existing.gstin ?? null);
    if (changedName || changedEmail || changedGstin) {
        const duplicate = await findDuplicateContact({
            table: 'parties',
            companyId: existing.company_id,
            name: changedName ? String(updates.name) : null,
            email: changedEmail ? (updates.email as string | null) : null,
            gstin: changedGstin ? (updates.gstin as string | null) : null,
            excludeId: id,
        });
        if (duplicate) throw contactError(duplicateContactMessage('contact', duplicate.field), 409);
    }

    const { data, error } = await supabaseAdmin
        .from('parties')
        .update(updates)
        .eq('id', id)
        .eq('company_id', existing.company_id)
        .eq('is_deleted', false)
        .select('*')
        .single();

    if (error) throw uniqueViolationToConflict(error, 'contact') ?? error;
    await updateLinkedCustomer(id, existing.company_id, existing, data);
    return data;
}

// Invoices, receipts and quotations print the finance customer record linked to a contact, so a detail that is changed
// on the contact is changed there too. A detail that was not changed is left as it is.
const SHARED_DETAILS = ['name', 'email', 'mobile', 'address', 'city', 'state', 'pincode', 'gstin'] as const;

async function updateLinkedCustomer(partyId: string, companyId: string, before: Record<string, any>, after: Record<string, any>) {
    const changed = Object.fromEntries(SHARED_DETAILS.filter((key) => (before[key] ?? null) !== (after[key] ?? null)).map((key) => [key, after[key] ?? null]));
    if (Object.keys(changed).length === 0) return;
    const { error } = await supabaseAdmin.from('customers').update(changed).eq('company_id', companyId).eq('party_id', partyId).eq('is_deleted', false);
    if (error) throw uniqueViolationToConflict(error, 'customer') ?? error;
}

/**
 * Soft-deletes a contact only when nothing live uses it, together with the finance customer records linked to it.
 * Those records were part of the usage check, so a contact with invoices, receipts, quotations, bookings or
 * projects, purchase orders, material receipts, expenses, active investments or a landowner role is refused.
 */
export async function deletePartyRow(id: string, deletedBy?: string | null): Promise<void> {
    const existing = await getPartyRow(id);
    if (!existing) throw contactError('Contact not found.', 404);

    assertUnused(
        await getPartyUsage(existing.company_id, id),
        existing.name,
        'be deleted',
        'Close out or remove those records where possible, or mark the contact inactive instead.',
    );

    const deletedAt = new Date().toISOString();
    const { error } = await supabaseAdmin
        .from('parties')
        .update({ is_deleted: true, deleted_at: deletedAt, deleted_by: deletedBy ?? null })
        .eq('id', id)
        .eq('company_id', existing.company_id)
        .eq('is_deleted', false);
    if (error) throw error;

    const { error: customerError } = await supabaseAdmin
        .from('customers')
        .update({ is_deleted: true, deleted_at: deletedAt, deleted_by: deletedBy ?? null })
        .eq('company_id', existing.company_id)
        .eq('party_id', id)
        .eq('is_deleted', false);
    if (customerError) throw customerError;
}
