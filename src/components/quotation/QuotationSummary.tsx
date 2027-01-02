import { useBuilder } from '@/context/BuilderContext';
import { validateQuotationForGeneration } from '@/lib/quotationValidation';
import { calcCommercial, calcPaymentPercentTotal, formatINR, formatNumber, taxLabel } from '@/lib/utils';
import { AlertTriangle, Check } from 'lucide-react';
import { useMemo } from 'react';

interface Props {
  /** Jump to a builder step by its key ('project', 'boq', 'payment', ...). */
  onGoToStep: (stepKey: string) => void;
}

function MoneyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className="text-[var(--text-secondary)]">{label}</span>
      <span className="font-semibold tabular-nums text-[var(--text)]">{value}</span>
    </div>
  );
}

export default function QuotationSummary({ onGoToStep }: Props) {
  const { quotation: q } = useBuilder();
  const issues = useMemo(() => (q ? validateQuotationForGeneration(q) : []), [q]);
  if (!q) return null;

  const c = calcCommercial(q);
  const stepHasIssue = (key: string) => issues.some((issue) => String(issue.step) === key);
  const itemCount = q.boqSections.reduce((n, s) => n + s.items.filter((item) => item.rowType !== 'note').length, 0);
  const pct = calcPaymentPercentTotal(q.paymentSchedule);
  const paymentEmpty = q.paymentSchedule.length === 0;
  const paymentComplete = Math.abs(pct - 100) < 0.01;
  const area = q.project.builtupArea ? `${formatNumber(Number(q.project.builtupArea))} ${q.project.builtupAreaUnit}`.trim() : '';

  const checks = [
    { key: 'project', label: 'Customer and project', ok: !stepHasIssue('project'), note: '' },
    {
      key: 'boq',
      label: itemCount > 0 ? `BOQ, ${itemCount} item${itemCount === 1 ? '' : 's'}` : 'BOQ',
      ok: itemCount > 0 && !stepHasIssue('boq'),
      note: itemCount === 0 ? 'No items yet' : '',
    },
    {
      key: 'payment',
      label: 'Payment schedule',
      ok: !paymentEmpty && paymentComplete && !stepHasIssue('payment'),
      note: paymentEmpty ? 'Not added yet' : !paymentComplete ? `${formatNumber(pct)}% of 100%` : '',
    },
    { key: 'terms', label: 'Terms and conditions', ok: q.terms.length > 0 && !stepHasIssue('terms'), note: q.terms.length === 0 ? 'None added' : '' },
  ];

  return (
    <aside aria-label="Quotation summary" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[shadow:var(--shadow-card)] lg:sticky lg:top-20">
      <h2 className="mb-3 text-[15px] font-semibold text-[var(--text)]">Quotation summary</h2>

      <div className="border-b border-[var(--border)] pb-3 text-sm">
        <p className={`font-semibold ${q.customer.name ? 'text-[var(--text)]' : 'text-[var(--text-secondary)]'}`}>{q.customer.name || 'Customer not set'}</p>
        {q.customer.mobile && <p className="text-[var(--text-secondary)]">{q.customer.mobile}</p>}
        <p className={`mt-2 font-semibold ${q.project.name ? 'text-[var(--text)]' : 'text-[var(--text-secondary)]'}`}>{q.project.name || 'Project not set'}</p>
        {area && <p className="text-[var(--text-secondary)]">{area}</p>}
      </div>

      <div className="py-2">
        <MoneyRow label="BOQ subtotal" value={formatINR(c.boqSubtotal)} />
        {c.additionalCharges > 0 && <MoneyRow label="Additional charges" value={formatINR(c.additionalCharges)} />}
        {c.discountAmount > 0 && <MoneyRow label="Discount" value={`- ${formatINR(c.discountAmount)}`} />}
        <MoneyRow label="Taxable amount" value={formatINR(c.taxableAmount)} />
        {c.taxAmount > 0 && <MoneyRow label={taxLabel(q.tax.name, q.tax.rate)} value={formatINR(c.taxAmount)} />}
      </div>

      <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--navy)] px-4 py-3 text-white">
        <span className="text-sm font-semibold">Grand Total</span>
        <span className="text-xl font-bold tabular-nums">{formatINR(c.grandTotal)}</span>
      </div>

      {!paymentEmpty && (
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-sm">
            <span className="text-[var(--text-secondary)]">Payment schedule</span>
            <span className="font-semibold tabular-nums text-[var(--text)]">{formatNumber(pct)}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Payment schedule allocated"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(Math.min(100, pct))}
            className="h-2 overflow-hidden rounded-full bg-[var(--surface-soft)]"
          >
            <div className={`h-full rounded-full ${paymentComplete ? 'bg-[var(--success)]' : 'bg-[var(--warning)]'}`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
          </div>
        </div>
      )}

      <ul className="mt-4 space-y-0.5 border-t border-[var(--border)] pt-3">
        {checks.map((check) => (
          <li key={check.key}>
            <button
              type="button"
              onClick={() => onGoToStep(check.key)}
              className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-sm hover:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
              <span
                aria-hidden="true"
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${check.ok ? 'bg-[var(--success-soft)] text-[var(--success-fg)]' : 'bg-[var(--warning-soft)] text-[var(--warning-fg)]'}`}
              >
                {check.ok ? <Check className="h-3 w-3" strokeWidth={3} /> : <AlertTriangle className="h-3 w-3" />}
              </span>
              <span className={check.ok ? 'text-[var(--text)]' : 'text-[var(--warning-fg)]'}>
                {check.label}
                {check.note && <span className="text-[var(--warning-fg)]">: {check.note}</span>}
              </span>
              <span className="sr-only">{check.ok ? 'complete' : 'needs attention'}</span>
            </button>
          </li>
        ))}
      </ul>

      <p className={`mt-3 text-xs ${issues.length > 0 ? 'text-[var(--warning-fg)]' : 'text-[var(--success-fg)]'}`}>
        {issues.length > 0
          ? `To fix first: ${issues[0].message}${issues.length > 1 ? ` (and ${issues.length - 1} more)` : ''}`
          : 'Ready to generate the PDF.'}
      </p>
    </aside>
  );
}
