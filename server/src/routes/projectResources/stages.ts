import type { FastifyInstance } from 'fastify';
import { authorizeCompany, authorizeOwnedResource, QUOTATION_ROLES } from '../../authz.js';
import { createProjectStageForProject, deleteProjectStageRow, getProjectCompanyId, getProjectRowById, getProjectStageRowById, listProjectStagesForProject, updateProjectStageRow } from '../../projects.js';
import { getProjectScopedAccessForRead } from '../../routeHelpers.js';

export function registerStagesRoutes(app: FastifyInstance) {
    // ─── Stages ────────────────────────────────────────────────────────────────
    app.get('/api/project-stages', async (request, reply) => {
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

                const stages = await listProjectStagesForProject(projectId, membership.companyId);
                return reply.send({ stages });
            } catch (err: any) {
                app.log.error(err, 'Failed to list project stages');
                return reply.status(500).send({ error: 'Failed to load project stages.' });
            }
        }

        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) {
            return reply.status(400).send({ error: 'Project is required.' });
        }
        const projectScope = await getProjectScopedAccessForRead(request, reply, 'project stages', projectId);
        if (!projectScope) return;

        const project = await getProjectRowById(projectId);
        if (!project) {
            return reply.status(404).send({ error: 'Project not found.' });
        }

        const stages = await listProjectStagesForProject(projectId, project.company_id);
        return reply.send({ stages });
    });
    app.post('/api/project-stages', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: QUOTATION_ROLES });
        if (!membership) return;

        const body = request.body as { stage?: any };
        const payload = body?.stage ?? body;
        if (!payload?.projectId) {
            return reply.status(400).send({ error: 'Project is required.' });
        }

        try {
            const result = await createProjectStageForProject(payload.projectId, membership.companyId, payload, membership.userId);
            return reply.status(201).send({ stage: result });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project stage');
            const statusCode = typeof err?.statusCode === 'number'
                ? err.statusCode
                : err?.code === '23505'
                    ? 409
                    : 500;
            if (statusCode === 400 || statusCode === 404 || statusCode === 403 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to save project stage.' });
        }
    });
    app.put('/api/project-stages/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as { stage?: any };
        const payload = body?.stage ?? body;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectStageRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: QUOTATION_ROLES },
        );
        if (!membership) return;

        try {
            const result = await updateProjectStageRow(id, membership.companyId, payload ?? {});
            return reply.send({ stage: result });
        } catch (err: any) {
            app.log.error(err, 'Failed to update project stage');
            const statusCode = typeof err?.statusCode === 'number'
                ? err.statusCode
                : err?.code === '23505'
                    ? 409
                    : 500;
            if (statusCode === 400 || statusCode === 404 || statusCode === 403 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to update project stage.' });
        }
    });
    app.delete('/api/project-stages/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectStageRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: QUOTATION_ROLES },
        );
        if (!membership) return;

        try {
            await deleteProjectStageRow(id, membership.companyId);
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete project stage');
            const statusCode = typeof err?.statusCode === 'number'
                ? err.statusCode
                : err?.code === '23505'
                    ? 409
                    : 500;
            if (statusCode === 400 || statusCode === 404 || statusCode === 403 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to delete project stage.' });
        }
    });
}
