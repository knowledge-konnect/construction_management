import type { FastifyInstance } from 'fastify';
import { authorizeOwnedResource, COMPANY_MANAGEMENT_ROLES } from '../authz.js';
import { getFlatBillingRow } from '../flatBilling.js';
import { getInvoiceRowById } from '../invoices.js';
import { flatBookingPdf, invoicePdf, quotationPdf, receiptPdf } from '../pdfs.js';
import { getReceiptRowById } from '../receipts.js';
import { getQuotationRowById } from '../routeHelpers.js';

// GET /api/<kind>/:id/pdf, for the people who can open the same record with GET /api/<kind>/:id
const kinds = [
    { path: 'quotations', find: getQuotationRowById, companyOf: (row: any) => row?.company_id, make: quotationPdf },
    { path: 'invoices', find: getInvoiceRowById, companyOf: (row: any) => row?.company_id, make: invoicePdf },
    { path: 'receipts', find: getReceiptRowById, companyOf: (row: any) => row?.companyId, make: receiptPdf },
    { path: 'flat-billings', find: getFlatBillingRow, companyOf: (row: any) => row?.company_id, make: flatBookingPdf },
] as const;

export function registerPdfRoutes(app: FastifyInstance) {
    for (const { path, find, companyOf, make } of kinds) {
        app.get(`/api/${path}/:id/pdf`, async (request, reply) => {
            const { id } = request.params as { id: string };
            let row: any = null;
            const membership = await authorizeOwnedResource(
                request,
                reply,
                async () => {
                    row = await find(id);
                    return companyOf(row) ?? null;
                },
                { allowedRoles: COMPANY_MANAGEMENT_ROLES },
            );
            if (!membership) return;
            try {
                const pdf = await make(row, membership.companyId);
                return reply.type('application/pdf').header('Cache-Control', 'private, no-store').send(pdf);
            } catch (err: any) {
                app.log.error(err, `Failed to make the PDF of ${path}`);
                return reply.status(500).send({ error: 'Could not make the PDF. Please try again.' });
            }
        });
    }
}
