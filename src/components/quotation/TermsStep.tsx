import { AppButton } from '@/components/ui/DesignSystem';
import { SectionCard, TextArea } from '@/components/ui/Form';
import { useBuilder } from '@/context/BuilderContext';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import type { Quotation, Term } from '@/lib/models';
import { ChevronDown, ChevronUp, Plus, Trash2, Upload } from 'lucide-react';
import { v4 as uuid } from 'uuid';

export default function TermsStep() {
  const { quotation, setQuotation } = useBuilder();
  const { company } = useCompany();
  const { push } = useToast();
  if (!quotation) return null;

  const addTerm = () => setQuotation((prev) => ({ ...prev, terms: [...prev.terms, { id: uuid(), text: '', displayOrder: prev.terms.length }] }));
  const updateTerm = (id: string, patch: Partial<Term>) => setQuotation((prev) => ({ ...prev, terms: prev.terms.map((t) => t.id === id ? { ...t, ...patch } : t) }));
  const deleteTerm = (id: string) => setQuotation((prev) => ({ ...prev, terms: prev.terms.filter((t) => t.id !== id) }));
  const moveTerm = (id: string, dir: -1 | 1) => setQuotation((prev) => {
    const arr = [...prev.terms];
    const idx = arr.findIndex((t) => t.id === id);
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= arr.length) return prev;
    [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
    return { ...prev, terms: arr };
  });

  const loadDefaults = () => {
    const defaultTerms = company?.settings.defaultTerms ?? [];
    setQuotation((prev) => ({ ...prev, terms: defaultTerms.map((t) => ({ ...t, id: uuid() })) }));
    push('success', `Loaded ${defaultTerms.length} default terms from company settings.`);
  };

  const update = (patch: Partial<Quotation>) => setQuotation((prev) => ({ ...prev, ...patch }));

  return (
    <div className="space-y-6">
      <SectionCard title="Terms & Conditions" description="Editable quotation terms."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AppButton variant="outline" onClick={loadDefaults} className="!min-h-9 !py-1.5"><Upload className="h-4 w-4" /> Load Defaults</AppButton>
            <AppButton onClick={addTerm} className="!min-h-9 !py-1.5"><Plus className="h-4 w-4" /> Add Term</AppButton>
          </div>
        }>
        {quotation.terms.length === 0 ? (
          <div className="text-center py-8 text-[var(--text-muted)] text-sm border-2 border-dashed border-[var(--border)] rounded-lg">No terms added yet. Load defaults or add your own.</div>
        ) : (
          <div className="space-y-3">
            {quotation.terms.map((term, idx) => (
              <div key={term.id} className="flex items-start gap-2 border border-[var(--border)] rounded-lg p-3">
                <div className="flex flex-col gap-0.5">
                  <button onClick={() => moveTerm(term.id, -1)} disabled={idx === 0} aria-label="Move term up" className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] disabled:opacity-30"><ChevronUp className="w-4 h-4" /></button>
                  <button onClick={() => moveTerm(term.id, 1)} disabled={idx === quotation.terms.length - 1} aria-label="Move term down" className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] disabled:opacity-30"><ChevronDown className="w-4 h-4" /></button>
                </div>
                <span className="mt-2 text-sm font-bold text-[var(--text-muted)]">{idx + 1}.</span>
                <TextArea rows={2} value={term.text} onChange={(e) => updateTerm(term.id, { text: e.target.value })} placeholder="Enter the term text…" className="flex-1" />
                <button onClick={() => deleteTerm(term.id)} aria-label="Delete term" className="p-2 text-[var(--danger)] hover:bg-[var(--danger-soft)] rounded"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <SectionCard title="Customer Notes" description="These notes will appear on the PDF.">
        <TextArea rows={3} value={quotation.customerNotes} onChange={(e) => update({ customerNotes: e.target.value })} placeholder="Notes visible to the customer on the quotation PDF…" />
      </SectionCard>

      <SectionCard title="Internal Notes" description="Private notes — never included in the PDF.">
        <TextArea rows={3} value={quotation.internalNotes} onChange={(e) => update({ internalNotes: e.target.value })} placeholder="Internal notes for your reference only…" />
      </SectionCard>
      </div>
    </div>
  );
}
