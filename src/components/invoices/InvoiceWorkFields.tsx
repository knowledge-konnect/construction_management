import { AppButton } from '@/components/ui/DesignSystem';
import { BOQ_UNITS, GST_RATES, GST_STATE_CODES, gstStateName } from '@/lib/constants';
import { newLine, sumsOf, type DiscountKind, type InvoiceLine, type InvoiceWork } from '@/lib/invoiceForm';
import { formatINR } from '@/lib/utils';
import { Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';

const withSaved = <T extends string | number>(list: readonly T[], saved: T) => (saved === '' || list.includes(saved) ? list : [...list, saved]);
const cell = 'input-shell min-h-10 w-full rounded-lg px-2.5 py-1.5 text-sm';

/** The lines of an invoice with their GST, the discount and the total. */
export default function InvoiceWorkFields({ work, gstin, onChange }: { work: InvoiceWork; gstin: string; onChange: (work: InvoiceWork) => void }) {
    const { isGst, lines } = work;
    const set = (change: Partial<InvoiceWork>) => onChange({ ...work, ...change });
    const setLine = (key: number, change: Partial<InvoiceLine>) => set({ lines: lines.map((line) => (line.key === key ? { ...line, ...change } : line)) });
    const companyState = gstin.slice(0, 2);
    const sums = sumsOf(work, companyState);
    const taxes: Array<[string, number]> = sums ? [['CGST', sums.financials.cgst_amount], ['SGST', sums.financials.sgst_amount], ['IGST', sums.financials.igst_amount]] : [];
    const states = Object.entries(GST_STATE_CODES);

    return (
        <div className="space-y-4 text-sm text-[var(--text)] md:col-span-2">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3">
                <label className="inline-flex min-h-10 items-center gap-2 font-semibold">
                    <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={isGst} disabled={!gstin && !isGst} onChange={(event) => set({ isGst: event.target.checked, place: work.place || companyState })} />
                    GST invoice
                </label>
                {!gstin && (
                    <span className="text-[var(--text-muted)]">
                        Add your GST number in <Link to="/settings" className="font-semibold text-[var(--primary)] underline">Settings</Link> to make GST invoices.
                    </span>
                )}
                {isGst && (
                    <label className="flex flex-wrap items-center gap-2">
                        <span>Place of supply</span>
                        <select value={work.place} onChange={(event) => set({ place: event.target.value })} className={`${cell} !w-auto`}>
                            <option value="">Choose the state</option>
                            {states.map(([name, code]) => <option key={code} value={code}>{name}</option>)}
                            {work.place && !states.some(([, code]) => code === work.place) && <option value={work.place}>{gstStateName(work.place)}</option>}
                        </select>
                        <span className="text-xs text-[var(--text-muted)]">{work.place && work.place !== companyState ? 'Another state: IGST' : 'Your state: CGST and SGST'}</span>
                    </label>
                )}
            </div>

            <div className="space-y-3">
                {lines.map((line, i) => {
                    const row = sums?.lines[i];
                    return (
                        <div key={line.key} className={`grid grid-cols-2 items-end gap-x-3 gap-y-2 rounded-xl border border-[var(--border)] p-3 ${isGst ? 'lg:grid-cols-[100px_90px_130px_minmax(0,1fr)_90px_minmax(0,1fr)_40px]' : 'lg:grid-cols-[100px_150px_minmax(0,1fr)_minmax(0,1fr)_40px]'}`}>
                            <label className="col-span-full space-y-1">
                                <span className="text-xs text-[var(--text-muted)]">Work or material</span>
                                <input value={line.description} onChange={(event) => setLine(line.key, { description: event.target.value })} className={cell} placeholder="e.g. Foundation work" maxLength={300} />
                            </label>
                            {isGst && (
                                <label className="space-y-1">
                                    <span className="text-xs text-[var(--text-muted)]">HSN / SAC</span>
                                    <input value={line.hsn} onChange={(event) => setLine(line.key, { hsn: event.target.value.replace(/\D/g, '').slice(0, 8) })} className={cell} inputMode="numeric" title="9954 is for construction work" />
                                </label>
                            )}
                            <label className="space-y-1">
                                <span className="text-xs text-[var(--text-muted)]">Quantity</span>
                                <input type="number" min="0" step="any" value={line.quantity} onFocus={(event) => event.currentTarget.select()} onWheel={(event) => event.currentTarget.blur()} onChange={(event) => setLine(line.key, { quantity: event.target.value })} className={`${cell} text-right tabular-nums`} />
                            </label>
                            <label className="space-y-1">
                                <span className="text-xs text-[var(--text-muted)]">Unit</span>
                                <select value={line.unit} onChange={(event) => setLine(line.key, { unit: event.target.value })} className={cell}>
                                    <option value="">None</option>
                                    {withSaved(['nos', ...BOQ_UNITS.filter((unit) => unit !== 'Nos')], line.unit).map((unit) => <option key={unit} value={unit}>{unit === 'nos' ? 'Nos' : unit}</option>)}
                                </select>
                            </label>
                            <label className="space-y-1">
                                <span className="text-xs text-[var(--text-muted)]">Rate (₹)</span>
                                <input type="number" min="0" step="any" value={line.rate} onFocus={(event) => event.currentTarget.select()} onWheel={(event) => event.currentTarget.blur()} onChange={(event) => setLine(line.key, { rate: event.target.value })} className={`${cell} text-right tabular-nums`} placeholder="0" />
                            </label>
                            {isGst && (
                                <label className="space-y-1">
                                    <span className="text-xs text-[var(--text-muted)]">GST</span>
                                    <select value={line.gst} onChange={(event) => setLine(line.key, { gst: Number(event.target.value) })} className={cell}>
                                        {withSaved(GST_RATES, line.gst).map((rate) => <option key={rate} value={rate}>{rate}%</option>)}
                                    </select>
                                </label>
                            )}
                            <div className="space-y-1 text-right">
                                <span className="block text-xs text-[var(--text-muted)]">{isGst ? 'With GST' : 'Amount'}</span>
                                <p className="flex min-h-10 items-center justify-end font-semibold tabular-nums">{formatINR(row?.total_amount ?? 0)}</p>
                            </div>
                            <button type="button" disabled={lines.length === 1} onClick={() => set({ lines: lines.filter((one) => one.key !== line.key) })} aria-label={`Remove line ${i + 1}`} className="col-span-2 flex min-h-10 items-center justify-center rounded-lg text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:invisible lg:col-span-1">
                                <Trash2 className="h-4 w-4" />
                            </button>
                        </div>
                    );
                })}
                <AppButton variant="outline" onClick={() => set({ lines: [...lines, newLine(lines[lines.length - 1].gst, lines[lines.length - 1].hsn)] })}>
                    <Plus className="h-4 w-4" /> Add line
                </AppButton>
            </div>

            <div className="grid items-start gap-4 md:grid-cols-2">
                <div className="flex items-end gap-3">
                    <label className="space-y-1">
                        <span>Discount</span>
                        <select value={work.discountKind} onChange={(event) => set({ discountKind: event.target.value as DiscountKind, discount: '' })} className={cell}>
                            <option value="none">None</option>
                            <option value="percent">Percent</option>
                            <option value="amount">Amount</option>
                        </select>
                    </label>
                    {work.discountKind !== 'none' && (
                        <label className="w-36 space-y-1">
                            <span>{work.discountKind === 'percent' ? 'Discount (%)' : 'Discount (₹)'}</span>
                            <input type="number" min="0" step="any" value={work.discount} onWheel={(event) => event.currentTarget.blur()} onChange={(event) => set({ discount: event.target.value })} className={`${cell} text-right tabular-nums`} />
                        </label>
                    )}
                </div>
                <dl className="space-y-1.5 rounded-xl bg-[var(--surface-soft)] p-4 tabular-nums">
                    {sums && sums.financials.discount_amount > 0 && <Sum name="Discount" amount={-sums.financials.discount_amount} />}
                    {sums && sums.financials.tax_amount > 0 && <Sum name="Before GST" amount={sums.financials.subtotal} />}
                    {taxes.filter(([, amount]) => amount > 0).map(([name, amount]) => <Sum key={name} name={name} amount={amount} />)}
                    <div className="flex items-baseline justify-between gap-4">
                        <dt className="font-semibold">Total</dt>
                        <dd className="text-lg font-bold">{formatINR(sums?.financials.grand_total ?? 0)}</dd>
                    </div>
                </dl>
            </div>
        </div>
    );
}

const Sum = ({ name, amount }: { name: string; amount: number }) => (
    <div className="flex justify-between gap-4 text-[var(--text-secondary)]">
        <dt>{name}</dt>
        <dd>{formatINR(amount)}</dd>
    </div>
);
