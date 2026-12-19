import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton } from '@/components/ui/DesignSystem';
import { SectionCard } from '@/components/ui/Form';
import { useBuilder } from '@/context/BuilderContext';
import { useToast } from '@/context/ToastContext';
import { BOQ_UNITS, DEFAULT_BOQ_SECTIONS } from '@/lib/constants';
import type { BOQItem, BOQSection } from '@/lib/models';
import { calcBOQSubtotal, calcCommercial, calcItemAmount, calcSectionSubtotal, formatINR } from '@/lib/utils';
import { ChevronDown, ChevronUp, Copy, FileText, Plus, Trash2 } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';

// Lowercase, trim, and collapse punctuation/extra spaces — e.g. "Electrical-Works " and
// "electrical works" both normalize to "electrical works". Used for both the exact-match
// block and the near-match nudge below.
const normalizeTitle = (title: string) => title.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');

// Cheap, dependency-free "looks like the same section" check: one normalized title
// contains the other (e.g. "Masonry" vs "Masonry Work"), or they share the same first
// significant word (e.g. "Electrical Works" vs "Electrical Works - Phase 2"). This is
// intentionally loose — it's used to ask, not to block — so false positives just mean
// an extra confirm click, not a refused add.
const STOPWORDS = new Set(['the', 'and', 'of', 'for', 'work', 'works']);
function isSimilarTitle(a: string, b: string): boolean {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb || na === nb) return false; // exact match is handled separately
  if (na.includes(nb) || nb.includes(na)) return true;
  const firstWord = (s: string) => s.split(' ').find((w) => w && !STOPWORDS.has(w));
  const wa = firstWord(na);
  const wb = firstWord(nb);
  return !!wa && !!wb && wa === wb;
}

export default function BOQStep() {
  const { quotation, setQuotation } = useBuilder();
  const { push } = useToast();
  const [deleteSectionId, setDeleteSectionId] = useState<string | null>(null);
  // A proposed new section whose title looks similar (not identical) to an existing
  // one — set while we wait for the person to confirm they really want both.
  const [pendingSection, setPendingSection] = useState<{ title: string; similarTo: string } | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => new Set());
  const [activeItemId, setActiveItemId] = useState<string | null>(null);

  const focusItem = useCallback((id: string) => {
    setTimeout(() => {
      const el = inputRefs.current[id];
      if (el) { el.focus(); el.select(); }
    }, 50);
  }, []);

  if (!quotation) return null;
  const sections = quotation.boqSections;
  const itemCount = sections.reduce((total, section) => total + section.items.length, 0);
  let commercial: ReturnType<typeof calcCommercial> | null = null;
  try {
    commercial = calcCommercial(quotation);
  } catch {
    // Keep BOQ editing available while a user is correcting a temporarily invalid discount.
  }

  const insertSection = (title: string) => {
    const newId = uuid();
    setQuotation((prev) => ({
      ...prev,
      boqSections: [...prev.boqSections, { id: newId, title, displayOrder: prev.boqSections.length, items: [] }],
    }));
  };

  const addSection = (title?: string) => {
    const trimmed = (title || 'New Section').trim();
    // The #1 cause of a quotation showing the same section twice (two separate totals,
    // both counted in the grand total) is this title already being in use — most often
    // from picking the same preset from the dropdown a second time. Block this outright;
    // nobody intentionally wants two sections both literally named "Masonry".
    if (sections.some((s) => s.title.trim().toLowerCase() === trimmed.toLowerCase())) {
      push('error', `A section named "${trimmed}" already exists. Rename it, or edit the existing one instead of adding a duplicate.`);
      return;
    }
    // A near-match ("Masonry" vs "Masonry Work", or re-using a preset with a suffix
    // added) is often legitimate — a phased or deliberately split section — so ask
    // rather than block.
    const similar = sections.find((s) => isSimilarTitle(s.title, trimmed));
    if (similar) {
      setPendingSection({ title: trimmed, similarTo: similar.title });
      return;
    }
    insertSection(trimmed);
  };

  const updateSection = (id: string, patch: Partial<BOQSection>) => {
    setQuotation((prev) => ({ ...prev, boqSections: prev.boqSections.map((s) => s.id === id ? { ...s, ...patch } : s) }));
  };

  const deleteSection = (id: string) => {
    setQuotation((prev) => ({ ...prev, boqSections: prev.boqSections.filter((s) => s.id !== id) }));
    setDeleteSectionId(null);
    push('success', 'BOQ section deleted successfully.');
  };

  const duplicateSection = (id: string) => {
    setQuotation((prev) => {
      const sec = prev.boqSections.find((s) => s.id === id);
      if (!sec) return prev;
      const copy: BOQSection = { ...sec, id: uuid(), title: `${sec.title} (Copy)`, items: sec.items.map((i) => ({ ...i, id: uuid() })) };
      const idx = prev.boqSections.findIndex((s) => s.id === id);
      const newSections = [...prev.boqSections];
      newSections.splice(idx + 1, 0, copy);
      return { ...prev, boqSections: newSections };
    });
  };

  const moveSection = (id: string, dir: -1 | 1) => {
    setQuotation((prev) => {
      const arr = [...prev.boqSections];
      const idx = arr.findIndex((s) => s.id === id);
      const newIdx = idx + dir;
      if (newIdx < 0 || newIdx >= arr.length) return prev;
      [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
      return { ...prev, boqSections: arr };
    });
  };

  const toggleSection = (id: string) => {
    setCollapsedSections((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addFirstItem = () => {
    const newSection: BOQSection = {
      id: uuid(),
      title: 'New Section',
      displayOrder: sections.length,
      items: [{ id: uuid(), description: '', quantity: 0, unit: '', rate: 0, amount: 0, displayOrder: 0 }],
    };
    setQuotation((prev) => ({ ...prev, boqSections: [...prev.boqSections, newSection] }));
    focusItem(newSection.items[0].id);
  };

  // A note row is text only (an engineer's remark): it has no quantity, rate or amount and is not part of the totals.
  const addItem = (sectionId: string, focusNew = false, rowType: 'item' | 'note' = 'item') => {
    const newId = uuid();
    setQuotation((prev) => ({
      ...prev,
      boqSections: prev.boqSections.map((s) => s.id === sectionId
        ? { ...s, items: [...s.items, { id: newId, description: '', quantity: 0, unit: '', rate: 0, amount: 0, displayOrder: s.items.length, rowType }] }
        : s),
    }));
    if (focusNew) focusItem(newId);
  };

  const updateItem = (sectionId: string, itemId: string, patch: Partial<BOQItem>) => {
    setQuotation((prev) => ({
      ...prev,
      boqSections: prev.boqSections.map((s) => s.id === sectionId
        ? {
          ...s, items: s.items.map((i) => {
            if (i.id !== itemId) return i;
            const updated = { ...i, ...patch };
            updated.amount = calcItemAmount(updated);
            return updated;
          })
        }
        : s),
    }));
  };

  const deleteItem = (sectionId: string, itemId: string) => {
    setQuotation((prev) => ({
      ...prev,
      boqSections: prev.boqSections.map((s) => s.id === sectionId ? { ...s, items: s.items.filter((i) => i.id !== itemId) } : s),
    }));
  };

  const duplicateItem = (sectionId: string, itemId: string) => {
    setQuotation((prev) => ({
      ...prev,
      boqSections: prev.boqSections.map((s) => {
        if (s.id !== sectionId) return s;
        const item = s.items.find((i) => i.id === itemId);
        if (!item) return s;
        const copy = { ...item, id: uuid() };
        const idx = s.items.findIndex((i) => i.id === itemId);
        const items = [...s.items];
        items.splice(idx + 1, 0, copy);
        return { ...s, items };
      }),
    }));
  };

  const moveItem = (sectionId: string, itemId: string, dir: -1 | 1) => {
    setQuotation((prev) => ({
      ...prev,
      boqSections: prev.boqSections.map((s) => {
        if (s.id !== sectionId) return s;
        const arr = [...s.items];
        const idx = arr.findIndex((i) => i.id === itemId);
        const newIdx = idx + dir;
        if (newIdx < 0 || newIdx >= arr.length) return s;
        [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
        return { ...s, items: arr };
      }),
    }));
  };

  // Enter on rate input → add new item and focus it
  const handleItemKeyDown = (e: React.KeyboardEvent, sectionId: string, isLastInput: boolean) => {
    if (e.key === 'Enter' && isLastInput) {
      e.preventDefault();
      addItem(sectionId, true);
    }
  };

  return (
    <div className="space-y-4">
      <SectionCard
        title="Bill of Quantities (BOQ)"
        description="The BOQ lists every work item with its quantity and rate. Organize the work into sections and price each item."
        actions={(
          <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] sm:min-w-[21rem]">
            <div className="px-3 py-2 text-center">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Sections</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text)]">{sections.length}</p>
            </div>
            <div className="px-3 py-2 text-center">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">Items</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text)]">{itemCount}</p>
            </div>
            <div className="px-3 py-2 text-center">
              <p className="text-[11px] font-medium text-[var(--text-secondary)]">{commercial ? 'Grand total' : 'BOQ subtotal'}</p>
              <p className="mt-0.5 text-sm font-bold tabular-nums text-[var(--success-fg)]">{formatINR(commercial?.grandTotal ?? calcBOQSubtotal(sections))}</p>
            </div>
          </div>
        )}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <AppButton onClick={() => addSection()} className="!min-h-9 !py-1.5"><Plus className="h-4 w-4" /> Add Section</AppButton>
            <select onChange={(e) => { if (e.target.value) { addSection(e.target.value); e.target.value = ''; } }} className="input-shell w-full sm:w-auto" defaultValue="" aria-label="Add section from preset">
              <option value="">Select a preset section…</option>
              {DEFAULT_BOQ_SECTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          {sections.length > 0 && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setCollapsedSections(new Set())} className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Expand all</button>
              <button type="button" onClick={() => setCollapsedSections(new Set(sections.map((section) => section.id)))} className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">Collapse all</button>
            </div>
          )}
        </div>

        {sections.length === 0 && (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-alt)] px-5 py-10 text-center">
            <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]"><FileText className="h-5 w-5" /></span>
            <p className="font-semibold text-[var(--text)]">Start your BOQ</p>
            <p className="mt-1 max-w-sm text-sm text-[var(--text-secondary)]">Add your first item to create a construction section, or choose a preset section above.</p>
            <AppButton onClick={addFirstItem} className="mt-4"><Plus className="h-4 w-4" /> Add Item</AppButton>
          </div>
        )}

        {sections.map((section, sIdx) => (
          <div key={section.id} className="mb-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-card)]">
            <div className="flex flex-col gap-2 border-b border-[var(--border)] bg-[var(--surface-soft)] px-2.5 py-2 sm:flex-row sm:items-center sm:px-3">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleSection(section.id)}
                  aria-expanded={!collapsedSections.has(section.id)}
                  aria-controls={`boq-section-${section.id}`}
                  aria-label={`${collapsedSections.has(section.id) ? 'Expand' : 'Collapse'} ${section.title || `section ${sIdx + 1}`}`}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                >
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${collapsedSections.has(section.id) ? '-rotate-90' : ''}`} />
                </button>
                <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">{sIdx + 1}.</span>
                <input
                  value={section.title}
                  onChange={(e) => updateSection(section.id, { title: e.target.value })}
                  aria-label={`Section ${sIdx + 1} title`}
                  className="min-h-7 min-w-0 flex-1 rounded-lg bg-transparent px-1 py-0.5 text-[13px] font-semibold text-[var(--text)] focus:bg-[var(--surface)] focus:outline-none focus:ring-1 focus:ring-[var(--ring)]"
                />
                <span className="hidden shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] sm:inline-flex">{section.items.length} {section.items.length === 1 ? 'item' : 'items'}</span>
              </div>
              <div className="flex items-center justify-between gap-1.5 sm:justify-end">
                <span className="whitespace-nowrap text-[11px] font-semibold text-[var(--primary)] sm:text-xs">Subtotal: {formatINR(calcSectionSubtotal(section))}</span>
                <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5">
                  <button type="button" onClick={() => moveSection(section.id, -1)} disabled={sIdx === 0} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] disabled:opacity-30" aria-label="Move section up"><ChevronUp className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => moveSection(section.id, 1)} disabled={sIdx === sections.length - 1} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] disabled:opacity-30" aria-label="Move section down"><ChevronDown className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => duplicateSection(section.id)} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)]" aria-label="Duplicate section"><Copy className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => setDeleteSectionId(section.id)} className="rounded-md p-1 text-[var(--danger)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-fg)]" aria-label="Delete section"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            </div>

            {!collapsedSections.has(section.id) && <div id={`boq-section-${section.id}`}>
              {section.items.length > 0 && (
                <div className="hidden overflow-x-auto rounded-b-xl lg:block">
                  <table className="w-full min-w-[720px] table-fixed text-sm">
                    <thead className="text-xs text-[var(--text-secondary)]">
                      <tr>
                        <th scope="col" className="sticky top-0 z-10 w-10 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-left font-semibold">#</th>
                        <th scope="col" className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-left font-semibold">Description</th>
                        <th scope="col" className="sticky top-0 z-10 w-20 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-right font-semibold">Qty</th>
                        <th scope="col" className="sticky top-0 z-10 w-24 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-left font-semibold">Unit</th>
                        <th scope="col" className="sticky top-0 z-10 w-28 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-right font-semibold">Rate</th>
                        <th scope="col" className="sticky top-0 z-10 w-32 border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-right font-semibold">Amount</th>
                        <th scope="col" className="sticky top-0 z-10 w-[7.5rem] border-b border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-center font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {section.items.map((item, iIdx) => (
                        <tr
                          key={item.id}
                          onFocusCapture={() => setActiveItemId(item.id)}
                          onBlurCapture={(event) => {
                            const nextTarget = event.relatedTarget;
                            if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) setActiveItemId(null);
                          }}
                          className={`border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--surface-alt)] ${activeItemId === item.id ? 'bg-[var(--primary-soft)]' : ''}`}
                        >
                          <td className="px-3 py-1.5 text-[var(--text-secondary)]">{iIdx + 1}</td>
                          <td className="px-3 py-1.5" colSpan={item.rowType === 'note' ? 5 : 1}>
                            <input
                              ref={(el) => { inputRefs.current[item.id] = el; }}
                              value={item.description}
                              onChange={(e) => updateItem(section.id, item.id, { description: e.target.value })}
                              placeholder={item.rowType === 'note' ? 'Note (printed without quantity or amount)' : undefined}
                              aria-label={`${item.rowType === 'note' ? 'Note' : 'Description'}, row ${iIdx + 1}`}
                              className={`input-shell min-h-8 w-full rounded-lg px-2.5 py-1 text-sm ${item.rowType === 'note' ? 'italic' : ''}`}
                            />
                          </td>
                          {item.rowType !== 'note' && (<>
                          <td className="px-3 py-1.5">
                            <input
                              type="number"
                              inputMode="decimal"
                              onFocus={(e) => e.currentTarget.select()}
                              onWheel={(e) => e.currentTarget.blur()}
                              value={item.quantity}
                              onChange={(e) => updateItem(section.id, item.id, { quantity: Number(e.target.value) })}
                              aria-label={`Quantity, row ${iIdx + 1}`}
                              className="input-shell min-h-8 w-full rounded-lg px-2 py-1 text-right text-sm tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <select
                              value={item.unit}
                              onChange={(e) => updateItem(section.id, item.id, { unit: e.target.value })}
                              aria-label={`Unit, row ${iIdx + 1}`}
                              className="input-shell min-h-8 w-full rounded-lg px-2 py-1 text-sm"
                            >
                              <option value="">Select</option>
                              {BOQ_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                            </select>
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="number"
                              inputMode="decimal"
                              onFocus={(e) => e.currentTarget.select()}
                              onWheel={(e) => e.currentTarget.blur()}
                              value={item.rate}
                              onChange={(e) => updateItem(section.id, item.id, { rate: Number(e.target.value) })}
                              onKeyDown={(e) => handleItemKeyDown(e, section.id, true)}
                              aria-label={`Rate, row ${iIdx + 1}`}
                              className="input-shell min-h-8 w-full rounded-lg px-2 py-1 text-right text-sm tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-[var(--text)]">{formatINR(calcItemAmount(item))}</td>
                          </>)}
                          <td className="px-2 py-1.5">
                            <div className="flex items-center justify-center gap-0.5">
                              <button onClick={() => moveItem(section.id, item.id, -1)} disabled={iIdx === 0} tabIndex={-1} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] disabled:opacity-30" aria-label={`Move row ${iIdx + 1} up`}><ChevronUp className="w-3.5 h-3.5" /></button>
                              <button onClick={() => moveItem(section.id, item.id, 1)} disabled={iIdx === section.items.length - 1} tabIndex={-1} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] disabled:opacity-30" aria-label={`Move row ${iIdx + 1} down`}><ChevronDown className="w-3.5 h-3.5" /></button>
                              <button onClick={() => duplicateItem(section.id, item.id)} tabIndex={-1} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)]" aria-label={`Duplicate row ${iIdx + 1}`}><Copy className="w-3.5 h-3.5" /></button>
                              <button onClick={() => deleteItem(section.id, item.id)} tabIndex={-1} className="rounded-md p-1 text-[var(--danger)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-fg)]" aria-label={`Delete row ${iIdx + 1}`}><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Mobile cards */}
              {section.items.length > 0 && (
                <div className="divide-y divide-[var(--border)] lg:hidden">
                  {section.items.map((item, iIdx) => (
                    <div
                      key={item.id}
                      onFocusCapture={() => setActiveItemId(item.id)}
                      onBlurCapture={(event) => {
                        const nextTarget = event.relatedTarget;
                        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) setActiveItemId(null);
                      }}
                      className={`space-y-2 p-3 ${activeItemId === item.id ? 'bg-[var(--primary-soft)]' : 'bg-[var(--surface)]'}`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <span className="text-xs text-[var(--text-muted)]">#{iIdx + 1}</span>
                        <div className="flex gap-1">
                          <button onClick={() => moveItem(section.id, item.id, -1)} disabled={iIdx === 0} className="rounded-md p-1.5 text-[var(--text-muted)] disabled:opacity-30" aria-label="Move up"><ChevronUp className="w-4 h-4" /></button>
                          <button onClick={() => moveItem(section.id, item.id, 1)} disabled={iIdx === section.items.length - 1} className="rounded-md p-1.5 text-[var(--text-muted)] disabled:opacity-30" aria-label="Move down"><ChevronDown className="w-4 h-4" /></button>
                          <button onClick={() => duplicateItem(section.id, item.id)} className="rounded-md p-1.5 text-[var(--text-muted)]" aria-label="Duplicate"><Copy className="w-4 h-4" /></button>
                          <button onClick={() => deleteItem(section.id, item.id)} className="rounded-md p-1.5 text-[var(--danger)]" aria-label="Delete"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      </div>
                      <input
                        ref={(el) => { inputRefs.current[item.id] = el; }}
                        value={item.description}
                        onChange={(e) => updateItem(section.id, item.id, { description: e.target.value })}
                        placeholder={item.rowType === 'note' ? 'Note (printed without quantity or amount)' : 'Description'}
                        aria-label={`${item.rowType === 'note' ? 'Note' : 'Description'}, row ${iIdx + 1}`}
                        className="input-shell w-full rounded-lg text-sm"
                      />
                      {item.rowType !== 'note' && (<>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="text-xs text-[var(--text-muted)]">Qty</label>
                          <input type="number" inputMode="decimal" onFocus={(e) => e.currentTarget.select()} onWheel={(e) => e.currentTarget.blur()} value={item.quantity} onChange={(e) => updateItem(section.id, item.id, { quantity: Number(e.target.value) })} aria-label={`Quantity, row ${iIdx + 1}`} className="input-shell w-full rounded-lg text-sm" />
                        </div>
                        <div>
                          <label className="text-xs text-[var(--text-muted)]">Unit</label>
                          <select value={item.unit} onChange={(e) => updateItem(section.id, item.id, { unit: e.target.value })} aria-label={`Unit, row ${iIdx + 1}`} className="input-shell w-full rounded-lg px-2 text-sm"><option value="">Select</option>{BOQ_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select>
                        </div>
                        <div>
                          <label className="text-xs text-[var(--text-muted)]">Rate</label>
                          <input
                            type="number"
                            inputMode="decimal"
                            onFocus={(e) => e.currentTarget.select()}
                            onWheel={(e) => e.currentTarget.blur()}
                            value={item.rate}
                            onChange={(e) => updateItem(section.id, item.id, { rate: Number(e.target.value) })}
                            onKeyDown={(e) => handleItemKeyDown(e, section.id, true)}
                            aria-label={`Rate, row ${iIdx + 1}`}
                            className="input-shell w-full rounded-lg text-sm"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end mt-2"><span className="text-sm font-semibold text-[var(--primary)]">{formatINR(calcItemAmount(item))}</span></div>
                      </>)}
                    </div>
                  ))}
                </div>
              )}

              {section.items.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5 px-4 py-3 text-center">
                  <p className="text-sm text-[var(--text-secondary)]">No items in this section yet.</p>
                  <AppButton variant="outline" onClick={() => addItem(section.id, true)} className="!min-h-8 !py-1 text-xs"><Plus className="h-4 w-4" /> Add Item</AppButton>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface-soft)] px-3 py-1.5">
                  <div className="flex items-center gap-1">
                  <button type="button" onClick={() => addItem(section.id, true)} className="inline-flex min-h-7 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
                    <Plus className="h-3.5 w-3.5" /> Add Item
                  </button>
                  <button type="button" onClick={() => addItem(section.id, true, 'note')} className="inline-flex min-h-7 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
                    <Plus className="h-3.5 w-3.5" /> Add Note
                  </button>
                  </div>
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">Section subtotal <span className="ml-1 text-sm font-bold tabular-nums text-[var(--text)]">{formatINR(calcSectionSubtotal(section))}</span></span>
                </div>
              )}
            </div>}
          </div>
        ))}

        {sections.length > 0 && (
          <div className="mt-3 rounded-xl border border-[var(--success-border)] bg-[var(--success-soft)] p-3 sm:p-4">
            <div className="ml-auto max-w-md space-y-1.5">
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)]">BOQ Subtotal</span>
                <span className="font-semibold tabular-nums text-[var(--text)]">{formatINR(commercial?.boqSubtotal ?? calcBOQSubtotal(sections))}</span>
              </div>
              {commercial && commercial.additionalCharges > 0 && (
                <div className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-[var(--text-secondary)]">Additional charges</span>
                  <span className="font-semibold tabular-nums text-[var(--text)]">{formatINR(commercial.additionalCharges)}</span>
                </div>
              )}
              {commercial && commercial.discountAmount > 0 && (
                <div className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-[var(--text-secondary)]">Discount</span>
                  <span className="font-semibold tabular-nums text-[var(--text)]">− {formatINR(commercial.discountAmount)}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="text-[var(--text-secondary)]">{quotation.tax.applicable ? `${quotation.tax.name || 'Tax'}${quotation.tax.rate ? ` (${quotation.tax.rate}%)` : ''}` : 'Taxes (not configured)'}</span>
                <span className="font-semibold tabular-nums text-[var(--text)]">{commercial ? formatINR(commercial.taxAmount) : '—'}</span>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-lg border border-[var(--success-border)] bg-white/70 px-3 py-2">
                <span className="text-base font-bold text-[var(--success-fg)]">Grand Total</span>
                <span className="text-lg font-bold tabular-nums text-[var(--success-fg)] sm:text-xl">{commercial ? formatINR(commercial.grandTotal) : 'Complete pricing to calculate'}</span>
              </div>
            </div>
          </div>
        )}
      </SectionCard>

      <ConfirmDialog open={!!deleteSectionId} title="Delete BOQ section?" message="This will permanently remove this section and all items inside it." danger confirmLabel="Delete section" onConfirm={() => deleteSectionId && deleteSection(deleteSectionId)} onCancel={() => setDeleteSectionId(null)} />
      <ConfirmDialog
        open={!!pendingSection}
        title="Similar section already exists"
        message={pendingSection && `This looks similar to the existing section "${pendingSection.similarTo}". Add "${pendingSection.title}" as a separate section anyway?`}
        confirmLabel="Add anyway"
        onConfirm={() => { if (pendingSection) insertSection(pendingSection.title); setPendingSection(null); }}
        onCancel={() => setPendingSection(null)}
      />
    </div>
  );
}
