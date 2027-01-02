import { supabaseAdmin } from './auth.js';
import { fetchAllRows } from './fetchAll.js';
import { createCustomerForCompany, findCustomerByMobile, getCustomerRow, normalizeCustomerMobile, updateCustomerRow } from './customers.js';
import { allocateDocumentNumber } from './sequence.js';

export interface FlatBillingPaymentPayload {
    id?: string;
    stage: string;
    amount: number;
    dueDate?: string | null;
    status?: string | null;
}

export interface FlatBillingPayload {
    id: string;
    date?: string | null;
    bookingId?: string | null;
    bookingStatus?: string | null;
    projectId?: string | null;
    projectUnitId?: string | null;
    projectName?: string | null;
    buyerName: string;
    buyerAddress?: string | null;
    buyerPhone?: string | null;
    buyerPanAadhar?: string | null;
    flatNo?: string | null;
    floor?: string | null;
    blockTower?: string | null;
    areaSqft?: string | number | null;
    ratePerSqft?: string | number | null;
    agreementValue?: string | number | null;
    balanceDue?: string | number | null;
    paymentMode?: string | null;
    dueDate?: string | null;
    payments?: FlatBillingPaymentPayload[];
    terms?: string[];
}

/** A cancelled booking holds no unit and owes nothing, so money figures must leave it out. */
export function isCancelledBooking(row: any): boolean {
    const details = Array.isArray(row?.booking_receipt_details) ? row.booking_receipt_details[0] : row?.booking_receipt_details;
    return String(details?.booking_status ?? '').trim().toLowerCase() === 'cancelled';
}

const BOOKING_STATUS_TRANSITIONS: Record<string, string[]> = {
    Draft: ['Draft', 'Confirmed', 'Cancelled'],
    Confirmed: ['Confirmed', 'Completed', 'Cancelled', 'Draft'],
    Completed: ['Completed', 'Cancelled'],
    Cancelled: ['Cancelled', 'Draft'],
};

/** A new booking starts as Draft or Confirmed; an existing one may only move along BOOKING_STATUS_TRANSITIONS. */
export function bookingStatusTransitionError(previous: string | null, next: string): string | null {
    if (previous === null) {
        return next === 'Draft' || next === 'Confirmed' ? null : `A new booking cannot start as ${next}.`;
    }
    return (BOOKING_STATUS_TRANSITIONS[previous] ?? []).includes(next)
        ? null
        : `A ${previous} booking cannot be changed to ${next}.`;
}

const SELECT_FLAT_BILLING = `*, customers(name,mobile,email,address), projects!fk_documents_project_company(name), booking_receipt_details(*), payment_schedules(*), document_terms(*)`;

export async function listFlatBillingsForCompany(companyId: string, projectId?: string | null) {
    // Reports sum booking schedules, so read every booking, never a silently capped first response.
    return fetchAllRows((from, to) => {
        let query = supabaseAdmin
            .from('documents')
            .select(SELECT_FLAT_BILLING, { count: 'exact' })
            .eq('company_id', companyId)
            .eq('document_type', 'BookingReceipt')
            .eq('is_deleted', false);
        if (projectId) query = query.eq('project_id', projectId);
        return query.order('updated_at', { ascending: false }).order('id', { ascending: true }).range(from, to);
    });
}

export async function getFlatBillingRow(id: string) {
    const { data, error } = await supabaseAdmin
        .from('documents')
        .select(SELECT_FLAT_BILLING)
        .eq('id', id)
        .eq('document_type', 'BookingReceipt')
        .eq('is_deleted', false)
        .maybeSingle();

    if (error) throw error;
    return data;
}

function toNullableNumber(value: unknown): number | null {
    if (value === undefined || value === null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function normalizeBookingStatus(value: unknown): string | null {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return null;
    const normalized = raw.toLowerCase();
    if (normalized === 'draft') return 'Draft';
    if (normalized === 'confirmed') return 'Confirmed';
    if (normalized === 'cancelled') return 'Cancelled';
    if (normalized === 'completed') return 'Completed';
    return null;
}

function formatInventoryFloorLabel(value: number | null | undefined): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return '';
    if (value === 0) return 'Ground Floor';
    if (value === -1) return 'Basement -1';
    if (value === -2) return 'Basement -2';

    const suffix = value % 100 >= 11 && value % 100 <= 13
        ? 'th'
        : ['th', 'st', 'nd', 'rd'][Math.min((value % 10), 3)] ?? 'th';

    return `${value}${suffix} Floor`;
}

async function ensureBookingInventoryConsistency(billing: FlatBillingPayload, companyId: string): Promise<void> {
    const selectedUnitId = typeof billing.projectUnitId === 'string' && billing.projectUnitId.trim()
        ? billing.projectUnitId.trim()
        : null;

    if (!selectedUnitId) return;

    const { data: unit, error: unitError } = await supabaseAdmin
        .from('project_units')
        .select('id, project_id, company_id, flat_no, floor, block_tower')
        .eq('id', selectedUnitId)
        .maybeSingle();

    if (unitError) throw unitError;

    if (!unit) {
        const err: any = new Error('Selected project unit was not found.');
        err.statusCode = 404;
        throw err;
    }

    if (unit.company_id !== companyId) {
        const err: any = new Error('Selected project unit does not belong to the current company.');
        err.statusCode = 403;
        throw err;
    }

    if (billing.projectId && unit.project_id !== billing.projectId) {
        const err: any = new Error('Selected unit does not belong to the chosen project.');
        err.statusCode = 400;
        throw err;
    }

    if (billing.flatNo && String(unit.flat_no ?? '').trim().toLowerCase() !== billing.flatNo.trim().toLowerCase()) {
        const err: any = new Error('Selected unit does not match the provided flat number.');
        err.statusCode = 400;
        throw err;
    }

    if (billing.blockTower && unit.block_tower && String(unit.block_tower).trim().toLowerCase() !== billing.blockTower.trim().toLowerCase()) {
        const err: any = new Error('Selected unit does not match the provided tower / block.');
        err.statusCode = 400;
        throw err;
    }

    if (billing.floor) {
        const expectedFloor = formatInventoryFloorLabel(unit.floor == null ? null : Number(unit.floor));
        if (!expectedFloor || expectedFloor !== billing.floor.trim()) {
            const err: any = new Error('Selected floor does not match the floor of this flat / unit.');
            err.statusCode = 400;
            throw err;
        }
    }
}

async function ensurePropertyDevelopmentBookingEligibility(projectId: string | null, companyId: string, keepProjectId: string | null = null): Promise<void> {
    if (!projectId) return;

    const { data: project, error: projectError } = await supabaseAdmin
        .from('projects')
        .select('id, company_id, business_model, deleted_at')
        .eq('id', projectId)
        .maybeSingle();

    if (projectError) throw projectError;
    if (!project) {
        const err: any = new Error('Project not found for this booking.');
        err.statusCode = 404;
        throw err;
    }
    if (project.company_id !== companyId) {
        const err: any = new Error('This project does not belong to the current company.');
        err.statusCode = 403;
        throw err;
    }
    // A deleted project takes no new bookings; a booking already on it may still be edited.
    if (project.deleted_at && project.id !== keepProjectId) {
        const err: any = new Error('This project has been deleted. Choose an active project.');
        err.statusCode = 400;
        throw err;
    }
    if (project.business_model !== 'property_development') {
        const err: any = new Error('Flat bookings are only allowed for property development projects.');
        err.statusCode = 403;
        throw err;
    }

    const { data: companySettings, error: companySettingsError } = await supabaseAdmin
        .from('company_settings')
        .select('enabled_business_models')
        .eq('company_id', companyId)
        .maybeSingle();

    if (companySettingsError) throw companySettingsError;
    const enabledModels = Array.isArray(companySettings?.enabled_business_models)
        ? companySettings.enabled_business_models.map((value: unknown) => String(value).trim().toLowerCase())
        : [];

    if (!enabledModels.includes('property_development')) {
        const err: any = new Error('Property development is not enabled for this company.');
        err.statusCode = 403;
        throw err;
    }
}

async function confirmBookingUnitAssignment(documentId: string, projectUnitId: string | null): Promise<void> {
    if (!projectUnitId) return;

    const { error } = await supabaseAdmin.rpc('confirm_booking_receipt_unit', {
        p_document_id: documentId,
        p_project_unit_id: projectUnitId,
    });

    if (error) {
        const err: any = new Error(error.message || 'Unable to confirm booking unit assignment.');
        err.statusCode = 409;
        throw err;
    }
}

async function cancelBookingUnitAssignment(documentId: string): Promise<void> {
    const { error } = await supabaseAdmin.rpc('cancel_booking_receipt_unit', {
        p_document_id: documentId,
    });

    if (error) {
        const err: any = new Error(error.message || 'Unable to cancel booking unit assignment.');
        err.statusCode = 409;
        throw err;
    }
}

/** One buyer cannot hold two open bookings (Draft, Confirmed or Completed) on the same unit. */
async function ensureBuyerHasNoOtherBookingOnUnit(documentId: string, customerId: string | null, unitId: string | null): Promise<void> {
    if (!customerId || !unitId) return;

    const { data, error } = await supabaseAdmin
        .from('booking_receipt_details')
        .select('document_id, booking_status, documents!document_id(customer_id, is_deleted)')
        .eq('project_unit_id', unitId)
        .neq('document_id', documentId)
        .in('booking_status', ['Draft', 'Confirmed', 'Completed']);
    if (error) throw error;

    const duplicate = (data ?? []).some((row: any) => {
        const document = Array.isArray(row.documents) ? row.documents[0] : row.documents;
        return document?.is_deleted !== true && document?.customer_id === customerId;
    });
    if (duplicate) {
        const err: any = new Error('This buyer already has a booking for this flat. Open that booking instead of creating another.');
        err.statusCode = 409;
        throw err;
    }
}

/** A flat has one confirmed buyer. Checked before anything is written, so a refused save leaves no half-made booking. */
export async function ensureUnitHasNoOtherActiveBooking(documentId: string, unitId: string | null): Promise<void> {
    if (!unitId) return;
    const { data, error } = await supabaseAdmin
        .from('booking_receipt_details')
        .select('document_id, documents!document_id(is_deleted)')
        .eq('project_unit_id', unitId)
        .neq('document_id', documentId)
        .in('booking_status', ['Confirmed', 'Completed']);
    if (error) throw error;
    const taken = (data ?? []).some((row: any) => {
        const document = Array.isArray(row.documents) ? row.documents[0] : row.documents;
        return document?.is_deleted !== true;
    });
    if (taken) {
        const err: any = new Error('This flat is already booked by another buyer. Cancel that booking first, or choose another flat.');
        err.statusCode = 409;
        throw err;
    }
}

function filledText(value: unknown): string | null {
    const text = typeof value === 'string' ? value.trim() : '';
    return text || null;
}

/**
 * The customer fields to write from a booking. The booking form only has the buyer's name, phone and address,
 * so email, city, state, pincode and GST details are never touched, and a blank value never clears a saved one.
 * A customer reused from another record is only filled in where it has no value yet.
 */
export function customerUpdatesFromBuyer(
    existing: Record<string, any>,
    buyer: { name: string | null; mobile: string | null; address: string | null },
    mode: 'sync' | 'fill',
): Record<string, string> {
    const updates: Record<string, string> = {};
    for (const field of ['name', 'mobile', 'address'] as const) {
        const value = buyer[field];
        if (!value) continue;
        const current = filledText(existing?.[field]);
        if (mode === 'fill' && current) continue;
        if (current !== value) updates[field] = value;
    }
    return updates;
}

/**
 * The customer a booking belongs to. A booking keeps the customer it is already linked to; a new booking reuses
 * the company's customer with the buyer's mobile number, and only creates one when there is none.
 */
export async function resolveBookingCustomer(companyId: string, linkedCustomerId: string | null, billing: Pick<FlatBillingPayload, 'buyerName' | 'buyerPhone' | 'buyerAddress'>): Promise<string | null> {
    const buyer = {
        name: filledText(billing.buyerName),
        mobile: normalizeCustomerMobile(billing.buyerPhone),
        address: filledText(billing.buyerAddress),
    };
    if (!buyer.name) return linkedCustomerId;

    if (linkedCustomerId) {
        const linked = await getCustomerRow(linkedCustomerId);
        if (linked && linked.company_id === companyId) {
            const updates = customerUpdatesFromBuyer(linked, buyer, 'sync');
            if (updates.mobile) {
                const holder = await findCustomerByMobile(companyId, updates.mobile);
                if (holder && holder.id !== linked.id) {
                    const err: any = new Error('Another customer already has this buyer phone number. Use that customer, or correct the phone number.');
                    err.statusCode = 409;
                    throw err;
                }
            }
            if (Object.keys(updates).length > 0) await updateCustomerRow(linked.id, updates);
            return linked.id;
        }
    }

    const existing = await findCustomerByMobile(companyId, buyer.mobile);
    if (existing) {
        const updates = customerUpdatesFromBuyer(existing, buyer, 'fill');
        if (Object.keys(updates).length > 0) await updateCustomerRow(existing.id, updates);
        return existing.id;
    }

    try {
        const created = await createCustomerForCompany(companyId, { name: buyer.name, mobile: buyer.mobile, address: buyer.address });
        return created.id;
    } catch (err: any) {
        // Another save created this buyer a moment ago: use that record instead of failing.
        if (err?.statusCode === 409) {
            const raced = await findCustomerByMobile(companyId, buyer.mobile);
            if (raced) return raced.id;
        }
        throw err;
    }
}

export async function saveFlatBillingToDatabase(billing: FlatBillingPayload, companyId: string) {
    // Same cross-company-hijack guard as saveQuotationToDatabase: load the
    // existing row (if any) first, reject if it belongs to a different
    // company, and reject modifying an already soft-deleted receipt.
    const { data: existingDoc, error: existingDocError } = await supabaseAdmin
        .from('documents')
        .select('id, company_id, document_number, customer_id, is_deleted, document_type, project_id')
        .eq('id', billing.id)
        .maybeSingle();

    if (existingDocError) throw existingDocError;

    // The id may belong to another document type (e.g. a quotation); never overwrite it as a booking.
    if (existingDoc && existingDoc.document_type !== 'BookingReceipt') {
        const err: any = new Error('This id belongs to a different type of document.');
        err.statusCode = 409;
        throw err;
    }
    if (existingDoc && existingDoc.company_id !== companyId) {
        const err: any = new Error('This flat booking belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }
    if (existingDoc?.is_deleted) {
        const err: any = new Error('This flat booking has been deleted and can no longer be modified.');
        err.statusCode = 409;
        throw err;
    }

    const { data: previousDetails } = await supabaseAdmin
        .from('booking_receipt_details')
        .select('project_unit_id, booking_status')
        .eq('document_id', billing.id)
        .maybeSingle();

    const normalizedBookingStatus = normalizeBookingStatus(billing.bookingStatus ?? 'Draft') ?? 'Draft';
    const previousStatus = normalizeBookingStatus(previousDetails?.booking_status);
    const previousUnitId = typeof previousDetails?.project_unit_id === 'string' ? previousDetails.project_unit_id : null;
    const previousWasActive = previousStatus === 'Confirmed' || previousStatus === 'Completed';
    const nextIsActive = normalizedBookingStatus === 'Confirmed' || normalizedBookingStatus === 'Completed';

    const transitionError = bookingStatusTransitionError(existingDoc ? (previousStatus ?? 'Draft') : null, normalizedBookingStatus);
    if (transitionError) {
        const err: any = new Error(transitionError);
        err.statusCode = 409;
        throw err;
    }

    // Check the project and unit before anything is written: no number is used and no customer created for a rejected save.
    if (billing.projectId) {
        await ensurePropertyDevelopmentBookingEligibility(billing.projectId, companyId, existingDoc?.project_id ?? null);
    }
    await ensureBookingInventoryConsistency(billing, companyId);
    if (nextIsActive) await ensureUnitHasNoOtherActiveBooking(billing.id, billing.projectUnitId?.trim() || null);

    // Each booking is linked to its own buyer, so one apartment project can have many buyers.
    const customerId = await resolveBookingCustomer(companyId, existingDoc?.customer_id ?? null, billing);
    await ensureBuyerHasNoOtherBookingOnUnit(billing.id, customerId, billing.projectUnitId?.trim() || null);

    const documentNumber = existingDoc
        ? existingDoc.document_number
        : await allocateDocumentNumber(companyId, 'BookingReceipt');

    const areaSqft = toNullableNumber(billing.areaSqft);
    const ratePerSqft = toNullableNumber(billing.ratePerSqft);
    const agreementValue = toNullableNumber(billing.agreementValue) ?? (areaSqft !== null && ratePerSqft !== null ? Math.round(areaSqft * ratePerSqft * 100) / 100 : null);
    const balanceDue = toNullableNumber(billing.balanceDue);
    const dueDate = typeof billing.dueDate === 'string' && billing.dueDate.trim() ? billing.dueDate.trim() : null;
    const paymentMode = typeof billing.paymentMode === 'string' && billing.paymentMode.trim() ? billing.paymentMode.trim() : null;
    const grandTotal = agreementValue ?? 0;

    if (previousWasActive && (!nextIsActive || previousUnitId !== (billing.projectUnitId || null))) {
        await cancelBookingUnitAssignment(billing.id);
    }

    const documentPayload = {
        id: billing.id,
        company_id: companyId,
        customer_id: customerId,
        project_id: billing.projectId || null,
        project_name: billing.projectName || billing.projectId ? (billing.projectName || null) : null,
        document_type: 'BookingReceipt',
        document_number: documentNumber,
        status: 'Draft',
        quotation_date: billing.date || null,
        builtup_area: areaSqft,
        area_unit: 'sqft',
        grand_total: grandTotal,
    };

    const { data: documentData, error: documentError } = await supabaseAdmin
        .from('documents')
        .upsert(documentPayload, { onConflict: 'id' })
        .select('id, document_number')
        .single();

    if (documentError) {
        throw new Error(`documents upsert failed: ${documentError.message}`);
    }

    const documentId = documentData?.id ?? billing.id;

    {
        const { error } = await supabaseAdmin
            .from('booking_receipt_details')
            .upsert(
                {
                    document_id: documentId,
                    booking_id: billing.bookingId || null,
                    project_unit_id: billing.projectUnitId || null,
                    booking_status: normalizedBookingStatus,
                    flat_no: billing.flatNo || null,
                    floor: billing.floor || null,
                    block_tower: billing.blockTower || null,
                    rate_per_sqft: ratePerSqft,
                    buyer_pan_aadhar: billing.buyerPanAadhar || null,
                    agreement_value: agreementValue,
                    balance_due: balanceDue,
                    payment_mode: paymentMode,
                    due_date: dueDate,
                },
                { onConflict: 'document_id' },
            );
        if (error) throw new Error(`booking_receipt_details upsert failed: ${error.message}`);
    }

    const detailsPayload: Record<string, unknown> = {
        document_id: documentId,
        booking_id: billing.bookingId || null,
        project_unit_id: billing.projectUnitId || null,
        booking_status: normalizedBookingStatus,
        flat_no: billing.flatNo || null,
        floor: billing.floor || null,
        block_tower: billing.blockTower || null,
        rate_per_sqft: ratePerSqft,
        buyer_pan_aadhar: billing.buyerPanAadhar || null,
        agreement_value: agreementValue,
        balance_due: balanceDue,
        payment_mode: paymentMode,
        due_date: dueDate,
    };

    {
        let { error } = await supabaseAdmin
            .from('booking_receipt_details')
            .upsert(detailsPayload, { onConflict: 'document_id' });

        if (error && /agreement_value|balance_due|payment_mode|due_date/i.test(error.message)) {
            const legacyPayload = { ...detailsPayload };
            delete legacyPayload.agreement_value;
            delete legacyPayload.balance_due;
            delete legacyPayload.payment_mode;
            delete legacyPayload.due_date;
            ({ error } = await supabaseAdmin
                .from('booking_receipt_details')
                .upsert(legacyPayload, { onConflict: 'document_id' }));
        }

        if (error) throw new Error(`booking_receipt_details upsert failed: ${error.message}`);
    }

    const unchangedActiveAssignment = previousWasActive
        && previousUnitId === (billing.projectUnitId || null)
        && nextIsActive;

    if (nextIsActive && !unchangedActiveAssignment) {
        await confirmBookingUnitAssignment(documentId, billing.projectUnitId ?? null);
    }

    if (normalizedBookingStatus === 'Cancelled') {
        await cancelBookingUnitAssignment(documentId);
    }

    // Delete-then-reinsert payment_schedules/document_terms, same safe
    // pattern as saveQuotationToDatabase: every error checked, nothing
    // proceeds silently past a failure.
    {
        const { error } = await supabaseAdmin.from('payment_schedules').delete().eq('document_id', documentId);
        if (error) throw new Error(`payment_schedules delete failed: ${error.message}`);
    }
    {
        const { error } = await supabaseAdmin.from('document_terms').delete().eq('document_id', documentId);
        if (error) throw new Error(`document_terms delete failed: ${error.message}`);
    }

    const paymentRows = (billing.payments ?? []).filter((p) => typeof p.stage === 'string' && p.stage.trim()).map((p, idx) => ({
        document_id: documentId,
        stage_name: p.stage,
        amount: p.amount,
        due_date: p.dueDate || null,
        status: p.status ?? null,
        display_order: idx,
    }));
    if (paymentRows.length > 0) {
        const { error } = await supabaseAdmin.from('payment_schedules').insert(paymentRows);
        if (error) throw new Error(`payment_schedules insert failed: ${error.message}`);
    }

    const termRows = (billing.terms ?? [])
        .filter((t) => t && t.trim())
        .map((description, idx) => ({ document_id: documentId, description, display_order: idx }));
    if (termRows.length > 0) {
        const { error } = await supabaseAdmin.from('document_terms').insert(termRows);
        if (error) throw new Error(`document_terms insert failed: ${error.message}`);
    }

    return { ok: true, id: documentId, receiptNumber: documentData?.document_number ?? documentNumber };
}

export async function softDeleteFlatBilling(id: string, userId: string): Promise<void> {
    await cancelBookingUnitAssignment(id);

    const { error } = await supabaseAdmin
        .from('documents')
        .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: userId })
        .eq('id', id)
        .eq('document_type', 'BookingReceipt')
        .eq('is_deleted', false);
    if (error) throw error;

}
