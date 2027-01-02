import BOQStep from '@/components/quotation/BOQStep';
import CommercialStep from '@/components/quotation/CommercialStep';
import PaymentStep from '@/components/quotation/PaymentStep';
import PdfPreviewModal from '@/components/quotation/PdfPreviewModal';
import PreviewStep from '@/components/quotation/PreviewStep';
import ProjectStep from '@/components/quotation/ProjectStep';
import QuestionnaireStep from '@/components/quotation/QuestionnaireStep';
import QuotationSummary from '@/components/quotation/QuotationSummary';
import SpecificationsStep from '@/components/quotation/SpecificationsStep';
import StepNav, { type StepDef } from '@/components/quotation/StepNav';
import TermsStep from '@/components/quotation/TermsStep';
import StatusBadge from '@/components/StatusBadge';
import { AppButton } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { BuilderProvider, useBuilder } from '@/context/BuilderContext';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { createRevisionDraft } from '@/services/document.service';
import { downloadQuotationPDF } from '@/lib/pdf';
import { validateQuotationForGeneration } from '@/lib/quotationValidation';
import { isQuotationExpired } from '@/lib/quotationStatus';
import { formatDate, formatTime } from '@/lib/utils';
import { AlertTriangle, ArrowLeft, ArrowRight, ChevronDown, Eye, FileDown, Loader2, Save } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

const steps: (StepDef & { sections: string[] })[] = [
  { key: 'customer', label: 'Customer & project', sections: ['project', 'questionnaire'] },
  { key: 'price', label: 'Items & price', sections: ['boq', 'commercial'] },
  { key: 'payment', label: 'Payment & terms', sections: ['payment', 'terms', 'specs'] },
  { key: 'preview', label: 'Check & PDF', sections: ['preview'] },
];

/** The step that holds a section ('boq', 'terms', ...), as named by the validation issues and the summary. */
const stepOfSection = (section: string) => steps.findIndex((step) => step.sections.includes(section));

/** A part most quotations do not need: closed until the person opens it. */
function OptionalSection({ id, title, hint, children }: { id: string; title: string; hint: string; children: ReactNode }) {
  return (
    <details id={id} className="group scroll-mt-20">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 shadow-[shadow:var(--shadow-card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:px-5 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-sm font-semibold text-[var(--text)]">{title} <span className="font-normal text-[var(--text-secondary)]">(optional)</span></span>
          <span className="block text-sm text-[var(--text-secondary)]">{hint}</span>
        </span>
        <ChevronDown className="h-5 w-5 shrink-0 text-[var(--text-secondary)] transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

function BuilderInner() {
  const [current, setCurrent] = useState(0);
  const [showPreview, setShowPreview] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [creatingRevision, setCreatingRevision] = useState(false);
  const navigate = useNavigate();
  const { push } = useToast();
  const { company } = useCompany();
  const { user } = useAuth();
  const { quotation, saveStatus, lastSaved, saveNow, isExisting, hasConflict, resolveConflict } = useBuilder();
  const validationIssues = useMemo(
    () => quotation && validationAttempted ? validateQuotationForGeneration(quotation) : [],
    [quotation, validationAttempted],
  );
  const saveStatusTone = saveStatus === 'error'
    ? 'bg-[var(--warning-soft)] text-[var(--warning-fg)]'
    : saveStatus === 'saved' || (saveStatus === 'idle' && lastSaved)
      ? 'bg-[var(--success-soft)] text-[var(--success-fg)]'
      : 'bg-[var(--surface-soft)] text-[var(--text-secondary)]';

  const saveLabel = saveStatus === 'saving'
    ? 'Saving…'
    : saveStatus === 'error'
      ? 'Needs attention'
      : lastSaved
        ? `Saved at ${formatTime(lastSaved)}`
        : 'Not saved yet';

  if (!quotation) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-[var(--text-subtle)]" /></div>;
  }

  const handleSaveDraft = () => {
    void saveNow();
  };

  const openStep = (index: number) => {
    setCurrent(Math.min(steps.length - 1, Math.max(0, index)));
    window.scrollTo({ top: 0 });
  };
  const previousStep = () => openStep(current - 1);
  const nextStep = () => openStep(current + 1);

  const prevLabel = steps[current - 1]?.label;
  const nextLabel = steps[current + 1]?.label;
  const goToStep = (section: string) => {
    const index = stepOfSection(section);
    if (index < 0) return;
    setCurrent(index);
    // The section exists only after its step is shown.
    window.setTimeout(() => document.getElementById(`quotation-${section}`)?.scrollIntoView({ block: 'start' }), 0);
  };

  const stepActions = () => (
    <div className="flex items-center justify-between gap-3">
      <AppButton variant="secondary" onClick={previousStep} disabled={current === 0}>
        <ArrowLeft className="h-4 w-4" />
        {prevLabel ? <span><span className="hidden sm:inline">Previous: </span>{prevLabel}</span> : 'Previous'}
      </AppButton>
      {current < steps.length - 1 ? (
        <AppButton variant="primary" onClick={nextStep}>
          <span><span className="hidden sm:inline">Next: </span>{nextLabel}</span> <ArrowRight className="h-4 w-4" />
        </AppButton>
      ) : (
        <AppButton variant="primary" onClick={handleGeneratePDF} loading={generating} loadingText="Generating…">
          <FileDown className="h-4 w-4" /> Generate PDF
        </AppButton>
      )}
    </div>
  );

  // An accepted quotation is locked: it is shown read-only and changes go into a revision.
  const locked = quotation?.status === 'ACCEPTED';

  const handleCreateRevision = async () => {
    if (!quotation || !company || !user || creatingRevision) return;
    setCreatingRevision(true);
    try {
      const result = await createRevisionDraft(quotation, company.companyId, user.id);
      if (!result.ok) {
        push('error', result.error);
        return;
      }
      push('success', 'Revision created. Make your changes here; the accepted quotation stays unchanged.');
      navigate(`/quotations/${result.id}/edit`);
    } finally {
      setCreatingRevision(false);
    }
  };

  const handlePreviewPDF = async () => {
    // Save first so the preview shows the server-assigned number and the latest edits.
    if (!locked) await saveNow();
    setShowPreview(true);
  };

  const handleGeneratePDF = async () => {
    if (!quotation || !company || !user || generating) return;
    const issues = validateQuotationForGeneration(quotation);
    if (issues.length > 0) {
      setValidationAttempted(true);
      openStep(stepOfSection(issues[0].step));
      return;
    }
    setValidationAttempted(false);
    if (locked) {
      downloadQuotationPDF(quotation, company.settings);
      push('success', 'PDF generated.');
      return;
    }
    setGenerating(true);
    try {
      const now = new Date().toISOString();
      // One save, applied before the PDF is produced. If it cannot be saved (for example because of a
      // version conflict) nothing is generated and the quotation is not marked as generated.
      // Only a Draft becomes Generated here. A Generated or Sent quotation keeps its status when its PDF is made again.
      const saved = await saveNow(quotation.status === 'DRAFT' ? { status: 'GENERATED', generatedAt: now } : { generatedAt: now });
      if (!saved) {
        // AutosaveController already surfaces the specific server error (including quota/conflict).
        // Leave the draft and its local recovery copy untouched when generation is rejected.
        return;
      }
      downloadQuotationPDF({ ...saved, updatedAt: now }, company.settings);
      push('success', quotation.status === 'DRAFT' ? 'PDF generated and quotation marked as generated.' : 'PDF generated.');
      navigate('/quotations');
    } catch (e) {
      push('error', 'We could not generate the PDF right now. Please try again.');
    } finally {
      setGenerating(false);
    }
  };

  const renderStep = () => {
    switch (steps[current].key) {
      case 'customer': return (
        <>
          <div id="quotation-project" className="scroll-mt-20"><ProjectStep /></div>
          <OptionalSection id="quotation-questionnaire" title="Customer requirements" hint="Questions about what the customer wants"><QuestionnaireStep /></OptionalSection>
        </>
      );
      case 'price': return (
        <>
          <div id="quotation-boq" className="scroll-mt-20"><BOQStep /></div>
          <div id="quotation-commercial" className="scroll-mt-20"><CommercialStep /></div>
        </>
      );
      case 'payment': return (
        <>
          <div id="quotation-payment" className="scroll-mt-20"><PaymentStep /></div>
          <div id="quotation-terms" className="scroll-mt-20"><TermsStep /></div>
          <OptionalSection id="quotation-specs" title="Specifications" hint="Materials, and what is included or not included"><SpecificationsStep /></OptionalSection>
        </>
      );
      case 'preview': return <PreviewStep />;
      default: return null;
    }
  };

  return (
    <div>
      {locked && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] p-4">
          <p className="text-sm text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text)]">This quotation has been accepted and is locked.</span>{' '}
            To change prices, scope or terms, create a revision. It gets its own number and the accepted quotation stays as it is.
          </p>
          <AppButton variant="primary" onClick={handleCreateRevision} loading={creatingRevision} loadingText="Creating…">Create revision</AppButton>
        </div>
      )}
      {quotation && isQuotationExpired(quotation.status, quotation.validUntil) && quotation.status !== 'EXPIRED' && (
        <p role="status" className="mb-3 text-sm text-[var(--warning-fg,var(--text-secondary))]">This quotation passed its valid-until date on {formatDate(quotation.validUntil)}. You can still edit it; extend the date to make it valid again.</p>
      )}
      {quotation?.status === 'SENT' && (
        <p role="status" className="mb-3 text-xs text-[var(--text-secondary)]">This quotation has already been sent. Changes will differ from what the customer has.</p>
      )}
      {(quotation?.revisionNumber ?? 1) > 1 && (
        <p className="mb-3 text-xs font-medium text-[var(--text-secondary)]">Revision {quotation?.revisionNumber} of an accepted quotation.</p>
      )}
      {hasConflict && (
        <div role="alert" className="mb-4 rounded-2xl border border-[var(--danger)] bg-[var(--danger-soft)] p-4">
          <p className="text-sm font-semibold text-[var(--danger-fg)]">This quotation was changed elsewhere.</p>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Autosave is paused and your latest edits are kept in this tab. Choose how to continue. A copy of your edits is also kept on this device.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <AppButton variant="secondary" onClick={() => void resolveConflict('reload')}>Load the latest version (replaces my edits here)</AppButton>
            <AppButton variant="primary" onClick={() => void resolveConflict('overwrite')}>Keep my edits and save over it</AppButton>
          </div>
        </div>
      )}
      {validationIssues.length > 0 && (
        <div role="alert" aria-live="assertive" className="mb-4 rounded-2xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger-fg)]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--danger-fg)]">Review these details before generating the PDF</p>
              <ul className="mt-2 space-y-1.5">
                {validationIssues.map((issue, index) => {
                  const targetStep = steps[stepOfSection(issue.step)];
                  return (
                    <li key={`${issue.step}-${index}`} className="flex flex-wrap items-center justify-between gap-2 text-sm text-[var(--text-secondary)]">
                      <span>{issue.message}</span>
                      {targetStep && (
                        <button
                          type="button"
                          onClick={() => goToStep(issue.step)}
                          className="shrink-0 rounded px-1 font-semibold text-[var(--primary)] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                        >
                          Review {targetStep.label}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => navigate('/quotations')}
            className="mb-1 inline-flex min-h-8 items-center gap-1.5 rounded-lg text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          >
            <ArrowLeft className="h-4 w-4" /> Quotations
          </button>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--text)]">
              {isExisting ? 'Edit Quotation' : 'New Quotation'}
            </h1>
            <span className="rounded-full bg-[var(--surface-soft)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[var(--text-secondary)]">
              {quotation.quotationNumber || 'Number assigned on first save'}
            </span>
            <StatusBadge status={quotation.status} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${saveStatusTone}`}
          >
            {saveStatus === 'saving' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {saveLabel}
          </span>
          <AppButton variant="secondary" onClick={handlePreviewPDF} className="!min-h-9 !py-1.5">
            <Eye className="h-4 w-4" /> Preview
          </AppButton>
          {!locked && (
            <AppButton onClick={handleSaveDraft} className="!min-h-9 !py-1.5">
              <Save className="h-4 w-4" /> Save draft
            </AppButton>
          )}
        </div>
      </div>

      <StepNav
        steps={steps}
        current={current}
        onStepClick={openStep}
        aside={current < steps.length - 1 ? <QuotationSummary onGoToStep={goToStep} /> : undefined}
      >
        <fieldset disabled={locked} className="min-w-0 space-y-6">{renderStep()}</fieldset>
      </StepNav>

      <div className="sticky bottom-0 z-20 -mx-4 mt-4 border-t border-[var(--border)] bg-[var(--bg)]/95 px-4 py-3 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:py-3 lg:backdrop-blur-none">
        {stepActions()}
      </div>

      {showPreview && company && (
        <PdfPreviewModal
          quotation={quotation}
          settings={company.settings}
          onClose={() => setShowPreview(false)}
        />
      )}
    </div>
  );
}

export default function QuotationBuilder() {
  return <BuilderProvider><BuilderInner /></BuilderProvider>;
}
