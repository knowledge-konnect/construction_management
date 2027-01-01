import { applyTotalCountHeader, parsePageRequest } from '../pagination.js';
import type { FastifyInstance } from 'fastify';
import {
    authorizeCompany,
    authorizeOwnedResource,
    COMPANY_MANAGEMENT_ROLES,
    getPrimaryMembership,
    requireAuth,
} from '../authz.js';
import {
    createReceiptAllocationForInvoice,
    createReceiptForCompany,
    deleteReceiptRow,
    getReceiptRowById,
    listPaymentAllocationsForReceipt,
    listReceiptsForCompany,
    removeReceiptAllocation,
    updateReceiptRow,
} from '../receipts.js';
import { readVoidReason } from '../dbConflict.js';
import { peekNextDocumentNumber } from '../sequence.js';
import { matchReceiptToInvoices, matchSafely } from '../receiptMatching.js';

export function registerReceiptRoutes(app: FastifyInstance) {
    app.get('/api/receipts', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const { projectId, customerId } = request.query as { projectId?: string; customerId?: string };
        try {
            const paging = parsePageRequest(request.query);
            const receipts = await listReceiptsForCompany(membership.companyId, {
                // No projectId = every receipt; the literal 'null' = company-level receipts only.
                projectId: projectId === 'null' ? null : projectId || undefined,
                customerId: customerId && customerId !== 'null' ? customerId : null,
            }, paging);
            applyTotalCountHeader(reply, paging);
            return reply.send({ receipts });
        } catch (err: any) {
            app.log.error(err, 'Failed to list receipts');
            return reply.status(500).send({ error: 'Failed to load receipts.' });
        }
    });

    // Preview only: the number is assigned when the receipt is saved, so a concurrent save can take it first.
    app.get('/api/receipts/next-number', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            const nextNumber = await peekNextDocumentNumber(membership.companyId, 'Receipt');
            return reply.send({ nextNumber });
        } catch (err: any) {
            app.log.error(err, 'Failed to preview receipt number');
            return reply.status(500).send({ error: 'Failed to get the next receipt number.' });
        }
    });

    app.get('/api/receipts/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const receipt = await getReceiptRowById(id);
                return receipt?.companyId ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        const receipt = await getReceiptRowById(id);
        if (!receipt) {
            return reply.status(404).send({ error: 'Receipt not found.' });
        }

        const allocations = await listPaymentAllocationsForReceipt(id, membership.companyId);
        return reply.send({ receipt: { ...receipt, allocations } });
    });

    app.post('/api/receipts', async (request, reply) => {
        const userId = requireAuth(request, reply);
        if (!userId) return;

        const body = request.body as { receipt?: any; companyId?: string };
        if (!body?.receipt) {
            return reply.status(400).send({ error: 'Receipt payload is required.' });
        }

        const membership = await getPrimaryMembership(userId);
        if (!membership) {
            return reply.status(400).send({ error: 'No company found for this user. Create a company before saving a receipt.' });
        }

        const requestedCompanyId = body.companyId && body.companyId !== 'local-company' ? body.companyId : null;
        if (requestedCompanyId && requestedCompanyId !== membership.companyId) {
            return reply.status(403).send({ error: 'Forbidden.' });
        }
        if (!COMPANY_MANAGEMENT_ROLES.includes(membership.role)) {
            return reply.status(403).send({ error: 'Forbidden.' });
        }

        try {
            const receipt = await createReceiptForCompany(
                membership.companyId,
                { ...body.receipt, company_id: membership.companyId },
                userId,
            );
            await matchSafely(() => matchReceiptToInvoices(receipt.id, membership.companyId), app.log);
            return reply.status(201).send({ receipt: (await getReceiptRowById(receipt.id)) ?? receipt });
        } catch (err: any) {
            app.log.error(err, 'Failed to create receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 403) return reply.status(403).send({ error: err.message || 'Forbidden.' });
            if (statusCode === 404) return reply.status(404).send({ error: err.message || 'Resource not found.' });
            if (statusCode === 400 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
            const isProduction = process.env.NODE_ENV === 'production';
            return reply.status(500).send({
                error: isProduction ? 'Failed to save receipt.' : (err.message || 'Failed to save receipt.'),
            });
        }
    });

    app.put('/api/receipts/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as any;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const receipt = await getReceiptRowById(id);
                return receipt?.companyId ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const receipt = await updateReceiptRow(id, membership.companyId, body ?? {});
            return reply.send({ receipt });
        } catch (err: any) {
            app.log.error(err, 'Failed to update receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to update receipt.' });
        }
    });

    app.delete('/api/receipts/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const receipt = await getReceiptRowById(id);
                return receipt?.companyId ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            // Taking a payment off its invoice is for owners and admins, as in the DELETE of an allocation below
            if (!COMPANY_MANAGEMENT_ROLES.includes(membership.role) && ((await getReceiptRowById(id))?.allocatedAmount ?? 0) > 0) {
                return reply.status(403).send({ error: 'This payment has paid an invoice. Ask the owner to cancel it.' });
            }
            await deleteReceiptRow(id, membership.companyId, { userId: membership.userId, reason: readVoidReason(request.body) });
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to delete receipt.' });
        }
    });

    app.get('/api/receipts/:id/allocations', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const receipt = await getReceiptRowById(id);
                return receipt?.companyId ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const allocations = await listPaymentAllocationsForReceipt(id, membership.companyId);
            return reply.send({ allocations });
        } catch (err: any) {
            app.log.error(err, 'Failed to list receipt allocations');
            return reply.status(500).send({ error: 'Failed to load receipt adjustments.' });
        }
    });

    app.post('/api/receipts/:id/allocations', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as {
            invoiceId?: string;
            invoice_id?: string;
            amount?: number | string;
            invoiceAmount?: number | string;
        };
        const invoiceId = body?.invoiceId ?? body?.invoice_id;
        const amount = body?.amount ?? body?.invoiceAmount ?? 0;

        if (!invoiceId) {
            return reply.status(400).send({ error: 'Invoice is required.' });
        }

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const receipt = await getReceiptRowById(id);
                return receipt?.companyId ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const result = await createReceiptAllocationForInvoice(id, invoiceId, membership.companyId, amount);
            return reply.status(201).send(result);
        } catch (err: any) {
            app.log.error(err, 'Failed to allocate receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to adjust receipt against invoice.' });
        }
    });

    // Removing an applied payment is a correction, so it is limited to owners and admins and needs a reason.
    app.delete('/api/receipts/:id/allocations/:allocationId', async (request, reply) => {
        const { id, allocationId } = request.params as { id: string; allocationId: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const receipt = await getReceiptRowById(id);
                return receipt?.companyId ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const result = await removeReceiptAllocation(id, allocationId, membership.companyId, {
                userId: membership.userId,
                reason: readVoidReason(request.body),
            });
            return reply.send(result);
        } catch (err: any) {
            app.log.error(err, 'Failed to remove receipt allocation');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to remove the adjustment against the invoice.' });
        }
    });
}
