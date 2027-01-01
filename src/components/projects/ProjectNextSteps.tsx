import { AppButton, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import type { ProjectRecord } from '@/lib/models';
import { addDays, todayISODate } from '@/lib/defaults';
import { formatDate, formatINR } from '@/lib/utils';
import { apiPut } from '@/services/apiClient';
import { askForPayment, getPaymentPlan, type NextStep, type PlanStage } from '@/services/guide.service';
import { updateProjectResult } from '@/services/project.service';
import { ArrowRight, CheckCircle2, HardHat, IndianRupee } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

type Plan = { stages: PlanStage[]; nextSteps: NextStep[] };
type Ask = { id: string; name: string; amount: number };

const statusOf: Record<PlanStage['status'], { label: string; tone: 'success' | 'warning' | 'info' | 'neutral' }> = {
    not_asked: { label: 'Not asked yet', tone: 'neutral' },
    draft: { label: 'Draft invoice', tone: 'info' },
    asked: { label: 'Waiting for payment', tone: 'warning' },
    part_paid: { label: 'Partly paid', tone: 'warning' },
    paid: { label: 'Paid', tone: 'success' },
    asked_elsewhere: { label: 'Invoiced', tone: 'info' },
};

/** Words and button for each step. */
function wordsOf(step: NextStep) {
    switch (step.kind) {
        case 'collect':
            return {
                title: `Collect ${formatINR(step.amount)}${step.stageName ? ` for ${step.stageName}` : ''}`,
                note: step.overdue ? `Late. It was due on ${formatDate(step.dueDate ?? '')}.` : step.dueDate ? `Due on ${formatDate(step.dueDate)}.` : 'The customer has not paid this yet.',
                button: 'Payment received',
            };
        case 'ask_payment':
            return { title: `Ask for ${formatINR(step.amount)}: ${step.stageName}`, note: 'Makes the invoice from your payment plan.', button: 'Ask for payment' };
        case 'start_work':
            return { title: `Start work: ${step.stageName}`, note: 'Tap when the work begins on site.', button: 'Work started' };
        case 'finish_work':
            return { title: `Work going on: ${step.stageName}`, note: 'Tap when this work is finished.', button: 'Work finished' };
        case 'close_project':
            return { title: 'All work is done and paid', note: 'Mark the project as completed.', button: 'Complete project' };
    }
}

/** The top of a project: what to do next, and the customer's payment plan. */
export default function ProjectNextSteps({ project, onChanged }: { project: ProjectRecord; onChanged: () => Promise<void> | void }) {
    const navigate = useNavigate();
    const { push } = useToast();
    const [plan, setPlan] = useState<Plan | null>(null);
    const [asking, setAsking] = useState<Ask | null>(null);
    const [dueDate, setDueDate] = useState('');
    const [busy, setBusy] = useState(false);
    const [laterStageId, setLaterStageId] = useState('');

    const load = useCallback(async () => {
        const result = await getPaymentPlan(project.id);
        if (result.data) setPlan(result.data);
    }, [project.id]);
    // The status is a dependency because changing it on the page changes the next step
    useEffect(() => void load(), [load, project.status]);

    if (!plan || (plan.stages.length === 0 && plan.nextSteps.length === 0)) return null;

    const openAsk = (ask: Ask) => {
        setDueDate(addDays(todayISODate(), 7));
        setAsking(ask);
    };

    const run = async (work: () => Promise<string | null | undefined>, done: string) => {
        if (busy) return false;
        setBusy(true);
        try {
            const error = await work();
            if (error) {
                push('error', error);
                return false;
            }
            push('success', done);
            await Promise.all([load(), onChanged()]);
            return true;
        } finally {
            setBusy(false);
        }
    };

    const act = (step: NextStep) => {
        if (step.kind === 'collect') navigate(`/invoices?projectId=${project.id}&new=receipt&amount=${step.amount}`);
        else if (step.kind === 'ask_payment') openAsk({ id: step.paymentStageId, name: step.stageName, amount: step.amount });
        else if (step.kind === 'close_project') void run(async () => {
            const result = await updateProjectResult(project.id, { status: 'completed' });
            return result.ok ? null : result.error || 'Could not complete the project. Please try again.';
        }, 'Project completed.');
        else if (step.kind === 'start_work' && step.laterStages?.some((stage) => stage.id === laterStageId)) void run(async () => (await apiPut(`/api/project-stages/${laterStageId}`, { stage: { status: 'in_progress', finishEarlier: true } })).error, 'Work started. The stages before it are marked as finished.').then((ok) => ok && setLaterStageId(''));
        else void run(async () => (await apiPut(`/api/project-stages/${step.stageId}`, { stage: { status: step.kind === 'start_work' ? 'in_progress' : 'completed' } })).error, step.kind === 'start_work' ? 'Work started.' : 'Work finished.');
    };

    const confirmAsk = async () => {
        if (!asking) return;
        const ok = await run(async () => (await askForPayment(project.id, asking.id, dueDate)).error, `Invoice made for ${formatINR(asking.amount)}. You can download it in Invoices.`);
        if (ok) setAsking(null);
    };

    return (
        <div className="grid gap-4 lg:grid-cols-2">
            {plan.nextSteps.length > 0 ? (
                <PremiumCard className="p-5">
                    <h2 className="text-base font-semibold text-[var(--text)]">What to do next</h2>
                    <ul className="mt-3 divide-y divide-[var(--border)]">
                        {plan.nextSteps.map((step) => {
                            const words = wordsOf(step);
                            const Icon = step.kind === 'close_project' ? CheckCircle2 : step.kind === 'start_work' || step.kind === 'finish_work' ? HardHat : IndianRupee;
                            const late = step.kind === 'collect' && step.overdue;
                            return (
                                <li key={step.kind} className="flex flex-wrap items-center gap-3 py-3 last:pb-0">
                                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-[var(--primary)]"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                                    <div className="min-w-[180px] flex-1">
                                        <p className="text-sm font-semibold text-[var(--text)]">{words.title}</p>
                                        <p className={`text-sm ${late ? 'text-[var(--danger-fg)]' : 'text-[var(--text-secondary)]'}`}>{words.note}</p>
                                        {step.kind === 'start_work' && step.laterStages?.length ? (
                                            <label className="mt-2 block text-sm text-[var(--text-secondary)]">
                                                <span>Work is already further? Choose the stage.</span>
                                                <select className="input-shell mt-1" value={laterStageId} onChange={(event) => setLaterStageId(event.target.value)}>
                                                    <option value="">{step.stageName}</option>
                                                    {step.laterStages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
                                                </select>
                                                {laterStageId ? <span className="mt-1 block">The stages before it will be marked as finished.</span> : null}
                                            </label>
                                        ) : null}
                                    </div>
                                    <AppButton disabled={busy} onClick={() => act(step)}>{words.button}<ArrowRight className="h-4 w-4" /></AppButton>
                                </li>
                            );
                        })}
                    </ul>
                </PremiumCard>
            ) : null}

            {plan.stages.length > 0 ? (
                <PremiumCard className="p-5">
                    <h2 className="text-base font-semibold text-[var(--text)]">Payment plan</h2>
                    <ul className="mt-3 divide-y divide-[var(--border)]">
                        {plan.stages.map((stage) => (
                            <li key={stage.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 last:pb-0">
                                <div className="min-w-[140px] flex-1">
                                    <p className="text-sm font-medium text-[var(--text)]">{stage.name}</p>
                                    <p className="text-xs text-[var(--text-muted)]">
                                        {[stage.extra ? null : `${stage.percentage}%`, stage.status === 'part_paid' ? `${formatINR(stage.paid)} received` : null, stage.invoiceNumber].filter(Boolean).join(', ')}
                                    </p>
                                </div>
                                <span className="text-sm font-semibold tabular-nums text-[var(--text)]">{formatINR(stage.amount)}</span>
                                {stage.status === 'not_asked' && project.status !== 'cancelled' ? (
                                    <AppButton variant="secondary" className="!min-h-[36px] !px-3 !py-1 text-xs" disabled={busy} onClick={() => openAsk(stage)}>Ask</AppButton>
                                ) : (
                                    <StatusPill label={statusOf[stage.status].label} tone={statusOf[stage.status].tone} />
                                )}
                            </li>
                        ))}
                    </ul>
                </PremiumCard>
            ) : null}

            {asking ? (
                <Modal title={`Ask for ${asking.name}`} onClose={() => setAsking(null)} size="md">
                    <div className="space-y-4">
                        <p className="text-2xl font-bold tabular-nums text-[var(--text)]">{formatINR(asking.amount)}</p>
                        <p className="text-sm text-[var(--text-secondary)]">This makes an invoice for the customer. Money the customer already paid in advance is used first. An invoice cannot be edited later, only cancelled.</p>
                        <label className="block space-y-1.5 text-sm font-medium text-[var(--text)]">
                            <span>Pay before</span>
                            <input type="date" className="input-shell" value={dueDate} min={todayISODate()} onChange={(event) => setDueDate(event.target.value)} />
                        </label>
                        <div className="flex justify-end gap-2">
                            <AppButton variant="secondary" onClick={() => setAsking(null)}>Cancel</AppButton>
                            <AppButton loading={busy} loadingText="Making invoice…" onClick={() => void confirmAsk()}>Make invoice</AppButton>
                        </div>
                    </div>
                </Modal>
            ) : null}
        </div>
    );
}
