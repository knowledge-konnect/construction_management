import BrandLogo from '@/components/BrandLogo';
import { AppButton } from '@/components/ui/DesignSystem';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { getSafeRedirectPath } from '@/lib/utils';
import type { AuthUser } from '@/services/auth.service';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, UserRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

/* Scoped to .bd-login so nothing leaks into the rest of the app. */
const loginStyles = `
@import url('https://fonts.googleapis.com/css2?family=Manrope:wght@700;800&display=swap');

.bd-login .bd-head { font-family: 'Manrope', var(--font-sans, ui-sans-serif), system-ui, sans-serif; }

.bd-login .bd-btn-gold {
  background-image: linear-gradient(180deg, #946F3A 0%, #7A5C2E 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.25), 0 10px 24px rgba(0,0,0,.25);
  color: #fff;
}
.bd-login .bd-btn-gold:hover:not(:disabled) { filter: brightness(1.08); }

/* Keep browser autofill dark instead of yellow/blue */
.bd-login input:-webkit-autofill,
.bd-login input:-webkit-autofill:hover,
.bd-login input:-webkit-autofill:focus {
  -webkit-box-shadow: 0 0 0 1000px #1B2830 inset;
  -webkit-text-fill-color: #fff;
  caret-color: #fff;
}
`;

const pageBackground =
    'radial-gradient(60% 70% at 100% 0%, rgba(176,138,78,0.30), transparent 60%), radial-gradient(55% 60% at 0% 100%, rgba(140,107,56,0.24), transparent 60%), linear-gradient(135deg, #172127 0%, #1E2A32 55%, #141C21 100%)';

const panelPoints = [
    'Convert approved quotations into projects',
    'Track expenses, supplier dues, and collections',
    'Share the right project view with customers',
];

const inputBase =
    'w-full rounded-xl border border-white/30 bg-[#172127]/60 text-sm text-white outline-none transition placeholder:text-[#A9B4BB] focus:border-[#D9B877] focus:ring-2 focus:ring-[#D9B877]/40';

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
    const plan = searchParams.get('plan');
    // Register has more fields, so it uses slightly shorter fields and tighter spacing to avoid page scroll.
    const inputClass = `${inputBase} ${isRegister ? 'min-h-[42px] py-2.5' : 'min-h-[46px] py-3'}`;

    const [fullName, setFullName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);

    if (user) {
        return <Navigate to={getSafeRedirectPath(location, destinationFor(user))} replace />;
    }

    const setMode = (registerMode: boolean) => {
        const next = new URLSearchParams(searchParams);
        if (registerMode) next.set('mode', 'register');
        else next.delete('mode');
        setSearchParams(next);
    };

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (isRegister && password !== confirmPassword) {
            push('error', 'Passwords do not match.');
            return;
        }
        if (password.length < 8) {
            push('error', 'Password must be at least 8 characters.');
            return;
        }

        setIsSubmitting(true);
        const result = isRegister
            ? await register(email.trim(), password, fullName.trim())
            : await login(email.trim(), password);
        setIsSubmitting(false);

        if (!result.ok || !result.user) {
            push('error', result.error || (isRegister ? 'Could not create your account.' : 'Could not sign in.'));
            return;
        }

        if (isRegister) {
            push('success', 'Your account is ready. Set up your company to continue.');
            navigate('/company-setup', { replace: true });
            return;
        }

        navigate(getSafeRedirectPath(location, destinationFor(result.user)), { replace: true });
    };

    return (
        <main className="bd-login min-h-screen text-white" style={{ background: pageBackground }}>
            <style>{loginStyles}</style>

            <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-6 sm:px-8 lg:px-10">
                <header className="flex items-center justify-between">
                    <Link to="/" aria-label="BuilderDocs home" className="inline-flex rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D9B877]">
                        <BrandLogo size="md" onDark />
                    </Link>
                    <Link to="/" className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-[#C9D1D6] transition-colors hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D9B877]">
                        <ArrowLeft className="h-4 w-4" aria-hidden /> Back to home
                    </Link>
                </header>

                <div className="flex flex-1 flex-col justify-center gap-6 py-6 sm:gap-10 lg:flex-row lg:items-center lg:justify-between lg:gap-16 lg:py-4">
                    {/* Branding */}
                    <section className="lg:max-w-[540px]">
                        <h1 className="bd-head text-3xl font-extrabold leading-[1.08] tracking-[-0.03em] sm:text-5xl lg:text-6xl">
                            Build Better.
                            <span className="block text-[#D9B877]">Manage Smarter.</span>
                        </h1>
                        <p className={`mt-5 max-w-md text-base leading-7 text-[#D8DEE2] lg:text-lg lg:leading-8 ${isRegister ? 'hidden sm:block' : ''}`}>
                            Manage projects, track construction progress, handle quotations and billing — all in one place.
                        </p>
                        <ul className="mt-9 hidden flex-col gap-3.5 text-[15px] text-[#E8ECEE] lg:flex">
                            {panelPoints.map((point) => (
                                <li key={point} className="flex items-center gap-3">
                                    <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-[#D9B877]" aria-hidden />
                                    {point}
                                </li>
                            ))}
                        </ul>
                    </section>

                    {/* Authentication */}
                    <section className="mx-auto w-full max-w-[480px] lg:mx-0">
                        <div className={`rounded-3xl border border-white/15 bg-white/[0.07] shadow-[0_24px_60px_rgba(0,0,0,0.3)] backdrop-blur-xl ${isRegister ? 'p-5 sm:p-8' : 'p-6 sm:p-10'}`}>
                            <div className={isRegister ? 'mb-5' : 'mb-7'}>
                                <h2 className="bd-head text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-white">
                                    {isRegister ? 'Create your account' : 'Welcome back'}
                                </h2>
                                <p className="mt-2 text-[15px] leading-6 text-[#C9D1D6]">
                                    {isRegister ? 'Start with a free account and set up your company workspace.' : 'Sign in to continue to your construction workspace.'}
                                </p>
                            </div>

                            {plan && isRegister && (
                                <div className="mb-4 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-[13px] leading-5 text-[#D8DEE2]">
                                    Selected plan: <strong className="text-white">{plan}</strong>. Account signup starts on the free plan; paid checkout is not available yet.
                                </div>
                            )}

                            <form onSubmit={handleSubmit} className={isRegister ? 'space-y-3' : 'space-y-4'}>
                                {isRegister && (
                                    <div>
                                        <label htmlFor="full-name" className="mb-1.5 block text-sm font-medium text-[#E8ECEE]">Full name</label>
                                        <div className="relative">
                                            <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#D9B877]" aria-hidden />
                                            <input
                                                id="full-name"
                                                type="text"
                                                autoComplete="name"
                                                value={fullName}
                                                onChange={(event) => setFullName(event.target.value)}
                                                required
                                                className={`${inputClass} pl-10 pr-3`}
                                                placeholder="Your name"
                                            />
                                        </div>
                                    </div>
                                )}

                                <div>
                                    <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-[#E8ECEE]">Email address</label>
                                    <div className="relative">
                                        <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#D9B877]" aria-hidden />
                                        <input
                                            id="email"
                                            type="email"
                                            autoComplete="email"
                                            value={email}
                                            onChange={(event) => setEmail(event.target.value)}
                                            required
                                            className={`${inputClass} pl-10 pr-3`}
                                            placeholder="you@company.com"
                                        />
                                    </div>
                                </div>

                                <div className={isRegister ? 'grid gap-3 sm:grid-cols-2' : ''}>
                                    <div>
                                        <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-[#E8ECEE]">Password</label>
                                        <div className="relative">
                                            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#D9B877]" aria-hidden />
                                            <input
                                                id="password"
                                                type={showPassword ? 'text' : 'password'}
                                                autoComplete={isRegister ? 'new-password' : 'current-password'}
                                                value={password}
                                                onChange={(event) => setPassword(event.target.value)}
                                                minLength={8}
                                                required
                                                className={`${inputClass} pl-10 pr-12`}
                                                placeholder={isRegister ? '8+ characters' : 'Enter your password'}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword((visible) => !visible)}
                                                className="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#D9B877] transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D9B877]"
                                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                                            >
                                                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                            </button>
                                        </div>
                                    </div>

                                    {isRegister && (
                                        <div>
                                            <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-medium text-[#E8ECEE]">Confirm password</label>
                                            <div className="relative">
                                                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#D9B877]" aria-hidden />
                                                <input
                                                    id="confirm-password"
                                                    type={showPassword ? 'text' : 'password'}
                                                    autoComplete="new-password"
                                                    value={confirmPassword}
                                                    onChange={(event) => setConfirmPassword(event.target.value)}
                                                    minLength={8}
                                                    required
                                                    className={`${inputClass} pl-10 pr-3`}
                                                    placeholder="Re-enter password"
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <AppButton
                                    type="submit"
                                    loading={isSubmitting}
                                    loadingText={isRegister ? 'Creating account…' : 'Signing in…'}
                                    className="bd-btn-gold mt-3 min-h-[50px] w-full justify-center rounded-xl py-3"
                                >
                                    {isRegister ? 'Create account' : 'Sign in'}
                                </AppButton>
                            </form>

                            <p className="mt-5 text-center text-sm text-[#C9D1D6]">
                                {isRegister ? 'Already have an account?' : 'New to BuilderDocs?'}{' '}
                                <button
                                    type="button"
                                    onClick={() => setMode(!isRegister)}
                                    className="rounded font-semibold text-[#D9B877] transition-colors hover:text-[#EBD29F] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#D9B877]"
                                >
                                    {isRegister ? 'Sign in' : 'Create an account'}
                                </button>
                            </p>
                        </div>

                        <p className="mt-4 text-center text-xs leading-5 text-[#A9B4BB] [@media(max-height:760px)]:hidden">By continuing, you agree to use BuilderDocs responsibly and keep your account credentials secure.</p>
                    </section>
                </div>
            </div>
        </main>
    );
}
