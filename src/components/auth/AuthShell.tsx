import { AlertCircle, ArrowLeft, Building2, Lock, Share2, ShieldCheck, type LucideIcon } from 'lucide-react';
import { type InputHTMLAttributes, type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';

/* Shared look for the public sign-in, sign-up and password-reset pages: a navy brand panel beside a cream form
   panel. Scoped to .bd-login so nothing leaks into the rest of the app. */
const authStyles = `
.bd-login .bd-head { font-family: 'Manrope', var(--font-sans, ui-sans-serif), system-ui, sans-serif; }

.bd-login .bd-btn-gold {
  background-image: linear-gradient(180deg, #98733C 0%, #82622F 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 1px 2px rgba(60,44,18,.25), 0 6px 14px -6px rgba(122,92,46,.45);
  color: #fff;
  letter-spacing: .01em;
  transition: filter .15s ease, transform .15s ease, box-shadow .15s ease;
}
.bd-login .bd-btn-gold:hover:not(:disabled) { filter: brightness(1.06); box-shadow: inset 0 1px 0 rgba(255,255,255,.2), 0 1px 2px rgba(60,44,18,.25), 0 10px 18px -8px rgba(122,92,46,.55); }
.bd-login .bd-btn-gold:active:not(:disabled) { transform: translateY(1px); filter: brightness(.97); }

/* Blueprint sheet: a fine 40px grid, a stronger line every 200px, and small registration crosses where the strong lines meet.
   It fades out toward the bottom right so the building scene and the text sit on calm navy. */
.bd-login .bd-blueprint {
  background-image:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cpath d='M0 0H200M0 0V200' stroke='%23C9A15B' stroke-opacity='.13' fill='none'/%3E%3Cpath d='M-6 0H6M0 -6V6' stroke='%23D9B877' stroke-opacity='.55' fill='none'/%3E%3C/svg%3E"),
    linear-gradient(to right, rgba(201,161,91,.045) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(201,161,91,.045) 1px, transparent 1px);
  background-size: 200px 200px, 40px 40px, 40px 40px;
  background-position: -1px -1px, -1px -1px, -1px -1px;
  -webkit-mask-image: radial-gradient(ellipse 85% 75% at 18% 18%, #000 25%, transparent 100%);
  mask-image: radial-gradient(ellipse 85% 75% at 18% 18%, #000 25%, transparent 100%);
}

/* The buildings fade in one after the other, then their windows light up floor by floor.
   The base styles below are the finished scene; each animation only describes how it arrives (fill-mode backwards). */
@keyframes bd-site-fade { from { opacity: 0; } }
@keyframes bd-site-glow { 0%, 100% { opacity: 1; } 50% { opacity: .3; } }
@keyframes bd-site-rule { from { transform: scaleX(0); } }

.bd-login .bd-site-fill { animation: bd-site-fade 1s ease-out var(--d, 1.6s) backwards; }
.bd-login .bd-site-win { animation: bd-site-fade .6s ease-out var(--d, 2.4s) backwards; }
.bd-login .bd-site-glow { animation: bd-site-glow 6s ease-in-out var(--d, 0s) infinite; }
.bd-login .bd-site-rule { transform-origin: left; animation: bd-site-rule 1.4s ease-out both; }

/* Sign-in shows the finished site straight away (only a gentle fade-in and the slow window glow). */
.bd-login .bd-site-built .bd-site-fill,
.bd-login .bd-site-built .bd-site-win { animation: none; }
.bd-login .bd-site-built { animation: bd-site-fade .8s ease-out both; }

@media (prefers-reduced-motion: reduce) {
  .bd-login .bd-site-glow, .bd-login .bd-site-rule { animation: none; }
}

/* Autofill stays white instead of yellow/blue */
.bd-login input:-webkit-autofill,
.bd-login input:-webkit-autofill:hover,
.bd-login input:-webkit-autofill:focus {
  -webkit-box-shadow: 0 0 0 1000px #fff inset;
  -webkit-text-fill-color: #1E2A32;
  caret-color: #1E2A32;
}
`;

const panelBackground =
    'radial-gradient(70% 60% at 100% 0%, rgba(176,138,78,0.22), transparent 60%), linear-gradient(160deg, #172127 0%, #1E2A32 60%, #141C21 100%)';

const focusOutlineDark = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D9B877]';
export const authFocusOutline = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]';

/** Brand mark for the auth pages: the building-and-document logo beside the wordmark. */
function AuthLogo() {
    return (
        <span className="inline-flex items-center gap-2.5">
            <img src="/builderdocs-mark-on-dark.svg" alt="" className="h-9 w-9 shrink-0" aria-hidden />
            <span className="bd-head text-[1.4rem] font-extrabold leading-none tracking-[-0.03em] text-white">
                Builder<span className="text-[#D9B877]">Docs</span>
            </span>
        </span>
    );
}

/** `build` plays the construction sequence (sign-up: a new project starting). `built` shows the finished site (sign-in). */
export function AuthShell({ aside, variant = 'built', children }: { aside?: ReactNode; variant?: 'build' | 'built'; children: ReactNode }) {
    return (
        <div className="bd-login min-h-screen bg-[var(--bg)] text-[var(--text)] lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(440px,0.9fr)]">
            <style>{authStyles}</style>
            <a
                href="#auth-form"
                className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[var(--text)] focus:shadow-lg"
            >
                Skip to the form
            </a>

            {/* Brand panel */}
            <aside className="relative overflow-hidden text-white" style={{ background: panelBackground }}>
                <div className="bd-blueprint pointer-events-none absolute inset-0" aria-hidden />
                {/* Phones: the panel is just a slim bar, so a thin gold line draws under it instead. */}
                <span className="bd-site-rule pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-[#D9B877] via-[#D9B877]/50 to-transparent lg:hidden" aria-hidden />
                <div className="relative flex h-full flex-col px-5 py-4 sm:px-8 lg:min-h-screen lg:px-12 lg:py-8">
                    <header className="flex items-center justify-between">
                        <Link to="/" aria-label="BuilderDocs home" className={`inline-flex rounded-lg ${focusOutlineDark}`}>
                            <AuthLogo />
                        </Link>
                        <Link to="/" aria-label="Back to home" className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-[#C9D1D6] transition-colors hover:text-white ${focusOutlineDark}`}>
                            <ArrowLeft className="h-4 w-4" aria-hidden /> <span className="whitespace-nowrap">Back<span className="hidden sm:inline"> to home</span></span>
                        </Link>
                    </header>
                    <div className="hidden flex-1 flex-col justify-center py-8 lg:flex">{aside ?? <AuthBrandMessage />}</div>
                    <AuthSite key={variant} built={variant === 'built'} />
                </div>
            </aside>

            {/* Form panel */}
            <main id="auth-form" tabIndex={-1} className="flex items-start justify-center px-5 py-8 outline-none sm:px-8 lg:min-h-screen lg:items-center lg:py-4">
                <div className="w-full max-w-[440px]">{children}</div>
            </main>
        </div>
    );
}

/* ---- Decorative scene ---- */

// Three buildings at dusk, the same picture as the mobile app's login page. Each wall is flat and slanted, so two of them make a corner.
type SiteWall = { x: number; y: number; width: number; height: number; slant: number; shade: [string, string]; cols: number; rows: number; window: [number, number]; step: [number, number]; from: [number, number]; lit: string; dark: string };
const SITE_WALLS: SiteWall[] = [
    { x: 66, y: 110, width: 52, height: 200, slant: -0.3, shade: ['#52656F', '#2C3941'], cols: 2, rows: 4, window: [14, 16], step: [21, 30], from: [9, 20], lit: '#F0D7A6', dark: '#73858E' },
    { x: 118, y: 94.4, width: 30, height: 200, slant: 0.35, shade: ['#2C3941', '#172127'], cols: 1, rows: 4, window: [13, 16], step: [20, 30], from: [9, 20], lit: '#C9A15B', dark: '#40515B' },
    { x: 228, y: 96, width: 40, height: 204, slant: -0.3, shade: ['#946F3A', '#5F4723'], cols: 1, rows: 4, window: [14, 17], step: [22, 31], from: [20, 22], lit: '#F3DCAE', dark: '#5F4723' },
    { x: 268, y: 84, width: 54, height: 210, slant: 0.35, shade: ['#E6C588', '#A97F43'], cols: 2, rows: 4, window: [15, 17], step: [23, 31], from: [9, 22], lit: '#FFF7E4', dark: '#73572D' },
    { x: 142, y: 50, width: 54, height: 266, slant: -0.35, shade: ['#FFFFFF', '#F3E6CC'], cols: 2, rows: 6, window: [15, 17], step: [23, 31], from: [9, 22], lit: '#C9A15B', dark: '#33454F' },
    { x: 196, y: 31.1, width: 42, height: 266, slant: 0.4, shade: ['#E3D2AE', '#C4AC7C'], cols: 2, rows: 6, window: [12, 17], step: [18, 31], from: [6, 22], lit: '#8C6B38', dark: '#33454F' },
];
const SITE_TREES = [{ x: 40, size: 0.95 }, { x: 346, size: 0.85 }];

/** Takes the space left under the words, and is left out on a short window. */
function AuthSite({ built }: { built: boolean }) {
    return (
        <div className="pointer-events-none -mb-8 hidden min-h-0 flex-[0_1_260px] justify-end lg:flex [@media(max-height:740px)]:lg:hidden" aria-hidden>
            <svg viewBox="0 20 390 230" className={`h-full min-h-0 w-auto overflow-visible ${built ? 'bd-site-built' : ''}`}>
                <defs>
                    <radialGradient id="bd-site-dusk">
                        <stop offset="0" stopColor="#F0D7A6" stopOpacity={0.55} />
                        <stop offset="1" stopColor="#C9A15B" stopOpacity={0} />
                    </radialGradient>
                    {SITE_WALLS.map(({ shade: [top, bottom] }, wi) => (
                        <linearGradient key={wi} id={`bd-site-wall-${wi}`} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0" stopColor={top} />
                            <stop offset="1" stopColor={bottom} />
                        </linearGradient>
                    ))}
                </defs>
                <ellipse cx={195} cy={250} rx={270} ry={150} fill="url(#bd-site-dusk)" />

                {/* The buildings arrive one after the other, then their windows light up from the ground. */}
                {SITE_WALLS.map(({ x, y, width, height, slant, cols, rows, window: [w, h], step, from, lit, dark }, wi) => {
                    const start = 0.3 + Math.floor(wi / 2) * 0.5;
                    return (
                        <g key={wi} transform={`matrix(1 ${slant} 0 1 ${x} ${y})`}>
                            <path d={`M0 0H${width}V${height}H0Z`} className="bd-site-fill" fill={`url(#bd-site-wall-${wi})`} style={{ ['--d' as string]: `${start}s` }} />
                            {Array.from({ length: cols * rows }, (_, i) => {
                                const col = i % cols;
                                const row = Math.floor(i / cols);
                                const on = (row * 2 + col * 3) % 5 < 3;
                                const glows = on && (row * 3 + col + wi) % 5 === 0;
                                return (
                                    <g key={i} className="bd-site-win" style={{ ['--d' as string]: `${start + 1 + (rows - 1 - row) * 0.12}s` }}>
                                        <rect
                                            x={from[0] + col * step[0]}
                                            y={from[1] + row * step[1]}
                                            width={w}
                                            height={h}
                                            fill={on ? lit : dark}
                                            className={glows ? 'bd-site-glow' : undefined}
                                            style={glows ? { ['--d' as string]: `${(built ? 0.4 : 4) + (row + col) * 0.7}s` } : undefined}
                                        />
                                    </g>
                                );
                            })}
                        </g>
                    );
                })}
                {SITE_TREES.map(({ x, size }) => (
                    <g key={x} transform={`translate(${x} 250) scale(${size})`}>
                        <path d="M0 0V-26" stroke="#73572D" strokeWidth={4} />
                        <circle cy={-36} r={16} fill="#226C4E" />
                        <path d="M0 -52A16 16 0 0 1 0 -20Z" fill="#2E8561" />
                    </g>
                ))}
            </svg>
        </div>
    );
}

/** Headline and verified points shown in the brand panel (desktop only). */
export function AuthBrandMessage({ compact = false }: { compact?: boolean }) {
    return (
        <div className="max-w-[600px]">
            <h1 className={`bd-head font-extrabold leading-[1.08] tracking-[-0.03em] ${compact ? 'text-4xl' : 'text-[2.6rem] xl:text-5xl'}`}>
                Manage Your Construction
                <span className="block text-[#D9B877]">Business in One Place.</span>
            </h1>
            <p className="mt-5 max-w-md text-base leading-7 text-[#D8DEE2] xl:text-lg xl:leading-8">
                Prepare quotations, run projects, record expenses and payments, and see what customers owe you and what you owe suppliers.
            </p>
            <AuthTrustPoints />
        </div>
    );
}

const trustPoints: { icon: LucideIcon; text: string }[] = [
    { icon: Building2, text: 'Each company’s data is kept separate from every other company’s' },
    { icon: Share2, text: 'Customers and investors see only the projects you share with them' },
    { icon: ShieldCheck, text: 'Passwords are stored hashed, never as plain text' },
];

export function AuthTrustPoints() {
    return (
        <ul className="mt-10 space-y-4 text-[15px] text-[#E8ECEE]">
            {trustPoints.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-start gap-3">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#D9B877]" aria-hidden />
                    {text}
                </li>
            ))}
        </ul>
    );
}

export function AuthCard({ compact = false, children }: { compact?: boolean; children: ReactNode }) {
    return (
        <div className={`rounded-2xl border border-[var(--border)] bg-white p-6 shadow-[0_1px_2px_rgba(30,42,50,0.05),0_16px_36px_-12px_rgba(30,42,50,0.14)] ${compact ? 'sm:p-6' : 'sm:p-9'}`}>
            {children}
        </div>
    );
}

export function AuthError({ children }: { children: ReactNode }) {
    return (
        <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-sm leading-5 text-[var(--danger-fg)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{children}</span>
        </div>
    );
}

type AuthFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
    id: string;
    label: string;
    icon: LucideIcon;
    compact?: boolean;
    trailing?: ReactNode;
    hint?: ReactNode;
    hintTone?: 'muted' | 'warn' | 'ok';
    /** Validation message. Replaces the hint and marks the field invalid. */
    error?: string;
};

const hintTones = { muted: 'text-[var(--text-secondary)]', warn: 'text-[var(--warning-fg)]', ok: 'text-[var(--success-fg,#166534)]' };

export function AuthField({ id, label, icon: Icon, compact = false, trailing, hint, hintTone = 'muted', error, className = '', ...input }: AuthFieldProps) {
    const message = error || hint;
    return (
        <div>
            <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-[var(--text)]">{label}</label>
            <div className="relative">
                <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden />
                <input
                    {...input}
                    id={id}
                    aria-invalid={error ? true : input['aria-invalid']}
                    aria-describedby={message ? `${id}-hint` : undefined}
                    className={`w-full rounded-[10px] border border-[var(--border-strong)] bg-white pl-10 ${trailing ? 'pr-[4.25rem]' : 'pr-3'} text-sm text-[var(--text)] shadow-[inset_0_1px_2px_rgba(30,42,50,0.04)] outline-none transition placeholder:text-[var(--text-muted)] hover:border-[#B9B2A2] focus:border-[var(--primary)] focus:ring-[3px] focus:ring-[rgba(140,107,56,0.22)] aria-[invalid=true]:border-[var(--danger)] aria-[invalid=true]:focus:ring-[rgba(181,71,71,0.2)] ${compact ? 'min-h-[42px] py-2' : 'min-h-[48px] py-3'} ${className}`}
                />
                {trailing}
            </div>
            {message && <p id={`${id}-hint`} className={`mt-1.5 text-xs leading-4 ${error ? 'text-[var(--danger-fg)]' : hintTones[hintTone]}`}>{message}</p>}
        </div>
    );
}

/** Password input with an optional Show/Hide button and a Caps Lock warning. */
export function AuthPasswordField({
    visible,
    onToggleVisible,
    hint,
    hintTone,
    onBlur,
    ...props
}: Omit<AuthFieldProps, 'icon' | 'type' | 'trailing'> & { visible: boolean; onToggleVisible?: () => void }) {
    const [capsLock, setCapsLock] = useState(false);

    return (
        <AuthField
            {...props}
            icon={Lock}
            type={visible ? 'text' : 'password'}
            onKeyUp={(event) => setCapsLock(event.getModifierState('CapsLock'))}
            onBlur={(event) => {
                setCapsLock(false);
                onBlur?.(event);
            }}
            hint={capsLock ? 'Caps Lock is on' : hint}
            hintTone={capsLock ? 'warn' : hintTone}
            trailing={
                onToggleVisible && (
                    <button
                        type="button"
                        onClick={onToggleVisible}
                        className={`absolute right-1.5 top-1/2 inline-flex h-9 -translate-y-1/2 items-center justify-center rounded-lg px-2.5 text-xs font-semibold text-[var(--primary-fg)] transition-colors hover:bg-[var(--surface-muted)] ${authFocusOutline}`}
                        aria-label={visible ? 'Hide password' : 'Show password'}
                        aria-pressed={visible}
                    >
                        {visible ? 'Hide' : 'Show'}
                    </button>
                )
            }
        />
    );
}

/* ---- Password strength: a guide only. Sign-up still just requires 8+ characters. ---- */

type PasswordStrength = 'weak' | 'fair' | 'strong';

const COMMON_PASSWORDS = ['password', 'password1', '12345678', '123456789', '1234567890', 'qwertyui', 'qwerty123', 'iloveyou', 'abcd1234', '11111111', 'builder123'];

function getPasswordStrength(password: string): PasswordStrength {
    if (password.length < 8 || COMMON_PASSWORDS.includes(password.toLowerCase())) return 'weak';
    const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
    if (kinds < 2) return 'weak';
    if (password.length >= 12 || (password.length >= 10 && kinds >= 3)) return 'strong';
    return 'fair';
}

const strengthStyle = {
    weak: { label: 'Weak', bars: 1, color: 'bg-[var(--danger)]', text: 'text-[var(--danger-fg)]' },
    fair: { label: 'Fair', bars: 2, color: 'bg-amber-500', text: 'text-[var(--warning-fg)]' },
    strong: { label: 'Strong', bars: 3, color: 'bg-emerald-600', text: 'text-emerald-700' },
} as const;

export function PasswordStrengthMeter({ password }: { password: string }) {
    if (!password) return null;
    const strength = getPasswordStrength(password);
    const style = strengthStyle[strength];

    return (
        <div className="mt-2 flex items-center gap-2" role="status" aria-live="polite">
            <div className="flex flex-1 gap-1" aria-hidden>
                {[1, 2, 3].map((bar) => (
                    <span key={bar} className={`h-1 flex-1 rounded-full transition-colors ${bar <= style.bars ? style.color : 'bg-[var(--border)]'}`} />
                ))}
            </div>
            <span className={`text-xs font-semibold ${style.text}`}>
                <span className="sr-only">Password strength: </span>{style.label}
            </span>
        </div>
    );
}
