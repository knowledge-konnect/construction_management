import ConfirmDialog from '@/components/ConfirmDialog';
import QuotationTable from '@/components/QuotationTable';
import { SkeletonLoader } from '@/components/loading/Loaders';
import { AppButton, PageHeader } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import type { Quotation } from '@/lib/models';
import { listDocumentsWithSource } from '@/services/document.service';
import { getSubscription, type SubscriptionSummary } from '@/services/subscription.service';
import { Plus, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

export default function QuotationsPage() {
  const navigate = useNavigate();
  const { company } = useCompany();
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [loading, setLoading] = useState(true);
  const [sub, setSub] = useState<SubscriptionSummary | null>(null);
  const [showingCachedData, setShowingCachedData] = useState(false);

  const [acceptedId, setAcceptedId] = useState<string | null>(null);

  const refresh = async () => {
    if (!company) return;
    setLoading(true);
    const result = await listDocumentsWithSource(company.companyId);
    setQuotations(result.quotations);
    setShowingCachedData(result.source === 'cache');
    setLoading(false);
    setSub(await getSubscription());
  };

  useEffect(() => { void refresh(); }, [company]);

  const limitReached = sub?.plan === 'free' && sub.remaining === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quotations"
        compact={false}
        description={
          <>
            <p className="text-base">Manage customer quotations and project proposals.</p>
            {sub?.plan === 'free' && !limitReached && (
              <p className="mt-3 text-sm">{sub.used} of {sub.limit} quotations used this month.</p>
            )}
          </>
        }
        actions={
          <AppButton onClick={() => navigate('/quotations/new')}>
            <Plus className="h-4 w-4" />
            New Quotation
          </AppButton>
        }
      />

      {showingCachedData && (
        <div role="status" className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3 text-sm text-[var(--warning-fg)]">
          The server could not be reached. These quotations are from this device's local recovery cache and may be out of date.
        </div>
      )}

      {sub?.plan === 'free' && limitReached && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3 text-sm text-[var(--warning-fg)]">
          <span>You've reached your {sub.limit} generated quotation limit this month. You can still create and save drafts; generating another quotation will be available when the limit resets.</span>
          <button onClick={() => navigate('/billing')} className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--primary)] hover:text-[var(--primary-hover)]">
            <Zap className="h-3.5 w-3.5" /> Upgrade
          </button>
        </div>
      )}

      {loading ? (
        <SkeletonLoader variant="table" rows={8} />
      ) : (
        <QuotationTable quotations={quotations} onRefresh={refresh} onAccepted={setAcceptedId} canCreate />
      )}

      <ConfirmDialog
        open={!!acceptedId}
        title="Create the project now?"
        message="The customer, amount and payment plan come from this quotation. Then you can ask for the advance."
        confirmLabel="Create project"
        cancelLabel="Later"
        onConfirm={() => navigate(`/projects/new?quotationId=${acceptedId}`)}
        onCancel={() => setAcceptedId(null)}
      />
    </div>
  );
}
