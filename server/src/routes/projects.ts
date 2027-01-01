import { listExtraWorksOfProjects, toExtraWork } from '../projects/extraWorks.js';
import { documentUrls } from '../projectDocuments.js';
import { sitePhotoUrls } from '../siteUpdates.js';
import { getClientPortalMoney, type ClientPortalMoney } from '../projects/clientPortalMoney.js';
import type { FastifyInstance } from 'fastify';
import { findUserById, supabaseAdmin } from '../auth.js';
import {
    authorizeCompany,
    authorizeOwnedResource,
    COMPANY_MANAGEMENT_ROLES,
    getPrimaryMembership,
    QUOTATION_ROLES,
    requireAuth,
    resolveProjectScopedAccess,
} from '../authz.js';
import { applyTotalCountHeader, parsePageRequest } from '../pagination.js';
import {
    createProjectExpenseForProject,
    createProjectForCompany,
    createProjectReceiptForProject,
    createProjectUnitForProject,
    deleteProjectUnitRow,
    getProjectCompanyId,
    countProjectStages,
    getProjectFinancialCounts,
    getProjectExpenseRowById,
    getProjectReceiptRowById,
    getProjectRowById,
    getProjectUnitRowById,
    listProjectExpensesForCompany,
    listProjectReceiptsForProject,
    receiptsVisibleToExternalViewer,
    listProjectsForCompany,
    listProjectUnitsForProject,
    updateProjectExpenseRow,
    updateProjectReceiptRow,
    updateProjectRow,
    updateProjectUnitRow,
    voidProjectExpenseRow,
    voidProjectReceiptRow,
    withStageProgress,
} from '../projects.js';
import { computeStageProgress, describeDeleteBlockers, withoutMoney, normalizeProjectBody, stageSetupNotice } from '../projects/projectRules.js';
import { getProjectScopedAccessForRead, withExpenseAmounts } from '../routeHelpers.js';
import { matchReceiptToInvoices, matchSafely } from '../receiptMatching.js';
import { validateProjectPayload } from '../validation.js';
import { readVoidReason } from '../dbConflict.js';
import { investorRowGrantsAccess } from '../projects/investorInvitations.js';

export function registerProjectRoutes(app: FastifyInstance) {
    // ─── List projects ─────────────────────────────────────────────────────────
    app.get('/api/projects', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: QUOTATION_ROLES });
        if (membership) {
            try {
                const paging = parsePageRequest(request.query);
                const projects = await withStageProgress(await listProjectsForCompany(membership.companyId, paging));
                applyTotalCountHeader(reply, paging);
                return reply.send({ projects: membership.role === 'staff' ? projects.map(withoutMoney) : projects });
            } catch (err: any) {
                app.log.error(err, 'Failed to list projects');
                return reply.status(500).send({ error: 'Failed to load projects.' });
            }
        }

        const projectScope = await getProjectScopedAccessForRead(request, reply, 'projects');
        if (!projectScope) return;

        try {
            const projects = await Promise.all(
                Array.from(projectScope.projectIds).map(async (projectId) => getProjectRowById(projectId)),
            );
            return reply.send({ projects: await withStageProgress(projects.filter((row): row is NonNullable<typeof row> => Boolean(row))) });
        } catch (err: any) {
            app.log.error(err, 'Failed to list project-scoped projects');
            return reply.status(500).send({ error: 'Failed to load projects.' });
        }
    });

    // ─── Get single project ────────────────────────────────────────────────────
    app.get('/api/projects/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        let project: any = null;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                project = await getProjectRowById(id);
                return project?.company_id ?? null;
            },
            { allowedRoles: QUOTATION_ROLES },
        );
        if (membership) {
            const [withProgress] = await withStageProgress([project]);
            return reply.send({ project: membership.role === 'staff' ? withoutMoney(withProgress) : withProgress });
        }

        const projectScope = await getProjectScopedAccessForRead(request, reply, 'project detail', id);
        if (!projectScope) return;

        project = await getProjectRowById(id);
        if (!project) {
            return reply.status(404).send({ error: 'Project not found.' });
        }
        const [scopedWithProgress] = await withStageProgress([project]);
        return reply.send({ project: scopedWithProgress });
    });

    // ─── Create project ────────────────────────────────────────────────────────
    app.post('/api/projects', async (request, reply) => {
        const userId = requireAuth(request, reply);
        if (!userId) return;

        const body = request.body as any;

        const validationError = validateProjectPayload(body);
        if (validationError) {
            return reply.status(400).send({ error: validationError });
        }

        const requestedCompanyId = body.company_id || body.companyId || null;

        try {
            const membership = await getPrimaryMembership(userId);

            if (!membership) {
                return reply.status(400).send({ error: 'No company found for this user. Create a company before saving a project.' });
            }

            if (requestedCompanyId && requestedCompanyId !== membership.companyId) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            if (!COMPANY_MANAGEMENT_ROLES.includes(membership.role)) {
                return reply.status(403).send({ error: 'Forbidden.' });
            }

            const project = await createProjectForCompany(
                membership.companyId,
                {
                    ...body,
                    company_id: membership.companyId,
                    project_number: body.project_number || null,
                    name: body.name,
                    customer_id: body.customer_id ?? body.customerId ?? null,
                    source_document_id: body.source_document_id ?? body.sourceDocumentId ?? null,
                    project_type_id: body.project_type_id ?? body.projectTypeId ?? null,
                    project_type_snapshot: body.project_type_snapshot ?? body.projectTypeSnapshot ?? body.projectType ?? null,
                    business_model: body.business_model ?? body.businessModel ?? null,
                    projected_sales_value: body.projected_sales_value ?? body.projectedSalesValue ?? null,
                    land_cost: body.land_cost ?? body.landCost ?? null,
                    description: body.description ?? null,
                    site_address: body.site_address ?? body.siteAddress ?? null,
                    contract_amount: body.contract_amount ?? body.contractAmount ?? 0,
                    budget_amount: body.budget_amount ?? body.budgetAmount ?? null,
                    start_date: body.start_date ?? body.startDate ?? null,
                    expected_end_date: body.expected_end_date ?? body.expectedEndDate ?? null,
                    actual_end_date: body.actual_end_date ?? body.actualEndDate ?? null,
                    status: body.status ?? 'planned',
                    stage_drafts: Array.isArray(body.stage_drafts)
                        ? body.stage_drafts
                        : Array.isArray(body.stages)
                            ? body.stages
                            : null,
                },
                membership.userId,
            );

            // Tell the builder when no stage template matched, so they know to add stages themselves.
            // The project already exists, so a failed count must not turn the create into an error.
            const stageNotice = await countProjectStages(project.id).then(stageSetupNotice).catch(() => null);
            return reply.status(201).send({ project, stageNotice });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            const constraint = String(err?.constraint ?? err?.message ?? '');
            if (err?.code === '23505' && constraint.includes('ux_projects_company_source_document')) {
                return reply.status(409).send({ error: 'This quotation, or another version of it, is already linked to a project.' });
            }
            if (err?.code === '23505' && constraint.includes('project_number')) {
                return reply.status(409).send({ error: 'That project number is already in use. Please try again.' });
            }
            if (statusCode === 400) return reply.status(400).send({ error: err.message });
            if (statusCode === 403) return reply.status(403).send({ error: 'Forbidden.' });
            if (statusCode === 404 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to create project.' });
        }
    });

    // ─── Update project ────────────────────────────────────────────────────────
    app.put('/api/projects/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as any;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const project = await getProjectRowById(id);
                return project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            // Only the fields that were sent are changed (so a status-only update is valid), and an explicit
            // null clears a field. The merged result is validated inside updateProjectRow.
            const project = await updateProjectRow(id, normalizeProjectBody(body), {
                expectedUpdatedAt: (body as any)?.expected_updated_at ?? (body as any)?.expectedUpdatedAt,
                confirmRemap: (body as any)?.confirm_remap === true || (body as any)?.confirmRemap === true,
            });
            const [withProgress] = await withStageProgress([project]);
            return reply.send({ project: withProgress });
        } catch (err: any) {
            app.log.error(err, 'Failed to update project');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (err?.code === '23505') {
                return reply.status(409).send({ error: 'This quotation, or another version of it, is already linked to a project.' });
            }
            if (statusCode === 409 && (err?.code === 'STALE_PROJECT' || err?.code === 'CONFIRM_REMAP')) {
                return reply.status(409).send({ error: err.message, code: err.code });
            }
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to update project.' });
        }
    });

    // ─── Delete project ────────────────────────────────────────────────────────
    app.delete('/api/projects/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const project = await getProjectRowById(id);
                return project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const blocker = describeDeleteBlockers(await getProjectFinancialCounts(id, membership.companyId));
            if (blocker) {
                return reply.status(409).send({ error: blocker });
            }

            const { error } = await supabaseAdmin
                .from('projects')
                .update({ deleted_at: new Date().toISOString() })
                .eq('id', id)
                .eq('company_id', membership.companyId)
                .is('deleted_at', null);
            if (error) throw error;
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete project');
            return reply.status(500).send({ error: 'Failed to delete project.' });
        }
    });

    // ─── External project portal (client/investor) ─────────────────────────────
    app.get('/api/external/projects', async (request, reply) => {
        const userId = requireAuth(request, reply);
        if (!userId) return;

        const user = await findUserById(userId);
        if (!user) {
            return reply.status(404).send({ error: 'User not found.' });
        }

        if (user.role !== 'client' && user.role !== 'investor') {
            return reply.status(403).send({ error: 'Forbidden.' });
        }

        const projectScope = await resolveProjectScopedAccess(userId);
        if (!projectScope || projectScope.authorizedProjectIds.length === 0) {
            return reply.send({ projects: [] });
        }

        const allowedProjectIds = new Set(projectScope.authorizedProjectIds);
        const clientProjectIds = new Set(projectScope.clientProjectIds);
        const userEmail = String(user.email ?? '').trim().toLowerCase();

        // Batch fetch all project data in parallel — no per-project queries
        const projectIdList = Array.from(allowedProjectIds);
        const [projectRows, allStages, allUpdates, allAttachments, allReceipts] = await Promise.all([
            supabaseAdmin
                .from('projects')
                .select('*, customers(*)')
                .in('id', projectIdList)
                .is('deleted_at', null)
                .then((r) => { if (r.error) throw r.error; return r.data ?? []; }),
            supabaseAdmin
                .from('project_stages')
                .select('id, project_id, name, sequence_number, status, completion_percentage, planned_end_date')
                .in('project_id', projectIdList)
                .order('sequence_number', { ascending: true })
                .then((r) => { if (r.error) throw r.error; return r.data ?? []; }),
            supabaseAdmin
                .from('project_progress_updates')
                .select('id, project_id, title, description, created_at, project_stages!project_progress_updates_stage_id_fkey(name)')
                .in('project_id', projectIdList)
                .eq('visibility_status', 'published')
                .order('created_at', { ascending: false })
                .then((r) => r.data ?? []),
            supabaseAdmin
                .from('project_attachments')
                .select('id, project_id, original_filename, mime_type, storage_path, created_at')
                .in('project_id', projectIdList)
                .eq('visibility_status', 'published')
                .is('deleted_at', null)
                .then((r) => r.data ?? []),
            supabaseAdmin
                .from('project_receipts')
                .select('id, project_id, customer_id, receipt_number, amount, received_date, reference_number, voided_at')
                .in('project_id', projectIdList)
                .then((r) => r.data ?? []),
        ]);

        const companyOf = new Map(projectRows.map((row: any) => [row.id, row.company_id]));
        // A photo or file link that cannot be made must not close the whole page
        const withoutLinks = (error: unknown) => {
            app.log.error(error, 'Failed to make links for the customer page');
            return new Map<string, string>();
        };
        const [photoUrls, fileUrls] = await Promise.all([
            sitePhotoUrls(allUpdates.filter((row: any) => companyOf.has(row.project_id)).slice(0, 200).map((row: any) => ({ id: row.id, project_id: row.project_id, company_id: companyOf.get(row.project_id) }))).catch(withoutLinks),
            documentUrls(allAttachments).catch(withoutLinks),
        ]);

        // For investors: batch fetch investor rows and contributions for all allowed projects
        let allInvestorRows: any[] = [];
        let allContributions: any[] = [];
        if (user.role === 'investor' && projectIdList.length > 0) {
            const investorResult = await supabaseAdmin
                .from('project_investors')
                .select('id, project_id, user_id, email, company_id, invitation_status')
                .in('project_id', projectIdList)
                .eq('is_active', true);
            if (investorResult.error) throw investorResult.error;
            allInvestorRows = investorResult.data ?? [];

            if (allInvestorRows.length > 0) {
                const investorIds = allInvestorRows.map((r: any) => r.id);
                const { data: contribData, error: contribError } = await supabaseAdmin
                    .from('project_investor_contributions')
                    .select('id, project_investor_id, amount, contribution_date, reference_number')
                    .in('project_investor_id', investorIds)
                    .is('voided_at', null);
                if (contribError) throw contribError;
                allContributions = contribData ?? [];
            }
        }

        // Index batched data by project_id for O(1) lookup
        const stagesByProject = new Map<string, any[]>();
        for (const s of allStages) {
            const arr = stagesByProject.get(s.project_id) ?? [];
            arr.push(s);
            stagesByProject.set(s.project_id, arr);
        }
        const updatesByProject = new Map<string, any[]>();
        for (const u of allUpdates) {
            const arr = updatesByProject.get(u.project_id) ?? [];
            arr.push(u);
            updatesByProject.set(u.project_id, arr);
        }
        const attachmentsByProject = new Map<string, any[]>();
        for (const a of allAttachments) {
            const arr = attachmentsByProject.get(a.project_id) ?? [];
            arr.push(a);
            attachmentsByProject.set(a.project_id, arr);
        }
        const receiptsByProject = new Map<string, any[]>();
        for (const r of allReceipts) {
            const arr = receiptsByProject.get(r.project_id) ?? [];
            arr.push(r);
            receiptsByProject.set(r.project_id, arr);
        }

        // Index investor contributions by project_investor_id
        const contribByInvestorId = new Map<string, any[]>();
        for (const c of allContributions) {
            const arr = contribByInvestorId.get(c.project_investor_id) ?? [];
            arr.push(c);
            contribByInvestorId.set(c.project_investor_id, arr);
        }

        const extraWorks = user.role === 'client' ? await listExtraWorksOfProjects([...clientProjectIds]) : [];
        const clientMoney = new Map<string, ClientPortalMoney>();
        if (user.role === 'client') {
            const own = projectRows.filter((project: any) => clientProjectIds.has(project.id));
            const money = await Promise.all(own.map((project: any) => getClientPortalMoney(project, receiptsByProject.get(project.id) ?? [], userEmail)));
            own.forEach((project: any, index: number) => clientMoney.set(project.id, money[index]));
        }

        const projects = projectRows
            .filter((project: any) => {
                if (!allowedProjectIds.has(project.id)) return false;
                if (user.role === 'client' && !clientProjectIds.has(project.id)) return false;
                if (user.role === 'investor' && clientProjectIds.has(project.id)) return false;
                return true;
            })
            .map((project: any) => {
                const stages = stagesByProject.get(project.id) ?? [];
                const updates = updatesByProject.get(project.id) ?? [];
                const attachments = attachmentsByProject.get(project.id) ?? [];
                const money = clientMoney.get(project.id);
                const receipts = money?.receipts ?? [];

                const amountPaidByClient = receipts
                    .reduce((sum: number, row: any) => sum + Number(row?.amount ?? 0), 0);
                const contractValue = money?.contractValue ?? 0;
                const outstandingAmount = Math.max(0, contractValue - amountPaidByClient);

                let myInvestment = 0;
                let myFundingHistory: Array<{ id: string; date: string | null; amount: number; reference: string | null }> = [];
                if (user.role === 'investor') {
                    const matchingInvestors = allInvestorRows.filter((row: any) => {
                        if (row.project_id !== project.id) return false;
                        if (!investorRowGrantsAccess(row)) return false;
                        const rowEmail = String(row?.email ?? '').trim().toLowerCase();
                        const rowUserId = row?.user_id;
                        return rowUserId === userId || (rowUserId == null && rowEmail && rowEmail === userEmail);
                    });
                    const fundingRows = matchingInvestors.flatMap((inv: any) => contribByInvestorId.get(inv.id) ?? []);
                    myFundingHistory = fundingRows.map((row: any) => ({
                        id: String(row.id),
                        date: row.contribution_date ?? null,
                        amount: Number(row.amount ?? 0),
                        reference: row.reference_number ?? null,
                    }));
                    myInvestment = myFundingHistory.reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
                }

                return {
                    id: project.id,
                    name: project.name,
                    status: project.status,
                    siteAddress: project.site_address ?? null,
                    // The builder's own notes. They were sent before, and no page shows them to a customer.
                    description: null,
                    startDate: project.start_date ?? null,
                    expectedEndDate: project.expected_end_date ?? null,
                    actualEndDate: project.actual_end_date ?? null,
                    projectTypeSnapshot: project.project_type_snapshot ?? null,
                    progressPercent: computeStageProgress(stages).percent,
                    milestoneCount: stages.length,
                    updateCount: updates.length,
                    documentCount: attachments.length,
                    totalContractValue: user.role === 'client' ? contractValue : null,
                    amountPaidByClient: user.role === 'client' ? amountPaidByClient : null,
                    outstandingAmount: user.role === 'client' ? outstandingAmount : null,
                    nextPaymentDueDate: money?.nextPaymentDueDate ?? null,
                    extraWorks: extraWorks.filter((row: any) => row.project_id === project.id && row.status !== 'withdrawn').map(toExtraWork),
                    invoices: (money?.invoices ?? []).map((row: any) => ({
                        id: String(row.id),
                        number: row.invoice_number ?? '',
                        date: row.invoice_date ?? null,
                        dueDate: row.due_date ?? null,
                        amount: Number(row.grand_total ?? 0),
                        outstanding: Number(row.outstanding_amount ?? 0),
                    })),
                    paymentHistory: user.role === 'client'
                        ? receipts
                            .map((row: any) => ({
                                id: String(row.id),
                                date: row.received_date ?? null,
                                amount: Number(row.amount ?? 0),
                                reference: row.reference_number ?? null,
                                number: row.receipt_number ?? null,
                            }))
                        : [],
                    myInvestment: user.role === 'investor' ? myInvestment : null,
                    myFundingHistory,
                    milestones: stages.map((row: any) => ({
                        id: String(row.id),
                        name: String(row.name ?? 'Milestone'),
                        status: String(row.status ?? 'pending'),
                        targetDate: row.planned_end_date ?? null,
                        completionPercent: Number(row.completion_percentage ?? 0),
                    })),
                    updates: updates.map((row: any) => ({
                        id: String(row.id),
                        title: String(row.title ?? 'Project update'),
                        message: row.description ?? null,
                        stage: [row.project_stages].flat()[0]?.name ?? null,
                        photoUrl: photoUrls.get(row.id) ?? null,
                        createdAt: row.created_at ?? null,
                    })),
                    documents: attachments.map((row: any) => ({
                        id: String(row.id),
                        name: String(row.original_filename ?? 'Document'),
                        fileType: row.mime_type ?? null,
                        url: fileUrls.get(row.id) ?? null,
                        createdAt: row.created_at ?? null,
                    })),
                };
            });

        return reply.send({ projects: projects.filter(Boolean) });
    });

    // ─── Project units ─────────────────────────────────────────────────────────
    app.get('/api/projects/:projectId/units', async (request, reply) => {
        const { projectId } = request.params as { projectId: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const project = await getProjectRowById(projectId);
                return project?.company_id ?? null;
            },
            { allowedRoles: QUOTATION_ROLES },
        );
        if (!membership) return;

        try {
            const result = await listProjectUnitsForProject(projectId, membership.companyId);
            return reply.send(result);
        } catch (err: any) {
            app.log.error(err, 'Failed to list project units');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to load project flats and units.' });
        }
    });

    app.post('/api/projects/:projectId/units', async (request, reply) => {
        const { projectId } = request.params as { projectId: string };
        const body = request.body as any;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const project = await getProjectRowById(projectId);
                return project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const unit = await createProjectUnitForProject(projectId, membership.companyId, body ?? {});
            return reply.status(201).send({ unit });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project unit');
            const statusCode = typeof err?.statusCode === 'number'
                ? err.statusCode
                : err?.code === '23505'
                    ? 409
                    : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to create project flat / unit.' });
        }
    });

    app.put('/api/projects/:projectId/units/:unitId', async (request, reply) => {
        const { projectId, unitId } = request.params as { projectId: string; unitId: string };
        const body = request.body as any;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const unit = await getProjectUnitRowById(unitId);
                return unit?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        const unit = await getProjectUnitRowById(unitId);
        if (!unit) {
            return reply.status(404).send({ error: 'Project unit not found.' });
        }
        if (unit.project_id !== projectId) {
            return reply.status(400).send({ error: 'This unit does not belong to the selected project.' });
        }

        try {
            const updated = await updateProjectUnitRow(unitId, membership.companyId, body ?? {});
            return reply.send({ unit: updated });
        } catch (err: any) {
            app.log.error(err, 'Failed to update project unit');
            const statusCode = typeof err?.statusCode === 'number'
                ? err.statusCode
                : err?.code === '23505'
                    ? 409
                    : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to update project flat / unit.' });
        }
    });

    app.delete('/api/projects/:projectId/units/:unitId', async (request, reply) => {
        const { projectId, unitId } = request.params as { projectId: string; unitId: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const unit = await getProjectUnitRowById(unitId);
                return unit?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        const unit = await getProjectUnitRowById(unitId);
        if (!unit) {
            return reply.status(404).send({ error: 'Project unit not found.' });
        }
        if (unit.project_id !== projectId) {
            return reply.status(400).send({ error: 'This unit does not belong to the selected project.' });
        }

        try {
            await deleteProjectUnitRow(unitId, membership.companyId);
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete project unit');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to delete project flat / unit.' });
        }
    });

    // ─── Project expenses ──────────────────────────────────────────────────────
    app.get('/api/project-expenses', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (membership) {
            const queryProjectId = (request.query as { projectId?: string }).projectId;
            const projectId = queryProjectId && queryProjectId !== 'undefined' ? queryProjectId : null;

            try {
                const paging = parsePageRequest(request.query);
                const expenses = await listProjectExpensesForCompany(membership.companyId, projectId, paging);
                applyTotalCountHeader(reply, paging);
                return reply.send({ expenses: await withExpenseAmounts(expenses) });
            } catch (err: any) {
                app.log.error(err, 'Failed to list project expenses');
                return reply.status(500).send({ error: 'Failed to load supplier bills.' });
            }
        }

        const queryProjectId = (request.query as { projectId?: string }).projectId;
        const projectId = queryProjectId && queryProjectId !== 'undefined' ? queryProjectId : null;
        const projectScope = await getProjectScopedAccessForRead(request, reply, 'project expenses', projectId ?? null, {
            requireFinancialAccess: true,
        });
        if (!projectScope) return;

        const finalProjectIds = projectId ? [projectId] : Array.from(projectScope.projectIds);
        try {
            const expenses = await Promise.all(
                finalProjectIds.map(async (id) => {
                    const project = await getProjectRowById(id);
                    if (!project || !projectScope.projectIds.has(id)) return [] as any[];
                    return listProjectExpensesForCompany(project.company_id, id);
                }),
            );
            return reply.send({ expenses: await withExpenseAmounts(expenses.flat()) });
        } catch (err: any) {
            app.log.error(err, 'Failed to list project-scoped expenses');
            return reply.status(500).send({ error: 'Failed to load supplier bills.' });
        }
    });

    app.post('/api/project-expenses', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const body = request.body as { expense?: any };
        const payload = body?.expense ?? body;
        if (!payload?.projectId) {
            return reply.status(400).send({ error: 'Project is required.' });
        }

        if (!payload?.category && !payload?.description && !payload?.supplierName && !payload?.supplierBillNumber && !payload?.billAmount) {
            return reply.status(400).send({ error: 'Expense details are required.' });
        }

        try {
            const result = await createProjectExpenseForProject(payload.projectId, membership.companyId, payload, membership.userId);
            return reply.status(201).send({ expense: result });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project expense');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 404 || statusCode === 403 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to save supplier bill.' });
        }
    });

    app.put('/api/project-expenses/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as { expense?: any };
        const payload = body?.expense ?? body;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectExpenseRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const result = await updateProjectExpenseRow(id, membership.companyId, payload ?? {}, membership.userId);
            return reply.send({ expense: result });
        } catch (err: any) {
            app.log.error(err, 'Failed to update project expense');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 404 || statusCode === 403 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to update supplier bill.' });
        }
    });

    app.delete('/api/project-expenses/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectExpenseRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            await voidProjectExpenseRow(id, membership.companyId, { userId: membership.userId, reason: readVoidReason(request.body) });
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete project expense');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 404 || statusCode === 403 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to delete supplier bill.' });
        }
    });

    // ─── Project receipts (client payments) ───────────────────────────────────
    app.get('/api/project-receipts', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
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

                const receipts = await listProjectReceiptsForProject(projectId, membership.companyId);
                return reply.send({ receipts });
            } catch (err: any) {
                app.log.error(err, 'Failed to list project receipts');
                return reply.status(500).send({ error: 'Failed to load customer receipts.' });
            }
        }

        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) {
            return reply.status(400).send({ error: 'Project is required.' });
        }
        const projectScope = await getProjectScopedAccessForRead(request, reply, 'project receipts', projectId, {
            requireClientReceiptAccess: true,
        });
        if (!projectScope) return;

        const project = await getProjectRowById(projectId);
        if (!project) {
            return reply.status(404).send({ error: 'Project not found.' });
        }

        const receipts = receiptsVisibleToExternalViewer(await listProjectReceiptsForProject(projectId, project.company_id));
        return reply.send({ receipts });
    });

    app.post('/api/project-receipts', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const body = request.body as { receipt?: any };
        const payload = body?.receipt ?? body;
        if (!payload?.projectId) {
            return reply.status(400).send({ error: 'Project is required.' });
        }

        try {
            const receipt = await createProjectReceiptForProject(payload.projectId, membership.companyId, payload, membership.userId);
            await matchSafely(() => matchReceiptToInvoices(receipt.id, membership.companyId), app.log);
            return reply.status(201).send({ receipt });
        } catch (err: any) {
            app.log.error(err, 'Failed to create project receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 403) return reply.status(403).send({ error: err.message || 'Forbidden.' });
            if (statusCode === 404) return reply.status(404).send({ error: err.message || 'Resource not found.' });
            if (statusCode === 400 || statusCode === 409) return reply.status(statusCode).send({ error: err.message });
            const isProduction = process.env.NODE_ENV === 'production';
            return reply.status(500).send({
                error: isProduction ? 'Failed to save customer receipt.' : (err.message || 'Failed to save customer receipt.'),
            });
        }
    });

    app.put('/api/project-receipts/:id', async (request, reply) => {
        const { id } = request.params as { id: string };
        const body = request.body as { receipt?: any };
        const payload = body?.receipt ?? body;

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectReceiptRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            const result = await updateProjectReceiptRow(id, membership.companyId, payload ?? {});
            return reply.send({ receipt: result });
        } catch (err: any) {
            app.log.error(err, 'Failed to update project receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to update customer receipt.' });
        }
    });

    app.delete('/api/project-receipts/:id', async (request, reply) => {
        const { id } = request.params as { id: string };

        const membership = await authorizeOwnedResource(
            request,
            reply,
            async () => {
                const row = await getProjectReceiptRowById(id);
                return row?.project?.company_id ?? null;
            },
            { allowedRoles: COMPANY_MANAGEMENT_ROLES },
        );
        if (!membership) return;

        try {
            await voidProjectReceiptRow(id, membership.companyId, { userId: membership.userId, reason: readVoidReason(request.body) });
            return reply.send({ ok: true });
        } catch (err: any) {
            app.log.error(err, 'Failed to delete project receipt');
            const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
            if (statusCode === 400 || statusCode === 403 || statusCode === 404 || statusCode === 409) {
                return reply.status(statusCode).send({ error: err.message });
            }
            return reply.status(500).send({ error: 'Failed to delete customer receipt.' });
        }
    });
}
