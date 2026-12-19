import type { FastifyInstance } from 'fastify';
import { authorizeCompany, authorizeOwnedResource, COMPANY_MANAGEMENT_ROLES } from '../authz.js';
import {
    createCompanyExpense,
    getCompanyExpenseRow,
    listCompanyExpenseCategories,
    listCompanyExpenses,
    updateCompanyExpense,
    voidCompanyExpense,
} from '../companyExpenses.js';

// Company expenses (overhead not tied to a project). Owners and admins only: staff, clients and investors
// cannot see or change them, including their totals.
const PASS_THROUGH = new Set([400, 403, 404, 409]);

function sendError(app: FastifyInstance, reply: any, err: any, logMessage: string, fallback: string) {
    app.log.error(err, logMessage);
    const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    if (PASS_THROUGH.has(statusCode)) return reply.status(statusCode).send({ error: err.message });
    return reply.status(500).send({ error: fallback });
}

const ownerOf = (id: string) => async () => (await getCompanyExpenseRow(id))?.company_id ?? null;

export function registerCompanyExpenseRoutes(app: FastifyInstance) {
    app.get('/api/company-expenses', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        const query = request.query as { from?: string; to?: string; status?: string; includeVoid?: string };
        try {
            const result = await listCompanyExpenses(membership.companyId, {
                from: query.from || null,
                to: query.to || null,
                status: query.status || null,
                includeVoid: query.includeVoid === 'true',
            });
            return reply.send(result);
        } catch (err: any) {
            return sendError(app, reply, err, 'Failed to list office & general expenses', 'Failed to load office & general expenses.');
        }
    });

    app.get('/api/company-expenses/categories', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            return reply.send({ categories: await listCompanyExpenseCategories(membership.companyId) });
        } catch (err: any) {
            return sendError(app, reply, err, 'Failed to list office & general expense categories', 'Failed to load categories.');
        }
    });

    app.post('/api/company-expenses', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        const body = request.body as { expense?: any };
        try {
            const expense = await createCompanyExpense(membership.companyId, membership.userId, body?.expense ?? body ?? {});
            return reply.status(201).send({ expense });
        } catch (err: any) {
            return sendError(app, reply, err, 'Failed to create office & general expense', 'Failed to save office & general expense.');
        }
    });

    app.put('/api/company-expenses/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeOwnedResource(request, reply, ownerOf(id), { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        const body = request.body as { expense?: any };
        try {
            const expense = await updateCompanyExpense(id, membership.companyId, membership.userId, body?.expense ?? body ?? {});
            return reply.send({ expense });
        } catch (err: any) {
            return sendError(app, reply, err, 'Failed to update office & general expense', 'Failed to update office & general expense.');
        }
    });

    app.delete('/api/company-expenses/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeOwnedResource(request, reply, ownerOf(id), { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            await voidCompanyExpense(id, membership.companyId, membership.userId, (request.body as { reason?: unknown } | null)?.reason);
            return reply.send({ ok: true });
        } catch (err: any) {
            return sendError(app, reply, err, 'Failed to cancel office & general expense', 'Failed to cancel office & general expense.');
        }
    });
}
