import type { FastifyInstance } from 'fastify';
import { supabaseAdmin } from '../auth.js';
import { fetchAllRows, fetchAllRowsForIds } from '../fetchAll.js';
import {
    authorizeCompany,
    COMPANY_MANAGEMENT_ROLES,
} from '../authz.js';
import { calculateProjectedMargin } from '../businessModels.js';
import { companyOverheadByCategory } from '../companyOverhead.js';
import { listCompanyExpenses } from '../companyExpenses.js';
import { publicInvitationRow } from '../projects/investorInvitations.js';
import { computeStageProgress, lastActivityDate } from '../projects/projectRules.js';
import { pendingSupplierBills, sumActivePaymentsOnExpenses, summarizeProjectExpenses } from '../projects/expenseMath.js';
import { isCancelledBooking, listFlatBillingsForCompany } from '../flatBilling.js';
import { addDays, dashboardToday } from '../dashboardInsights.js';
import { reportExcel, reportPdf } from '../pdfs.js';
import { makeReport, type ReportQuery } from '../reportDocs.js';
import {
    getProjectRowById,
    listProjectExpensesForCompany,
    listProjectInvestorsForProject,
    listProjectReceiptsForProject,
    listProjectsForCompany,
    receiptsVisibleToExternalViewer,
} from '../projects.js';

// Clients and investors see only published, non-voided receipts, and the total covers only those.
export function externalCollectionsReport(rows: any[], fromDate: Date | null, toDate: Date | null) {
    const receipts = receiptsVisibleToExternalViewer(
        rows.filter((row: any) => inDateRange(row.received_date ?? row.created_at, fromDate, toDate)),
    );
    const total = receipts.reduce((sum: number, row: any) => sum + Number(row.amount ?? 0), 0);
    return { receipts, total };
}
import {
    buildCompanyFinancialReport,
    buildCompanyResultFromSource,
    buildDashboardExtras,
    buildMonthlySeriesFromSource,
    getCompanyFinancialMonthlySeries,
    getCompanyFinancialReport,
    loadProjectReceivables,
    getCompanyFinancialYearlySeries,
    getProjectExpenseOutstanding,
    getProjectScopedAccessForRead,
    getQuotationRowsForCompany,
    inDateRange,
    loadCompanyFinancialSource,
    parseDateOrNull,
} from '../routeHelpers.js';

function logDuration(app: FastifyInstance, operation: string, startedAt: number) {
    app.log.info({ operation, durationMs: Date.now() - startedAt }, 'performance');
}

/** The work stages and site updates of every project of the company, without waiting for the list of projects first. */
async function loadStagesAndProgress(companyId: string) {
    const readAll = (table: string, columns: string, order: string, ascending: boolean) =>
        fetchAllRows((from, to) => supabaseAdmin
            .from(table)
            .select(`${columns}, projects!project_id!inner(company_id)`, { count: 'exact' })
            .eq('projects.company_id', companyId)
            .order(order, { ascending })
            .order('id', { ascending: true })
            .range(from, to));
    const [stagesData, progressData] = await Promise.all([
        readAll('project_stages', 'id, project_id, name, sequence_number, status, planned_end_date, actual_start_date, actual_end_date, completion_percentage', 'sequence_number', true),
        readAll('project_progress_updates', 'id, project_id, stage_id, progress_percentage, update_date, created_at', 'update_date', false),
    ]);
    return { stagesData, progressData };
}

const FILES = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } as const;

export function registerReportRoutes(app: FastifyInstance) {
    // The reports people read and send. format: none for the page, pdf or xlsx for the file.
    app.get('/api/reports/view/:id', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        const { id } = request.params as { id: string };
        const { format, ...query } = request.query as ReportQuery & { format?: string };
        try {
            const report = await makeReport(id, membership.companyId, query);
            if (format !== 'pdf' && format !== 'xlsx') return reply.send({ report });
            const file = await (format === 'pdf' ? reportPdf : reportExcel)(report, membership.companyId);
            return reply.type(FILES[format]).header('Cache-Control', 'private, no-store').send(file);
        } catch (err: any) {
            if (err?.statusCode === 400 || err?.statusCode === 404) return reply.status(err.statusCode).send({ error: err.message });
            app.log.error(err, `Failed to make the ${id} report`);
            return reply.status(500).send({ error: 'Could not make this report. Please try again.' });
        }
    });

    app.get('/api/reports/dashboard', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const { projectId } = request.query as { projectId?: string };

        try {
            const report = await getCompanyFinancialReport(membership.companyId, projectId ?? null);
            return reply.send({ dashboard: report });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate dashboard report');
            return reply.status(500).send({ error: 'Failed to generate dashboard report.' });
        }
    });

    // Aggregated dashboard endpoint that also includes project progress and pending supplier payments
    app.get('/api/reports/dashboard-v2', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            // The financial source, stages and progress do not depend on each other, so they load together.
            const [source, { stagesData, progressData }] = await Promise.all([loadCompanyFinancialSource(membership.companyId), loadStagesAndProgress(membership.companyId)]);
            const report = buildCompanyFinancialReport(source, null);

            const scopedProjectRows = (source.projects ?? [])
                .filter((row: any) => !row?.deleted_at && row?.is_deleted !== true)
                .filter((row: any) => Boolean(row?.id));

            // Per-project: current stage, latest progress, expected end date
            const stagesByProject = new Map<string, any[]>();
            for (const stage of stagesData) {
                const arr = stagesByProject.get(stage.project_id) ?? [];
                arr.push(stage);
                stagesByProject.set(stage.project_id, arr);
            }

            // Latest progress update per project (already ordered desc by update_date)
            const latestProgressByProject = new Map<string, any>();
            const latestProgressDateByProject = new Map<string, string>();
            for (const update of progressData) {
                if (!latestProgressByProject.has(update.project_id)) {
                    latestProgressByProject.set(update.project_id, update);
                    latestProgressDateByProject.set(update.project_id, update.update_date ?? update.created_at ?? '');
                }
            }

            const projectProgress = scopedProjectRows.map((project: any) => {
                const projectId = String(project.id);
                const stages = stagesByProject.get(projectId) ?? [];
                const inProgressStage = stages.find((s: any) => s.status === 'in_progress');
                // No stage running: the next one to start. All done: the last one.
                const currentStage = inProgressStage ?? stages.find((s: any) => s.status !== 'completed' && s.status !== 'skipped') ?? stages[stages.length - 1] ?? null;
                const latestProgressDate = latestProgressDateByProject.get(projectId) ?? null;

                // Same rule as the Projects list and the Overview: calculated from the stages. A site update's own
                // percentage is a note on that update and no longer overrides it.
                const progressPercent = computeStageProgress(stages).percent;

                return {
                    projectId,
                    projectName: project.name,
                    status: project.status ?? 'planned',
                    expectedEndDate: project.expected_end_date ?? null,
                    currentStageName: currentStage?.name ?? null,
                    progressPercent,
                    latestProgressDate,
                    lastActivityDate: lastActivityDate(project, stages, latestProgressDate),
                };
            });

            // Pending supplier bills: supplier bills only, balance = bill minus non-voided payments.
            const pendingSupplierPayments = pendingSupplierBills(source.expenses as any[], source.expensePayments);

            return reply.send({
                dashboard: report,
                projectProgress,
                pendingSupplierPayments,
            });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate v2 dashboard report');
            return reply.status(500).send({ error: 'Failed to generate dashboard report.' });
        }
    });

    // Merged endpoint that returns everything the DashboardPage needs in one round trip:
    // financial report + project progress + pending supplier payments + monthly series.
    app.get('/api/reports/dashboard-full', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const { projectId } = request.query as { projectId?: string };

        try {
            // Nothing here depends on another read, so everything loads together.
            const asOf = dashboardToday();
            const [source, { stagesData: allStages, progressData }, flatBillings, purchaseOrders] = await Promise.all([
                loadCompanyFinancialSource(membership.companyId),
                loadStagesAndProgress(membership.companyId),
                listFlatBillingsForCompany(membership.companyId, projectId ?? null),
                // Approved purchase orders due for delivery in the next 14 days: only what "Coming up" needs.
                fetchAllRows((from, to) => {
                    let query = supabaseAdmin
                        .from('purchase_orders')
                        .select('id, project_id, po_number, status, expected_delivery_date', { count: 'exact' })
                        .eq('company_id', membership.companyId)
                        .eq('status', 'approved')
                        .gte('expected_delivery_date', asOf)
                        .lte('expected_delivery_date', addDays(asOf, 14));
                    if (projectId) query = query.eq('project_id', projectId);
                    return query.order('id', { ascending: true }).range(from, to);
                }),
            ]);

            const scopedProjectRows = (source.projects ?? [])
                .filter((row: any) => !row?.deleted_at && row?.is_deleted !== true)
                .filter((row: any) => Boolean(row?.id));
            const projectIds = new Set(scopedProjectRows.map((row: any) => String(row.id)));
            const stagesData = allStages.filter((row: any) => projectIds.has(String(row.project_id)));

            // Build financial report and monthly series from the same source — no extra DB calls
            const report = buildCompanyFinancialReport(source, projectId ?? null, asOf);
            const extras = buildDashboardExtras(source, { projectId: projectId ?? null, stages: stagesData, purchaseOrders, bookings: flatBillings ?? [], asOf });
            const monthlyArr = buildMonthlySeriesFromSource(source, projectId ?? null);

            // Project progress
            const stagesByProject = new Map<string, any[]>();
            for (const stage of stagesData) {
                const arr = stagesByProject.get(stage.project_id) ?? [];
                arr.push(stage);
                stagesByProject.set(stage.project_id, arr);
            }
            const latestProgressByProject = new Map<string, any>();
            const latestProgressDateByProject = new Map<string, string>();
            for (const update of progressData) {
                if (!latestProgressByProject.has(update.project_id)) {
                    latestProgressByProject.set(update.project_id, update);
                    latestProgressDateByProject.set(update.project_id, update.update_date ?? update.created_at ?? '');
                }
            }
            const projectProgress = scopedProjectRows.map((project: any) => {
                const pid = String(project.id);
                const stages = stagesByProject.get(pid) ?? [];
                const inProgressStage = stages.find((s: any) => s.status === 'in_progress');
                // No stage running: the next one to start. All done: the last one.
                const currentStage = inProgressStage ?? stages.find((s: any) => s.status !== 'completed' && s.status !== 'skipped') ?? stages[stages.length - 1] ?? null;
                // Same rule as the Projects list and the Overview: calculated from the stages. A site update's own
                // percentage is a note on that update and no longer overrides it.
                const progressPercent = computeStageProgress(stages).percent;
                return {
                    projectId: pid,
                    projectName: project.name,
                    status: project.status ?? 'planned',
                    expectedEndDate: project.expected_end_date ?? null,
                    currentStageName: currentStage?.name ?? null,
                    progressPercent,
                    latestProgressDate: latestProgressDateByProject.get(pid) ?? null,
                    lastActivityDate: lastActivityDate(project, stages, latestProgressDateByProject.get(pid) ?? null),
                };
            });

            // Pending supplier bills: supplier bills only, balance = bill minus non-voided payments.
            const pendingSupplierPayments = pendingSupplierBills(source.expenses as any[], source.expensePayments);

            return reply.send({
                dashboard: report,
                projectProgress,
                pendingSupplierPayments,
                monthly: monthlyArr,
                monthlySummary: {
                    totalBilled: report.totalBilled,
                    totalCollected: report.totalCollected,
                    totalExpenses: report.totalExpenses,
                    totalOutstanding: report.totalOutstanding,
                    netCashFlow: report.netCashFlow,
                    projectNetCashFlow: report.projectNetCashFlow,
                },
                projects: scopedProjectRows.map((p: any) => ({
                    id: p.id,
                    name: p.name,
                    status: p.status ?? 'planned',
                    projectNumber: p.project_number ?? null,
                    businessModel: p.business_model ?? null,
                    contractAmount: Number(p.contract_amount ?? 0),
                    projectedSalesValue: Number(p.projected_sales_value ?? 0),
                    landCost: Number(p.land_cost ?? 0),
                    budgetAmount: p.budget_amount != null ? Number(p.budget_amount) : null,
                    startDate: p.start_date ?? null,
                    expectedEndDate: p.expected_end_date ?? null,
                    developmentArrangement: p.development_arrangement ?? null,
                    projectTypeSnapshot: p.project_type_snapshot ?? null,
                })),
                bookingReceipts: [],
                // New, additive: the next 14 days, latest issued invoices, and flat sales (null unless property development).
                upcoming: extras.upcoming,
                recentInvoices: extras.recentInvoices,
                flatSales: extras.flatSales,
                asOf,
            });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate full dashboard report');
            return reply.status(500).send({ error: 'Failed to generate dashboard report.' });
        }
    });

    app.get('/api/reports/monthly', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const { projectId } = request.query as { projectId?: string };

        try {
            const data = await getCompanyFinancialMonthlySeries(membership.companyId, projectId ?? null);
            return reply.send(data);
        } catch (err: any) {
            app.log.error(err, 'Failed to generate monthly financial report');
            return reply.status(500).send({ error: 'Failed to generate monthly financial report.' });
        }
    });

    app.get('/api/reports/yearly', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const { projectId } = request.query as { projectId?: string };

        try {
            const data = await getCompanyFinancialYearlySeries(membership.companyId, projectId ?? null);
            return reply.send({ yearly: data });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate yearly financial report');
            return reply.status(500).send({ error: 'Failed to generate yearly financial report.' });
        }
    });

    app.get('/api/reports/defaulters', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            const report = await getCompanyFinancialReport(membership.companyId, null);
            return reply.send({ defaulters: report.defaulters ?? [] });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate defaulter report');
            return reply.status(500).send({ error: 'Failed to generate defaulter report.' });
        }
    });

    app.get('/api/reports/projects', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (membership) {
            const { status, from, to, projectId } = request.query as { status?: string; from?: string; to?: string; projectId?: string };
            const fromDate = parseDateOrNull(from);
            const toDate = parseDateOrNull(to);

            try {
                let projects = await listProjectsForCompany(membership.companyId);
                if (projectId) projects = projects.filter((row) => row.id === projectId);
                if (status) projects = projects.filter((row) => row.status === status);
                projects = projects.filter((row) => {
                    const value = row.start_date ?? row.created_at;
                    if (!fromDate && !toDate) return true;
                    return inDateRange(value, fromDate, toDate);
                });
                return reply.send({ projects });
            } catch (err: any) {
                app.log.error(err, 'Failed to generate projects report');
                return reply.status(500).send({ error: 'Failed to generate projects report.' });
            }
        }

        const projectScope = await getProjectScopedAccessForRead(request, reply, 'project report');
        if (!projectScope) return;

        try {
            const projects = await Promise.all(
                Array.from(projectScope.projectIds).map(async (projectId) => getProjectRowById(projectId)),
            );
            return reply.send({ projects: projects.filter(Boolean) });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate project-scoped projects report');
            return reply.status(500).send({ error: 'Failed to generate projects report.' });
        }
    });

    app.get('/api/reports/expenses', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (membership) {
            const { projectId, from, to } = request.query as { projectId?: string; from?: string; to?: string };
            const fromDate = parseDateOrNull(from);
            const toDate = parseDateOrNull(to);

            try {
                let expenses = await listProjectExpensesForCompany(membership.companyId, projectId ?? null);
                expenses = expenses.filter((row) => {
                    if (!fromDate && !toDate) return true;
                    return inDateRange(row.bill_date ?? row.created_at, fromDate, toDate);
                });

                const total = expenses.filter((row) => row.status !== 'void').reduce((sum, row) => sum + Number(row.bill_amount ?? 0), 0);
                return reply.send({ expenses, total });
            } catch (err: any) {
                app.log.error(err, 'Failed to generate expense report');
                return reply.status(500).send({ error: 'Failed to generate expense report.' });
            }
        }

        const { projectId, from, to } = request.query as { projectId?: string; from?: string; to?: string };
        const fromDate = parseDateOrNull(from);
        const toDate = parseDateOrNull(to);
        const targetProjectId = projectId ?? null;
        const projectScope = await getProjectScopedAccessForRead(request, reply, 'project expense report', targetProjectId, {
            requireFinancialAccess: true,
        });
        if (!projectScope) return;

        const projectIds = targetProjectId ? [targetProjectId] : Array.from(projectScope.projectIds);
        try {
            const expensesLists = await Promise.all(
                projectIds.map(async (id) => {
                    const project = await getProjectRowById(id);
                    if (!project || !projectScope.projectIds.has(id)) return [] as any[];
                    return listProjectExpensesForCompany(project.company_id, id);
                }),
            );
            let expenses = expensesLists.flat();
            expenses = expenses.filter((row) => {
                if (!fromDate && !toDate) return true;
                return inDateRange(row.bill_date ?? row.created_at, fromDate, toDate);
            });
            const total = expenses.filter((row) => row.status !== 'void').reduce((sum, row) => sum + Number(row.bill_amount ?? 0), 0);
            return reply.send({ expenses, total });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate project-scoped expense report');
            return reply.status(500).send({ error: 'Failed to generate expense report.' });
        }
    });

    app.get('/api/reports/collections', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (membership) {
            const { projectId, from, to } = request.query as { projectId?: string; from?: string; to?: string };
            const fromDate = parseDateOrNull(from);
            const toDate = parseDateOrNull(to);

            try {
                // Query receipts directly by company_id (or narrow to a single project).
                // Avoids a separate "get all project ids" round trip when no projectId filter is set.
                const data = await fetchAllRows((from, to) => {
                    let query = supabaseAdmin
                        .from('project_receipts')
                        .select('*', { count: 'exact' })
                        .eq('company_id', membership.companyId);
                    if (projectId) query = query.eq('project_id', projectId);
                    return query
                        .order('received_date', { ascending: false })
                        .order('id', { ascending: true })
                        .range(from, to);
                });

                const receipts = data.filter((row: any) => inDateRange(row.received_date ?? row.created_at, fromDate, toDate));
                const total = receipts.filter((row: any) => !row.voided_at).reduce((sum: number, row: any) => sum + Number(row.amount ?? 0), 0);
                return reply.send({ receipts, total });
            } catch (err: any) {
                app.log.error(err, 'Failed to generate collections report');
                return reply.status(500).send({ error: 'Failed to generate collections report.' });
            }
        }

        const { projectId, from, to } = request.query as { projectId?: string; from?: string; to?: string };
        const fromDate = parseDateOrNull(from);
        const toDate = parseDateOrNull(to);
        const targetProjectId = projectId ?? null;
        const projectScope = await getProjectScopedAccessForRead(request, reply, 'project collection report', targetProjectId, {
            requireClientReceiptAccess: true,
        });
        if (!projectScope) return;

        const projectIds = targetProjectId ? [targetProjectId] : Array.from(projectScope.projectIds);
        try {
            const data = await fetchAllRowsForIds(projectIds, (ids, from, to) => supabaseAdmin
                .from('project_receipts')
                .select('*', { count: 'exact' })
                .in('project_id', ids)
                .order('received_date', { ascending: false })
                .order('id', { ascending: true })
                .range(from, to));
            return reply.send(externalCollectionsReport(data, fromDate, toDate));
        } catch (err: any) {
            app.log.error(err, 'Failed to generate project-scoped collections report');
            return reply.status(500).send({ error: 'Failed to generate collections report.' });
        }
    });

    app.get('/api/reports/supplier-outstanding', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (membership) {
            const projectId = (request.query as { projectId?: string }).projectId;
            try {
                const expenses = await listProjectExpensesForCompany(membership.companyId, projectId ?? null);
                // Supplier bills only; unpaid direct expenses are reported as separate totals.
                const { summary: expenseSummary, outstandingByExpense } = await getProjectExpenseOutstanding(expenses);
                const outstanding = expenses
                    .filter((row) => row.status !== 'void')
                    .map((row) => ({
                        ...row,
                        outstandingAmount: Number(outstandingByExpense.get(row.id) ?? 0),
                    }))
                    .filter((row) => row.outstandingAmount > 0);
                const totalOutstanding = outstanding.reduce((sum, row) => sum + Number(row.outstandingAmount ?? 0), 0);
                return reply.send({
                    outstanding,
                    totalOutstanding,
                    unpaidDirectExpenses: expenseSummary.unpaidDirectExpenses,
                    totalProjectExpenseOutstanding: expenseSummary.totalProjectExpenseOutstanding,
                });
            } catch (err: any) {
                app.log.error(err, 'Failed to generate supplier outstanding report');
                return reply.status(500).send({ error: 'Failed to generate pending-to-supplier report.' });
            }
        }

        const projectId = (request.query as { projectId?: string }).projectId ?? null;
        const projectScope = await getProjectScopedAccessForRead(request, reply, 'pending-to-supplier report', projectId, {
            requireFinancialAccess: true,
        });
        if (!projectScope) return;

        const projectIds = projectId ? [projectId] : Array.from(projectScope.projectIds);
        try {
            const expensesLists = await Promise.all(
                projectIds.map(async (id) => {
                    const project = await getProjectRowById(id);
                    if (!project || !projectScope.projectIds.has(id)) return [] as any[];
                    return listProjectExpensesForCompany(project.company_id, id);
                }),
            );
            const expenses = expensesLists.flat();
            const { summary: expenseSummary, outstandingByExpense } = await getProjectExpenseOutstanding(expenses);
            const outstanding = expenses
                .filter((row) => row.status !== 'void')
                .map((row) => ({
                    ...row,
                    outstandingAmount: Number(outstandingByExpense.get(row.id) ?? 0),
                }))
                .filter((row) => row.outstandingAmount > 0);
            const totalOutstanding = outstanding.reduce((sum, row) => sum + Number(row.outstandingAmount ?? 0), 0);
            return reply.send({
                outstanding,
                totalOutstanding,
                unpaidDirectExpenses: expenseSummary.unpaidDirectExpenses,
                totalProjectExpenseOutstanding: expenseSummary.totalProjectExpenseOutstanding,
            });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate project-scoped supplier outstanding report');
            return reply.status(500).send({ error: 'Failed to generate pending-to-supplier report.' });
        }
    });

    app.get('/api/reports/investors', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) return reply.status(400).send({ error: 'Project is required.' });

        try {
            const investors = await listProjectInvestorsForProject(projectId, membership.companyId);

            if (investors.length === 0) {
                return reply.send({ investors: [] });
            }

            // Batch fetch all contributions in one query instead of N sequential queries
            const investorIds = investors.map((inv: any) => inv.id);
            const allContributions = await fetchAllRowsForIds(investorIds, (ids, from, to) => supabaseAdmin
                .from('project_investor_contributions')
                .select('id, project_investor_id, amount, contribution_date, reference_number, notes, created_at', { count: 'exact' })
                .in('project_investor_id', ids)
                .eq('company_id', membership.companyId)
                .is('voided_at', null)
                .order('id', { ascending: true })
                .range(from, to));

            // Group contributions by investor id
            const contribByInvestor = new Map<string, any[]>();
            for (const contrib of allContributions) {
                const list = contribByInvestor.get(contrib.project_investor_id) ?? [];
                list.push(contrib);
                contribByInvestor.set(contrib.project_investor_id, list);
            }

            const investorSummaries = investors.map((investor: any) => {
                const contributions = contribByInvestor.get(investor.id) ?? [];
                const totalContributed = contributions.reduce((sum: number, row: any) => sum + Number(row.amount ?? 0), 0);
                return { investor: publicInvitationRow(investor), contributions, totalContributed };
            });

            return reply.send({ investors: investorSummaries });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate investor report');
            return reply.status(500).send({ error: 'Failed to generate investor report.' });
        }
    });

    app.get('/api/reports/project-financials', async (request, reply) => {
        const projectId = (request.query as { projectId?: string }).projectId;
        if (!projectId) return reply.status(400).send({ error: 'Project is required.' });

        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        let project: any;
        const loadLists = (companyId: string) => Promise.all([
            listProjectExpensesForCompany(companyId, projectId),
            listProjectReceiptsForProject(projectId, companyId),
            listProjectInvestorsForProject(projectId, companyId),
            membership ? listFlatBillingsForCompany(companyId, projectId) : Promise.resolve([]),
        ]);
        // For the company's own people the lists start together with the project. Each list is limited to their company.
        const startedLists = membership ? loadLists(membership.companyId) : null;
        startedLists?.catch(() => undefined); // a failure is answered below

        if (membership) {
            project = await getProjectRowById(projectId);
            if (!project || project.company_id !== membership.companyId) {
                return reply.status(project ? 403 : 404).send({ error: project ? 'Forbidden.' : 'Project not found.' });
            }
        } else {
            const projectScope = await getProjectScopedAccessForRead(request, reply, 'project financial report', projectId, {
                requireFinancialAccess: true,
            });
            if (!projectScope) return;
            project = await getProjectRowById(projectId);
            if (!project) return reply.status(404).send({ error: 'Project not found.' });
        }

        try {
            const [expenses, receipts, investors, flatBillings] = await (startedLists ?? loadLists(project.company_id));

            const contractValue = Number(project.contract_amount ?? 0);
            const projectBudget = Number(project.budget_amount ?? 0);
            const activeExpenses = expenses.filter((row: any) => row.status !== 'void');
            const expenseIds = activeExpenses.map((row: any) => String(row.id)).filter(Boolean);

            const investorIds = investors.map((inv: any) => String(inv.id)).filter(Boolean);
            const [expensePayments, receivables, contributions] = await Promise.all([
                fetchAllRowsForIds(expenseIds, (ids, from, to) => supabaseAdmin
                    .from('project_expense_payments')
                    .select('id, project_expense_id, amount, payment_date, voided_at', { count: 'exact' })
                    .in('project_expense_id', ids)
                    .eq('company_id', project.company_id)
                    .order('id', { ascending: true })
                    .range(from, to)),
                loadProjectReceivables(project.company_id, projectId, receipts),
                fetchAllRowsForIds(investorIds, (ids, from, to) => supabaseAdmin
                    .from('project_investor_contributions')
                    .select('id, project_investor_id, amount', { count: 'exact' })
                    .in('project_investor_id', ids)
                    .eq('company_id', project.company_id)
                    .is('voided_at', null)
                    .order('id', { ascending: true })
                    .range(from, to)),
            ]);
            const investorContributions = contributions.reduce((sum: number, row: any) => sum + Number(row.amount ?? 0), 0);
            // One shared calculation for paid, outstanding and cash out (see projects/expenseMath.ts).
            const expenseSummary = summarizeProjectExpenses(expenses, expensePayments);
            const actualCost = expenseSummary.actualCost;
            // supplierPayments keeps its historic meaning (every non-voided payment on a non-void expense); projectCashOut is the corrected figure.
            const supplierPayments = sumActivePaymentsOnExpenses(activeExpenses, expensePayments);
            const supplierOutstanding = expenseSummary.supplierOutstanding;

            const projectReceiptCollections = receipts.filter((row: any) => !row.voided_at)
                .reduce((sum: number, row: any) => sum + Number(row.amount ?? 0), 0);

            let bookingReceiptCollections = 0;
            let bookingReceiptOutstanding = 0;
            if (membership) {
                for (const row of flatBillings ?? []) {
                    if (isCancelledBooking(row)) continue;
                    const details = Array.isArray((row as any).booking_receipt_details)
                        ? (row as any).booking_receipt_details[0]
                        : (row as any).booking_receipt_details;
                    const schedules = Array.isArray((row as any).payment_schedules)
                        ? (row as any).payment_schedules
                        : [];
                    const paid = schedules
                        .filter((schedule: any) => String(schedule.status ?? '').trim().toLowerCase() === 'paid')
                        .reduce((sum: number, schedule: any) => sum + Number(schedule.amount ?? 0), 0);
                    const agreementValue = Number(details?.agreement_value ?? (row as any).grand_total ?? 0);
                    bookingReceiptCollections += paid;
                    bookingReceiptOutstanding += Math.max(0, agreementValue - paid);
                }
            }

            const customerCollections = projectReceiptCollections + bookingReceiptCollections;

            const expectedProjectMargin = calculateProjectedMargin({
                businessModel: (project as any)?.business_model,
                developmentArrangement: (project as any)?.development_arrangement,
                contractAmount: project?.contract_amount,
                budgetAmount: project?.budget_amount,
                projectedSalesValue: (project as any)?.projected_sales_value,
                landCost: (project as any)?.land_cost,
            });
            const budgetRemaining = projectBudget - actualCost;
            const budgetUtilization = projectBudget > 0 ? (actualCost / projectBudget) * 100 : 0;

            return reply.send({
                summary: {
                    contractValue,
                    projectBudget,
                    actualCost,
                    customerCollections,
                    projectReceiptCollections,
                    bookingReceiptCollections,
                    bookingReceiptOutstanding,
                    billed: receivables.billed,
                    appliedPayments: receivables.applied,
                    invoiceOutstanding: receivables.outstanding,
                    unappliedAdvances: receivables.unapplied,
                    netOutstanding: receivables.netOutstanding,
                    supplierPayments,
                    directExpensesPaid: expenseSummary.directExpensesPaid,
                    projectCashOut: expenseSummary.projectCashOut,
                    projectNetCashFlow: customerCollections - expenseSummary.projectCashOut,
                    unpaidDirectExpenses: expenseSummary.unpaidDirectExpenses,
                    totalProjectExpenseOutstanding: expenseSummary.totalProjectExpenseOutstanding,
                    supplierOutstanding,
                    investorContributions,
                    expectedProjectMargin,
                    cashBasedProfitLoss: customerCollections - supplierPayments,
                    budgetRemaining,
                    budgetUtilization,
                    netCashFlow: customerCollections - supplierPayments,
                },
            });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate project financial report');
            return reply.status(500).send({ error: 'Failed to generate project financial report.' });
        }
    });

    app.get('/api/reports/company-summary', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const { from, to, projectId } = request.query as { from?: string; to?: string; projectId?: string };
        const fromDate = parseDateOrNull(from);
        const toDate = parseDateOrNull(to);

        try {
            const [allProjects, allQuotations, expenses, source] = await Promise.all([
                listProjectsForCompany(membership.companyId),
                getQuotationRowsForCompany(membership.companyId),
                listProjectExpensesForCompany(membership.companyId, projectId ?? null),
                // Company overhead belongs to no project, so a project-scoped summary never loads it.
                projectId ? null : loadCompanyFinancialSource(membership.companyId),
            ]);
            const projects = projectId ? allProjects.filter((row) => row.id === projectId) : allProjects;
            const quotations = projectId ? allQuotations.filter((row: any) => row.project_id === projectId) : allQuotations;

            // acceptedQuotationValue: total value of accepted quotations only.
            // This is a planning/pipeline metric, NOT actual revenue.
            // Actual revenue = Amount Billed (invoices issued).
            // Actual money in = Money Received (project_receipts).
            const acceptedQuotationValue = quotations
                .filter((row) => {
                    const s = String(row.status ?? '').trim();
                    return s === 'Accepted' || s === 'ACCEPTED';
                })
                .filter((row) => inDateRange(row.quotation_date ?? row.created_at, fromDate, toDate))
                .reduce((sum, row) => sum + Number(row.grand_total ?? 0), 0);

            const expenseTotal = expenses
                .filter((row) => row.status !== 'void' && inDateRange(row.bill_date ?? row.created_at, fromDate, toDate))
                .reduce((sum, row) => sum + Number(row.bill_amount ?? 0), 0);

            return reply.send({
                summary: {
                    projectsTracked: projects.length,
                    // Keep quotationRevenue for backward compatibility with existing frontend consumers.
                    // Frontend should display this as "Accepted Quotation Value", not "Revenue".
                    quotationRevenue: acceptedQuotationValue,
                    acceptedQuotationValue,
                    expenseTotal,
                    profitEstimate: acceptedQuotationValue - expenseTotal,
                    ...(source ? buildCompanyResultFromSource(source, fromDate, toDate) : {}),
                },
            });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate company summary report');
            return reply.status(500).send({ error: 'Failed to generate company summary report.' });
        }
    });

    // Company overhead report (salaries, rent...): owner/admin only, by expense date, cancelled rows excluded.
    app.get('/api/reports/company-expenses', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        const { from, to } = request.query as { from?: string; to?: string };
        try {
            const { expenses, summary } = await listCompanyExpenses(membership.companyId, { from: from || null, to: to || null });
            return reply.send({ expenses, summary, byCategory: companyOverheadByCategory(expenses) });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate office & general expenses report');
            if (err?.statusCode === 400) return reply.status(400).send({ error: err.message });
            return reply.status(500).send({ error: 'Failed to generate office & general expenses report.' });
        }
    });

    // Quotation value and project costs only. Company overhead is in the company summary.
    app.get('/api/reports/summary', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;

        try {
            const [projects, quotations, expenses, flatBillings] = await Promise.all([
                listProjectsForCompany(membership.companyId),
                getQuotationRowsForCompany(membership.companyId),
                listProjectExpensesForCompany(membership.companyId),
                listFlatBillingsForCompany(membership.companyId),
            ]);

            const acceptedRevenue = quotations
                .filter((row) => String(row.status ?? '').trim() === 'Accepted' || String(row.status ?? '').trim() === 'ACCEPTED')
                .reduce((sum, row) => sum + Number(row.grand_total ?? 0), 0);

            // Booking receipt agreement values are planning documents only —
            // they are NEVER counted as actual revenue or money received.
            // The previous code added bookingRevenue here which inflated revenue incorrectly.
            const acceptedQuotationValue = acceptedRevenue;

            const projectCost = expenses
                .filter((row) => (row.status ?? 'void') !== 'void')
                .reduce((sum, row) => sum + Number(row.bill_amount ?? 0), 0);

            // revenue is now only accepted quotation value, not booking agreement totals.
            const revenue = acceptedQuotationValue;
            const profit = revenue - projectCost;
            const margin = revenue > 0 ? (profit / revenue) * 100 : 0;
            const projectsAtRisk = projects.filter((row) => row.status === 'on_hold' || row.status === 'cancelled').length;

            const now = new Date();
            const months = Array.from({ length: 6 }, (_, index) => {
                const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
                const label = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date);
                return {
                    key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
                    label,
                    start: new Date(date.getFullYear(), date.getMonth(), 1),
                    end: new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999),
                };
            });

            const monthSummaries = months.map(({ key, label, start, end }) => {
                // Monthly revenue uses accepted quotations only — no booking receipt values.
                const revenueForMonth = quotations.reduce((sum, row) => {
                    if (String((row as any).status ?? '').trim() !== 'Accepted' && String((row as any).status ?? '').trim() !== 'ACCEPTED') return sum;
                    const rawDate = (row as any).quotation_date ?? (row as any).created_at ?? null;
                    if (!rawDate) return sum;
                    const valueDate = new Date(rawDate);
                    if (Number.isNaN(valueDate.getTime()) || valueDate < start || valueDate > end) return sum;
                    return sum + Number((row as any).grand_total ?? 0);
                }, 0);

                const costForMonth = expenses
                    .filter((row) => {
                        const rawDate = (row as any).bill_date ?? (row as any).created_at ?? null;
                        if (!rawDate) return false;
                        const valueDate = new Date(rawDate);
                        return !Number.isNaN(valueDate.getTime()) && valueDate >= start && valueDate <= end && ((row as any).status ?? 'void') !== 'void';
                    })
                    .reduce((sum, row) => sum + Number((row as any).bill_amount ?? 0), 0);

                const profitForMonth = revenueForMonth - costForMonth;
                const marginForMonth = revenueForMonth > 0 ? (profitForMonth / revenueForMonth) * 100 : 0;

                return { label, revenue: revenueForMonth, cost: costForMonth, profit: profitForMonth, margin: marginForMonth, key };
            });

            return reply.send({
                summary: {
                    // acceptedQuotationValue: total value of accepted quotations (planning metric).
                    // This is NOT actual revenue — money billed comes from invoices,
                    // money received comes from project_receipts.
                    acceptedQuotationValue: revenue,
                    revenue,
                    cost: projectCost,
                    profit,
                    margin,
                    projectsTracked: projects.length,
                    projectsAtRisk,
                    months: monthSummaries.map(({ label, revenue: r, cost: c, profit: p, margin: m }) => ({
                        label,
                        revenue: r,
                        cost: c,
                        profit: p,
                        margin: m,
                    })),
                },
            });
        } catch (err: any) {
            app.log.error(err, 'Failed to generate report summary');
            return reply.status(500).send({ error: 'Failed to generate report summary.' });
        }
    });
}
