import BrandLogo from '@/components/BrandLogo';
import { AppButton } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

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

  return (
    <div className="min-h-screen flex">
      <div className="hidden lg:flex lg:w-1/2 bg-[var(--navy)] relative overflow-hidden flex-col justify-between p-12">
        <div className="absolute inset-0 opacity-[0.04]" style={{ backgroundImage: 'repeating-linear-gradient(45deg, rgba(140,107,56,0.6) 0, rgba(140,107,56,0.6) 1px, transparent 1px, transparent 28px)' }} />
        <div className="relative z-10 flex flex-col gap-8">
          <div className="flex flex-col items-start">
            <button onClick={() => navigate('/')} aria-label="Back to home" className="cursor-pointer">
              <BrandLogo size="lg" onDark />
            </button>
            <p className="mt-3 text-xs font-semibold uppercase tracking-[0.24em] text-[var(--info-border)]">Construction Quotations & Business Documents</p>
          </div>
        </div>
        <div className="relative z-10 flex items-center justify-between text-sm text-[var(--border)] border-t border-white/10 pt-4 mt-8">
          <span>BuilderDocs v1.0</span>
          <span>© 2026 BuilderDocs</span>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-6 bg-[var(--surface-soft)]">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex flex-col items-center mb-8">
            <button onClick={() => navigate('/')} aria-label="Back to home" className="cursor-pointer">
              <BrandLogo size="lg" onDark={false} />
            </button>
          </div>
          <h2 className="text-2xl font-bold text-[var(--text)] mb-2">Reset Password</h2>
          <p className="text-sm text-[var(--text-muted)] mb-7">Choose a new password for your account.</p>

          {done ? (
            <AppButton onClick={() => navigate('/login')} className="w-full justify-center py-3 text-sm">
              Go to Sign In
            </AppButton>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {!token && (
                <p className="text-sm text-[var(--danger-fg)] bg-[var(--danger-soft)] border border-[var(--danger-border)] rounded-lg px-3 py-2">
                  This link is missing its reset token. Request a new one from the sign-in page.
                </p>
              )}
              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">New Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-10 pr-10 py-2.5 text-sm border border-[var(--border-strong)] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:border-[var(--primary)]"
                    placeholder="Enter new password"
                    minLength={8}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-white"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">Confirm New Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full pl-10 pr-3 py-2.5 text-sm border border-[var(--border-strong)] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:border-[var(--primary)]"
                    placeholder="Re-enter new password"
                    minLength={8}
                    required
                  />
                </div>
              </div>
              <AppButton type="submit" disabled={isSubmitting || !token} className="w-full justify-center py-3 text-sm">
                {isSubmitting ? 'Resetting…' : 'Reset Password'}
              </AppButton>
            </form>
          )}

          <div className="mt-4 text-sm text-[var(--text-muted)] text-center">
            <button type="button" onClick={() => navigate('/login')} className="text-[var(--primary)] hover:text-[var(--primary-hover)]">
              Back to sign in
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

