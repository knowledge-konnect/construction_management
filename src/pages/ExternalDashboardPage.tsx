import { AppButton, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { safeHttpUrl } from '@/lib/safeUrl';
import { formatDate, formatINR } from '@/lib/utils';
import { downloadFile } from '@/services/apiClient';
import { listExternalProjects, type ExternalProjectSummary } from '@/services/externalDashboard.service';
import { answerExtraWork, type ExtraWork } from '@/services/extraWork.service';
import { CheckCircle2, Circle, CircleDot, Download, FileText } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

const statusWords: Record<string, string> = { planned: 'Not started', in_progress: 'Work going on', on_hold: 'On hold', completed: 'Completed', cancelled: 'Cancelled' };
type Update = ExternalProjectSummary['updates'][number];

function Part({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="border-t border-[var(--border)] pt-5">
            <h3 className="text-base font-semibold text-[var(--text)]">{title}</h3>
            <div className="mt-3">{children}</div>
        </section>
    );
}

function Amount({ label, value, note }: { label: string; value: string; note?: string }) {
    return (
        <div>
            <p className="text-sm text-[var(--text-secondary)]">{label}</p>
            <p className="mt-0.5 text-lg font-bold tabular-nums text-[var(--text)]">{value}</p>
            {note ? <p className="text-xs text-[var(--text-muted)]">{note}</p> : null}
        </div>
    );
}

function Work({ project }: { project: ExternalProjectSummary }) {
    const [all, setAll] = useState(false);
    const stages = project.milestones.filter((stage) => stage.status !== 'skipped');
    const current = Math.max(0, stages.findIndex((stage) => stage.status !== 'completed'));
    // What was done last, what is going on, and what comes next
    const shown = all || stages.length <= 5 ? stages : stages.slice(Math.max(0, Math.min(current - 1, stages.length - 4)), Math.max(4, current + 3));
    return (
        <>
            {project.progressPercent != null ? (
                <div className="mb-4">
                    <div className="h-2.5 overflow-hidden rounded-full bg-[var(--border)]"><div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${project.progressPercent}%` }} /></div>
                    <p className="mt-2 text-sm text-[var(--text-secondary)]">{project.progressPercent}% done{project.expectedEndDate ? `, expected to finish on ${formatDate(project.expectedEndDate)}` : ''}</p>
                </div>
            ) : null}
            <ul className="space-y-2.5">
                {shown.map((stage) => {
                    const done = stage.status === 'completed';
                    const going = stage.status === 'in_progress';
                    const Icon = done ? CheckCircle2 : going ? CircleDot : Circle;
                    return (
                        <li key={stage.id} className="flex items-center gap-3 text-sm">
                            <Icon className={`h-5 w-5 shrink-0 ${done ? 'text-[var(--success-fg)]' : going ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'}`} aria-hidden="true" />
                            <span className={going ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-secondary)]'}>{stage.name}<span className="sr-only">{done ? ', finished' : going ? ', going on' : ', not started'}</span></span>
                        </li>
                    );
                })}
            </ul>
            {stages.length > shown.length || all ? <button type="button" className="mt-3 text-sm font-medium text-[var(--primary-fg)] underline" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${stages.length} stages`}</button> : null}
        </>
    );
}

function Updates({ updates }: { updates: Update[] }) {
    const [open, setOpen] = useState<Update | null>(null);
    const [count, setCount] = useState(6);
    return (
        <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {updates.slice(0, count).map((update) => {
                    const words = (
                        <>
                            <span className="block text-sm font-medium text-[var(--text)]">{update.stage ?? update.title}</span>
                            {update.message ? <span className="block text-sm text-[var(--text-secondary)]">{update.message}</span> : null}
                            {update.createdAt ? <span className="block text-xs text-[var(--text-muted)]">{formatDate(update.createdAt)}</span> : null}
                        </>
                    );
                    return update.photoUrl ? (
                        <button key={update.id} type="button" onClick={() => setOpen(update)} className="flex flex-col justify-start overflow-hidden rounded-xl border border-[var(--border)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
                            <img src={update.photoUrl} alt={update.message || update.stage || 'Site photo'} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                            <span className="block p-3">{words}</span>
                        </button>
                    ) : <div key={update.id} className="rounded-xl border border-[var(--border)] p-3">{words}</div>;
                })}
            </div>
            {updates.length > count ? <button type="button" className="mt-3 text-sm font-medium text-[var(--primary-fg)] underline" onClick={() => setCount(count + 12)}>Show older ones</button> : null}
            {open?.photoUrl ? (
                <Modal title={open.stage ?? open.title} onClose={() => setOpen(null)} size="lg">
                    <img src={open.photoUrl} alt={open.message || 'Site photo'} className="max-h-[70vh] w-full rounded-xl bg-[var(--surface-soft)] object-contain" />
                    {open.message ? <p className="mt-3 text-sm text-[var(--text)]">{open.message}</p> : null}
                    {open.createdAt ? <p className="mt-1 text-sm text-[var(--text-muted)]">{formatDate(open.createdAt)}</p> : null}
                </Modal>
            ) : null}
        </>
    );
}

function PaperRow({ title, note, amount, late, path, filename }: { title: string; note: string; amount: number; late?: boolean; path?: string; filename?: string }) {
    const { push } = useToast();
    const [busy, setBusy] = useState(false);
    const download = async () => {
        setBusy(true);
        const error = await downloadFile(path!, filename!);
        setBusy(false);
        if (error) push('error', error);
    };
    return (
        <li className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-[var(--text)]">{title}</p>
                <p className={`text-sm ${late ? 'text-[var(--danger-fg)]' : 'text-[var(--text-secondary)]'}`}>{note}</p>
            </div>
            <span className="text-sm font-semibold tabular-nums text-[var(--text)]">{formatINR(amount)}</span>
            {path ? <AppButton variant="secondary" disabled={busy} aria-label={`Download ${title}`} onClick={() => void download()}><Download className="h-4 w-4" /> PDF</AppButton> : null}
        </li>
    );
}

function ExtraWorks({ works, onAnswered }: { works: ExtraWork[]; onAnswered: () => Promise<void> }) {
    const { push } = useToast();
    const [asking, setAsking] = useState<{ work: ExtraWork; yes: boolean } | null>(null);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const ask = (work: ExtraWork, yes: boolean) => {
        setNote('');
        setAsking({ work, yes });
    };
    const save = async () => {
        if (!asking || busy) return;
        setBusy(true);
        const { data, error } = await answerExtraWork(asking.work.id, asking.yes ? 'approved' : 'rejected', note);
        setBusy(false);
        if (!data) return push('error', error || 'Could not save your answer. Please try again.');
        push('success', asking.yes ? 'Approved. Your builder can see it now.' : 'Your builder can see that you said no.');
        setAsking(null);
        await onAnswered();
    };
    return (
        <>
            <ul className="space-y-3">
                {works.map((work) => (
                    <li key={work.id} className={`rounded-xl border p-4 ${work.status === 'sent' ? 'border-[var(--primary)] bg-[var(--surface-soft)]' : 'border-[var(--border)]'}`}>
                        <div className="flex items-start justify-between gap-3">
                            <p className="text-sm font-semibold text-[var(--text)]">{work.title}</p>
                            <p className="text-sm font-bold tabular-nums text-[var(--text)]">{formatINR(work.amount)}</p>
                        </div>
                        {work.description ? <p className="mt-1 whitespace-pre-line text-sm text-[var(--text-secondary)]">{work.description}</p> : null}
                        {work.status === 'sent' ? (
                            <div className="mt-3 grid grid-cols-2 gap-3">
                                <AppButton variant="secondary" className="justify-center" onClick={() => ask(work, false)}>No</AppButton>
                                <AppButton className="justify-center" onClick={() => ask(work, true)}>Yes, approve</AppButton>
                            </div>
                        ) : (
                            <p className="mt-2 text-sm text-[var(--text-secondary)]">
                                {work.status === 'approved' ? 'Approved' : 'You said no'}{work.decidedAt ? ` on ${formatDate(work.decidedAt)}` : ''}
                                {work.status === 'approved' && !work.decidedByCustomer ? '. Your builder wrote down that you agreed.' : ''}
                            </p>
                        )}
                    </li>
                ))}
            </ul>
            {asking ? (
                <Modal title={asking.yes ? 'Approve this extra work?' : 'Say no to this extra work?'} onClose={() => setAsking(null)} size="md">
                    <div className="space-y-4">
                        <p className="text-sm text-[var(--text)]">{asking.work.title}, {formatINR(asking.work.amount)}.{asking.yes ? ' This is added to what you pay for the project. Your name and the time are saved.' : ''}</p>
                        <label className="block text-sm font-medium text-[var(--text)]">Message to your builder<textarea className="input-shell mt-1.5 min-h-[80px] py-2.5" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></label>
                        <div className="flex justify-end gap-2">
                            <AppButton variant="secondary" onClick={() => setAsking(null)}>Back</AppButton>
                            <AppButton loading={busy} loadingText="Saving…" onClick={() => void save()}>{asking.yes ? 'Yes, approve' : 'Say no'}</AppButton>
                        </div>
                    </div>
                </Modal>
            ) : null}
        </>
    );
}

/** What a customer or an investor sees: the work, the photos and papers shared with them, and their own money. */
export default function ExternalDashboardPage({ mode }: { mode: 'client' | 'investor' }) {
    const { user } = useAuth();
    const [projects, setProjects] = useState<ExternalProjectSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const isClient = mode === 'client';

    const load = useCallback(async () => {
        setError(null);
        try {
            setProjects(await listExternalProjects());
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not load your projects.');
        } finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => void load(), [load]);

    const shown = useMemo(() => projects.filter((project) => (isClient ? project.totalContractValue !== null : project.myInvestment !== null || project.myFundingHistory.length > 0)), [isClient, projects]);
    const today = new Date().toISOString().slice(0, 10);

    if (!user || (user.role !== 'client' && user.role !== 'investor')) return <PremiumCard className="p-6 text-sm text-[var(--danger-fg)]">This page is for customers and investors.</PremiumCard>;
    if (loading) return <PremiumCard className="p-6 text-sm text-[var(--text-muted)]">Loading…</PremiumCard>;
    if (error) return <PremiumCard className="p-6"><p className="text-sm text-[var(--danger-fg)]">{error}</p><div className="mt-3"><AppButton variant="secondary" onClick={() => void load()}>Try again</AppButton></div></PremiumCard>;
    if (shown.length === 0) return <PremiumCard className="p-8 text-center text-sm text-[var(--text-secondary)]">No project is shared with {user.email}. Ask your builder to invite this email.</PremiumCard>;

    return (
        <div className="mx-auto max-w-3xl space-y-6">
            {shown.map((project) => {
                const papers = project.documents.filter((document) => safeHttpUrl(document.url));
                return (
                    <PremiumCard key={project.id} className="space-y-5 p-5 sm:p-6">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                                <h2 className="text-2xl font-bold text-[var(--text)]">{project.name}</h2>
                                {project.siteAddress ? <p className="mt-1 text-sm text-[var(--text-secondary)]">{project.siteAddress}</p> : null}
                            </div>
                            <StatusPill label={statusWords[project.status] ?? project.status} tone={project.status === 'completed' ? 'success' : project.status === 'in_progress' ? 'info' : 'neutral'} />
                        </div>

                        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                            {isClient ? (
                                <>
                                    <Amount label="Total" value={formatINR(project.totalContractValue ?? 0)} />
                                    <Amount label="You paid" value={formatINR(project.amountPaidByClient ?? 0)} />
                                    <Amount label="Left to pay" value={formatINR(project.outstandingAmount ?? 0)} note={project.nextPaymentDueDate ? `Next by ${formatDate(project.nextPaymentDueDate)}` : undefined} />
                                </>
                            ) : <Amount label="You invested" value={formatINR(project.myInvestment ?? 0)} />}
                        </div>

                        {isClient && project.extraWorks.length > 0 ? <Part title="Extra work"><ExtraWorks works={project.extraWorks} onAnswered={load} /></Part> : null}
                        {project.milestones.length > 0 ? <Part title="Work"><Work project={project} /></Part> : null}
                        {project.updates.length > 0 ? <Part title="Photos and news"><Updates updates={project.updates} /></Part> : null}
                        {isClient && project.invoices.length > 0 ? (
                            <Part title="Invoices">
                                <ul className="-my-3 divide-y divide-[var(--border)]">
                                    {project.invoices.map((invoice) => {
                                        const late = invoice.outstanding > 0 && !!invoice.dueDate && invoice.dueDate.slice(0, 10) < today;
                                        const note = invoice.outstanding <= 0 ? 'Paid' : `${formatINR(invoice.outstanding)} to pay${invoice.dueDate ? ` ${late ? 'since' : 'by'} ${formatDate(invoice.dueDate)}` : ''}`;
                                        return <PaperRow key={invoice.id} title={invoice.number || 'Invoice'} note={note} late={late} amount={invoice.amount} path={`/api/external/invoices/${invoice.id}/pdf`} filename={`${(invoice.number || 'invoice').replace(/[^\w-]+/g, '-')}.pdf`} />;
                                    })}
                                </ul>
                            </Part>
                        ) : null}
                        {(isClient ? project.paymentHistory : project.myFundingHistory).length > 0 ? (
                            <Part title={isClient ? 'Payments you made' : 'Money you invested'}>
                                <ul className="-my-3 divide-y divide-[var(--border)]">
                                    {isClient
                                        ? project.paymentHistory.map((payment) => <PaperRow key={payment.id} title={payment.number || 'Payment'} note={payment.date ? formatDate(payment.date) : ''} amount={payment.amount} path={`/api/external/receipts/${payment.id}/pdf`} filename={`${(payment.number || 'receipt').replace(/[^\w-]+/g, '-')}.pdf`} />)
                                        : project.myFundingHistory.map((payment) => <PaperRow key={payment.id} title={payment.reference || 'Investment'} note={payment.date ? formatDate(payment.date) : ''} amount={payment.amount} />)}
                                </ul>
                            </Part>
                        ) : null}
                        {papers.length > 0 ? (
                            <Part title="Documents">
                                <ul className="space-y-3">
                                    {papers.map((document) => (
                                        <li key={document.id} className="flex items-center gap-3">
                                            <FileText className="h-5 w-5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                                            <a href={safeHttpUrl(document.url) ?? undefined} target="_blank" rel="noreferrer noopener" className="break-words text-sm font-medium text-[var(--text)] underline">{document.name}</a>
                                        </li>
                                    ))}
                                </ul>
                            </Part>
                        ) : null}
                    </PremiumCard>
                );
            })}
        </div>
    );
}
