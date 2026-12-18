import { AppButton } from '@/components/ui/DesignSystem';
import { SectionCard } from '@/components/ui/Form';
import { useBuilder } from '@/context/BuilderContext';
import { PAYMENT_STAGE_SUGGESTIONS } from '@/lib/constants';
import type { PaymentStage } from '@/lib/models';
import { calcCommercial, calcPaymentAmount, calcPaymentPercentTotal, formatINR, formatNumber } from '@/lib/utils';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { v4 as uuid } from 'uuid';

export default function PaymentStep() {
  const { quotation, setQuotation } = useBuilder();
  if (!quotation) return null;
  const q = quotation;
  const commercial = calcCommercial(q);

  const addStage = (name?: string) => setQuotation((prev) => ({ ...prev, paymentSchedule: [...prev.paymentSchedule, { id: uuid(), name: name || '', percentage: 0, notes: '', displayOrder: prev.paymentSchedule.length }] }));
  const updateStage = (id: string, patch: Partial<PaymentStage>) => setQuotation((prev) => ({ ...prev, paymentSchedule: prev.paymentSchedule.map((s) => s.id === id ? { ...s, ...patch } : s) }));
  const deleteStage = (id: string) => setQuotation((prev) => ({ ...prev, paymentSchedule: prev.paymentSchedule.filter((s) => s.id !== id) }));
  const moveStage = (id: string, dir: -1 | 1) => setQuotation((prev) => {
    const arr = [...prev.paymentSchedule];
    const idx = arr.findIndex((s) => s.id === id);
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= arr.length) return prev;
    [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
    return { ...prev, paymentSchedule: arr };
  });

  const pctTotal = calcPaymentPercentTotal(q.paymentSchedule);
  const pctComplete = Math.abs(pctTotal - 100) < 0.01;
  // Adds whatever is missing from 100% to the last stage.
  const fillRemainingInLastStage = () => setQuotation((prev) => {
    if (prev.paymentSchedule.length === 0) return prev;
    const missing = Math.round((100 - calcPaymentPercentTotal(prev.paymentSchedule)) * 100) / 100;
    if (missing <= 0) return prev;
    const last = prev.paymentSchedule[prev.paymentSchedule.length - 1];
    const percentage = Math.round(((Number(last.percentage) || 0) + missing) * 100) / 100;
    return { ...prev, paymentSchedule: prev.paymentSchedule.map((s) => s.id === last.id ? { ...s, percentage } : s) };
  });
  const totalAmount = q.paymentSchedule.reduce((s, st) => s + calcPaymentAmount(st, commercial.grandTotal), 0);

  return (
    <div className="space-y-6">
      <SectionCard title="Payment Schedule" description="Percentage-based payment milestones.">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <select onChange={(e) => { if (e.target.value) { addStage(e.target.value); e.target.value = ''; } }} className="input-shell w-full sm:w-auto" defaultValue="">
            <option value="">Select a suggested stage…</option>
            {PAYMENT_STAGE_SUGGESTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <AppButton onClick={() => addStage()} className="!min-h-9 !py-1.5"><Plus className="w-4 h-4" /> Add Stage</AppButton>
        </div>

        {q.paymentSchedule.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-[var(--border)] bg-[var(--surface-alt)] py-9 text-center text-sm text-[var(--text-secondary)]">No payment stages added yet.</div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden max-h-[min(60vh,32rem)] overflow-auto rounded-xl border border-[var(--border)] lg:block">
              <table className="w-full min-w-[700px] text-sm">
                <thead className="text-xs text-[var(--text-secondary)]">
                  <tr>
                    <th scope="col" className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-left font-semibold">#</th>
                    <th scope="col" className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-left font-semibold">Stage</th>
                    <th scope="col" className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-right font-semibold">Percentage (%)</th>
                    <th scope="col" className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-right font-semibold">Payable Amount</th>
                    <th scope="col" className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-left font-semibold">Notes</th>
                    <th scope="col" className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-center font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {q.paymentSchedule.map((stage, idx) => (
                    <tr key={stage.id} className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--surface-alt)]">
                      <td className="px-3 py-2 text-[var(--text-secondary)]">{idx + 1}</td>
                      <td className="px-3 py-2"><input value={stage.name} onChange={(e) => updateStage(stage.id, { name: e.target.value })} placeholder="Stage name" className="input-shell w-full rounded-lg" /></td>
                      <td className="px-3 py-2"><input type="number" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} onWheel={(e) => e.currentTarget.blur()} value={stage.percentage} onChange={(e) => updateStage(stage.id, { percentage: Number(e.target.value) })} className="input-shell w-full rounded-lg text-right tabular-nums" /></td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums text-[var(--text)]">{formatINR(calcPaymentAmount(stage, commercial.grandTotal))}</td>
                      <td className="px-3 py-2"><input value={stage.notes} onChange={(e) => updateStage(stage.id, { notes: e.target.value })} placeholder="Optional" className="input-shell w-full rounded-lg" /></td>
                      <td className="px-3 py-2"><div className="flex items-center justify-center gap-0.5">
                        <button aria-label="Move stage up" onClick={() => moveStage(stage.id, -1)} disabled={idx === 0} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] disabled:opacity-30"><ChevronUp className="w-4 h-4" /></button>
                        <button aria-label="Move stage down" onClick={() => moveStage(stage.id, 1)} disabled={idx === q.paymentSchedule.length - 1} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] disabled:opacity-30"><ChevronDown className="w-4 h-4" /></button>
                        <button aria-label="Delete stage" onClick={() => deleteStage(stage.id)} className="rounded-md p-1 text-[var(--danger)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-fg)]"><Trash2 className="w-4 h-4" /></button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[var(--border)] bg-[var(--surface-alt)]">
                    <td colSpan={2} className="px-3 py-2 text-right text-sm font-semibold text-[var(--text-secondary)]">Total</td>
                    <td className="px-3 py-2 text-right text-sm font-bold tabular-nums text-[var(--text)]">{formatNumber(pctTotal)}%</td>
                    <td className="px-3 py-2 text-right text-sm font-bold tabular-nums text-[var(--text)]">{formatINR(totalAmount)}</td>
                    <td colSpan={2}></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] lg:hidden">
              {q.paymentSchedule.map((stage, idx) => (
                <div key={stage.id} className="space-y-2 bg-[var(--surface)] p-3">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <span className="text-xs text-[var(--text-muted)]">#{idx + 1}</span>
                    <div className="flex gap-1">
                      <button onClick={() => moveStage(stage.id, -1)} disabled={idx === 0} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] disabled:opacity-30" aria-label="Move up"><ChevronUp className="w-4 h-4" /></button>
                      <button onClick={() => moveStage(stage.id, 1)} disabled={idx === q.paymentSchedule.length - 1} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] disabled:opacity-30" aria-label="Move down"><ChevronDown className="w-4 h-4" /></button>
                      <button onClick={() => deleteStage(stage.id)} className="rounded-md p-1 text-[var(--danger)]" aria-label="Delete"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  </div>
                  <input
                    value={stage.name}
                    onChange={(e) => updateStage(stage.id, { name: e.target.value })}
                    placeholder="Stage name"
                    aria-label={`Stage name, row ${idx + 1}`}
                    className="input-shell mb-2 w-full rounded-lg"
                  />
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <div>
                      <label className="text-xs text-[var(--text-muted)]">Percentage (%)</label>
                      <input type="number" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} onWheel={(e) => e.currentTarget.blur()} value={stage.percentage} onChange={(e) => updateStage(stage.id, { percentage: Number(e.target.value) })} aria-label={`Percentage, row ${idx + 1}`} className="input-shell w-full rounded-lg" />
                    </div>
                    <div>
                      <label className="text-xs text-[var(--text-muted)]">Notes</label>
                      <input value={stage.notes} onChange={(e) => updateStage(stage.id, { notes: e.target.value })} placeholder="Optional" aria-label={`Notes, row ${idx + 1}`} className="input-shell w-full rounded-lg" />
                    </div>
                  </div>
                  <div className="flex justify-end"><span className="text-sm font-semibold text-[var(--primary)]">{formatINR(calcPaymentAmount(stage, commercial.grandTotal))}</span></div>
                </div>
              ))}
              <div className="flex justify-between gap-3 bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold">
                <span>Total: {formatNumber(pctTotal)}%</span><span className="tabular-nums text-[var(--text)]">{formatINR(totalAmount)}</span>
              </div>
            </div>
          </>
        )}

        {q.paymentSchedule.length > 0 && (
          <div className={`mt-3 rounded-xl border px-3 py-2 text-sm leading-6 ${pctComplete ? 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success-fg)]' : 'border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning-fg)]'}`}>
            {pctComplete ? 'Total: 100% — Payment schedule is complete.' : pctTotal < 100
              ? `Total: ${formatNumber(pctTotal)}% — Remaining: ${formatNumber(100 - pctTotal)}%. The schedule must total 100% before the quotation can be generated, sent or accepted.`
              : `Total: ${formatNumber(pctTotal)}% — ${formatNumber(pctTotal - 100)}% over. The schedule cannot exceed 100%.`}
            {!pctComplete && pctTotal < 100 && (
              <button type="button" onClick={fillRemainingInLastStage} className="ml-2 font-semibold text-[var(--primary)] underline underline-offset-2 hover:no-underline">
                Fill remaining {formatNumber(100 - pctTotal)}% in last stage
              </button>
            )}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
