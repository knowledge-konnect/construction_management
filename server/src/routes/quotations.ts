import type { FastifyInstance } from 'fastify';
import { supabaseAdmin } from '../auth.js';
import {
    authorizeCompany,
    authorizeOwnedResource,
    COMPANY_MANAGEMENT_ROLES,
    getPrimaryMembership,
    requireAuth,
    type CompanyRole,
} from '../authz.js';
import {
    createCustomerForCompany,
    getCustomerRow,
    updateCustomerRow,
} from '../customers.js';
import { createKeyedLock } from '../keyedLock.js';
import { buildSavePayload, toSaveError, type SaveQuotationRpcResult } from '../quotationPayload.js';
import {
    checkStatusTransition,
    isQuotationExpired,
    normalizeDbStatus,
    QUOTATION_NUMBER_MAX_LENGTH,
    todayInIndia,
} from '../quotationRules.js';
import {
    getQuotationRowById,
    getQuotationRowsForCompany,
    mapStatusToDb,
} from '../routeHelpers.js';
import { peekNextDocumentNumber } from '../sequence.js';
import { validateQuotationPayload } from '../validation.js';

// saveQuotationToDatabase is complex enough to live in this file rather than routeHelpers
function ruleError(statusCode: number, message: string, code?: string) {
    const err: any = new Error(message);
    err.statusCode = statusCode;
    if (code) err.code = code;
    err.userSafe = true; // the message is meant for the user, so the route sends it instead of a generic one
    return err;
}

async function saveQuotationToDatabase(input: any, companyId: string, expectedVersion: number | undefined, role: CompanyRole) {
    const quotation = { ...input };
    const isManager = COMPANY_MANAGEMENT_ROLES.includes(role);
    const { data: existingDoc, error: existingDocError } = await supabaseAdmin
        .from('documents')
        .select('id, company_id, document_number, customer_id, party_id, is_deleted, status, version')
        .eq('id', quotation.id)
        .maybeSingle();

    if (existingDocError) throw existingDocError;

    if (existingDoc && existingDoc.company_id !== companyId) {
        const err: any = new Error('This document belongs to a different company.');
        err.statusCode = 403;
        throw err;
    }

    if (existingDoc?.is_deleted) {
        const err: any = new Error('This quotation has been deleted and can no longer be modified.');
        err.statusCode = 409;
        throw err;
    }

    // Checked here too, before a customer is changed. save_quotation checks it again with the row locked.
    if (existingDoc && expectedVersion != null && Number(existingDoc.version) !== Number(expectedVersion)) {
        throw ruleError(409, 'This quotation was changed elsewhere. Reload it before saving.', 'VERSION_CONFLICT');
    }

    const isNewQuotation = !existingDoc;

    // A revision keeps the customer of the quotation it replaces instead of creating another customer record.
    let revisionSource: { customer_id: string | null; party_id: string | null } | null = null;
    if (isNewQuotation && quotation.revisionOf) {
        const { data: source, error: sourceError } = await supabaseAdmin
            .from('documents')
            .select('customer_id, party_id')
            .eq('id', quotation.revisionOf)
            .eq('company_id', companyId)
            .maybeSingle();
        if (sourceError) throw sourceError;
        revisionSource = source ?? null;
    }

    // Status rules run before anything is written (a rejected change must not create or update a customer).
    const fromStatus = existingDoc ? normalizeDbStatus(existingDoc.status) : null;
    const toStatus = normalizeDbStatus(quotation.status);
    let hasLinkedProject = false;
    if (fromStatus === 'Accepted' && toStatus === 'Sent') {
        const { count, error: linkError } = await supabaseAdmin
            .from('projects')
            .select('id', { count: 'exact', head: true })
            .eq('company_id', companyId)
            .eq('source_document_id', quotation.id)
            .is('deleted_at', null);
        if (linkError) throw linkError;
        hasLinkedProject = (count ?? 0) > 0;
    }
    const transition = checkStatusTransition(fromStatus, toStatus, { isManager, hasLinkedProject, statusNote: quotation.statusNote });
    if (!transition.ok) throw ruleError(transition.statusCode, transition.message, 'INVALID_STATUS_TRANSITION');
    if (fromStatus === 'Accepted' && toStatus === 'Accepted') {
        throw ruleError(409, 'This quotation has been accepted and is locked. Create a revision to change it.', 'QUOTATION_LOCKED');
    }

    if (toStatus === 'Accepted' && fromStatus !== 'Accepted'
        && isQuotationExpired('Sent', quotation.validUntil) && !String(quotation.statusNote ?? '').trim()) {
        throw ruleError(400, 'This quotation has passed its valid-until date. Add a note explaining why it is being accepted.', 'EXPIRED_ACCEPT_NOTE_REQUIRED');
    }

    if (toStatus === 'Accepted' && fromStatus !== 'Accepted') {
        const acceptedAt = String(quotation.acceptedAt ?? '').trim();
        quotation.acceptedAt = /^\d{4}-\d{2}-\d{2}$/.test(acceptedAt) ? acceptedAt : todayInIndia();
    }

    // Only an owner/admin may type a number. It must differ from the stored one to count as an override.
    const numberOverride = String(quotation.numberOverride ?? '').trim();
    if (!numberOverride || numberOverride === existingDoc?.document_number) {
        delete quotation.numberOverride;
    } else {
        if (!isManager) throw ruleError(403, 'Only an owner or admin can set a quotation number manually.');
        if (numberOverride.length > QUOTATION_NUMBER_MAX_LENGTH) {
            throw ruleError(400, `The quotation number can be at most ${QUOTATION_NUMBER_MAX_LENGTH} characters.`);
        }
        quotation.numberOverride = numberOverride;
    }
    const hasCustomerPartyId = Object.prototype.hasOwnProperty.call(quotation, 'customerPartyId');
    const hasSnakeCustomerPartyId = Object.prototype.hasOwnProperty.call(quotation, 'customer_party_id');
    const explicitlyUnlinkedParty = (hasCustomerPartyId || hasSnakeCustomerPartyId)
        && (hasCustomerPartyId ? quotation.customerPartyId : quotation.customer_party_id) == null
        && Boolean(existingDoc?.party_id);
    const selectedPartyId = (hasCustomerPartyId
        ? quotation.customerPartyId
        : hasSnakeCustomerPartyId
            ? quotation.customer_party_id
            : existingDoc?.party_id ?? revisionSource?.party_id ?? null) as string | null;
    const normalizedPartyId = selectedPartyId ? String(selectedPartyId).trim() || null : null;

    let customerId: string | null = explicitlyUnlinkedParty ? null : existingDoc?.customer_id ?? revisionSource?.customer_id ?? null;
    const customerName = String(quotation.customer?.name ?? '').trim();
    if (customerName) {
        const customerFields = {
            name: customerName,
            email: quotation.customer?.email ?? null,
            mobile: quotation.customer?.mobile ?? null,
            address: quotation.customer?.address ?? null,
            city: quotation.customer?.city ?? null,
            state: quotation.customer?.state ?? null,
            pincode: quotation.customer?.pincode ?? null,
        };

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
            if (party.company_id !== companyId || !party.is_customer || !party.is_active || party.is_deleted) {
                const err: any = new Error('Selected customer contact is not a valid active customer for this company.');
                err.statusCode = 403;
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
            if (existingCustomer) {
                customerId = existingCustomer.id;
                if (customerFieldsChanged(existingCustomer, customerFields, normalizedPartyId)) {
                    await updateCustomerRow(existingCustomer.id, { ...customerFields, party_id: normalizedPartyId });
                }
            } else {
                const created = await createCustomerForCompany(companyId, { ...customerFields, party_id: normalizedPartyId });
                customerId = created.id;
            }
        } else if (customerId) {
            const linkedCustomer = await getCustomerRow(customerId);
            if (linkedCustomer && linkedCustomer.company_id === companyId) {
                if (customerFieldsChanged(linkedCustomer, customerFields, normalizedPartyId ?? linkedCustomer.party_id)) {
                    await updateCustomerRow(customerId, customerFields);
                }
            } else {
                const created = await createCustomerForCompany(companyId, customerFields);
                customerId = created.id;
            }
        } else {
            const created = await createCustomerForCompany(companyId, customerFields);
            customerId = created.id;
        }
    }

    const savePayload = buildSavePayload(quotation, mapStatusToDb(quotation.status), customerId, normalizedPartyId);
    const { data: saved, error: saveError } = await supabaseAdmin.rpc('save_quotation', {
        p_company_id: companyId,
        p_payload: savePayload,
        p_expected_version: isNewQuotation ? null : (expectedVersion ?? null),
    });
    if (saveError) throw toSaveError(saveError);

    const result = saved as SaveQuotationRpcResult;
    return { ok: true, id: result.id, documentNumber: result.document_number, version: result.version, grandTotal: result.grand_total };
}

// Saves of the same quotation run one at a time (see keyedLock.ts).
const quotationSaveLock = createKeyedLock();

export function registerQuotationRoutes(app: FastifyInstance) {
    app.post('/api/quotations', async (request, reply) => {
        const userId = requireAuth(request, reply);
        if (!userId) return;

        const body = request.body as { quotation?: any; companyId?: string; expectedVersion?: number };
        if (!body?.quotation) {
            return reply.status(400).send({ error: 'Quotation payload is required.' });
        }

        const validationError = validateQuotationPayload(body.quotation);
        if (validationError) {
            return reply.status(400).send({ error: validationError });
        }

        const requestedCompanyId = body.companyId && body.companyId !== 'local-company' ? body.companyId : null;

        try {
            const membership = await getPrimaryMembership(userId);

            if (!membership) {
                return reply.status(400).send({ error: 'No company found for this user. Create a company before saving a quotation.' });
            }

            if (requestedCompanyId && requestedCompanyId !== membership.companyId) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            if (!COMPANY_MANAGEMENT_ROLES.includes(membership.role)) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            const quotationId = typeof body.quotation?.id === 'string' ? body.quotation.id : null;
            const result = quotationId
                ? await quotationSaveLock(`${membership.companyId}:${quotationId}`, () =>
                    saveQuotationToDatabase(body.quotation, membership.companyId, body.expectedVersion, membership.role),
                )
                : await saveQuotationToDatabase(body.quotation, membership.companyId, body.expectedVersion, membership.role);
            return reply.send(result);
        } catch (err: any) {
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            // A version conflict, a plan limit or a validation problem is an expected answer to the
            // caller, not a server fault, so it is logged briefly as a warning without a stack trace.
            if (err?.code === 'QUOTATION_LIMIT_REACHED' || (statusCode >= 400 && statusCode < 500)) {
                app.log.warn(
                    { code: err?.code, statusCode, quotationId: body.quotation?.id },
                    `Quotation save rejected: ${err?.message ?? 'unknown reason'}`,
                );
            } else {
                app.log.error(err, 'Failed to save quotation');
            }
            if (err?.code === 'QUOTATION_LIMIT_REACHED') {
                return reply.status(403).send({ error: err.message, code: err.code });
            }
            if (statusCode === 403) return reply.status(403).send({ error: err?.userSafe ? err.message : 'Forbidden.' });
            if (statusCode === 409) return reply.status(409).send({ error: err.message, code: err.code });
            if (statusCode === 400) return reply.status(400).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to save quotation.' });
        }
    });

    // Changes only the status, for the mobile app, which does not send the whole quotation back.
    // Same rules as a full save: see checkStatusTransition.
    app.post('/api/quotations/:id/status', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = (request.body ?? {}) as { status?: string; note?: string };
        const to = normalizeDbStatus(body.status);
        if (to !== 'Sent' && to !== 'Accepted' && to !== 'Rejected') return reply.status(400).send({ error: 'Choose sent, accepted or rejected.' });
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            const row = await getQuotationRowById(id);
            if (!row || row.company_id !== membership.companyId) return reply.status(404).send({ error: 'Quotation not found.' });
            const from = normalizeDbStatus(row.status);
            const note = String(body.note ?? '').trim() || null;
            if (from === to) return reply.send({ ok: true, status: to });
            // Reopening an accepted quotation stays on the website.
            const transition = from === 'Accepted'
                ? { ok: false as const, statusCode: 409, message: 'This quotation has been accepted and is locked.' }
                : checkStatusTransition(from, to, { isManager: COMPANY_MANAGEMENT_ROLES.includes(membership.role), hasLinkedProject: false, statusNote: note });
            if (!transition.ok) return reply.status(transition.statusCode).send({ error: transition.message });
            if (to === 'Accepted' && isQuotationExpired('Sent', row.valid_until) && !note) {
                return reply.status(400).send({ error: 'This quotation has passed its valid-until date. Add a note explaining why it is being accepted.' });
            }
            const { data, error } = await supabaseAdmin
                .from('documents')
                .update({ status: to, version: Number(row.version) + 1, ...(to === 'Accepted' ? { accepted_at: todayInIndia() } : {}), ...(note ? { status_note: note } : {}) })
                .eq('id', id)
                .eq('company_id', membership.companyId)
                .eq('version', row.version)
                .eq('status', row.status)
                .select('id')
                .maybeSingle();
            if (error) throw error;
            if (!data) return reply.status(409).send({ error: 'This quotation was changed elsewhere. Reload it and try again.' });
            return reply.send({ ok: true, status: to });
        } catch (err: any) {
            app.log.error(err, 'Failed to change quotation status');
            return reply.status(500).send({ error: 'Failed to change the quotation.' });
        }
    });

    app.get('/api/quotations', async (request, reply) => {
        const userId = requireAuth(request, reply);
        if (!userId) return;

        try {
            const membership = await getPrimaryMembership(userId);
            if (!membership) {
                return reply.send({ quotations: [] });
            }
            if (!COMPANY_MANAGEMENT_ROLES.includes(membership.role)) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            const quotations = await getQuotationRowsForCompany(membership.companyId);
            return reply.send({ quotations });
        } catch (err: any) {
            app.log.error(err, 'Failed to list quotations');
            return reply.status(500).send({ error: 'Failed to load quotations.' });
        }
    });

    app.get('/api/quotations/next-sequence', async (request, reply) => {
        const userId = requireAuth(request, reply);
        if (!userId) return;

        const queryCompanyId = (request.query as { companyId?: string }).companyId;
        const requestedCompanyId = queryCompanyId && queryCompanyId !== 'local-company' ? queryCompanyId : null;

        try {
            const membership = await getPrimaryMembership(userId);

            if (!membership) {
                return reply.send({ nextSequence: 1 });
            }

            if (requestedCompanyId && requestedCompanyId !== membership.companyId) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            const preview = await peekNextDocumentNumber(membership.companyId, 'Quotation');
            const match = preview.match(/(\d+)$/);
            return reply.send({ nextSequence: match ? Number(match[1]) : 1 });
        } catch (err: any) {
            app.log.error(err, 'Failed to get quotation sequence');
            return reply.status(500).send({ error: 'Failed to get quotation sequence.' });
        }
    });

    app.get('/api/quotations/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        let quotation: any = null;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                quotation = await getQuotationRowById(id);
                return quotation?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        return reply.send({ quotation });
    });

    app.delete('/api/quotations/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const { data, error } = await supabaseAdmin
                    .from('documents')
                    .select('id, company_id, document_type')
                    .eq('id', id)
                    .eq('document_type', 'Quotation')
                    .eq('is_deleted', false)
                    .maybeSingle();
                if (error) throw error;
                return data?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            // A quotation that is the source of a live project is part of that project's record.
            const { data: linkedProjects, error: linkedError } = await supabaseAdmin
                .from('projects')
                .select('project_number, name')
                .eq('company_id', membership.companyId)
                .eq('source_document_id', id)
                .is('deleted_at', null)
                .limit(1);
            if (linkedError) throw linkedError;
            if ((linkedProjects ?? []).length > 0) {
                const linked = linkedProjects![0];
                return reply.status(409).send({
                    error: `This quotation is the source of project ${linked.project_number || linked.name}. Delete that project first, or keep the quotation.`,
                    code: 'QUOTATION_LINKED_TO_PROJECT',
                });
            }

            const { error } = await supabaseAdmin
                .from('documents')
                .update({
                    is_deleted: true,
                    deleted_at: new Date().toISOString(),
                    deleted_by: membership.userId,
                })
                .eq('id', id)
                .eq('document_type', 'Quotation')
                .eq('is_deleted', false);
            if (error) throw error;

            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete quotation');
            return reply.status(500).send({ error: 'Failed to delete quotation.' });
        }
    });
}

function customerFieldsChanged(existing: any, fields: Record<string, unknown>, partyId: string | null): boolean {
    const normalize = (value: unknown) => value == null ? null : String(value).trim().toLowerCase();
    const normalizeMobile = (value: unknown) => value == null ? null : String(value).replace(/\D/g, '').slice(0, 10) || null;
    const normalizedPartyId = partyId ?? null;
    if (String(existing.party_id ?? '') !== String(normalizedPartyId ?? '')) return true;
    if (normalize(existing.name) !== normalize(fields.name)) return true;
    if (normalize(existing.email) !== normalize(fields.email)) return true;
    if (normalizeMobile(existing.mobile) !== normalizeMobile(fields.mobile)) return true;
    if (normalize(existing.address) !== normalize(fields.address)) return true;
    if (normalize(existing.city) !== normalize(fields.city)) return true;
    if (normalize(existing.state) !== normalize(fields.state)) return true;
    if (normalize(existing.pincode) !== normalize(fields.pincode)) return true;
    return false;
}
