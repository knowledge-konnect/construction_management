import type { FastifyInstance } from 'fastify';
import { findUserById } from '../auth.js';
import { requireAuth, resolveProjectScopedAccess } from '../authz.js';
import { getInvoiceRowById } from '../invoices.js';
import { invoicePdf, receiptPdf } from '../pdfs.js';
import { getClientPortalMoney } from '../projects/clientPortalMoney.js';
import { getProjectRowById } from '../projects.js';
import { getReceiptRowById, listProjectReceiptRows } from '../receipts.js';

const kinds = {
    invoices: { find: getInvoiceRowById, projectOf: (row: any) => row?.project_id, make: invoicePdf },
    receipts: { find: getReceiptRowById, projectOf: (row: any) => row?.projectId, make: receiptPdf },
} as const;

/** The customer's own invoice and receipt PDFs: only the ones that their project page lists. */
export function registerExternalPdfRoutes(app: FastifyInstance) {
    app.get('/api/external/:kind/:id/pdf', async (request, reply) => {
        const userId = requireAuth(request, reply);
        if (!userId) return;
        const { kind, id } = request.params as { kind: keyof typeof kinds; id: string };
        const notFound = () => reply.status(404).send({ error: 'This paper was not found.' });
        if ((kind !== 'invoices' && kind !== 'receipts') || !/^[0-9a-f-]{36}$/i.test(id)) return notFound();

        try {
            const user = await findUserById(userId);
            if (user?.role !== 'client') return reply.status(403).send({ error: 'Forbidden.' });
            const { find, projectOf, make } = kinds[kind];
            const row: any = await find(id);
            const projectId = projectOf(row);
            const scope = projectId ? await resolveProjectScopedAccess(userId) : null;
            if (!projectId || !scope?.clientProjectIds.includes(String(projectId))) return notFound();

            const project = await getProjectRowById(projectId);
            if (!project || project.deleted_at) return notFound();
            const money = await getClientPortalMoney(project, await listProjectReceiptRows(projectId), String(user.email ?? '').trim().toLowerCase());
            if (!money[kind].some((one: any) => one.id === id)) return notFound();

            const pdf = await make(row, String(project.company_id));
            return reply.type('application/pdf').header('Cache-Control', 'private, no-store').send(pdf);
        } catch (err: any) {
            app.log.error(err, 'Failed to make a PDF for a customer');
            return reply.status(500).send({ error: 'Could not make the PDF. Please try again.' });
        }
    });
}
