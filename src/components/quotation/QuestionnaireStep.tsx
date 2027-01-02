import { Field, Select, TextArea, TextInput } from '@/components/ui/Form';
import { useBuilder } from '@/context/BuilderContext';
import {
  Q_CEMENT_BRANDS,
  Q_CONCRETE_MIXES,
  Q_DOORS_TYPES,
  Q_FLOORING_BRANDS,
  Q_FLOORING_TYPES,
  Q_FOUNDATION_TYPES,
  Q_PAINT_BRANDS, Q_PAINT_TYPES,
  Q_PLUMBING_PIPES, Q_SANITARY_BRANDS,
  Q_STEEL_BRANDS, Q_STEEL_GRADES,
  Q_STRUCTURE_TYPES,
  Q_SWITCHES_BRANDS,
  Q_WALL_FINISHES,
  Q_WINDOWS_TYPES,
  Q_WIRING_BRANDS,
} from '@/lib/constants';
import type { Questionnaire } from '@/lib/models';
import { Boxes, Building2, Cable, Check, ChevronDown, DoorOpen, ListChecks, Paintbrush, type LucideIcon } from 'lucide-react';
import { useId, useState } from 'react';

function Collapsible({
  title, description, children, icon: Icon, filled, total, defaultOpen = false,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  icon: LucideIcon;
  filled: number;
  total: number;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const complete = filled === total;
  return (
    <section className={`overflow-hidden rounded-2xl border bg-[var(--surface)] transition-colors ${open ? 'border-[var(--primary)]/40 shadow-[shadow:var(--shadow-soft)]' : 'border-[var(--border)] hover:border-[var(--border-strong)]'}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className={`flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ring)] sm:px-5 ${open ? 'bg-[var(--primary-soft)]' : 'hover:bg-[var(--surface-soft)]'}`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${open ? 'bg-[var(--surface)] text-[var(--primary)]' : 'bg-[var(--surface-soft)] text-[var(--primary)]'}`}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-[var(--text)] sm:text-base">{title}</span>
            {description && <span className="mt-0.5 block text-xs leading-5 text-[var(--text-secondary)] sm:text-sm">{description}</span>}
          </span>
        </div>
        <span className="flex shrink-0 items-center gap-2">
          <span className={`hidden rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex ${complete ? 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success-fg)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'}`}>
            {filled}/{total} filled
          </span>
          {complete && <Check className="h-4 w-4 text-[var(--success)] sm:hidden" aria-label="All fields filled" />}
          <ChevronDown className={`h-5 w-5 text-[var(--text-secondary)] transition-transform ${open ? 'rotate-180 text-[var(--primary)]' : ''}`} aria-hidden="true" />
        </span>
      </button>
      {open && <div id={panelId} className="border-t border-[var(--border)] bg-[var(--surface)] px-4 pb-4 pt-3 sm:px-5">{children}</div>}
    </section>
  );
}

export default function QuestionnaireStep() {
  const { quotation, setQuotation } = useBuilder();
  if (!quotation) return null;

  const update = (patch: Partial<Questionnaire>) =>
    setQuotation((prev) => ({ ...prev, questionnaire: { ...prev.questionnaire, ...patch } }));
  const answered = (...values: string[]) => values.filter((value) => value.trim().length > 0).length;
  const q = quotation.questionnaire;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] px-4 py-3">
        <p className="text-sm text-[var(--text-secondary)]">
          Capture the client's material and finish preferences. These answers feed the
          Material &amp; Work Specifications section of the PDF. Leave any field blank if
          not applicable.
        </p>
      </div>

      <Collapsible
        title="Project & Structure"
        description="Structural system, foundation, and plot details"
        icon={Building2}
        filled={answered(q.structureType, q.foundationType, q.floorsPlanned, q.plotSize)}
        total={4}
        defaultOpen
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Structure Type">
            <Select value={quotation.questionnaire.structureType} onChange={(e) => update({ structureType: e.target.value })}>
              <option value="">— Select —</option>
              {Q_STRUCTURE_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Foundation Type">
            <Select value={quotation.questionnaire.foundationType} onChange={(e) => update({ foundationType: e.target.value })}>
              <option value="">— Select —</option>
              {Q_FOUNDATION_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Floors Planned">
            <TextInput value={quotation.questionnaire.floorsPlanned} onChange={(e) => update({ floorsPlanned: e.target.value })} placeholder="e.g. G+1" />
          </Field>
          <Field label="Plot Size">
            <TextInput value={quotation.questionnaire.plotSize} onChange={(e) => update({ plotSize: e.target.value })} placeholder="e.g. 30x40 ft" />
          </Field>
        </div>
      </Collapsible>

      <Collapsible title="Cement, Concrete & Steel" description="Core construction materials" icon={Boxes} filled={answered(q.cementBrand, q.concreteMix, q.steelBrand, q.steelGrade)} total={4}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Cement Brand">
            <Select value={quotation.questionnaire.cementBrand} onChange={(e) => update({ cementBrand: e.target.value })}>
              <option value="">— Select —</option>
              {Q_CEMENT_BRANDS.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Concrete Mix Grade">
            <Select value={quotation.questionnaire.concreteMix} onChange={(e) => update({ concreteMix: e.target.value })}>
              <option value="">— Select —</option>
              {Q_CONCRETE_MIXES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Steel Brand">
            <Select value={quotation.questionnaire.steelBrand} onChange={(e) => update({ steelBrand: e.target.value })}>
              <option value="">— Select —</option>
              {Q_STEEL_BRANDS.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Steel Grade">
            <Select value={quotation.questionnaire.steelGrade} onChange={(e) => update({ steelGrade: e.target.value })}>
              <option value="">— Select —</option>
              {Q_STEEL_GRADES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
        </div>
      </Collapsible>

      <Collapsible title="Flooring & Wall Finishes" description="Surface finishes and paint" icon={Paintbrush} filled={answered(q.flooringType, q.flooringBrand, q.wallFinish, q.paintBrand, q.paintType)} total={5}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Field label="Flooring Type">
            <Select value={quotation.questionnaire.flooringType} onChange={(e) => update({ flooringType: e.target.value })}>
              <option value="">— Select —</option>
              {Q_FLOORING_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Flooring Brand">
            <Select value={quotation.questionnaire.flooringBrand} onChange={(e) => update({ flooringBrand: e.target.value })}>
              <option value="">— Select —</option>
              {Q_FLOORING_BRANDS.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Wall Finish">
            <Select value={quotation.questionnaire.wallFinish} onChange={(e) => update({ wallFinish: e.target.value })}>
              <option value="">— Select —</option>
              {Q_WALL_FINISHES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Paint Brand">
            <Select value={quotation.questionnaire.paintBrand} onChange={(e) => update({ paintBrand: e.target.value })}>
              <option value="">— Select —</option>
              {Q_PAINT_BRANDS.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Paint Type">
            <Select value={quotation.questionnaire.paintType} onChange={(e) => update({ paintType: e.target.value })}>
              <option value="">— Select —</option>
              {Q_PAINT_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
        </div>
      </Collapsible>

      <Collapsible title="Doors & Windows" description="Door and window types" icon={DoorOpen} filled={answered(q.doorsType, q.windowsType)} total={2}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Doors Type">
            <Select value={quotation.questionnaire.doorsType} onChange={(e) => update({ doorsType: e.target.value })}>
              <option value="">— Select —</option>
              {Q_DOORS_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Windows Type">
            <Select value={quotation.questionnaire.windowsType} onChange={(e) => update({ windowsType: e.target.value })}>
              <option value="">— Select —</option>
              {Q_WINDOWS_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
        </div>
      </Collapsible>

      <Collapsible title="Electrical, Plumbing & Sanitary" description="Wiring, switches, pipes, and sanitaryware" icon={Cable} filled={answered(q.wiringBrand, q.switchesBrand, q.plumbingPipes, q.sanitaryBrand)} total={4}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Wiring Brand">
            <Select value={quotation.questionnaire.wiringBrand} onChange={(e) => update({ wiringBrand: e.target.value })}>
              <option value="">— Select —</option>
              {Q_WIRING_BRANDS.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Switches Brand">
            <Select value={quotation.questionnaire.switchesBrand} onChange={(e) => update({ switchesBrand: e.target.value })}>
              <option value="">— Select —</option>
              {Q_SWITCHES_BRANDS.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Plumbing Pipes">
            <Select value={quotation.questionnaire.plumbingPipes} onChange={(e) => update({ plumbingPipes: e.target.value })}>
              <option value="">— Select —</option>
              {Q_PLUMBING_PIPES.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Sanitaryware Brand">
            <Select value={quotation.questionnaire.sanitaryBrand} onChange={(e) => update({ sanitaryBrand: e.target.value })}>
              <option value="">— Select —</option>
              {Q_SANITARY_BRANDS.map((v) => <option key={v} value={v}>{v}</option>)}
            </Select>
          </Field>
        </div>
      </Collapsible>

      <Collapsible title="Additional Inclusions & Exclusions" description="Free-form notes beyond the standard checklist" icon={ListChecks} filled={answered(q.extraInclusions, q.extraExclusions)} total={2}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Extra Inclusions (one per line)">
            <TextArea rows={4} value={quotation.questionnaire.extraInclusions} onChange={(e) => update({ extraInclusions: e.target.value })} placeholder={"e.g. Modular kitchen fittings\nSolar water heater"} />
          </Field>
          <Field label="Extra Exclusions (one per line)">
            <TextArea rows={4} value={quotation.questionnaire.extraExclusions} onChange={(e) => update({ extraExclusions: e.target.value })} placeholder={"e.g. Furniture and appliances\nFalse ceiling in bedrooms"} />
          </Field>
        </div>
      </Collapsible>
    </div>
  );
}
