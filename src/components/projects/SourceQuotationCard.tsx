import StatusBadge from '@/components/StatusBadge';
import { AppButton, PremiumCard, SkeletonRow } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import type { Quotation } from '@/lib/models';
import { calcCommercial, formatDate, formatINR, taxLabel } from '@/lib/utils';
import { fetchSourceQuotation, type SourceQuotationResult } from '@/services/document.service';
import { Eye, ExternalLink } from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

const PdfPreviewModal = lazy(() => import('@/components/quotation/PdfPreviewModal'));

function Row({ label, value, strong = false }: { label: string; value: ReactNode; strong?: boolean }) {
    return (
        <div className="flex items-baseline justify-between gap-4 py-1">
            <dt className="text-sm text-[var(--text-muted)]">{label}</dt>
            <dd className={`text-sm tabular-nums ${strong ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-secondary)]'}`}>{value}</dd>
        </div>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <details className="group rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            <summary className="cursor-pointer select-none px-4 py-2.5 text-sm font-medium text-[var(--text)]">{title}</summary>
            <div className="border-t border-[var(--border)] px-4 py-3">{children}</div>
        </details>
    );
}

function safeCommercial(quotation: Quotation) {
    try {
        return calcCommercial(quotation);
    } catch {
        // A quotation whose figures cannot be recomputed still shows its stored totals.
        return {
            boqSubtotal: quotation.subtotal,
            additionalCharges: 0,
            discountAmount: 0,
            taxableAmount: quotation.subtotal,
            taxAmount: Math.max(0, quotation.grandTotal - quotation.subtotal),
            grandTotal: quotation.grandTotal,
        };
    }
}

function QuotationDetails({ quotation }: { quotation: Quotation }) {
    const sections = [...quotation.boqSections].sort((a, b) => a.displayOrder - b.displayOrder);
    const specifications = [...quotation.specifications].sort((a, b) => a.displayOrder - b.displayOrder);
    const schedule = [...quotation.paymentSchedule].sort((a, b) => a.displayOrder - b.displayOrder);
    const commercial = safeCommercial(quotation);
    const hasScope = specifications.length > 0 || quotation.inclusions.length > 0 || quotation.exclusions.length > 0;

    return (
        <div className="mt-4 space-y-2">
            <Section title={`Bill of quantities (${sections.reduce((count, section) => count + section.items.filter((item) => item.rowType !== 'note').length, 0)} items)`}>
                {sections.length === 0 ? <p className="text-sm text-[var(--text-muted)]">No items on this quotation.</p> : (
                    <div className="space-y-4 overflow-x-auto">
                        {sections.map((section) => (
                            <div key={section.id}>
                                <p className="mb-1 text-sm font-semibold text-[var(--text)]">{section.title || 'Section'}</p>
                                <table className="w-full min-w-[480px] text-sm">
                                    <thead>
                                        <tr className="text-left text-xs text-[var(--text-muted)]">
                                            <th className="py-1 pr-3 font-medium">Description</th>
                                            <th className="py-1 pr-3 text-right font-medium">Qty</th>
                                            <th className="py-1 pr-3 font-medium">Unit</th>
                                            <th className="py-1 pr-3 text-right font-medium">Rate</th>
                                            <th className="py-1 text-right font-medium">Amount</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {[...section.items].sort((a, b) => a.displayOrder - b.displayOrder).map((item) => (
                                            item.rowType === 'note' ? (
                                                <tr key={item.id}><td colSpan={5} className="py-1 italic text-[var(--text-muted)]">{item.description}</td></tr>
                                            ) : (
                                                <tr key={item.id} className="border-t border-[var(--border)]">
                                                    <td className="py-1.5 pr-3 text-[var(--text)]">{item.description}</td>
                                                    <td className="py-1.5 pr-3 text-right tabular-nums">{item.quantity}</td>
                                                    <td className="py-1.5 pr-3">{item.unit}</td>
                                                    <td className="py-1.5 pr-3 text-right tabular-nums">{formatINR(item.rate)}</td>
                                                    <td className="py-1.5 text-right tabular-nums">{formatINR(item.amount)}</td>
                                                </tr>
                                            )
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ))}
                    </div>
                )}
            </Section>

            <Section title="Scope: specifications, inclusions and exclusions">
                {!hasScope ? <p className="text-sm text-[var(--text-muted)]">No scope details on this quotation.</p> : (
                    <div className="space-y-4 text-sm">
                        {specifications.length > 0 ? (
                            <div>
                                <p className="mb-1 font-semibold text-[var(--text)]">Specifications</p>
                                <ul className="space-y-1">
                                    {specifications.map((spec) => (
                                        <li key={spec.id}><span className="font-medium text-[var(--text)]">{spec.title}</span>{spec.description ? <span className="text-[var(--text-secondary)]"> — {spec.description}</span> : null}</li>
                                    ))}
                                </ul>
                            </div>
                        ) : null}
                        {quotation.inclusions.length > 0 ? (
                            <div>
                                <p className="mb-1 font-semibold text-[var(--text)]">Inclusions</p>
                                <ul className="list-disc space-y-0.5 pl-5 text-[var(--text-secondary)]">{quotation.inclusions.map((text, index) => <li key={`inc-${index}`}>{text}</li>)}</ul>
                            </div>
                        ) : null}
                        {quotation.exclusions.length > 0 ? (
                            <div>
                                <p className="mb-1 font-semibold text-[var(--text)]">Exclusions</p>
                                <ul className="list-disc space-y-0.5 pl-5 text-[var(--text-secondary)]">{quotation.exclusions.map((text, index) => <li key={`exc-${index}`}>{text}</li>)}</ul>
                            </div>
                        ) : null}
                    </div>
                )}
            </Section>

            <Section title={`Payment schedule (${schedule.length} ${schedule.length === 1 ? 'milestone' : 'milestones'})`}>
                {schedule.length === 0 ? <p className="text-sm text-[var(--text-muted)]">No payment schedule on this quotation.</p> : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[420px] text-sm">
                            <thead>
                                <tr className="text-left text-xs text-[var(--text-muted)]">
                                    <th className="py-1 pr-3 font-medium">Milestone</th>
                                    <th className="py-1 pr-3 text-right font-medium">%</th>
                                    <th className="py-1 text-right font-medium">Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                {schedule.map((stage) => (
                                    <tr key={stage.id} className="border-t border-[var(--border)]">
                                        <td className="py-1.5 pr-3 text-[var(--text)]">
                                            {stage.name}
                                            {stage.notes ? <span className="block text-xs text-[var(--text-muted)]">{stage.notes}</span> : null}
                                        </td>
                                        <td className="py-1.5 pr-3 text-right tabular-nums">{stage.percentage}%</td>
                                        <td className="py-1.5 text-right tabular-nums">{formatINR(stage.amount ?? (commercial.grandTotal * stage.percentage) / 100)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Section>
        </div>
    );
}

/**
 * The accepted quotation a project was created from, shown read-only from the quotation itself (nothing is copied
 * into the project). Changing the quotation needs a revision, which this page cannot do.
 */
export default function SourceQuotationCard({ sourceDocumentId, contractAmount }: { sourceDocumentId: string | null; contractAmount: number }) {
    const { company } = useCompany();
    const [result, setResult] = useState<SourceQuotationResult | null>(null);
    const [reloadKey, setReloadKey] = useState(0);
    const [previewing, setPreviewing] = useState(false);

    useEffect(() => {
        if (!sourceDocumentId) {
            setResult(null);
            return;
        }
        let active = true;
        setResult(null);
        void fetchSourceQuotation(sourceDocumentId).then((next) => {
            if (active) setResult(next);
        });
        return () => {
            active = false;
        };
    }, [sourceDocumentId, reloadKey]);

    if (!sourceDocumentId) {
        return (
            <PremiumCard className="p-5">
                <p className="text-base font-semibold text-[var(--text)]">Source quotation</p>
                <p className="mt-2 text-sm text-[var(--text-muted)]">This project was not created from a quotation.</p>
            </PremiumCard>
        );
    }

    if (!result) {
        return (
            <PremiumCard className="p-5">
                <p className="text-base font-semibold text-[var(--text)]">Source quotation</p>
                <SkeletonRow className="mt-4 h-5 w-64" />
            </PremiumCard>
        );
    }

    if (result.state !== 'ok') {
        const message = result.state === 'missing'
            ? 'The quotation this project was created from has been deleted or is no longer available.'
            : result.state === 'forbidden'
                ? 'You do not have access to the quotation this project was created from.'
                : 'The linked quotation could not be loaded right now.';
        return (
            <PremiumCard className="p-5">
                <p className="text-base font-semibold text-[var(--text)]">Source quotation</p>
                <p className="mt-2 text-sm text-[var(--text-muted)]">{message}</p>
                {result.state === 'error' ? (
                    <div className="mt-3"><AppButton variant="secondary" onClick={() => setReloadKey((key) => key + 1)}>Retry</AppButton></div>
                ) : null}
            </PremiumCard>
        );
    }

    const quotation = result.quotation;
    const commercial = safeCommercial(quotation);
    const taxCharged = quotation.tax.applicable && quotation.tax.rate > 0;
    const contractDiffers = Math.abs(contractAmount - quotation.grandTotal) >= 0.005;

    return (
        <PremiumCard className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <p className="text-base font-semibold text-[var(--text)]">Source quotation</p>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">Read-only. This is the accepted quotation; changes to it need a revision.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <AppButton variant="secondary" onClick={() => setPreviewing(true)}><Eye className="h-4 w-4" /> View PDF</AppButton>
                    <Link
                        to={`/quotations/${quotation.id}/edit`}
                        className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-soft)]"
                    >
                        <ExternalLink className="h-4 w-4" /> Open quotation
                    </Link>
                </div>
            </div>

            <div className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                    <p className="text-xs font-medium text-[var(--text-muted)]">Quotation number</p>
                    <p className="mt-1 text-sm font-semibold text-[var(--text)]">
                        {quotation.quotationNumber || '—'}
                        {(quotation.revisionNumber ?? 1) > 1 ? <span className="ml-2 text-xs font-medium text-[var(--text-muted)]">Rev {quotation.revisionNumber}</span> : null}
                    </p>
                </div>
                <div>
                    <p className="text-xs font-medium text-[var(--text-muted)]">Quotation date</p>
                    <p className="mt-1 text-sm font-semibold text-[var(--text)]">{quotation.quotationDate ? formatDate(quotation.quotationDate) : '—'}</p>
                </div>
                <div>
                    <p className="text-xs font-medium text-[var(--text-muted)]">Customer</p>
                    <p className="mt-1 text-sm font-semibold text-[var(--text)]">{quotation.customer.name || '—'}</p>
                </div>
                <div>
                    <p className="text-xs font-medium text-[var(--text-muted)]">Status</p>
                    <div className="mt-1"><StatusBadge status={quotation.status} /></div>
                </div>
            </div>

            <dl className="mt-4 max-w-md divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] px-4 py-2">
                <Row label="Subtotal (BOQ)" value={formatINR(commercial.boqSubtotal)} />
                {commercial.additionalCharges > 0 ? <Row label="Additional charges" value={formatINR(commercial.additionalCharges)} /> : null}
                {commercial.discountAmount > 0 ? <Row label="Discount" value={`− ${formatINR(commercial.discountAmount)}`} /> : null}
                {taxCharged ? <Row label={taxLabel(quotation.tax.name, quotation.tax.rate)} value={formatINR(commercial.taxAmount)} /> : null}
                <Row label="Quotation grand total" value={formatINR(commercial.grandTotal)} strong />
                <Row label="Contract amount on this project" value={formatINR(contractAmount)} strong />
            </dl>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
                {taxCharged
                    ? `The quotation total includes ${taxLabel(quotation.tax.name, quotation.tax.rate)}.`
                    : 'No tax is charged on this quotation.'}
                {contractDiffers ? ' The project contract amount differs from the quotation total. Approved extra work is added to it.' : ''}
            </p>

            <QuotationDetails quotation={quotation} />

            {previewing && company?.settings ? (
                <Suspense fallback={<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 text-sm text-white">Loading PDF preview…</div>}>
                    <PdfPreviewModal quotation={quotation} settings={company.settings} onClose={() => setPreviewing(false)} />
                </Suspense>
            ) : null}
        </PremiumCard>
    );
}
