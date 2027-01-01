import type { FastifyInstance, FastifyReply } from 'fastify';
import { findUserById } from '../../auth.js';
import { authorizeCompany, COMPANY_MANAGEMENT_ROLES, requireAuth, resolveProjectScopedAccess } from '../../authz.js';
import { answerExtraWork, createExtraWork, findExtraWork, listExtraWorks, toExtraWork } from '../../projects/extraWorks.js';

export function registerExtraWorkRoutes(app: FastifyInstance) {
    const failed = (reply: FastifyReply, err: any, message: string) => {
        if (err?.statusCode >= 400 && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.message });
        app.log.error(err, message);
        return reply.status(500).send({ error: `${message}.` });
    };

    app.get('/api/projects/:projectId/extra-works', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            const rows = await listExtraWorks((request.params as { projectId: string }).projectId, membership.companyId);
            return reply.send({ extraWorks: rows.map(toExtraWork) });
        } catch (err) {
            return failed(reply, err, 'Failed to load the extra work');
        }
    });

    app.post('/api/projects/:projectId/extra-works', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            const extraWork = await createExtraWork((request.params as { projectId: string }).projectId, membership.companyId, membership.userId, request.body);
            return reply.status(201).send({ extraWork });
        } catch (err) {
            return failed(reply, err, 'Failed to save the extra work');
        }
    });

    // The builder takes it back, or writes down that the customer agreed by phone or message
    app.post('/api/extra-works/:id/answer', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        const { status, note } = (request.body ?? {}) as { status?: string; note?: string };
        if (status !== 'withdrawn' && status !== 'approved') return reply.status(400).send({ error: 'Choose an answer.' });
        try {
            const extraWork = await answerExtraWork((request.params as { id: string }).id, membership.companyId, { status, userId: membership.userId, byCustomer: false, note });
            return reply.send({ extraWork });
        } catch (err) {
            return failed(reply, err, 'Failed to save the answer');
        }
    });

    // The customer's own answer
    app.post('/api/external/extra-works/:id/answer', async (request, reply) => {
        const userId = requireAuth(request, reply);
        if (!userId) return;
        const { status, note } = (request.body ?? {}) as { status?: string; note?: string };
        if (status !== 'approved' && status !== 'rejected') return reply.status(400).send({ error: 'Choose yes or no.' });
        try {
            const user = await findUserById(userId);
            if (user?.role !== 'client') return reply.status(403).send({ error: 'Forbidden.' });
            const scope = await resolveProjectScopedAccess(userId);
            const row = await findExtraWork((request.params as { id: string }).id, scope?.clientProjectIds ?? []);
            if (!row) return reply.status(404).send({ error: 'This extra work was not found.' });
            const extraWork = await answerExtraWork(row.id, row.company_id, { status, userId, byCustomer: true, note });
            return reply.send({ extraWork });
        } catch (err) {
            return failed(reply, err, 'Failed to save your answer');
        }
    });
}
