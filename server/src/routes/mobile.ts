import type { FastifyInstance } from 'fastify';
import { authorizeCompany, QUOTATION_ROLES } from '../authz.js';
import { createSiteUpdate, listMobileProjects, listSiteUpdates } from '../siteUpdates.js';

// Only for the mobile app. Owners, admins and staff can use them, so none of them sends an amount.
export function registerMobileRoutes(app: FastifyInstance) {
    app.get('/api/mobile/my-projects', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: QUOTATION_ROLES });
        if (!membership) return;
        try {
            return reply.send({ projects: await listMobileProjects(membership.companyId) });
        } catch (err: any) {
            app.log.error(err, 'Failed to list mobile projects');
            return reply.status(500).send({ error: 'Failed to load projects.' });
        }
    });

    // ?projectId= gives one project's photos, ?mine=true the caller's own
    app.get('/api/mobile/site-updates', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: QUOTATION_ROLES });
        if (!membership) return;
        const { projectId, mine } = request.query as { projectId?: string; mine?: string };
        try {
            const updates = await listSiteUpdates(membership.companyId, { projectId, userId: mine === 'true' ? membership.userId : undefined });
            return reply.send({ updates });
        } catch (err: any) {
            app.log.error(err, 'Failed to list site photos');
            return reply.status(500).send({ error: 'Failed to load site photos.' });
        }
    });

    app.post('/api/mobile/site-updates', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: QUOTATION_ROLES });
        if (!membership) return;
        try {
            return reply.status(201).send({ update: await createSiteUpdate(membership.companyId, membership.userId, request.body) });
        } catch (err: any) {
            if (err?.statusCode >= 400 && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.message });
            app.log.error(err, 'Failed to save site photo');
            return reply.status(500).send({ error: 'Failed to save the photo.' });
        }
    });
}
