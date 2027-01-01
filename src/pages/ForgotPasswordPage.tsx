import { AuthBrandMessage, AuthCard, AuthError, AuthField, AuthShell, authFocusOutline } from '@/components/auth/AuthShell';
import { AppButton } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { Mail, MailCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';

export default function ForgotPasswordPage() {
  const { resetPassword } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState((location.state as { email?: string } | null)?.email ?? '');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setSending(true);
    const result = await resetPassword(email.trim());
    setSending(false);
    if (result.ok) setSent(true);
    else setError(result.error ?? 'Could not send the link. Please try again.');
  };

  const back = <Link to="/login" className={`rounded font-semibold text-[var(--primary-fg)] transition-colors hover:text-[var(--primary)] ${authFocusOutline}`}>Back to sign in</Link>;

  return (
    <AuthShell aside={<AuthBrandMessage compact />}>
      <AuthCard>
        {sent ? (
          <div className="text-center">
            <MailCheck className="mx-auto h-12 w-12 text-[var(--success-fg)]" aria-hidden />
            <h1 className="bd-head mt-4 text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-[var(--text)]">Check your email</h1>
            <p className="mt-2 text-[15px] leading-6 text-[var(--text-secondary)]">If {email.trim()} has an account, we sent a link to it. The link works for 1 hour. Look in the spam folder too.</p>
            <p className="mt-6 text-sm">{back}</p>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <h1 className="bd-head text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-[var(--text)]">Forgot your password?</h1>
              <p className="mt-2 text-[15px] leading-6 text-[var(--text-secondary)]">Enter your email. We send you a link to choose a new one.</p>
            </div>
            {error && <AuthError>{error}</AuthError>}
            <form onSubmit={handleSubmit} className="space-y-4">
              <AuthField id="email" label="Email address" icon={Mail} type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required placeholder="you@company.com" />
              <AppButton type="submit" loading={sending} loadingText="Sending…" className="bd-btn-gold mt-2 min-h-[48px] w-full justify-center rounded-[10px] py-3 text-[15px] font-semibold">Send link</AppButton>
            </form>
            <p className="mt-5 text-center text-sm text-[var(--text-secondary)]">Staff member? Your company owner can also give you a new password on the Team page.</p>
            <p className="mt-3 text-center text-sm">{back}</p>
          </>
        )}
      </AuthCard>
    </AuthShell>
  );
}
