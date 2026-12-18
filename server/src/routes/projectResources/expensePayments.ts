import type { FastifyInstance } from 'fastify';
import { authorizeCompany, authorizeOwnedResource, COMPANY_MANAGEMENT_ROLES } from '../../authz.js';
import { createProjectExpensePaymentForExpense, getProjectExpensePaymentRowById, listProjectExpensePaymentsForExpense, updateProjectExpensePaymentRow, voidProjectExpensePaymentRow } from '../../projects.js';
import { readVoidReason } from '../../dbConflict.js';

export function registerExpensePaymentsRoutes(app: FastifyInstance) {
    // ─── Expense payments ──────────────────────────────────────────────────────
    app.get('/api/project-expense-payments', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const projectExpenseId = (request.query as { projectExpenseId?: string }).projectExpenseId;
        if (!projectExpenseId) return reply.status(400).send({ error: 'Supplier bill is required.' });

        try {
            const payments = await listProjectExpensePaymentsForExpense(projectExpenseId, membership.companyId);
            return reply.send({ payments });
        } catch (err: any) {
            app.log.error(err, 'Failed to list supplier payments');
            return reply.status(500).send({ error: 'Failed to load supplier payments.' });
        }
    });
    app.post('/api/project-expense-payments', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const body = request.body as { payment?: any };
        const payload = body?.payment ?? body;
        if (!payload?.projectExpenseId) return reply.status(400).send({ error: 'Supplier bill is required.' });

        try {
            const payment = await createProjectExpensePaymentForExpense(payload.projectExpenseId, membership.companyId, payload, membership.userId);
            return reply.status(201).send({ payment });
        } catch (err: any) {
            app.log.error(err, 'Failed to create supplier payment');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to save supplier payment.' });
        }
    });
    app.put('/api/project-expense-payments/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as { payment?: any };
        const payload = body?.payment ?? body;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectExpensePaymentRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const payment = await updateProjectExpensePaymentRow(id, membership.companyId, payload ?? {}, membership.userId);
            return reply.send({ payment });
        } catch (err: any) {
            app.log.error(err, 'Failed to update supplier payment');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to update supplier payment.' });
        }
    });
    app.delete('/api/project-expense-payments/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectExpensePaymentRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            await voidProjectExpensePaymentRow(id, membership.companyId, { userId: membership.userId, reason: readVoidReason(request.body) });
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete supplier payment');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to delete supplier payment.' });
        }
    });
}
