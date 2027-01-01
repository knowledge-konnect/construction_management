import type { FastifyInstance } from 'fastify';
import { authorizeCompany, authorizeOwnedResource, QUOTATION_ROLES, STAFF_CANNOT_SHARE } from '../../authz.js';
import { createProjectProgressUpdateForProject, deleteProjectProgressUpdateRow, getProjectCompanyId, getProjectProgressUpdateRowById, getProjectRowById, listProjectProgressUpdatesForProject, updateProjectProgressUpdateRow } from '../../projects.js';
import { getProjectScopedAccessForRead } from '../../routeHelpers.js';

export function registerProgressRoutes(app: FastifyInstance) {
    // ─── Progress updates ──────────────────────────────────────────────────────
    app.get('/api/project-progress-updates', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: QUOTATION_ROLES });
        if (membership) {
            const projectId = (request.query as { projectId?: string }).projectId;
            if (!projectId) {
                return reply.status(400).send({ error: 'Project is required.' });
            }

            try {
                const companyProjectId = await getProjectCompanyId(projectId);
                if (!companyProjectId || companyProjectId !== membership.companyId) {
                    return reply.status(403).send({ error: 'Forbidden.' });
                }

                const updates = await listProjectProgressUpdatesForProject(projectId, membership.companyId);
                return reply.send({ updates });
            } catch (err: any) {
                app.log.error(err, 'Failed to list project progress updates');
                return reply.status(500).send({ error: 'Failed to load site updates.' });
            }
        }

        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) {
            return reply.status(400).send({ error: 'Project is required.' });
        }
        const projectScope = await getProjectScopedAccessForRead(request, reply, 'project progress updates', projectId);
        if (!projectScope) return;

        const project = await getProjectRowById(projectId);
        if (!project) {
            return reply.status(404).send({ error: 'Project not found.' });
        }

        const updates = await listProjectProgressUpdatesForProject(projectId, project.company_id, true);
        return reply.send({ updates });
    });
    app.post('/api/project-progress-updates', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: QUOTATION_ROLES });
        if (!membership) return;

        const body = request.body as { update?: any };
        const payload = body?.update ?? body;
        if (!payload?.projectId) {
            return reply.status(400).send({ error: 'Project is required.' });
        }
        if (membership.role === 'staff' && payload.visibilityStatus === 'published') return reply.status(403).send({ error: STAFF_CANNOT_SHARE });

        try {
            const result = await createProjectProgressUpdateForProject(payload.projectId, membership.companyId, payload, membership.userId);
            return reply.status(201).send({ update: result });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project progress update');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 404 || statusCode === 403) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to save site update.' });
        }
    });
    app.put('/api/project-progress-updates/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as { update?: any };
        const payload = body?.update ?? body;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectProgressUpdateRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: QUOTATION_ROLES },
        );
        if (!membership) return;

        try {
            if (membership.role === 'staff' && payload?.visibilityStatus === 'published') return reply.status(403).send({ error: STAFF_CANNOT_SHARE });
            const result = await updateProjectProgressUpdateRow(id, membership.companyId, payload ?? {});
            return reply.send({ update: result });
        } catch (err: any) {
            app.log.error(err, 'Failed to update project progress update');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 404 || statusCode === 403) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to update site update.' });
        }
    });
    app.delete('/api/project-progress-updates/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectProgressUpdateRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: QUOTATION_ROLES },
        );
        if (!membership) return;

        try {
            await deleteProjectProgressUpdateRow(id, membership.companyId);
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete project progress update');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 404 || statusCode === 403) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to delete site update.' });
        }
    });
}
