import BrandLogo from '@/components/BrandLogo';
import { AppButton } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { acceptInvestorInvitation, getInvestorInvitationPreview, type InvestorInvitationPreview } from '@/services/projectCost.service';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

export default function InvestorInvitePage() {
  const { token = '' } = useParams();
  const { user, loading: authLoading, refreshUser, logout } = useAuth();
  const navigate = useNavigate();
  const [preview, setPreview] = useState<InvestorInvitationPreview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const attemptedFor = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void getInvestorInvitationPreview(token).then((result) => {
      if (!active) return;
      if (result.ok) setPreview(result.data);
      else setError(result.error);
      setLoading(false);
    });
    return () => { active = false; };
  }, [token]);

  // Once the visitor is signed in, accept straight away. A failed attempt is shown, not retried in a loop.
  useEffect(() => {
    if (!preview || !user || authLoading || attemptedFor.current === user.id) return;
    attemptedFor.current = user.id;
    setAccepting(true);
    void acceptInvestorInvitation(token).then(async (result) => {
      if (!result.ok) {
        setError(result.error);
        setAccepting(false);
        return;
      }
      // The account may have just become a customer or investor, so reload it before opening the portal.
      await refreshUser();
      navigate(result.data.kind === 'client' ? '/client-dashboard' : '/investor-dashboard', { replace: true });
    });
  }, [preview, user, authLoading, token, refreshUser, navigate]);

  const goToLogin = (register: boolean) => navigate(register ? '/login?mode=register' : '/login', { state: { from: { pathname: `/invite/${token}` } } });
  const useAnotherAccount = async () => {
    attemptedFor.current = null;
    setError('');
    await logout();
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] p-6">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm">
        <BrandLogo />
        <h1 className="mt-6 text-xl font-semibold text-[var(--text)]">{preview?.kind === 'client' ? 'Your project' : preview ? 'Investor invitation' : 'Invitation'}</h1>
        {loading || authLoading ? (
          <p className="mt-3 text-sm text-[var(--text-muted)]">Checking your invitation...</p>
        ) : !preview ? (
          <p className="mt-3 text-sm text-[var(--text-secondary)]">{error || 'This invitation is invalid or has expired.'} Ask the company to send you a new invitation.</p>
        ) : (
          <>
            <p className="mt-3 text-sm text-[var(--text-secondary)]">
              You have been invited to follow <span className="font-medium text-[var(--text)]">{preview.projectName}</span>{preview.kind === 'client' ? '. You can see the work progress, updates and your payments.' : ' as an investor.'}
            </p>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">
              Sign up or sign in with the email this invitation was sent to: <span className="font-medium text-[var(--text)]">{preview.maskedEmail}</span>
            </p>
            {error ? <p className="mt-3 text-sm text-[var(--danger)]">{error}</p> : null}
            <div className="mt-5">
              {user ? (
                accepting ? (
                  <p className="text-sm text-[var(--text-muted)]">Accepting the invitation as {user.email}...</p>
                ) : (
                  <AppButton variant="secondary" onClick={() => void useAnotherAccount()}>Sign in with a different account</AppButton>
                )
              ) : (
                <div className="flex flex-wrap gap-2">
                  <AppButton variant="primary" onClick={() => goToLogin(true)}>Create account</AppButton>
                  <AppButton variant="secondary" onClick={() => goToLogin(false)}>Sign in</AppButton>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
