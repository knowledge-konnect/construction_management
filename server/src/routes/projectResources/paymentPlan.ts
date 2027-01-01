import type { FastifyInstance } from 'fastify';
import { authorizeCompany, COMPANY_MANAGEMENT_ROLES } from '../../authz.js';
import { askForPayment, getPaymentPlan } from '../../projects/paymentPlan.js';
import { matchAdvancesToInvoice, matchSafely } from '../../receiptMatching.js';

export function registerPaymentPlanRoutes(app: FastifyInstance) {
    app.get('/api/projects/:projectId/payment-plan', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        const { projectId } = request.params as { projectId: string };
        try {
            return reply.send(await getPaymentPlan(projectId, membership.companyId));
        } catch (err: any) {
            if (err?.statusCode === 404) return reply.status(404).send({ error: err.message });
            app.log.error(err, 'Failed to load payment plan');
            return reply.status(500).send({ error: 'Failed to load the payment plan.' });
        }
    });

    app.post('/api/projects/:projectId/payment-plan/:stageId/ask', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        const { projectId, stageId } = request.params as { projectId: string; stageId: string };
        const { dueDate } = (request.body ?? {}) as { dueDate?: string | null };
        try {
            const invoice = await askForPayment(projectId, stageId, membership.companyId, dueDate || null);
            await matchSafely(() => matchAdvancesToInvoice(String(invoice?.id), membership.companyId), app.log);
            return reply.status(201).send({ invoice });
        } catch (err: any) {
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode >= 400 && statusCode < 500) return reply.status(statusCode).send({ error: err.message });
            app.log.error(err, 'Failed to ask for a payment');
            return reply.status(500).send({ error: 'Failed to ask for this payment.' });
        }
    });
}
