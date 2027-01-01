import type { FastifyInstance } from 'fastify';
import { authorizeCompany, COMPANY_MANAGEMENT_ROLES } from '../../authz.js';
import { getProjectCompanyId } from '../../projects.js';
import { cancelPurchaseOrder, createPurchaseOrderForProject, getPurchaseOrderById, listPurchaseOrdersForProject, updatePurchaseOrderForProject, updatePurchaseOrderStatus } from '../../purchaseOrders.js';

export function registerPurchaseOrdersRoutes(app: FastifyInstance) {
    // ─── Purchase orders ───────────────────────────────────────────────────────
    app.get('/api/project-purchase-orders', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) return reply.status(400).send({ error: 'Project is required.' });

        try {
            const companyProjectId = await getProjectCompanyId(projectId);
            if (!companyProjectId || companyProjectId !== membership.companyId) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            const purchaseOrders = await listPurchaseOrdersForProject(projectId, membership.companyId);
            return reply.send({ purchaseOrders });
        } catch (err: any) {
            app.log.error(err, 'Failed to list project purchase orders');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to load purchase orders.' });
        }
    });
    app.get('/api/project-purchase-orders/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            const purchaseOrder = await getPurchaseOrderById(id, membership.companyId);
            if (!purchaseOrder) {
                return reply.status(404).send({ error: 'Purchase order not found.' });
            }

            const companyProjectId = await getProjectCompanyId(purchaseOrder.projectId);
            if (!companyProjectId || companyProjectId !== membership.companyId) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            return reply.send({ purchaseOrder });
        } catch (err: any) {
            app.log.error(err, 'Failed to fetch project purchase order');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 403 || statusCode === 404) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to load purchase order.' });
        }
    });
    app.post('/api/project-purchase-orders', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const body = request.body as { purchaseOrder?: any };
        const payload = body?.purchaseOrder ?? body;
        if (!payload?.projectId) {
            return reply.status(400).send({ error: 'Project is required.' });
        }

        try {
            const purchaseOrder = await createPurchaseOrderForProject(payload.projectId, membership.companyId, payload);
            return reply.status(201).send({ purchaseOrder });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project purchase order');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to save purchase order.' });
        }
    });
    app.put('/api/project-purchase-orders/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as { purchaseOrder?: any };
        const payload = body?.purchaseOrder ?? body;

        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            const existing = await getPurchaseOrderById(id, membership.companyId);
            if (!existing) {
                return reply.status(404).send({ error: 'Purchase order not found.' });
            }

            const purchaseOrder = await updatePurchaseOrderForProject(id, membership.companyId, payload ?? {});
            return reply.send({ purchaseOrder });
        } catch (err: any) {
            app.log.error(err, 'Failed to update project purchase order');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to update purchase order.' });
        }
    });
    app.patch('/api/project-purchase-orders/:id/status', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const status = (request.body as { status?: unknown })?.status ?? (request.body as any)?.purchaseOrder?.status;
        if (!status) {
            return reply.status(400).send({ error: 'Status is required.' });
        }

        try {
            const purchaseOrder = await updatePurchaseOrderStatus(id, membership.companyId, status);
            return reply.send({ purchaseOrder });
        } catch (err: any) {
            app.log.error(err, 'Failed to update project purchase order status');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to update purchase order status.' });
        }
    });
    app.post('/api/project-purchase-orders/:id/cancel', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            const purchaseOrder = await cancelPurchaseOrder(id, membership.companyId);
            return reply.send({ purchaseOrder });
        } catch (err: any) {
            app.log.error(err, 'Failed to cancel project purchase order');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to cancel purchase order.' });
        }
    });
}
