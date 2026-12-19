import { AuthBrandMessage, AuthCard, AuthError, AuthPasswordField, AuthShell, authFocusOutline } from '@/components/auth/AuthShell';
import { AppButton } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

export default function ResetPasswordPage() {
  const { confirmPasswordReset } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      push('error', 'This reset link is missing its token. Request a new one from the sign-in page.');
      return;
    }
    if (password.length < 8) {
      push('error', 'Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      push('error', 'Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    const result = await confirmPasswordReset(token, password);
    setIsSubmitting(false);
    if (result.ok) {
      setDone(true);
      push('success', 'Password updated. Please sign in with your new password.');
    } else {
      push('error', result.error || 'We could not reset your password. The link may have expired, so please request a new reset link.');
    }
  };

  const mismatch = confirmPassword.length > 0 && password !== confirmPassword;

  return (
    <AuthShell aside={<AuthBrandMessage compact />}>
      <AuthCard>
        {done ? (
          <div className="text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-700" aria-hidden />
            <h1 className="bd-head mt-4 text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-[var(--text)]">Password updated</h1>
            <p className="mt-2 text-[15px] leading-6 text-[var(--text-secondary)]">You can now sign in with your new password.</p>
            <AppButton onClick={() => navigate('/login')} className="bd-btn-gold mt-6 min-h-[48px] w-full justify-center rounded-[10px] py-3 text-[15px] font-semibold">
              Go to sign in
            </AppButton>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <h1 className="bd-head text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-[var(--text)]">Reset your password</h1>
              <p className="mt-2 text-[15px] leading-6 text-[var(--text-secondary)]">Choose a new password for your account.</p>
            </div>

            {!token && <AuthError>This link is missing its reset token. Request a new one from the sign-in page.</AuthError>}

            <form onSubmit={handleSubmit} className="space-y-4">
              <AuthPasswordField
                id="new-password"
                label="New password"
                visible={showPassword}
                onToggleVisible={() => setShowPassword((visible) => !visible)}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                required
                placeholder="Enter new password"
                hint="At least 8 characters"
              />
              <AuthPasswordField
                id="confirm-new-password"
                label="Confirm new password"
                visible={showPassword}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={8}
                required
                placeholder="Re-enter new password"
                aria-invalid={mismatch}
                hint={mismatch ? 'Passwords do not match yet' : undefined}
                hintTone="warn"
              />
              <AppButton
                type="submit"
                loading={isSubmitting}
                loadingText="Resetting…"
                disabled={!token}
                className="bd-btn-gold mt-2 min-h-[48px] w-full justify-center rounded-[10px] py-3 text-[15px] font-semibold"
              >
                Reset password
              </AppButton>
            </form>

            <p className="mt-5 text-center text-sm">
              <Link to="/login" className={`rounded font-semibold text-[var(--primary-fg)] transition-colors hover:text-[var(--primary)] ${authFocusOutline}`}>
                Back to sign in
              </Link>
            </p>
          </>
        )}
      </AuthCard>
    </AuthShell>
  );
}
