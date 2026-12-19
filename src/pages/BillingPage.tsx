import ConfirmDialog from '@/components/ConfirmDialog';
import { MaskedPrice } from '@/components/ui/MaskedPrice';
import { AppButton, PageHeader, PremiumCard } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { formatDate } from '@/lib/utils';
import {
  cancelSubscription,
  getSubscription,
  startCheckout,
  type SubscriptionSummary,
} from '@/services/subscription.service';
import { Check, CreditCard, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';

const PAID_FEATURES = [
  'Unlimited quotations',
  'All features included',
  'BOQ, specifications & payment schedules',
  'Professional PDF generation',
  'Customer management',
  'Company branding',
  'Cloud storage',
  'Multiple users',
];

export default function BillingPage() {
  const { company } = useCompany();
  const { push } = useToast();
  const [sub, setSub] = useState<SubscriptionSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'monthly' | 'yearly' | 'cancel' | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const canManage = company?.callerRole === 'owner' || company?.callerRole === 'admin';

  const refresh = async () => {
    setLoading(true);
    setSub(await getSubscription());
    setLoading(false);
  };

  useEffect(() => { void refresh(); }, [company?.companyId]);

  const handleUpgrade = async (billingCycle: 'monthly' | 'yearly') => {
    if (!canManage) return;
    setBusy(billingCycle);
    const result = await startCheckout(billingCycle, company?.settings.companyName || 'Your company');
    setBusy(null);
    if (result.ok) {
      push('success', 'Payment successful — you’re now on the BuilderDocs plan.');
      void refresh();
    } else if (result.error && result.error !== 'Payment cancelled.') {
      push('error', result.error || 'We could not complete the payment right now. Please try again.');
    }
  };

  const handleCancel = async () => {
    if (!canManage) return;
    setConfirmCancel(false);
    setBusy('cancel');
    const result = await cancelSubscription();
    setBusy(null);
    if (result.ok) {
      push('success', 'Subscription cancelled. You\u2019re back on the free plan.');
      void refresh();
    } else {
      push('error', result.error || 'We could not cancel the subscription right now. Please try again.');
    }
  };

  if (loading) {
    return <div className="rounded-2xl border border-[var(--border)] bg-white p-10 text-center text-sm text-[var(--text-muted)] shadow-[0_6px_18px_rgba(15,23,42,0.03)]">Loading plan details…</div>;
  }

  const isPaid = sub?.plan === 'paid' && sub.status === 'active';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Plan & Subscription"
        description="Manage your company’s BuilderDocs plan and renewal status."
      />

      <PremiumCard className="p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[var(--text)]">
            {isPaid ? 'BuilderDocs Plan' : 'Free Plan'}
          </h2>
          {isPaid && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft)] px-2.5 py-1 text-xs font-medium text-[var(--success-fg)]">
              <Zap className="h-3.5 w-3.5" /> Active
            </span>
          )}
        </div>

        {isPaid ? (
          <>
            <p className="text-sm text-[var(--text-muted)]">
              Billed {sub?.billingCycle === 'yearly' ? 'yearly' : 'monthly'}
              {sub?.currentPeriodEnd ? ` \u2014 renews ${formatDate(sub.currentPeriodEnd)}` : ''}. Unlimited quotations.
            </p>
            {canManage && (
              <AppButton variant="ghost" onClick={() => setConfirmCancel(true)} disabled={busy === 'cancel'} className="mt-4 text-[var(--danger-fg)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-fg)]">
                {busy === 'cancel' ? 'Cancelling…' : 'Cancel subscription'}
              </AppButton>
            )}
          </>
        ) : (
          <p className="text-sm text-[var(--text-muted)]">
            {sub ? `${sub.used} of ${sub.limit} quotations used this month.` : 'Up to 3 quotations per month.'}
            {' '}Paid plans with unlimited quotations are coming soon.
          </p>
        )}
      </PremiumCard>

      {!isPaid && (
        <div className="rounded-2xl border border-[var(--info-border)] bg-[#EAF0F4] p-6 shadow-[0_6px_18px_rgba(15,23,42,0.03)]">
          <h2 className="text-base font-semibold text-[var(--text)] mb-1">BuilderDocs Pro is coming soon</h2>
          <p className="text-sm text-[var(--text-muted)] mb-5">The price will be revealed soon.</p>
          <ul className="space-y-2 mb-6">
            {PAID_FEATURES.map((f) => (
              <li key={f} className="flex items-center gap-2.5 text-sm text-[var(--text-secondary)]">
                <Check className="w-4 h-4 text-[var(--primary)] shrink-0" /> {f}
              </li>
            ))}
          </ul>

          {!canManage ? (
            <p className="text-sm text-slate-400">Only a company owner or admin can change the plan.</p>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row">
              {/* Upgrades are switched off until paid plans launch. Remove `disabled` on both buttons to turn them back on. */}
              <AppButton onClick={() => handleUpgrade('monthly')} disabled className="flex-1 justify-center">
                <CreditCard className="h-4 w-4" /> {busy === 'monthly' ? 'Opening…' : <><MaskedPrice /> / month</>}
              </AppButton>
              <AppButton variant="secondary" onClick={() => handleUpgrade('yearly')} disabled className="flex-1 justify-center border-[var(--info-border)] bg-[var(--primary-soft)] text-[var(--primary-fg)] hover:bg-[var(--primary-soft)]">
                <CreditCard className="h-4 w-4" /> {busy === 'yearly' ? 'Opening…' : <><MaskedPrice pattern="✕,✕✕✕" /> / year</>}
              </AppButton>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmCancel}
        title="Cancel Subscription?"
        message="You'll immediately lose unlimited quotations and drop to the free plan's 3-per-month limit. This takes effect right away, not at the end of your billing period."
        danger
        confirmLabel="Cancel Subscription"
        onConfirm={handleCancel}
        onCancel={() => setConfirmCancel(false)}
      />
    </div>
  );
}

