import { AppButton } from '@/components/ui/DesignSystem';
import { Field, SectionCard, Select, TextInput } from '@/components/ui/Form';
import { useBuilder } from '@/context/BuilderContext';
import { DISCOUNT_TYPES } from '@/lib/constants';
import type { AdditionalCharge, Discount, Tax } from '@/lib/models';
import { calcCommercial, formatINR, taxLabel } from '@/lib/utils';
import { listMasterData, type MasterItem } from '@/services/masterData.service';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { v4 as uuid } from 'uuid';

export default function CommercialStep() {
  const { quotation, setQuotation } = useBuilder();
  const [taxRates, setTaxRates] = useState<MasterItem[]>([]);

  const addCharge = () => setQuotation((prev) => ({ ...prev, additionalCharges: [...prev.additionalCharges, { id: uuid(), description: '', amount: 0 }] }));
  const updateCharge = (id: string, patch: Partial<AdditionalCharge>) => setQuotation((prev) => ({ ...prev, additionalCharges: prev.additionalCharges.map((c) => c.id === id ? { ...c, ...patch } : c) }));
  const deleteCharge = (id: string) => setQuotation((prev) => ({ ...prev, additionalCharges: prev.additionalCharges.filter((c) => c.id !== id) }));
  const updateDiscount = (patch: Partial<Discount>) => setQuotation((prev) => ({ ...prev, discount: { ...prev.discount, ...patch } }));
  const updateTax = (patch: Partial<Tax>) => setQuotation((prev) => ({ ...prev, tax: { ...prev.tax, ...patch } }));

  useEffect(() => {
    let active = true;
    listMasterData('taxRates')
      .then((rows) => {
        if (!active) return;
        setTaxRates(rows);
      })
      .catch(() => {
        if (!active) return;
        setTaxRates([]);
      });
    return () => { active = false; };
  }, []);

  if (!quotation) return null;
  const q = quotation;
  const commercial = calcCommercial(q);

  const onTaxRateChange = (value: string) => {
    if (!value || value === 'custom') {
      setQuotation((prev) => ({ ...prev, taxRateId: null }));
      return;
    }
    const selected = taxRates.find((row) => row.id === value);
    if (!selected) return;
    setQuotation((prev) => ({
      ...prev,
      taxRateId: selected.id,
      tax: {
        ...prev.tax,
        applicable: true,
        name: selected.name,
        rate: Number(selected.ratePercentage ?? 0),
      },
    }));
  };

  return (
    <div className="space-y-6">
      <SectionCard title="Additional Charges" description="Transportation, site setup, equipment, etc."
        actions={<AppButton onClick={addCharge} className="!min-h-9 !py-1.5"><Plus className="w-4 h-4" /> Add</AppButton>}>
        {q.additionalCharges.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)] py-4 text-center">No additional charges.</p>
        ) : (
          <div className="space-y-3">
            {q.additionalCharges.map((charge) => (
              <div key={charge.id} className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] p-3 sm:flex-row sm:items-end sm:p-3">
                <Field label="Description" className="min-w-0 flex-1">
                  <TextInput value={charge.description} onChange={(e) => updateCharge(charge.id, { description: e.target.value })} placeholder="Description" />
                </Field>
                <div className="flex items-end gap-2">
                  <Field label="Amount (₹)" className="w-full sm:w-40">
                    <TextInput type="number" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} onWheel={(e) => e.currentTarget.blur()} value={charge.amount} onChange={(e) => updateCharge(charge.id, { amount: Number(e.target.value) })} className="text-right tabular-nums" />
                  </Field>
                  <button aria-label="Delete charge" onClick={() => deleteCharge(charge.id)} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Discount">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Discount Type">
            <Select
              value={q.discount.type}
              onChange={(e) => {
                const type = e.target.value as Discount['type'];
                updateDiscount({ type, ...(type === '' || type === 'None' ? { value: 0 } : {}) });
              }}
            >
              <option value="">Select discount type</option>
              {DISCOUNT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
          </Field>
          {q.discount.type !== '' && q.discount.type !== 'None' && (
            <Field label={q.discount.type === 'Percentage' ? 'Percentage (%)' : 'Amount (₹)'}>
              <TextInput type="number" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} onWheel={(e) => e.currentTarget.blur()} value={q.discount.value} onChange={(e) => updateDiscount({ value: Number(e.target.value) })} className="tabular-nums" />
            </Field>
          )}
        </div>
      </SectionCard>

      <SectionCard title="Tax">
        <label className="mb-3 flex items-center gap-2">
          <input type="checkbox" checked={q.tax.applicable} onChange={(e) => updateTax({ applicable: e.target.checked })} className="w-4 h-4 rounded border-[var(--border-strong)] text-[var(--primary)] focus:ring-[var(--primary)]" />
          <span className="text-sm font-medium text-[var(--text-secondary)]">Tax Applicable</span>
        </label>
        {q.tax.applicable && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {taxRates.length > 0 && (
              <div className="md:col-span-2">
                <Field label="Tax Rate">
                  <Select value={q.taxRateId ?? ''} onChange={(e) => onTaxRateChange(e.target.value)}>
                    <option value="">Select tax rate</option>
                    <option value="custom">Custom tax rate</option>
                    {taxRates.map((rate) => (
                      <option key={rate.id} value={rate.id}>{rate.name} ({Number(rate.ratePercentage ?? 0).toFixed(2)}%)</option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
            <Field label="Tax Name">
              <TextInput value={q.tax.name} onChange={(e) => updateTax({ name: e.target.value })} />
            </Field>
            <Field label="Tax Rate (%)">
              <TextInput type="number" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} onWheel={(e) => e.currentTarget.blur()} value={q.tax.rate} onChange={(e) => updateTax({ rate: Number(e.target.value) })} className="tabular-nums" />
            </Field>
          </div>
        )}
      </SectionCard>

      <SectionCard title="Summary">
        <div className="ml-auto max-w-xl space-y-1.5">
          <Row label="BOQ / Base Cost" value={formatINR(commercial.boqSubtotal)} />
          {commercial.additionalCharges > 0 && <Row label="Additional Charges" value={formatINR(commercial.additionalCharges)} />}
          {commercial.discountAmount > 0 && <Row label="Discount" value={`- ${formatINR(commercial.discountAmount)}`} />}
          <Row label="Taxable Amount" value={formatINR(commercial.taxableAmount)} />
          {commercial.taxAmount > 0 && <Row label={taxLabel(q.tax.name, q.tax.rate)} value={formatINR(commercial.taxAmount)} />}
          <div className="flex items-center justify-between gap-4 rounded-xl border-l-4 border-[var(--primary)] bg-[var(--navy)] px-4 py-3 text-white shadow-sm sm:px-5">
            <span className="text-sm font-semibold">Grand Total</span>
            <span className="text-lg font-bold tabular-nums text-white sm:text-xl">{formatINR(commercial.grandTotal)}</span>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-3 py-2"><span className="text-sm text-[var(--text-secondary)]">{label}</span><span className="text-right text-sm font-semibold tabular-nums text-[var(--text)]">{value}</span></div>;
}
