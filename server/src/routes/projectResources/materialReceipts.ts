import type { FastifyInstance } from 'fastify';
import { authorizeCompany, COMPANY_MANAGEMENT_ROLES } from '../../authz.js';
import { getProjectCompanyId } from '../../projects.js';
import { createMaterialReceiptForProject, deleteMaterialReceiptForProject, getMaterialReceiptById, listMaterialReceiptsForProject } from '../../materialReceipts.js';

export function registerMaterialReceiptsRoutes(app: FastifyInstance) {
    // ─── Material receipts ─────────────────────────────────────────────────────
    app.get('/api/project-material-receipts', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) return reply.status(400).send({ error: 'Project is required.' });

        try {
            const companyProjectId = await getProjectCompanyId(projectId);
            if (!companyProjectId || companyProjectId !== membership.companyId) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            const materialReceipts = await listMaterialReceiptsForProject(projectId, membership.companyId);
            return reply.send({ materialReceipts });
        } catch (err: any) {
            app.log.error(err, 'Failed to list project material receipts');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to load material receipts.' });
        }
    });
    app.get('/api/project-material-receipts/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            const materialReceipt = await getMaterialReceiptById(id, membership.companyId);
            if (!materialReceipt) {
                return reply.status(404).send({ error: 'Material receipt not found.' });
            }

            const companyProjectId = await getProjectCompanyId(materialReceipt.projectId);
            if (!companyProjectId || companyProjectId !== membership.companyId) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            return reply.send({ materialReceipt });
        } catch (err: any) {
            app.log.error(err, 'Failed to fetch project material receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to load material receipt.' });
        }
    });
    app.post('/api/project-material-receipts', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const body = request.body as { materialReceipt?: any };
        const payload = body?.materialReceipt ?? body;
        if (!payload?.projectId) {
            return reply.status(400).send({ error: 'Project is required.' });
        }

        try {
            const materialReceipt = await createMaterialReceiptForProject(payload.projectId, membership.companyId, payload);
            return reply.status(201).send({ materialReceipt });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project material receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to save material receipt.' });
        }
    });
    app.delete('/api/project-material-receipts/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            const deleted = await deleteMaterialReceiptForProject(id, membership.companyId);
            return reply.send({ ok: deleted });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete project material receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to delete material receipt.' });
        }
    });
}
