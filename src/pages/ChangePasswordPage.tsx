import BrandLogo from '@/components/BrandLogo';
import { AppButton } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';

export default function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // If the account doesn't actually require this, there's nothing to force —
  // send them back to their dashboard rather than showing a dead-end page.
  if (user && !user.mustChangePassword) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSignOut = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      push('error', 'New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      push('error', 'Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    const result = await changePassword(currentPassword, newPassword);
    setIsSubmitting(false);
    if (result.ok) {
      push('success', 'Password updated successfully.');
      navigate('/dashboard');
    } else {
      push('error', result.error || 'We could not update your password right now. Please verify your current password and try again.');
    }
  };

  return (
    <div className="min-h-screen flex">
      <div className="hidden lg:flex lg:w-1/2 bg-[var(--navy)] relative overflow-hidden flex-col justify-between p-12">
        <div className="absolute inset-0 opacity-[0.04]" style={{ backgroundImage: 'repeating-linear-gradient(45deg, rgba(140,107,56,0.6) 0, rgba(140,107,56,0.6) 1px, transparent 1px, transparent 28px)' }} />
        <div className="relative z-10 flex flex-col gap-8">
          <div className="flex flex-col items-start">
            <BrandLogo size="lg" onDark />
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
            <BrandLogo size="lg" onDark={false} />
          </div>
          <h2 className="text-2xl font-bold text-[var(--text)] mb-2">Set a New Password</h2>
          <p className="text-sm text-[var(--text-muted)] mb-7">
            Your account was set up by your company admin. Choose a new password to continue.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">Current (Temporary) Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full pl-10 pr-10 py-2.5 text-sm border border-[var(--border-strong)] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:border-[var(--primary)]"
                  placeholder="Password your admin gave you"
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
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">New Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)]" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full pl-10 pr-3 py-2.5 text-sm border border-[var(--border-strong)] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:border-[var(--primary)]"
                  placeholder="At least 8 characters"
                  minLength={8}
                  required
                />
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
            <AppButton type="submit" disabled={isSubmitting} className="w-full justify-center py-3 text-sm">
              {isSubmitting ? 'Updating…' : 'Set Password & Continue'}
            </AppButton>
          </form>

          <div className="mt-5 text-center">
            <button type="button" onClick={handleSignOut} className="text-sm text-[var(--text-secondary)] hover:text-[var(--text)]">
              Sign out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

