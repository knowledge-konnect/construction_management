import { AppButton } from '@/components/ui/DesignSystem';
import { Field, SectionCard, TextArea, TextInput } from '@/components/ui/Form';
import { useBuilder } from '@/context/BuilderContext';
import { EXCLUSION_SUGGESTIONS, INCLUSION_SUGGESTIONS } from '@/lib/constants';
import type { Specification } from '@/lib/models';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { v4 as uuid } from 'uuid';

export default function SpecificationsStep() {
  const { quotation, setQuotation } = useBuilder();
  if (!quotation) return null;

  const addSpec = () => setQuotation((prev) => ({ ...prev, specifications: [...prev.specifications, { id: uuid(), title: '', description: '', displayOrder: prev.specifications.length }] }));
  const updateSpec = (id: string, patch: Partial<Specification>) => setQuotation((prev) => ({ ...prev, specifications: prev.specifications.map((s) => s.id === id ? { ...s, ...patch } : s) }));
  const deleteSpec = (id: string) => setQuotation((prev) => ({ ...prev, specifications: prev.specifications.filter((s) => s.id !== id) }));
  const moveSpec = (id: string, dir: -1 | 1) => setQuotation((prev) => {
    const arr = [...prev.specifications];
    const idx = arr.findIndex((s) => s.id === id);
    const newIdx = idx + dir;
    if (newIdx < 0 || newIdx >= arr.length) return prev;
    [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
    return { ...prev, specifications: arr };
  });

  const toggleInclusion = (text: string) => setQuotation((prev) => ({
    ...prev,
    inclusions: prev.inclusions.includes(text) ? prev.inclusions.filter((t) => t !== text) : [...prev.inclusions, text],
  }));
  const toggleExclusion = (text: string) => setQuotation((prev) => ({
    ...prev,
    exclusions: prev.exclusions.includes(text) ? prev.exclusions.filter((t) => t !== text) : [...prev.exclusions, text],
  }));

  return (
    <div className="space-y-6">
      <SectionCard title="Material & Work Specifications" description="Describe the quality and materials included."
        actions={<AppButton onClick={addSpec} className="!min-h-9 !py-1.5"><Plus className="w-4 h-4" /> Add specification</AppButton>}>
        {quotation.specifications.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-alt)] px-4 py-6 text-center">
            <p className="text-sm text-[var(--text-secondary)]">No specifications added yet.</p>
            <AppButton variant="outline" onClick={addSpec} className="!min-h-9 !py-1.5"><Plus className="h-4 w-4" /> Add specification</AppButton>
          </div>
        ) : (
          <div className="space-y-2.5">
            {quotation.specifications.map((spec, idx) => (
              <div key={spec.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] p-3 sm:p-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">Specification {idx + 1}</p>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => moveSpec(spec.id, -1)} disabled={idx === 0} aria-label={`Move specification ${idx + 1} up`} className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-30"><ChevronUp className="h-4 w-4" /></button>
                    <button type="button" onClick={() => moveSpec(spec.id, 1)} disabled={idx === quotation.specifications.length - 1} aria-label={`Move specification ${idx + 1} down`} className="rounded-md p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-30"><ChevronDown className="h-4 w-4" /></button>
                    <button type="button" onClick={() => deleteSpec(spec.id)} aria-label={`Delete specification ${idx + 1}`} className="rounded-md p-1.5 text-[var(--danger)] hover:bg-[var(--danger-soft)]"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
                <div className="space-y-3">
                  <Field label="Title">
                    <TextInput value={spec.title} onChange={(e) => updateSpec(spec.id, { title: e.target.value })} placeholder="e.g. Structural system" />
                  </Field>
                  <Field label="Description">
                    <TextArea rows={2} value={spec.description} onChange={(e) => updateSpec(spec.id, { description: e.target.value })} placeholder="e.g. RCC framed structure as per approved drawings." className="min-h-[72px] resize-y" />
                  </Field>
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Inclusions" description="Select what is included in this quotation.">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {INCLUSION_SUGGESTIONS.map((s) => (
            <label key={s} className="flex items-center gap-2 px-2.5 py-1.5 border border-[var(--border)] rounded-lg hover:bg-[var(--surface-soft)] cursor-pointer">
              <input type="checkbox" checked={quotation.inclusions.includes(s)} onChange={() => toggleInclusion(s)} className="w-4 h-4 rounded border-[var(--border-strong)] text-[var(--primary)] focus:ring-[var(--primary)]" />
              <span className="text-sm text-[var(--text-secondary)]">{s}</span>
            </label>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Exclusions" description="Select what is excluded from this quotation.">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {EXCLUSION_SUGGESTIONS.map((s) => (
            <label key={s} className="flex items-center gap-2 px-2.5 py-1.5 border border-[var(--border)] rounded-lg hover:bg-[var(--surface-soft)] cursor-pointer">
              <input type="checkbox" checked={quotation.exclusions.includes(s)} onChange={() => toggleExclusion(s)} className="w-4 h-4 rounded border-[var(--border-strong)] text-[var(--primary)] focus:ring-[var(--primary)]" />
              <span className="text-sm text-[var(--text-secondary)]">{s}</span>
            </label>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
