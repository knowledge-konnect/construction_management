import { AuthCard, AuthError, AuthField, AuthPasswordField, AuthShell, PasswordStrengthMeter, authFocusOutline } from '@/components/auth/AuthShell';
import { AppButton } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { normalizeSelectedPlan, writeSelectedPlan } from '@/lib/selectedPlan';
import { getSafeRedirectPath } from '@/lib/utils';
import type { AuthUser } from '@/services/auth.service';
import { Mail, UserRound } from 'lucide-react';
import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

// Only the email address is remembered, and only if the person ticks the box. Never the password.
const REMEMBERED_EMAIL_KEY = 'builderdocs-remembered-email';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readRememberedEmail(): string {
    try {
        return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) ?? '';
    } catch {
        return '';
    }
}

function writeRememberedEmail(email: string | null) {
    try {
        if (email) window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
        else window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    } catch {
        /* storage unavailable (private mode): signing in still works */
    }
}

type FieldName = 'fullName' | 'email' | 'password' | 'confirmPassword';
const FIELD_IDS: Record<FieldName, string> = { fullName: 'full-name', email: 'email', password: 'password', confirmPassword: 'confirm-password' };

function destinationFor(user: AuthUser): string {
    if (user.mustChangePassword) return '/change-password';
    if (user.role === 'client') return '/client-dashboard';
    if (user.role === 'investor') return '/investor-dashboard';
    return '/dashboard';
}

export default function LoginPage() {
    const { user, login, register } = useAuth();
    const { push } = useToast();
    const location = useLocation();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const isRegister = searchParams.get('mode') === 'register';
    const plan = normalizeSelectedPlan(searchParams.get('plan'));

    const [fullName, setFullName] = useState('');
    const [email, setEmail] = useState(() => (isRegister || typeof window === 'undefined' ? '' : readRememberedEmail()));
    const [rememberEmail, setRememberEmail] = useState(() => typeof window !== 'undefined' && readRememberedEmail() !== '');
    const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);

    useEffect(() => {
        document.title = `${isRegister ? 'Create account' : 'Sign in'} · BuilderDocs`;
    }, [isRegister]);

    if (user) {
        return <Navigate to={getSafeRedirectPath(location, destinationFor(user))} replace />;
    }

    const setMode = (registerMode: boolean) => {
        const next = new URLSearchParams(searchParams);
        if (registerMode) next.set('mode', 'register');
        else next.delete('mode');
        // Don't carry a typed password or an old error into the other form.
        setPassword('');
        setConfirmPassword('');
        setShowPassword(false);
        setFormError(null);
        setTouched({});
        // Keep the page the visitor came from (for example an investor invitation) when switching between sign in and sign up.
        setSearchParams(next, { state: location.state });
    };

    const errors: Record<FieldName, string> = {
        fullName: isRegister && !fullName.trim() ? 'Enter your name.' : '',
        email: !email.trim() ? 'Enter your email address.' : !EMAIL_PATTERN.test(email.trim()) ? 'Enter a valid email address, like you@company.com.' : '',
        password: !password ? 'Enter your password.' : password.length < 8 ? 'Password must be at least 8 characters.' : '',
        confirmPassword: !isRegister ? '' : !confirmPassword ? 'Re-enter your password.' : confirmPassword !== password ? 'Passwords do not match.' : '',
    };
    const shown = (field: FieldName) => (touched[field] ? errors[field] : '');
    const markTouched = (field: FieldName) => setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setFormError(null);
        const firstInvalid = (Object.keys(errors) as FieldName[]).find((field) => errors[field]);
        if (firstInvalid) {
            setTouched({ fullName: true, email: true, password: true, confirmPassword: true });
            document.getElementById(FIELD_IDS[firstInvalid])?.focus();
            return;
        }

        setIsSubmitting(true);
        const result = isRegister
            ? await register(email.trim(), password, fullName.trim())
            : await login(email.trim(), password);
        setIsSubmitting(false);

        if (!result.ok || !result.user) {
            setFormError(result.error || (isRegister ? 'Could not create your account.' : 'Could not sign in.'));
            return;
        }

        if (isRegister) {
            // Remember a plan picked before sign-up so company setup can mention it.
            writeSelectedPlan(plan);
            // Someone who registered to accept an investor invitation goes back to it, not to company setup.
            const returnTo = getSafeRedirectPath(location, '');
            if (returnTo.startsWith('/invite/')) {
                push('success', 'Your account is ready. Accept the invitation to continue.');
                navigate(returnTo, { replace: true });
                return;
            }
            push('success', 'Your account is ready. Set up your company to continue.');
            navigate('/company-setup', { replace: true });
            return;
        }

        writeRememberedEmail(rememberEmail ? email.trim() : null);
        navigate(getSafeRedirectPath(location, destinationFor(result.user)), { replace: true });
    };

    const passwordsMismatch = isRegister && confirmPassword.length > 0 && password !== confirmPassword;
    const passwordsMatch = isRegister && confirmPassword.length > 0 && password === confirmPassword;

    // Left/Right arrow keys move between the two tabs, as on a standard tab list.
    const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const nextIsRegister = event.key === 'ArrowRight';
        if (nextIsRegister !== isRegister) setMode(nextIsRegister);
        document.getElementById(nextIsRegister ? 'tab-register' : 'tab-signin')?.focus();
    };

    return (
        <AuthShell variant={isRegister ? 'build' : 'built'}>
            <AuthCard compact={isRegister}>
                <div role="tablist" aria-label="Sign in or create an account" className={`${isRegister ? 'mb-4' : 'mb-7'} grid grid-cols-2 gap-1 rounded-[10px] bg-[var(--surface-muted)] p-1 text-sm font-semibold`}>
                    {([false, true] as const).map((registerMode) => {
                        const selected = isRegister === registerMode;
                        return (
                            <button
                                key={String(registerMode)}
                                id={registerMode ? 'tab-register' : 'tab-signin'}
                                role="tab"
                                type="button"
                                aria-selected={selected}
                                aria-controls="auth-panel"
                                tabIndex={selected ? 0 : -1}
                                onClick={() => !selected && setMode(registerMode)}
                                onKeyDown={handleTabKeyDown}
                                className={`rounded-[7px] px-3 py-2 transition-colors ${authFocusOutline} ${selected ? 'bg-white text-[var(--text)] shadow-sm' : 'text-[var(--text-secondary)] hover:text-[var(--text)]'}`}
                            >
                                {registerMode ? 'Create account' : 'Sign in'}
                            </button>
                        );
                    })}
                </div>

                {/* Re-keyed on mode so the form fades in when switching, instead of snapping. */}
                <div id="auth-panel" role="tabpanel" aria-labelledby={isRegister ? 'tab-register' : 'tab-signin'} key={isRegister ? 'register' : 'signin'} className="bd-page-enter">
                <div className={isRegister ? 'mb-3.5' : 'mb-6'}>
                    <h2 className="bd-head text-[26px] font-extrabold leading-tight tracking-[-0.025em] text-[var(--text)]">
                        {isRegister ? 'Create your account' : 'Welcome back'}
                    </h2>
                    <p className={`mt-1 text-sm leading-6 text-[var(--text-secondary)] ${isRegister ? '[@media(min-width:1024px)_and_(max-height:780px)]:hidden' : ''}`}>
                        {isRegister ? 'Start with a free account and set up your company.' : 'Sign in to continue to your construction business.'}
                    </p>
                </div>

                {plan && isRegister && (
                    <div className="mb-4 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3.5 py-2.5 text-[13px] leading-5 text-[var(--text-secondary)]">
                        Selected plan: <strong className="text-[var(--text)]">{plan}</strong>. Account signup starts on the free plan; paid checkout is not available yet.
                    </div>
                )}

                {formError && <AuthError>{formError}</AuthError>}

                <form onSubmit={handleSubmit} noValidate className={isRegister ? 'space-y-3' : 'space-y-4'}>
                    {isRegister && (
                        <AuthField
                            id="full-name"
                            label="Full name"
                            icon={UserRound}
                            compact
                            type="text"
                            autoComplete="name"
                            value={fullName}
                            onChange={(event) => setFullName(event.target.value)}
                            onBlur={() => markTouched('fullName')}
                            error={shown('fullName')}
                            required
                            placeholder="Your name"
                        />
                    )}

                    <AuthField
                        id="email"
                        label="Email address"
                        icon={Mail}
                        compact={isRegister}
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        onBlur={() => markTouched('email')}
                        error={shown('email')}
                        required
                        placeholder="you@company.com"
                    />

                    <div className={isRegister ? 'space-y-3' : ''}>
                        <AuthPasswordField
                            id="password"
                            label="Password"
                            compact={isRegister}
                            visible={showPassword}
                            onToggleVisible={() => setShowPassword((visible) => !visible)}
                            autoComplete={isRegister ? 'new-password' : 'current-password'}
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            onBlur={() => markTouched('password')}
                            error={shown('password')}
                            required
                            placeholder={isRegister ? '8+ characters' : 'Enter your password'}
                            hint={isRegister ? 'At least 8 characters' : undefined}
                        />

                        {isRegister && (
                            <AuthPasswordField
                                id="confirm-password"
                                label="Confirm password"
                                compact
                                visible={showPassword}
                                autoComplete="new-password"
                                value={confirmPassword}
                                onChange={(event) => setConfirmPassword(event.target.value)}
                                onBlur={() => markTouched('confirmPassword')}
                                error={shown('confirmPassword')}
                                required
                                placeholder="Re-enter password"
                                hint={passwordsMismatch ? 'Passwords do not match yet' : passwordsMatch ? 'Passwords match' : undefined}
                                hintTone={passwordsMismatch ? 'warn' : 'ok'}
                            />
                        )}
                    </div>

                    {isRegister ? (
                        <PasswordStrengthMeter password={password} />
                    ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[var(--text)]">
                            <input
                                type="checkbox"
                                checked={rememberEmail}
                                onChange={(event) => setRememberEmail(event.target.checked)}
                                className={`h-4 w-4 rounded accent-[var(--primary)] ${authFocusOutline}`}
                            />
                            Remember my email on this device
                        </label>
                        <Link to="/forgot-password" state={{ email: email.trim() }} className={`rounded text-sm font-semibold text-[var(--primary-fg)] hover:text-[var(--primary)] ${authFocusOutline}`}>Forgot password?</Link>
                        </div>
                    )}

                    <AppButton
                        type="submit"
                        loading={isSubmitting}
                        loadingText={isRegister ? 'Creating account…' : 'Signing in…'}
                        className="bd-btn-gold mt-3 min-h-[48px] w-full justify-center rounded-[10px] py-3 text-[15px] font-semibold"
                    >
                        {isRegister ? 'Create free account' : 'Sign in'}
                    </AppButton>
                    {isRegister && <p className="text-center text-xs text-[var(--text-secondary)]">Free plan. No card needed.</p>}
                </form>
                </div>
            </AuthCard>

            <p className={`${isRegister ? 'mt-3' : 'mt-4'} text-center text-xs leading-5 text-[var(--text-secondary)]`}>{isRegister ? 'By creating an account, you agree to the' : 'See our'} <Link to="/terms" className="font-semibold underline">Terms</Link> and <Link to="/privacy" className="font-semibold underline">Privacy policy</Link>.</p>
        </AuthShell>
    );
}
