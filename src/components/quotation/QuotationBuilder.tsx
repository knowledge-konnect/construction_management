import BOQStep from '@/components/quotation/BOQStep';
import CommercialStep from '@/components/quotation/CommercialStep';
import PaymentStep from '@/components/quotation/PaymentStep';
import PdfPreviewModal from '@/components/quotation/PdfPreviewModal';
import PreviewStep from '@/components/quotation/PreviewStep';
import ProjectStep from '@/components/quotation/ProjectStep';
import QuestionnaireStep from '@/components/quotation/QuestionnaireStep';
import SpecificationsStep from '@/components/quotation/SpecificationsStep';
import StepNav, { type StepDef } from '@/components/quotation/StepNav';
import TermsStep from '@/components/quotation/TermsStep';
import { AppButton } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { BuilderProvider, useBuilder } from '@/context/BuilderContext';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { downloadQuotationPDF } from '@/lib/pdf';
import { formatTime } from '@/lib/utils';
import { ArrowLeft, ArrowRight, Eye, FileDown, Loader2, Save } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const steps: StepDef[] = [
  { key: 'project', label: 'Project' },
  { key: 'questionnaire', label: 'Requirements' },
  { key: 'boq', label: 'BOQ' },
  { key: 'specs', label: 'Specifications' },
  { key: 'commercial', label: 'Commercial' },
  { key: 'payment', label: 'Payment' },
  { key: 'terms', label: 'Terms' },
  { key: 'preview', label: 'Preview' },
];

function BuilderInner() {
  const [current, setCurrent] = useState(0);
  const [showPreview, setShowPreview] = useState(false);
  const [generating, setGenerating] = useState(false);
  const navigate = useNavigate();
  const { push } = useToast();
  const { company } = useCompany();
  const { user } = useAuth();
  const { quotation, saveStatus, lastSaved, saveNow, isExisting, hasConflict, resolveConflict } = useBuilder();

  if (!quotation) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-[var(--text-subtle)]" /></div>;
  }

  const handleSaveDraft = () => {
    void saveNow();
  };

  const handlePreviewPDF = () => {
    void saveNow();
    setShowPreview(true);
  };

  const handleGeneratePDF = async () => {
    if (!quotation || !company || !user || generating) return;
    setGenerating(true);
    try {
      const now = new Date().toISOString();
      // One save, applied before the PDF is produced. If it cannot be saved (for example because of a
      // version conflict) nothing is generated and the quotation is not marked as generated.
      const saved = await saveNow({ status: 'GENERATED', generatedAt: now });
      if (!saved) {
        push('error', 'The quotation could not be saved, so the PDF was not generated. Your changes are still in this tab.');
        return;
      }
      downloadQuotationPDF({ ...saved, updatedAt: now }, company.settings);
      push('success', 'PDF generated and quotation marked as generated.');
      navigate('/quotations');
    } catch (e) {
      push('error', 'We could not generate the PDF right now. Please try again.');
    } finally {
      setGenerating(false);
    }
  };

  const renderStep = () => {
    switch (steps[current].key) {
      case 'project': return <ProjectStep />;
      case 'questionnaire': return <QuestionnaireStep />;
      case 'boq': return <BOQStep />;
      case 'specs': return <SpecificationsStep />;
      case 'commercial': return <CommercialStep />;
      case 'payment': return <PaymentStep />;
      case 'terms': return <TermsStep />;
      case 'preview': return <PreviewStep />;
      default: return null;
    }
  };

  return (
    <div>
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
      <div className="mb-4 rounded-2xl border border-[var(--border)] bg-[linear-gradient(135deg,#F8FAFC_0%,#EFF4FF_100%)] p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--text)]">Keep the quotation flow moving</p>
            <p className="mt-1 text-sm text-[var(--text-muted)]">Save your draft at any time. Generate the PDF once the project details and commercial values are ready.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-[var(--info-border)] bg-white px-3 py-1 text-xs font-semibold text-[var(--primary)]">
              {quotation.status === 'DRAFT' ? 'Draft' : 'In progress'}
            </span>
            <span className="rounded-full bg-[var(--success-soft)] px-3 py-1 text-xs font-semibold text-[var(--success-fg)]">
              {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? 'Saved' : saveStatus === 'error' ? 'Needs attention' : 'Ready to save'}
            </span>
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white p-4 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-[var(--text)]">{isExisting ? 'Edit Quotation' : 'New Quotation'}</h1>
          <p className="text-sm text-[var(--text-muted)]">
            {quotation.quotationNumber}
            {lastSaved && (
              <span className="ml-3">
                {saveStatus === 'saving' ? <span className="text-[var(--warning-fg)]">Saving…</span>
                  : saveStatus === 'saved' ? <span className="text-[var(--success-fg)]">Saved</span>
                    : saveStatus === 'error' ? <span className="text-[var(--danger-fg)]">Save error</span>
                      : <span>Saved at {formatTime(lastSaved)}</span>}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => navigate(-1)} className="px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text)]">Back to List</button>
          <AppButton variant="secondary" onClick={handleSaveDraft}>
            <Save className="w-4 h-4" /> Save Draft
          </AppButton>
          {current === steps.length - 1 && (
            <>
              <AppButton variant="secondary" onClick={handlePreviewPDF}>
                <Eye className="w-4 h-4" /> Preview
              </AppButton>
              <AppButton variant="primary" onClick={handleGeneratePDF} loading={generating} loadingText="Generating…">
                <FileDown className="w-4 h-4" /> Generate PDF
              </AppButton>
            </>
          )}
        </div>
      </div>

      <StepNav steps={steps} current={current} onStepClick={setCurrent}>{renderStep()}</StepNav>

      <div className="mt-6 flex items-center justify-between border-t border-[var(--border)] pt-4">
        <button onClick={() => setCurrent((c) => Math.max(0, c - 1))} disabled={current === 0} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text)] disabled:opacity-40"><ArrowLeft className="w-4 h-4" /> Previous</button>
        {current < steps.length - 1 ? (
          <AppButton variant="primary" onClick={() => setCurrent((c) => Math.min(steps.length - 1, c + 1))}>Next <ArrowRight className="w-4 h-4" /></AppButton>
        ) : (
          <div className="flex items-center gap-2">
            <AppButton variant="secondary" onClick={handlePreviewPDF}>
              <Eye className="w-4 h-4" /> Preview
            </AppButton>
            <AppButton variant="primary" onClick={handleGeneratePDF} loading={generating} loadingText="Generating…">
              <FileDown className="w-4 h-4" /> Generate PDF
            </AppButton>
          </div>
        )}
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
