import type { FastifyInstance } from 'fastify';
import { authorizeCompany, COMPANY_MANAGEMENT_ROLES, QUOTATION_ROLES, STAFF_CANNOT_SHARE } from '../../authz.js';
import { createProjectAttachmentForProject, createProjectClientAccessForProject, deleteProjectAttachmentRow, shareProjectAttachment, getProjectRowById, listProjectAttachmentsForProject, listProjectClientAccessForProject, revokeProjectClientAccessRow } from '../../projects.js';
import { getProjectScopedAccessForRead } from '../../routeHelpers.js';

export function registerAccessRoutes(app: FastifyInstance) {
    // ─── Attachments ───────────────────────────────────────────────────────────
    app.get('/api/project-attachments', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: QUOTATION_ROLES });
        if (membership) {
            const projectId = (request.query as { projectId?: string }).projectId;
            if (!projectId) return reply.status(400).send({ error: 'Project is required.' });

            try {
                const attachments = await listProjectAttachmentsForProject(projectId, membership.companyId, false, membership.role !== 'staff');
                return reply.send({ attachments });
            } catch (err: any) {
                app.log.error(err, 'Failed to list project attachments');
                return reply.status(500).send({ error: 'Failed to load project attachments.' });
            }
        }

        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) return reply.status(400).send({ error: 'Project is required.' });
        const projectScope = await getProjectScopedAccessForRead(request, reply, 'project attachments', projectId);
        if (!projectScope) return;

        const project = await getProjectRowById(projectId);
        if (!project) {
            return reply.status(404).send({ error: 'Project not found.' });
        }

        const attachments = await listProjectAttachmentsForProject(projectId, project.company_id, true);
        return reply.send({ attachments });
    });
    app.post('/api/project-attachments', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: QUOTATION_ROLES });
        if (!membership) return;

        const body = request.body as { attachment?: any };
        const payload = body?.attachment ?? body;
        if (!payload?.projectId) return reply.status(400).send({ error: 'Project is required.' });
        if (membership.role === 'staff' && payload.visibilityStatus === 'published') return reply.status(403).send({ error: STAFF_CANNOT_SHARE });

        try {
            const attachment = await createProjectAttachmentForProject(payload.projectId, membership.companyId, payload, membership.userId);
            return reply.status(201).send({ attachment });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project attachment');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to save project attachment.' });
        }
    });
    app.put('/api/project-attachments/:id', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            const attachment = await shareProjectAttachment((request.params as { id: string }).id, membership.companyId, (request.body as any)?.visibilityStatus);
            return reply.send({ attachment });
        } catch (err: any) {
            if (err?.statusCode >= 400 && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.message });
            app.log.error(err, 'Failed to change who sees a document');
            return reply.status(500).send({ error: 'Failed to update this document.' });
        }
    });
    app.delete('/api/project-attachments/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            await deleteProjectAttachmentRow(id, membership.companyId);
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete project attachment');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 403 || statusCode === 404) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to delete project attachment.' });
        }
    });
    // ─── Client access ─────────────────────────────────────────────────────────
    app.get('/api/project-client-access', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) return reply.status(400).send({ error: 'Project is required.' });

        try {
            const access = await listProjectClientAccessForProject(projectId, membership.companyId);
            return reply.send({ access });
        } catch (err: any) {
            app.log.error(err, 'Failed to list project client access');
            return reply.status(500).send({ error: 'Failed to load project customer access.' });
        }
    });
    app.post('/api/project-client-access', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const body = request.body as { access?: any };
        const payload = body?.access ?? body;
        if (!payload?.projectId) return reply.status(400).send({ error: 'Project is required.' });

        try {
            const access = await createProjectClientAccessForProject(payload.projectId, membership.companyId, payload, membership.userId);
            const { invitation, ...row } = access as typeof access & { invitation?: { token: string; expiresAt: string } };
            return reply.status(201).send({ access: row, ...(invitation ? { invitation } : {}) });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project client access');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to create project customer access.' });
        }
    });
    app.delete('/api/project-client-access/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            await revokeProjectClientAccessRow(id, membership.companyId);
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to revoke project client access');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 403 || statusCode === 404) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to revoke project customer access.' });
        }
    });
}
