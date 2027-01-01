import type { FastifyInstance } from 'fastify';
import { authorizeCompany, COMPANY_MANAGEMENT_ROLES } from '../../authz.js';
import { getWeeklyUpdate, shareSiteUpdates } from '../../weeklyUpdate.js';

export function registerWeeklyUpdateRoutes(app: FastifyInstance) {
    app.get('/api/projects/:projectId/weekly-update', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            return reply.send(await getWeeklyUpdate((request.params as { projectId: string }).projectId, membership.companyId));
        } catch (err: any) {
            if (err?.statusCode === 404) return reply.status(404).send({ error: err.message });
            app.log.error(err, 'Failed to prepare the weekly update');
            return reply.status(500).send({ error: 'Failed to prepare the weekly update.' });
        }
    });

    app.post('/api/projects/:projectId/share-photos', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            await shareSiteUpdates((request.params as { projectId: string }).projectId, membership.companyId, (request.body as any)?.ids);
            return reply.send({ ok: true });
        } catch (err: any) {
            if (err?.statusCode === 400 || err?.statusCode === 404) return reply.status(err.statusCode).send({ error: err.message });
            app.log.error(err, 'Failed to share photos');
            return reply.status(500).send({ error: 'Failed to share the photos.' });
        }
    });
}
