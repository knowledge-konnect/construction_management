import { AppButton, PremiumCard } from '@/components/ui/DesignSystem';
import { getGettingStarted, type GettingStarted as Guide } from '@/services/guide.service';
import { Check, FolderPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const steps = [
    { key: 'customer', title: 'Add your first customer', note: 'Name and mobile number are enough.', button: 'Add customer', to: '/customers?new=1' },
    { key: 'quotation', title: 'Make a quotation', note: 'Add the work, the price and the payment plan.', button: 'New quotation', to: '/quotations/new' },
    { key: 'project', title: 'Start the project', note: 'From an accepted quotation, or without one.', button: 'New project', to: '/projects/new' },
    { key: 'payment', title: 'Record the first payment', note: 'Ask for the advance on the project, then record the money.', button: 'Add payment', to: '/invoices?new=receipt' },
] as const;

/** For a new company: the first four steps, until they are done. Also accepted quotations that wait for a project. */
export default function GettingStarted() {
    const navigate = useNavigate();
    const [guide, setGuide] = useState<Guide | null>(null);

    useEffect(() => {
        let active = true;
        void getGettingStarted().then(({ data }) => {
            if (active && data) setGuide(data);
        });
        return () => { active = false; };
    }, []);

    if (!guide) return null;
    const doneCount = steps.filter(({ key }) => guide.done[key]).length;
    const next = steps.find(({ key }) => !guide.done[key]);

    return (
        <>
            {guide.readyForProject.map(({ quotationId, number, projectName, customerName }) => (
                <PremiumCard key={quotationId} className="flex flex-wrap items-center gap-3 p-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--success-soft)] text-[var(--success-fg)]"><FolderPlus className="h-5 w-5" aria-hidden="true" /></span>
                    <div className="min-w-[200px] flex-1">
                        <p className="text-sm font-semibold text-[var(--text)]">{customerName ?? 'The customer'} accepted your quotation</p>
                        <p className="text-sm text-[var(--text-secondary)]">{[projectName, number].filter(Boolean).join(', ')}. Create the project to start work and ask for the advance.</p>
                    </div>
                    <AppButton onClick={() => navigate(`/projects/new?quotationId=${quotationId}`)}>Create project</AppButton>
                </PremiumCard>
            ))}

            {next ? (
                <PremiumCard className="p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h2 className="text-lg font-semibold text-[var(--text)]">Start here</h2>
                        <p className="text-sm text-[var(--text-secondary)]">{doneCount} of {steps.length} done</p>
                    </div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]" role="progressbar" aria-valuenow={doneCount} aria-valuemin={0} aria-valuemax={steps.length} aria-label="First steps done">
                        <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
                    </div>
                    <ol className="mt-4 space-y-1">
                        {steps.map(({ key, title, note, button, to }, i) => {
                            const done = guide.done[key];
                            const current = key === next.key;
                            return (
                                <li key={key} className={`flex flex-wrap items-center gap-3 rounded-xl px-3 py-3 ${current ? 'bg-[var(--surface-soft)]' : ''}`}>
                                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${done ? 'bg-[var(--success)] text-white' : current ? 'bg-[var(--primary)] text-white' : 'border border-[var(--border-strong)] text-[var(--text-muted)]'}`}>
                                        {done ? <Check className="h-4 w-4" aria-label="Done" /> : i + 1}
                                    </span>
                                    <div className="min-w-[180px] flex-1">
                                        <p className={`text-sm font-medium ${done ? 'text-[var(--text-muted)]' : 'text-[var(--text)]'}`}>{title}</p>
                                        {current ? <p className="text-sm text-[var(--text-secondary)]">{note}</p> : null}
                                    </div>
                                    {done ? null : <AppButton variant={current ? 'primary' : 'secondary'} onClick={() => navigate(to)}>{button}</AppButton>}
                                </li>
                            );
                        })}
                    </ol>
                </PremiumCard>
            ) : null}
        </>
    );
}
