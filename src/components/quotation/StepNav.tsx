import { Check } from 'lucide-react';
import { type ReactNode } from 'react';

export interface StepDef {
  key: string;
  label: string;
}

interface Props {
  steps: StepDef[];
  current: number;
  onStepClick: (idx: number) => void;
  children: ReactNode;
  /** Optional panel shown beside the step content on large screens. */
  aside?: ReactNode;
}

export default function StepNav({ steps = [], current = 0, onStepClick = () => {}, children, aside }: Props) {
  // Nothing to show without steps (also keeps the standalone file preview from crashing).
  if (steps.length === 0) return <div className="quotation-step-body">{children}</div>;

  return (
    <div className="mb-6">
      <nav
        aria-label="Quotation steps"
        className="mb-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 shadow-[shadow:var(--shadow-card)] sm:px-6"
      >
        {/* Phones have no room for the labels, so say where the person is in words. */}
        <p className="mb-2 px-1 text-sm text-[var(--text-secondary)] sm:hidden">
          Step {current + 1} of {steps.length}:{' '}
          <span className="font-semibold text-[var(--text)]">{steps[current]?.label}</span>
        </p>

        <ol className="flex items-start">
          {steps.map((step, idx) => {
            const isActive = idx === current;
            const isDone = idx < current;
            return (
              <li key={step.key} className="relative flex min-w-0 flex-1 justify-center">
                {/* Connector from the previous step's circle to this one. */}
                {idx > 0 && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-[-50%] top-[19px] h-0.5 w-full ${idx <= current ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'}`}
                  />
                )}
                <button
                  type="button"
                  onClick={() => onStepClick(idx)}
                  aria-current={isActive ? 'step' : undefined}
                  aria-label={`Step ${idx + 1} of ${steps.length}: ${step.label}${isActive ? ', current step' : isDone ? ', completed' : ', upcoming'}`}
                  className="relative z-10 flex w-full min-w-0 flex-col items-center gap-1.5 rounded-lg px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] focus-visible:ring-offset-2"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-[13px] font-semibold transition-colors ${isActive
                      ? 'border-[var(--primary)] bg-[var(--primary)] text-white shadow-sm'
                      : isDone
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]'
                        : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-secondary)]'
                      }`}
                  >
                    {isDone ? <Check className="h-4 w-4" strokeWidth={3} /> : idx + 1}
                  </span>
                  <span
                    className={`hidden w-full truncate text-center text-xs sm:block ${isActive ? 'font-semibold text-[var(--text)]' : 'font-medium text-[var(--text-secondary)]'}`}
                  >
                    {step.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className={aside ? 'grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]' : undefined}>
        <div className="quotation-step-body min-w-0">{children}</div>
        {aside}
      </div>
    </div>
  );
}
