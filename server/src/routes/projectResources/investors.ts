import type { FastifyInstance } from 'fastify';
import { supabaseAdmin } from '../../auth.js';
import { acceptInvestorInvitation, getInvestorInvitationPreview, publicInvitationRow, inviteProjectInvestor, revokeProjectInvestorAccess } from '../../projects/investorInvitations.js';
import { requireAuth } from '../../authz.js';
import { acceptClientInvitation, getClientInvitationPreview } from '../../projects/clientInvitations.js';
import { authorizeCompany, authorizeOwnedResource, COMPANY_MANAGEMENT_ROLES } from '../../authz.js';
import { createInvestorContributionForInvestor, createProjectInvestorForProject, deleteInvestorContributionRow, deleteProjectInvestorRow, getInvestorContributionHistory, getInvestorContributionRowById, getProjectInvestorCompanyIdById, getProjectInvestorRowById, listInvestorContributionsForInvestor, listProjectInvestorsForProject, updateInvestorContributionRow, updateProjectInvestorRow } from '../../projects.js';
import { readVoidReason } from '../../dbConflict.js';

export function registerInvestorsRoutes(app: FastifyInstance) {
    // ─── Investors ─────────────────────────────────────────────────────────────
    app.get('/api/project-investors', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) return reply.status(400).send({ error: 'Project is required.' });

        try {
            const investors = await listProjectInvestorsForProject(projectId, membership.companyId);
            return reply.send({ investors: investors.map(publicInvitationRow) });
        } catch (err: any) {
            app.log.error(err, 'Failed to list project investors');
            return reply.status(500).send({ error: 'Failed to load project investors.' });
        }
    });
    app.post('/api/project-investors', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const body = request.body as { investor?: any };
        const payload = body?.investor ?? body;

        const { isNonEmptyString } = await import('../../validation.js');
        if (!payload?.projectId || !isNonEmptyString(payload?.name)) {
            return reply.status(400).send({ error: 'Project and investor name are required.' });
        }

        try {
            const investor = await createProjectInvestorForProject(payload.projectId, membership.companyId, payload, membership.userId);
            return reply.status(201).send({ investor: publicInvitationRow(investor) });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project investor');
            if (err?.code === '42703' && String(err?.message ?? '').includes('party_id')) {
                return reply.status(500).send({
                    error: 'Investor-party linking is not available because the database schema is outdated. Please run migration 0009_project_investor_party_id.sql.',
                });
            }
            const statusCode = typeof err?.statusCode === 'number'
                ? err.statusCode
                : err?.code === '23505'
                    ? 409
                    : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message || 'This investor is already linked to this project.' });
            }
            return reply.status(500).send({ error: 'Failed to save project investor.' });
        }
    });
    app.put('/api/project-investors/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as { investor?: any };
        const payload = body?.investor ?? body;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectInvestorRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const investor = await updateProjectInvestorRow(id, membership.companyId, payload ?? {});
            return reply.send({ investor: publicInvitationRow(investor) });
        } catch (err: any) {
            app.log.error(err, 'Failed to update project investor');
            if (err?.code === '42703' && String(err?.message ?? '').includes('party_id')) {
                return reply.status(500).send({
                    error: 'Investor-party linking is not available because the database schema is outdated. Please run migration 0009_project_investor_party_id.sql.',
                });
            }
            const statusCode = typeof err?.statusCode === 'number'
                ? err.statusCode
                : err?.code === '23505'
                    ? 409
                    : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message || 'This investor is already linked to this project.' });
            }
            return reply.status(500).send({ error: 'Failed to update project investor.' });
        }
    });
    app.delete('/api/project-investors/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => getProjectInvestorCompanyIdById(id),
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            await deleteProjectInvestorRow(id, membership.companyId);
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete project investor');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 403 || statusCode === 404) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to delete project investor.' });
        }
    });
    // ─── Portal invitations (copy-link; no email is sent) ──────────────────────
    const investorCompanyId = async (id: string) => getProjectInvestorCompanyIdById(id);
    const invitationError = (reply: any, err: any, fallback: string) => {
        const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
        if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
        return reply.status(500).send({ error: fallback });
    };
    app.post('/api/project-investors/:id/invite', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeOwnedResource(request, reply, () => investorCompanyId(id), { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            const { token, expiresAt, investor } = await inviteProjectInvestor(id, membership.companyId, membership.userId);
            return reply.send({ invitation: { token, expiresAt }, investor });
        } catch (err: any) {
            app.log.error(err, 'Failed to invite investor');
            return invitationError(reply, err, 'Failed to create the invitation.');
        }
    });
    app.post('/api/project-investors/:id/revoke-access', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeOwnedResource(request, reply, () => investorCompanyId(id), { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        try {
            const investor = await revokeProjectInvestorAccess(id, membership.companyId);
            return reply.send({ investor });
        } catch (err: any) {
            app.log.error(err, 'Failed to revoke investor access');
            return invitationError(reply, err, 'Failed to revoke access.');
        }
    });
    app.get('/api/invitations/:token', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request, reply) => {
        try {
            const { token } = request.params as { token: string };
            return reply.send((await getClientInvitationPreview(token)) ?? { kind: 'investor', ...(await getInvestorInvitationPreview(token)) });
        } catch (err: any) {
            if (err?.statusCode !== 400) app.log.error(err, 'Failed to read invitation');
            return invitationError(reply, err, 'Failed to read the invitation.');
        }
    });
    app.post('/api/invitations/:token/accept', { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request, reply) => {
        const userId = requireAuth(request, reply);
        if (!userId) return;
        try {
            const { token } = request.params as { token: string };
            const result = (await acceptClientInvitation(token, userId)) ?? { kind: 'investor', ...(await acceptInvestorInvitation(token, userId)) };
            return reply.send({ ok: true, ...result });
        } catch (err: any) {
            if (err?.statusCode !== 400) app.log.error(err, 'Failed to accept invitation');
            return invitationError(reply, err, 'Failed to accept the invitation.');
        }
    });

    // ─── Investor contributions ────────────────────────────────────────────────
    app.get('/api/investor-contributions', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const query = request.query as { investorId?: string; includeVoided?: string };
        const investorId = query.investorId;
        if (!investorId) return reply.status(400).send({ error: 'Investor is required.' });
        // Voided entries carry audit detail, so only owner/admin may list them.
        const includeVoided = query.includeVoided === 'true' && (COMPANY_MANAGEMENT_ROLES as readonly string[]).includes(membership.role);

        try {
            const contributions = await listInvestorContributionsForInvestor(investorId, membership.companyId, includeVoided);
            return reply.send({ contributions });
        } catch (err: any) {
            app.log.error(err, 'Failed to list investor contributions');
            return reply.status(500).send({ error: 'Failed to load investor contributions.' });
        }
    });

    // Batch endpoint: returns all investor contributions across all projects for the company.
    // Restricted to management roles (owner/admin) because contribution amounts are financial data —
    // consistent with the /api/reports/investors endpoint which uses the same restriction.
    app.get('/api/investor-contributions/all', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            // Single join: contributions → investors → project name, all scoped to this company
            const { data, error } = await supabaseAdmin
                .from('project_investor_contributions')
                .select('id, project_investor_id, project_id, amount, contribution_date, reference_number, notes, created_at, project_investors(id, name, email, party_id, project_id, projects(id, name))')
                .eq('company_id', membership.companyId)
                .is('voided_at', null)
                .order('contribution_date', { ascending: false });
            if (error) throw error;

            const rows = (data ?? []).map((row: any) => ({
                id: row.id,
                investorId: row.project_investor_id,
                projectId: row.project_investors?.project_id ?? row.project_id ?? null,
                projectName: row.project_investors?.projects?.name ?? null,
                investorName: row.project_investors?.name ?? 'Investor',
                partyId: row.project_investors?.party_id ?? null,
                investorEmail: row.project_investors?.email ?? null,
                amount: Number(row.amount ?? 0),
                contributionDate: row.contribution_date ?? null,
                referenceNumber: row.reference_number ?? null,
                notes: row.notes ?? null,
                createdAt: row.created_at ?? null,
            }));
            return reply.send({ contributions: rows });
        } catch (err: any) {
            app.log.error(err, 'Failed to list all investor contributions');
            return reply.status(500).send({ error: 'Failed to load investor contributions.' });
        }
    });
    app.get('/api/investor-contributions/:id/history', async (request, reply) => {
        const { id } = request.params as { id: string };
        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getInvestorContributionRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const history = await getInvestorContributionHistory(id, membership.companyId);
            return reply.send({ history });
        } catch (err: any) {
            app.log.error(err, 'Failed to load investor contribution history');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 403 || statusCode === 404) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to load contribution history.' });
        }
    });
    app.post('/api/investor-contributions', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const body = request.body as { contribution?: any };
        const payload = body?.contribution ?? body;
        if (!payload?.investorId) return reply.status(400).send({ error: 'Investor is required.' });

        try {
            const contribution = await createInvestorContributionForInvestor(payload.investorId, membership.companyId, payload, membership.userId);
            return reply.status(201).send({ contribution });
        } catch (err: any) {
            app.log.error(err, 'Failed to create investor contribution');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to save investor contribution.' });
        }
    });
    app.put('/api/investor-contributions/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as { contribution?: any };
        const payload = body?.contribution ?? body;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getInvestorContributionRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const contribution = await updateInvestorContributionRow(id, membership.companyId, payload ?? {}, membership.userId);
            return reply.send({ contribution });
        } catch (err: any) {
            app.log.error(err, 'Failed to update investor contribution');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to update investor contribution.' });
        }
    });
    app.delete('/api/investor-contributions/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getInvestorContributionRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            await deleteInvestorContributionRow(id, membership.companyId, { userId: membership.userId, reason: readVoidReason(request.body) });
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete investor contribution');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 403 || statusCode === 404 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to delete investor contribution.' });
        }
    });
}
