import { AppButton, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { Field, TextArea, TextInput } from '@/components/ui/Form';
import RowMenu from '@/components/ui/RowMenu';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { formatDate, formatINR } from '@/lib/utils';
import { whatsAppUrl } from '@/lib/whatsApp';
import { answerForCustomer, createExtraWork, listExtraWorks, type ExtraWork } from '@/services/extraWork.service';
import type { ProjectRecord } from '@/services/project.service';
import { Check, MessageCircle, Plus, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

const statusOf: Record<ExtraWork['status'], { label: string; tone: 'success' | 'warning' | 'info' | 'neutral' }> = {
    sent: { label: 'Waiting for the customer', tone: 'info' },
    approved: { label: 'Approved', tone: 'success' },
    rejected: { label: 'Rejected', tone: 'warning' },
    withdrawn: { label: 'Taken back', tone: 'neutral' },
};

/** Who answered, and when. This line is the proof. */
function answerLine(work: ExtraWork) {
    if (!work.decidedAt || work.status === 'withdrawn') return null;
    const when = `${formatDate(work.decidedAt)}, ${new Date(work.decidedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
    return work.decidedByCustomer ? `${work.status === 'approved' ? 'Approved' : 'Rejected'} by ${work.decidedBy} on the customer page, ${when}` : `${work.decidedBy} wrote down that the customer agreed, ${when}`;
}

/** Work that was not in the quotation: send the price, get a yes, and it joins the project value and the payment plan. */
export default function ProjectExtraWork({ project, onChanged }: { project: ProjectRecord; onChanged: () => Promise<void> | void }) {
    const { push } = useToast();
    const { company } = useCompany();
    const [works, setWorks] = useState<ExtraWork[] | null>(null);
    const [form, setForm] = useState<{ title: string; description: string; amount: string } | null>(null);
    const [agreeing, setAgreeing] = useState<ExtraWork | null>(null);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        const { data } = await listExtraWorks(project.id);
        if (data) setWorks(data.extraWorks);
    }, [project.id]);
    useEffect(() => void load(), [load]);

    const closed = project.status === 'completed' || project.status === 'cancelled';
    if (!works || !project.customer || (closed && works.length === 0)) return null;

    const sendOnWhatsApp = (work: ExtraWork) => {
        const message = [
            `Hello ${project.customer?.name ?? ''},`,
            `Extra work at ${project.name}: ${work.title}.`,
            ...(work.description ? [work.description] : []),
            `Price: ${formatINR(work.amount)}, with tax.`,
            `Please say yes or no here: ${window.location.origin}/login`,
            company?.settings?.companyName ?? '',
        ].join('\n').trim();
        window.open(whatsAppUrl(project.customer?.mobile, message), '_blank', 'noopener,noreferrer');
    };

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!form || busy) return;
        setBusy(true);
        const { data, error } = await createExtraWork(project.id, form);
        setBusy(false);
        if (!data) return push('error', error || 'Could not save this. Please try again.');
        push('success', 'Saved. The customer can see it on their page. Tell them on WhatsApp too.');
        setForm(null);
        await load();
    };

    const answer = async (work: ExtraWork, status: 'withdrawn' | 'approved') => {
        setBusy(true);
        const { data, error } = await answerForCustomer(work.id, status, note);
        setBusy(false);
        if (!data) return push('error', error || 'Could not save this. Please try again.');
        push('success', status === 'approved' ? 'Approved. It is now in the payment plan.' : 'Taken back. The customer does not see it any more.');
        setAgreeing(null);
        await load();
        if (status === 'approved') await onChanged();
    };

    return (
        <PremiumCard className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-base font-semibold text-[var(--text)]">Extra work</h2>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">The customer asked for more? Send the price and get a yes before you start.</p>
                </div>
                {closed ? null : <AppButton variant="secondary" onClick={() => setForm({ title: '', description: '', amount: '' })}><Plus className="h-4 w-4" /> Add extra work</AppButton>}
            </div>
            {works.length > 0 ? (
                <ul className="mt-3 divide-y divide-[var(--border)]">
                    {works.map((work) => (
                        <li key={work.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 last:pb-0">
                            <div className="min-w-[160px] flex-1">
                                <p className="text-sm font-medium text-[var(--text)]">{work.title}</p>
                                {work.description ? <p className="whitespace-pre-line text-sm text-[var(--text-secondary)]">{work.description}</p> : null}
                                <p className="text-xs text-[var(--text-muted)]">{answerLine(work) ?? `Sent on ${formatDate(work.createdAt)}`}</p>
                                {work.note ? <p className="text-xs text-[var(--text-muted)]">“{work.note}”</p> : null}
                            </div>
                            <span className="text-sm font-semibold tabular-nums text-[var(--text)]">{formatINR(work.amount)}</span>
                            <StatusPill label={statusOf[work.status].label} tone={statusOf[work.status].tone} />
                            {work.status === 'sent' ? (
                                <RowMenu
                                    label={`More actions for ${work.title}`}
                                    items={[
                                        { label: 'Send on WhatsApp', icon: <MessageCircle className="h-4 w-4" />, onSelect: () => sendOnWhatsApp(work) },
                                        { label: 'Customer agreed', icon: <Check className="h-4 w-4" />, onSelect: () => { setNote(''); setAgreeing(work); } },
                                        { label: 'Take back', icon: <Undo2 className="h-4 w-4" />, danger: true, onSelect: () => { setNote(''); void answer(work, 'withdrawn'); } },
                                    ]}
                                />
                            ) : null}
                        </li>
                    ))}
                </ul>
            ) : null}

            {form ? (
                <Modal title="Add extra work" onClose={() => setForm(null)} size="md">
                    <form onSubmit={(event) => void save(event)} className="space-y-4">
                        <Field label="What work?" required><TextInput value={form.title} maxLength={150} placeholder="Extra bathroom tiles" onChange={(event) => setForm({ ...form, title: event.target.value })} /></Field>
                        <Field label="Price" required description="The full price, with tax."><TextInput type="number" inputMode="decimal" min="0" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></Field>
                        <Field label="Details"><TextArea value={form.description} maxLength={1000} onChange={(event) => setForm({ ...form, description: event.target.value })} /></Field>
                        <p className="text-sm text-[var(--text-secondary)]">You cannot change it after this. To change the price, take it back and add it again.</p>
                        <div className="flex justify-end gap-2">
                            <AppButton variant="secondary" onClick={() => setForm(null)}>Cancel</AppButton>
                            <AppButton type="submit" loading={busy} loadingText="Saving…" disabled={!form.title.trim() || !(Number(form.amount) > 0)}>Send to customer</AppButton>
                        </div>
                    </form>
                </Modal>
            ) : null}
            {agreeing ? (
                <Modal title="The customer agreed?" onClose={() => setAgreeing(null)} size="md">
                    <div className="space-y-4">
                        <p className="text-sm text-[var(--text)]">{agreeing.title}, {formatINR(agreeing.amount)}. Your name is saved with this. The customer&apos;s own yes on their page is stronger proof.</p>
                        <Field label="How did they agree?"><TextInput value={note} maxLength={500} placeholder="WhatsApp message on 2 January" onChange={(event) => setNote(event.target.value)} /></Field>
                        <div className="flex justify-end gap-2">
                            <AppButton variant="secondary" onClick={() => setAgreeing(null)}>Cancel</AppButton>
                            <AppButton loading={busy} loadingText="Saving…" onClick={() => void answer(agreeing, 'approved')}>Yes, they agreed</AppButton>
                        </div>
                    </div>
                </Modal>
            ) : null}
        </PremiumCard>
    );
}
