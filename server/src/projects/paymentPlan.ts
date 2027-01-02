import { supabaseAdmin } from '../auth.js';
import { dashboardToday } from '../dashboardInsights.js';
import { createInvoiceForCompany, getGstSeller, listInvoicesForCompany } from '../invoices.js';
import { CONSTRUCTION_SAC } from '../shared/constants.js';
import { listExtraWorks } from './extraWorks.js';
import { projectError } from './projectError.js';
import { computeStageProgress } from './projectRules.js';
import { listProjectStagesForProject } from './stages.js';

// The payment plan of a project: the payment stages of its accepted quotation, the approved extra work, and the invoice that asks for each.

/** asked_elsewhere: an older invoice, made without the plan, already covers this stage. */
export type PlanStatus = 'not_asked' | 'draft' | 'asked' | 'part_paid' | 'paid' | 'asked_elsewhere';
export type PlanStage = {
    id: string;
    name: string;
    percentage: number;
    amount: number;
    status: PlanStatus;
    paid: number;
    invoiceId: string | null;
    invoiceNumber: string | null;
    dueDate: string | null;
    /** Extra work that the customer approved, not a stage of the quotation. */
    extra?: true;
};

/** What to do next on a project. The screen turns it into words. */
export type NextStep =
    | { kind: 'collect'; stageName: string | null; amount: number; dueDate: string | null; overdue: boolean }
    | { kind: 'ask_payment'; paymentStageId: string; stageName: string; amount: number }
    /** laterStages: for work that is already further on site than the first waiting stage. */
    | { kind: 'start_work'; stageId: string; stageName: string; laterStages: Array<{ id: string; name: string }> }
    | { kind: 'finish_work'; stageId: string; stageName: string }
    | { kind: 'close_project' };

type Row = Record<string, any>;
const money = (value: unknown) => Math.round(Number(value ?? 0) * 100) / 100;

export function buildPlan(quotation: Row | null, invoices: Row[], extraWorks: Row[] = []): PlanStage[] {
    const live = invoices.filter((row) => row.status !== 'Cancelled');
    const byStage = new Map(live.filter((row) => row.payment_schedule_id).map((row) => [row.payment_schedule_id, row]));
    // Invoices made without the plan cover its stages in order, so a stage is not asked for twice
    let covered = live.filter((row) => !row.payment_schedule_id && !row.extra_work_id).reduce((sum, row) => sum + Number(row.grand_total ?? 0), 0);

    const withInvoice = (stage: Pick<PlanStage, 'id' | 'name' | 'percentage' | 'amount'>, invoice: Row): PlanStage => {
        const paid = money(invoice.paid_amount);
        const status: PlanStatus = invoice.status === 'Draft' ? 'draft' : Number(invoice.outstanding_amount) <= 0 ? 'paid' : paid > 0 ? 'part_paid' : 'asked';
        return { ...stage, status, paid, invoiceId: invoice.id, invoiceNumber: invoice.invoice_number, dueDate: invoice.due_date ?? null };
    };

    const stages = [...(quotation?.payment_schedules ?? [])]
        .sort((a, b) => Number(a.display_order ?? 0) - Number(b.display_order ?? 0))
        .map((row): PlanStage => {
            const amount = money(Number(row.amount ?? 0) > 0 ? row.amount : (Number(quotation?.grand_total ?? 0) * Number(row.percentage ?? 0)) / 100);
            const stage = { id: row.id, name: row.stage_name || 'Payment', percentage: Number(row.percentage ?? 0), amount };
            const invoice = byStage.get(row.id);
            if (!invoice) {
                const elsewhere = amount > 0 && covered + 0.01 >= amount;
                if (elsewhere) covered -= amount;
                return { ...stage, status: elsewhere ? 'asked_elsewhere' : 'not_asked', paid: 0, invoiceId: null, invoiceNumber: null, dueDate: null };
            }
            return withInvoice(stage, invoice);
        });
    const extras = extraWorks.filter((row) => row.status === 'approved').map((row): PlanStage => {
        const stage = { id: row.id, name: `Extra work: ${row.title}`, percentage: 0, amount: money(row.amount) };
        const invoice = live.find((one) => one.extra_work_id === row.id);
        return { ...(invoice ? withInvoice(stage, invoice) : { ...stage, status: 'not_asked' as const, paid: 0, invoiceId: null, invoiceNumber: null, dueDate: null }), extra: true };
    });
    return [...stages, ...extras];
}

export function findNextSteps(project: Row, workStages: Row[], plan: PlanStage[], invoices: Row[], today: string): NextStep[] {
    if (project.status === 'completed' || project.status === 'cancelled') return [];
    const steps: NextStep[] = [];

    const unpaid = invoices.filter((row) => row.status === 'Issued' && Number(row.outstanding_amount) > 0).sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
    const waitingFor = (extra: boolean) => plan.find((stage) => stage.status === 'not_asked' && stage.amount > 0 && !!stage.extra === extra);
    // After the first payment, suggest the next one only when the work done reaches the part already asked for.
    // The plan itself always lets the builder ask earlier.
    // Approved extra work does not wait for the work stages.
    const askedPercent = plan.filter((stage) => stage.status !== 'not_asked').reduce((sum, stage) => sum + stage.percentage, 0);
    const workHasCaughtUp = askedPercent === 0 || workStages.length === 0 || (computeStageProgress(workStages).percent ?? 0) >= askedPercent;
    const nextPayment = (workHasCaughtUp ? waitingFor(false) : undefined) ?? waitingFor(true);
    if (unpaid.length > 0) {
        const [oldest] = unpaid;
        steps.push({
            kind: 'collect',
            stageName: plan.find((stage) => stage.invoiceId === oldest.id)?.name ?? null,
            amount: money(oldest.outstanding_amount),
            dueDate: oldest.due_date ?? null,
            overdue: !!oldest.due_date && oldest.due_date.slice(0, 10) < today,
        });
    } else if (nextPayment) {
        steps.push({ kind: 'ask_payment', paymentStageId: nextPayment.id, stageName: nextPayment.name, amount: nextPayment.amount });
    }

    const running = workStages.find((stage) => stage.status === 'in_progress');
    const waiting = workStages.find((stage) => stage.status === 'pending');
    if (running) steps.push({ kind: 'finish_work', stageId: running.id, stageName: running.name });
    else if (waiting && project.status !== 'on_hold') steps.push({
        kind: 'start_work',
        stageId: waiting.id,
        stageName: waiting.name,
        laterStages: workStages.filter((stage) => stage.status === 'pending' && stage.id !== waiting.id).map((stage) => ({ id: stage.id, name: stage.name })),
    });

    const workDone = workStages.some((stage) => stage.status === 'completed') && !workStages.some((stage) => !['completed', 'skipped'].includes(stage.status));
    if (workDone && steps.length === 0) steps.push({ kind: 'close_project' });
    return steps;
}

async function loadPlan(projectId: string, companyId: string) {
    const loadProject = async () => {
        const { data: project, error } = await supabaseAdmin.from('projects').select('*').eq('id', projectId).eq('company_id', companyId).is('deleted_at', null).maybeSingle();
        if (error) throw error;
        if (!project) throw projectError('Project not found.', 404);
        if (!project.source_document_id) return { project, quotation: null as Row | null };
        const { data, error: quotationError } = await supabaseAdmin.from('documents').select('*, payment_schedules(*)').eq('id', project.source_document_id).eq('company_id', companyId).maybeSingle();
        if (quotationError) throw quotationError;
        return { project, quotation: data as Row | null };
    };
    const [{ project, quotation }, invoices, extraWorks] = await Promise.all([loadProject(), listInvoicesForCompany(companyId, projectId), listExtraWorks(projectId, companyId)]);
    return { project, quotation, invoices, plan: buildPlan(quotation, invoices, extraWorks) };
}

export async function getPaymentPlan(projectId: string, companyId: string) {
    const [{ project, invoices, plan }, workStages] = await Promise.all([loadPlan(projectId, companyId), listProjectStagesForProject(projectId, companyId)]);
    return { stages: plan, nextSteps: findNextSteps(project, workStages, plan, invoices, dashboardToday()) };
}

/** Asks the customer for one payment stage: makes its invoice and issues it. */
export async function askForPayment(projectId: string, paymentStageId: string, companyId: string, dueDate: string | null) {
    const today = dashboardToday();
    if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || Number.isNaN(Date.parse(dueDate)))) throw projectError('Choose a valid due date.', 400);
    if (dueDate && dueDate < today) throw projectError('The due date cannot be in the past.', 400);

    const { project, quotation, plan } = await loadPlan(projectId, companyId);
    const stage = plan.find((one) => one.id === paymentStageId);
    if (!stage || (!quotation && !stage.extra)) throw projectError('This payment is not in the project\'s payment plan.', 404);
    if (stage.status !== 'not_asked') throw projectError('This payment was asked for already.', 409);
    if (stage.amount <= 0) throw projectError('This payment has no amount.', 400);
    const customerId = project.customer_id ?? quotation?.customer_id;
    if (!customerId) throw projectError('Add a customer to this project first.', 400);

    // The stage amount is a part of the quotation total, so the quotation's tax is already inside it
    const taxRate = quotation?.tax_applicable ? Number(quotation.tax_percentage ?? 0) : 0;
    // A GST number makes it a tax invoice. One to another state needs the place of supply, which the quotation does not have.
    const seller = taxRate > 0 && quotation?.supply_type !== 'inter_state' ? await getGstSeller(companyId) : null;
    return createInvoiceForCompany(companyId, {
        project_id: projectId,
        customer_id: customerId,
        ...(stage.extra ? { extra_work_id: stage.id } : { payment_schedule_id: stage.id }),
        invoice_date: today,
        due_date: dueDate,
        status: 'Issued',
        supply_type: quotation?.supply_type === 'inter_state' ? 'inter_state' : 'intra_state',
        is_gst_invoice: !!seller,
        ...(seller ? { place_of_supply_state_code: seller.stateCode } : {}),
        tax_inclusive: taxRate > 0,
        items: [{ description: stage.extra ? stage.name : `${stage.name} (${stage.percentage}% of ${quotation!.document_number})`, quantity: 1, unit: 'nos', rate: stage.amount, tax_percentage: taxRate, hsn_sac_code: seller ? CONSTRUCTION_SAC : null }],
    });
}
