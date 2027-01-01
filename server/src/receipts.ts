import { supabaseAdmin } from './auth.js';
import { fetchAllRows, fetchAllRowsForIds } from './fetchAll.js';
import { conflictFromDb, voidAuditFields, type VoidActor } from './dbConflict.js';
import { assertCustomerMatchesProject } from './customerProjectMatch.js';
import { pageBounds, type PageRequest } from './pagination.js';
import { mapReceiptAllocationResult } from './receiptAllocationResult.js';
import { allocateDocumentNumber } from './sequence.js';

export type ReceiptPaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other';
export type ReceiptVisibility = 'internal' | 'published';

const VALID_RECEIPT_PAYMENT_METHODS: ReceiptPaymentMethod[] = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'];
const VALID_RECEIPT_VISIBILITY_VALUES: ReceiptVisibility[] = ['internal', 'published'];

function parseNumber(value: unknown, fallback = 0): number {
    if (value === null || value === undefined || value === '') return fallback;
    const num = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function roundCurrency(value: number): number {
    return Number(Math.round((value + Number.EPSILON) * 100) / 100);
}

export function normalizeReceiptPaymentMethod(value: unknown): ReceiptPaymentMethod {
    return VALID_RECEIPT_PAYMENT_METHODS.includes(value as ReceiptPaymentMethod)
        ? (value as ReceiptPaymentMethod)
        : 'cash';
}

export function normalizeReceiptVisibility(value: unknown): ReceiptVisibility {
    return VALID_RECEIPT_VISIBILITY_VALUES.includes(value as ReceiptVisibility)
        ? (value as ReceiptVisibility)
        : 'internal';
}

function normalizeProjectId(value: unknown): string | null {
    if (!value || typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

async function ensureProjectBelongsToCompany(
    companyId: string,
    projectId: string | null,
    options: { keepDeletedProjectId?: string | null } = {},
): Promise<void> {
    if (!projectId) return;

    const { data: project, error } = await supabaseAdmin
        .from('projects')
        .select('id, deleted_at')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (error) throw error;
    if (!project) {
        const err: any = new Error('Selected project is not valid for this company.');
        err.statusCode = 400;
        throw err;
    }
    // A deleted project cannot take new invoices or receipts; a record already on it may still be edited.
    if (project.deleted_at && project.id !== options.keepDeletedProjectId) {
        const err: any = new Error('This project has been deleted. Choose an active project.');
        err.statusCode = 400;
        throw err;
    }
}

async function ensureCustomerBelongsToCompany(companyId: string, customerId: string | null): Promise<void> {
    if (!customerId) return;

    const { data, error } = await supabaseAdmin
        .from('customers')
        .select('id')
        .eq('id', customerId)
        .eq('company_id', companyId)
        .maybeSingle();

    if (error) throw error;
    if (!data) {
        const err: any = new Error('Selected customer is not valid for this company.');
        err.statusCode = 400;
        throw err;
    }
}

async function ensurePaymentMethodAllowed(companyId: string, paymentMethodId: string | null): Promise<void> {
    if (!paymentMethodId) return;

    const { data, error } = await supabaseAdmin
        .from('payment_methods')
        .select('id')
        .eq('id', paymentMethodId)
        .or(`company_id.eq.${companyId},company_id.is.null`)
        .maybeSingle();

    if (error) throw error;
    if (!data) {
        const err: any = new Error('Selected payment method is not allowed for this company.');
        err.statusCode = 400;
        throw err;
    }
}

async function getReceiptAllocatedAmount(receiptId: string): Promise<number> {
    const { data, error } = await supabaseAdmin
        .from('payment_allocations')
        .select('allocated_amount')
        .eq('receipt_id', receiptId);

    if (error) throw error;
    return (data ?? []).reduce((sum, row) => sum + parseNumber(row?.allocated_amount ?? 0, 0), 0);
}

/** Allocated totals for many receipts in a few queries (replaces one query per receipt). */
async function getReceiptAllocatedAmounts(receiptIds: string[]): Promise<Map<string, number>> {
    const totals = new Map<string, number>();
    const rows = await fetchAllRowsForIds(receiptIds, (idChunk, from, to) => supabaseAdmin
        .from('payment_allocations')
        .select('id, receipt_id, allocated_amount', { count: 'exact' })
        .in('receipt_id', idChunk)
        .order('id', { ascending: true })
        .range(from, to));
    for (const row of rows) {
        const key = String(row.receipt_id);
        totals.set(key, (totals.get(key) ?? 0) + parseNumber(row?.allocated_amount ?? 0, 0));
    }
    return totals;
}

async function getInvoiceAllocatedAmount(invoiceId: string): Promise<number> {
    const { data, error } = await supabaseAdmin
        .from('payment_allocations')
        .select('allocated_amount')
        .eq('invoice_id', invoiceId);

    if (error) throw error;
    return (data ?? []).reduce((sum, row) => sum + parseNumber(row?.allocated_amount ?? 0, 0), 0);
}

async function getInvoiceRowById(invoiceId: string): Promise<any | null> {
    const { data, error } = await supabaseAdmin
        .from('invoices')
        .select('*')
        .eq('id', invoiceId)
        .maybeSingle();

    if (error) throw error;
    return data ?? null;
}

function mapReceiptRow(row: any, relations?: { project?: any | null; customer?: any | null }) {
    const project = relations?.project ?? (Array.isArray(row?.projects) ? row.projects[0] ?? null : row?.projects ?? null);
    const customer = relations?.customer ?? (Array.isArray(row?.customers) ? row.customers[0] ?? null : row?.customers ?? null);

    return {
        id: row.id,
        companyId: row.company_id,
        projectId: row.project_id ?? null,
        customerId: row.customer_id ?? null,
        project: project ? {
            id: project.id,
            name: project.name ?? null,
            projectNumber: project.project_number ?? null,
            companyId: project.company_id ?? null,
        } : null,
        customer: customer ? {
            id: customer.id,
            name: customer.name ?? null,
            mobile: customer.mobile ?? null,
            email: customer.email ?? null,
        } : null,
        receiptNumber: row.receipt_number ?? '',
        amount: Number(row.amount ?? 0),
        receivedDate: row.received_date ?? null,
        paymentMethodId: row.payment_method_id ?? null,
        paymentMethod: normalizeReceiptPaymentMethod(row.payment_method),
        referenceNumber: row.reference_number ?? null,
        notes: row.notes ?? null,
        visibilityStatus: normalizeReceiptVisibility(row.visibility_status),
        createdAt: row.created_at ?? null,
        updatedAt: row.updated_at ?? null,
        voidedAt: row.voided_at ?? null,
    };
}

function mapAllocationRow(row: any) {
    return {
        id: row.id,
        companyId: row.company_id,
        invoiceId: row.invoice_id,
        receiptId: row.receipt_id,
        allocatedAmount: Number(row.allocated_amount ?? 0),
        createdAt: row.created_at ?? null,
    };
}

export async function listReceiptsForCompany(
    companyId: string,
    filters: { projectId?: string | null; customerId?: string | null } = {},
    paging?: PageRequest | null,
) {
    const buildQuery = () => {
        let query = supabaseAdmin
            .from('project_receipts')
            .select('*', { count: 'exact' })
            .eq('company_id', companyId)
            .order('received_date', { ascending: false })
            .order('id', { ascending: true });

        if (filters.projectId) {
            query = query.eq('project_id', filters.projectId);
        } else if (filters.projectId === null) {
            query = query.is('project_id', null);
        }

        if (filters.customerId) {
            query = query.eq('customer_id', filters.customerId);
        }
        return query;
    };

    let rows: any[];
    if (paging) {
        const { from, to } = pageBounds(paging);
        const { data, error, count } = await buildQuery().range(from, to);
        if (error) throw error;
        paging.total = count ?? 0;
        rows = data ?? [];
    } else {
        // No page asked for: read every receipt, never a silently capped first response.
        rows = await fetchAllRows((from, to) => buildQuery().range(from, to));
    }

    const [relationsById, allocatedById] = await Promise.all([
        getReceiptRelations(rows),
        getReceiptAllocatedAmounts(rows.map((row: any) => String(row.id))),
    ]);
    return rows.map((row: any) => {
        const allocatedAmount = allocatedById.get(String(row.id)) ?? 0;
        return {
            ...mapReceiptRow(row, relationsById.get(row.id)),
            allocatedAmount: roundCurrency(allocatedAmount),
            unallocatedAmount: roundCurrency(Math.max(0, Number(row.amount ?? 0) - allocatedAmount)),
        };
    });
}

/** A project's receipts as the customer's page reads them. */
export async function listProjectReceiptRows(projectId: string) {
    const { data, error } = await supabaseAdmin
        .from('project_receipts')
        .select('id, project_id, customer_id, receipt_number, amount, received_date, reference_number, voided_at')
        .eq('project_id', projectId);
    if (error) throw error;
    return data ?? [];
}

export async function getReceiptRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('project_receipts')
        .select('*')
        .eq('id', id)
        .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    const allocatedAmount = await getReceiptAllocatedAmount(data.id);
    const amount = Number(data.amount ?? 0);
    const relations = await getReceiptRelations([data]);
    return {
        ...mapReceiptRow(data, relations.get(data.id)),
        allocatedAmount: roundCurrency(allocatedAmount),
        unallocatedAmount: roundCurrency(Math.max(0, amount - allocatedAmount)),
    };
}

function buildReceiptPayload(companyId: string, payload: any, userId: string) {
    const projectId = normalizeProjectId(payload?.projectId ?? payload?.project_id ?? null);
    const customerId = typeof payload?.customerId === 'string' ? payload.customerId.trim() || null : (payload?.customer_id ?? null);
    const receiptNumber = String(payload?.receiptNumber ?? payload?.receipt_number ?? '').trim();
    const amount = parseNumber(payload?.amount ?? 0, 0);
    const paymentMethod = normalizeReceiptPaymentMethod(payload?.paymentMethod ?? payload?.payment_method ?? 'cash');
    const visibilityStatus = normalizeReceiptVisibility(payload?.visibilityStatus ?? payload?.visibility_status ?? 'internal');

    return {
        company_id: companyId,
        project_id: projectId,
        customer_id: customerId,
        receipt_number: receiptNumber,
        amount: roundCurrency(Math.max(0, amount)),
        received_date: payload?.receivedDate ?? payload?.received_date ?? null,
        payment_method_id: payload?.paymentMethodId ?? payload?.payment_method_id ?? null,
        payment_method: paymentMethod,
        reference_number: payload?.referenceNumber ?? payload?.reference_number ?? null,
        notes: payload?.notes ?? null,
        visibility_status: visibilityStatus,
        created_by: userId,
    };
}

async function validateReceiptPayload(companyId: string, payload: any, isUpdate = false) {
    const amount = parseNumber(payload?.amount ?? 0, 0);
    if (amount <= 0) {
        const err: any = new Error('Receipt amount must be greater than zero.');
        err.statusCode = 400;
        throw err;
    }

    const projectId = normalizeProjectId(payload?.projectId ?? payload?.project_id ?? null);
    const customerId = typeof payload?.customerId === 'string' ? payload.customerId.trim() || null : (payload?.customer_id ?? null);
    const paymentMethodId = payload?.paymentMethodId ?? payload?.payment_method_id ?? null;

    if (!customerId && !isUpdate) {
        const err: any = new Error('Customer is required.');
        err.statusCode = 400;
        throw err;
    }
    await ensureProjectBelongsToCompany(companyId, projectId);
    await ensureCustomerBelongsToCompany(companyId, customerId);
    await assertCustomerMatchesProject(companyId, projectId, customerId);
    await ensurePaymentMethodAllowed(companyId, paymentMethodId);

    const receiptNumber = String(payload?.receiptNumber ?? payload?.receipt_number ?? '').trim();
    if (!receiptNumber && !isUpdate) {
        // generated later if absent, so no validation error needed here.
    }

    if (projectId) {
        const { data, error } = await supabaseAdmin
            .from('project_receipts')
            .select('id')
            .eq('company_id', companyId)
            .eq('project_id', projectId)
            .eq('receipt_number', receiptNumber || (payload?.receiptNumber ?? payload?.receipt_number ?? ''))
            .maybeSingle();

        if (!error && data && !isUpdate) {
            const err: any = new Error('A receipt with this number already exists for the selected project.');
            err.statusCode = 409;
            throw err;
        }
    } else {
        const { data, error } = await supabaseAdmin
            .from('project_receipts')
            .select('id')
            .eq('company_id', companyId)
            .is('project_id', null)
            .eq('receipt_number', receiptNumber || (payload?.receiptNumber ?? payload?.receipt_number ?? ''))
            .maybeSingle();

        if (!error && data && !isUpdate) {
            const err: any = new Error('A company-level receipt with this number already exists.');
            err.statusCode = 409;
            throw err;
        }
    }
}

export async function createReceiptForCompany(companyId: string, payload: any, userId: string) {
    const record = payload && typeof payload === 'object' && 'projectId' in payload ? payload : payload ?? {};
    await validateReceiptPayload(companyId, record, false);

    const insertPayload = buildReceiptPayload(companyId, record, userId);
    if (!insertPayload.receipt_number) {
        insertPayload.receipt_number = await allocateDocumentNumber(companyId, 'Receipt');
    }
    const { data, error } = await supabaseAdmin
        .from('project_receipts')
        .insert(insertPayload)
        .select('*')
        .single();

    if (error) throw error;
    const relations = await getReceiptRelations([data]);
    return {
        ...mapReceiptRow(data, relations.get(data.id)),
        allocatedAmount: 0,
        unallocatedAmount: roundCurrency(Number(data.amount ?? 0)),
    };
}

export async function updateReceiptRow(id: string, companyId: string, payload: any) {
    const existing = await getReceiptRowById(id);
    if (!existing) {
        const err: any = new Error('Receipt not found.');
        err.statusCode = 404;
        throw err;
    }
    if (existing.companyId !== companyId) {
        const err: any = new Error('This receipt belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }

    if (existing.voidedAt) {
        const err: any = new Error('This receipt has been cancelled and can no longer be changed.');
        err.statusCode = 409;
        throw err;
    }
    if (existing.allocatedAmount > 0) {
        const err: any = new Error('This payment has paid an invoice, so it cannot be edited. Cancel it and record it again.');
        err.statusCode = 400;
        throw err;
    }

    const updates: Record<string, unknown> = {};
    if (payload?.amount !== undefined) {
        const amount = roundCurrency(parseNumber(payload.amount, 0));
        if (!(amount > 0)) {
            const err: any = new Error('Receipt amount must be greater than zero.');
            err.statusCode = 400;
            throw err;
        }
        updates.amount = amount;
    }
    if (payload?.receiptNumber !== undefined || payload?.receipt_number !== undefined) {
        const typedNumber = String(payload.receiptNumber ?? payload.receipt_number ?? '').trim();
        if (typedNumber) updates.receipt_number = typedNumber;
    }
    if (payload?.customerId !== undefined || payload?.customer_id !== undefined) updates.customer_id = payload.customerId ?? payload.customer_id ?? null;
    if (payload?.projectId !== undefined || payload?.project_id !== undefined) updates.project_id = normalizeProjectId(payload.projectId ?? payload.project_id ?? null);
    if (payload?.receivedDate !== undefined || payload?.received_date !== undefined) updates.received_date = payload.receivedDate ?? payload.received_date ?? null;
    if (payload?.paymentMethodId !== undefined || payload?.payment_method_id !== undefined) updates.payment_method_id = payload.paymentMethodId ?? payload.payment_method_id ?? null;
    if (payload?.paymentMethod !== undefined || payload?.payment_method !== undefined) updates.payment_method = normalizeReceiptPaymentMethod(payload.paymentMethod ?? payload.payment_method ?? 'cash');
    if (payload?.referenceNumber !== undefined || payload?.reference_number !== undefined) updates.reference_number = payload.referenceNumber ?? payload.reference_number ?? null;
    if (payload?.notes !== undefined) updates.notes = payload.notes ?? null;
    if (payload?.visibilityStatus !== undefined || payload?.visibility_status !== undefined) updates.visibility_status = normalizeReceiptVisibility(payload.visibilityStatus ?? payload.visibility_status ?? 'internal');

    if (updates.project_id !== undefined) {
        await ensureProjectBelongsToCompany(companyId, updates.project_id as string | null, { keepDeletedProjectId: existing.projectId ?? null });
    }
    if (updates.customer_id !== undefined) {
        if (!updates.customer_id) {
            const err: any = new Error('Customer is required.');
            err.statusCode = 400;
            throw err;
        }
        await ensureCustomerBelongsToCompany(companyId, updates.customer_id as string | null);
    }
    if (updates.customer_id !== undefined || updates.project_id !== undefined) {
        await assertCustomerMatchesProject(
            companyId,
            (updates.project_id !== undefined ? updates.project_id : existing.projectId) as string | null,
            (updates.customer_id !== undefined ? updates.customer_id : existing.customerId) as string | null,
        );
    }
    if (updates.payment_method_id !== undefined) {
        await ensurePaymentMethodAllowed(companyId, updates.payment_method_id as string | null);
    }

    const { data, error } = await supabaseAdmin
        .from('project_receipts')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

    if (error) throw conflictFromDb(error);
    const allocatedAmount = await getReceiptAllocatedAmount(id);
    const relations = await getReceiptRelations([data]);
    return {
        ...mapReceiptRow(data, relations.get(data.id)),
        allocatedAmount: roundCurrency(allocatedAmount),
        unallocatedAmount: roundCurrency(Math.max(0, Number(data.amount ?? 0) - allocatedAmount)),
    };
}

export async function deleteReceiptRow(id: string, companyId: string, actor?: VoidActor) {
    const existing = await getReceiptRowById(id);
    if (!existing) {
        const err: any = new Error('Receipt not found.');
        err.statusCode = 404;
        throw err;
    }
    if (existing.companyId !== companyId) {
        const err: any = new Error('This receipt belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }
    if (existing.voidedAt) {
        const err: any = new Error('This receipt has been cancelled and can no longer be changed.');
        err.statusCode = 409;
        throw err;
    }
    if (existing.allocatedAmount > 0) {
        // Payments pay invoices by themselves, so cancelling one first gives its invoices their balance back.
        // Each removal is recorded with the reason.
        if (!actor?.reason) {
            const err: any = new Error('This payment has paid an invoice. Give a reason to cancel it.');
            err.statusCode = 400;
            throw err;
        }
        for (const allocation of await listPaymentAllocationsForReceipt(id, companyId)) {
            await removeReceiptAllocation(id, allocation.id, companyId, actor);
        }
    }

    // Soft-void: set voided_at so the record remains in history.
    // A hard DELETE was used here previously, which permanently erased financial records.
    // The record is excluded from all financial totals via WHERE voided_at IS NULL filters.
    const { error } = await supabaseAdmin
        .from('project_receipts')
        .update({ voided_at: new Date().toISOString(), ...voidAuditFields(actor) })
        .eq('id', id)
        .eq('company_id', companyId);

    if (error) throw conflictFromDb(error);
    return { ok: true };
}

export async function removeReceiptAllocation(receiptId: string, allocationId: string, companyId: string, actor: VoidActor) {
    if (!actor.reason) {
        const err: any = new Error('A reason is required to remove an adjustment against an invoice.');
        err.statusCode = 400;
        throw err;
    }

    const { data: allocation, error: lookupError } = await supabaseAdmin
        .from('payment_allocations')
        .select('id')
        .eq('id', allocationId)
        .eq('receipt_id', receiptId)
        .eq('company_id', companyId)
        .maybeSingle();
    if (lookupError) throw lookupError;
    if (!allocation) {
        const err: any = new Error('Adjustment against an invoice not found for this receipt.');
        err.statusCode = 404;
        throw err;
    }

    const { data, error } = await supabaseAdmin.rpc('remove_receipt_allocation', {
        p_company_id: companyId,
        p_allocation_id: allocationId,
        p_user_id: actor.userId ?? null,
        p_reason: actor.reason,
    });
    if (error) {
        const err: any = new Error(typeof error.message === 'string' ? error.message : 'Failed to remove the adjustment against the invoice.');
        err.statusCode = error.code === 'P0002' ? 404 : error.code === '22023' ? 400 : error.code === 'P0001' ? 409 : 500;
        throw err;
    }

    const result = data ?? {};
    return {
        allocationId: result.allocationId ?? allocationId,
        receiptId: result.receiptId ?? receiptId,
        invoiceId: result.invoiceId ?? null,
        removedAmount: roundCurrency(Number(result.removedAmount ?? 0)),
        receiptRemainingAfter: roundCurrency(Number(result.receiptRemainingAfter ?? 0)),
        invoiceOutstandingAfter: roundCurrency(Number(result.invoiceOutstandingAfter ?? 0)),
    };
}

export async function listPaymentAllocationsForReceipt(receiptId: string, companyId?: string | null) {
    let query = supabaseAdmin
        .from('payment_allocations')
        .select('*')
        .eq('receipt_id', receiptId)
        .order('created_at', { ascending: false });

    if (companyId) {
        query = query.eq('company_id', companyId);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((row: any) => mapAllocationRow(row));
}

export async function listPaymentAllocationsForInvoice(invoiceId: string, companyId?: string | null) {
    let query = supabaseAdmin
        .from('payment_allocations')
        .select('*')
        .eq('invoice_id', invoiceId)
        .order('created_at', { ascending: false });

    if (companyId) {
        query = query.eq('company_id', companyId);
    }

    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((row: any) => mapAllocationRow(row));
}

export async function createReceiptAllocationForInvoice(receiptId: string, invoiceId: string, companyId: string, requestedAmount: unknown) {
    const receipt = await getReceiptRowById(receiptId);
    if (!receipt) {
        const err: any = new Error('Receipt not found.');
        err.statusCode = 404;
        throw err;
    }
    if (receipt.companyId !== companyId) {
        const err: any = new Error('This receipt belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }

    const invoice = await getInvoiceRowById(invoiceId);
    if (!invoice) {
        const err: any = new Error('Invoice not found.');
        err.statusCode = 404;
        throw err;
    }
    if (invoice.company_id !== companyId) {
        const err: any = new Error('This invoice belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }

    // A receipt with no customer could otherwise be applied to any customer's invoice.
    if (!receipt.customerId) {
        const err: any = new Error('Add the customer to this receipt before adjusting it against an invoice.');
        err.statusCode = 400;
        throw err;
    }

    const desiredAmount = Math.max(0, parseNumber(requestedAmount, 0));
    if (desiredAmount <= 0) {
        const err: any = new Error('Adjustment amount must be greater than zero.');
        err.statusCode = 400;
        throw err;
    }

    const { data, error } = await supabaseAdmin.rpc('apply_receipt_allocation', {
        p_company_id: companyId,
        p_receipt_id: receiptId,
        p_invoice_id: invoiceId,
        p_requested_amount: desiredAmount,
    });

    if (error) {
        const message = typeof error?.message === 'string' ? error.message : 'Failed to adjust receipt against invoice.';
        const err: any = new Error(message);
        err.statusCode = 400;
        throw err;
    }

    const result = data ?? {};
    const allocationRow = result.allocation ?? null;
    const {
        receiptRemaining,
        invoiceOutstanding,
        receiptRemainingAfter,
        invoiceOutstandingAfter,
        allocatedAmount,
    } = mapReceiptAllocationResult(result);

    return {
        allocation: allocationRow ? mapAllocationRow(allocationRow) : null,
        receiptRemaining,
        invoiceOutstanding,
        receiptRemainingAfter,
        invoiceOutstandingAfter,
        allocatedAmount,
    };
}

async function getReceiptRelations(rows: any[]): Promise<Map<string, { project?: any | null; customer?: any | null }>> {
    const projectIds = [...new Set(rows.map((row) => row.project_id).filter((id): id is string => typeof id === 'string' && id.length > 0))];
    const customerIds = [...new Set(rows.map((row) => row.customer_id).filter((id): id is string => typeof id === 'string' && id.length > 0))];

    const [projectRows, customerRows] = await Promise.all([
        fetchAllRowsForIds(projectIds, (idChunk, from, to) => supabaseAdmin
            .from('projects')
            .select('id, name, project_number, company_id', { count: 'exact' })
            .in('id', idChunk)
            .order('id', { ascending: true })
            .range(from, to)),
        fetchAllRowsForIds(customerIds, (idChunk, from, to) => supabaseAdmin
            .from('customers')
            .select('id, name, mobile, email', { count: 'exact' })
            .in('id', idChunk)
            .order('id', { ascending: true })
            .range(from, to)),
    ]);

    const projectsById = new Map(projectRows.map((row: any) => [row.id, row]));
    const customersById = new Map(customerRows.map((row: any) => [row.id, row]));
    const relations = new Map<string, { project?: any | null; customer?: any | null }>();

    for (const row of rows) {
        relations.set(row.id, {
            project: row.project_id ? projectsById.get(row.project_id) ?? null : null,
            customer: row.customer_id ? customersById.get(row.customer_id) ?? null : null,
        });
    }
    return relations;
}
