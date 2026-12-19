import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import AnimatedBrandMark from './AnimatedBrandMark';

type AppLoaderProps = {
    message?: string;
    fullscreen?: boolean;
};

// AppLoader is only ever mounted while its caller's own "loading" flag is true (see
// ProtectedRoute, RequireCompany, etc.) — it has no visibility into how long that will
// last. Waiting this long before rendering anything avoids a one-frame flash of the
// loader on fast transitions, without adding any delay to genuinely slow loads.
const APP_LOADER_SHOW_DELAY_MS = 150;

// Sign-in, company and page loading each mount their own AppLoader back to back. After the
// first one has been shown, later ones appear at once and show the finished mark instead of
// replaying the build animation, so the sequence reads as one continuous load.
let appLoaderSeen = false;

export function AppLoader({ message = 'Loading BuilderDocs…', fullscreen = true }: AppLoaderProps) {
    const [show, setShow] = useState(appLoaderSeen);
    const [replay] = useState(!appLoaderSeen);
    useEffect(() => {
        if (show) {
            appLoaderSeen = true;
            return undefined;
        }
        const t = setTimeout(() => setShow(true), APP_LOADER_SHOW_DELAY_MS);
        return () => clearTimeout(t);
    }, [show]);
    if (!show) return null;

    return (
        <div
            // fullscreen=false is used inside Layout's <main>, which has no height of its own;
            // min-h-[60vh] gives the loader room to centre consistently.
            className={`${fullscreen ? 'min-h-screen' : 'min-h-[60vh]'} flex items-center justify-center bg-[var(--bg)] p-6`}
            role="status"
            aria-live="polite"
        >
            <div className="text-center">
                {/* The mark itself is the loading indicator: buildings rise, then the document
                    draws in once, and it holds on the finished mark. */}
                <div className={`mx-auto mb-4 inline-flex items-center justify-center ${replay ? '' : 'bd-mark-still'}`}>
                    <AnimatedBrandMark className="h-16 w-16 drop-shadow-sm" />
                </div>
                <div className="mx-auto mb-3 h-0.5 w-24 overflow-hidden rounded-full bg-[var(--border)]" aria-hidden>
                    <div className="bd-progress-bar h-full w-1/3 rounded-full bg-[var(--accent-light)]" />
                </div>
                <p className="text-sm text-[var(--text-secondary)]">{message}</p>
            </div>
        </div>
    );
}

/** Fallback for lazy pages inside the app shell: a thin gold bar plus a page skeleton, no full-screen takeover. */
export function RouteLoader() {
    const [show, setShow] = useState(false);
    useEffect(() => {
        const t = setTimeout(() => setShow(true), APP_LOADER_SHOW_DELAY_MS);
        return () => clearTimeout(t);
    }, []);
    if (!show) return null;

    return (
        <div role="status" aria-live="polite">
            <span className="sr-only">Loading page…</span>
            <div className="fixed inset-x-0 top-0 z-[70] h-0.5 overflow-hidden" aria-hidden>
                <div className="bd-progress-bar h-full w-1/3 bg-[var(--accent-light)]" />
            </div>
            <SkeletonLoader variant="page" />
        </div>
    );
}

export function ButtonLoader({ label }: { label?: string }) {
    return (
        <span className="inline-flex items-center gap-2">
            <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
            {label && <span>{label}</span>}
        </span>
    );
}

type SkeletonLoaderProps = {
    variant?: 'page' | 'card' | 'table';
    rows?: number;
    className?: string;
};

export function SkeletonLoader({ variant = 'card', rows = 4, className = '' }: SkeletonLoaderProps) {
    if (variant === 'page') {
        return (
            <div className={`space-y-4 ${className}`} aria-busy="true" aria-label="Loading content">
                <div className="h-8 w-56 skeleton rounded-lg" />
                <div className="h-4 w-80 max-w-full skeleton rounded-lg" />
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {[0, 1, 2].map((i) => (
                        <div key={i} className="h-24 skeleton rounded-2xl border border-[var(--border)]" />
                    ))}
                </div>
                <div className="h-64 skeleton rounded-2xl border border-[var(--border)]" />
            </div>
        );
    }

    if (variant === 'table') {
        return (
            <div className={`rounded-2xl border border-[var(--border)] bg-white p-4 ${className}`} aria-busy="true" aria-label="Loading table">
                <div className="mb-3 h-4 w-40 skeleton rounded" />
                <div className="space-y-2">
                    {Array.from({ length: rows }).map((_, index) => (
                        <div key={index} className="h-10 skeleton rounded-lg" />
                    ))}
                </div>
            </div>
        );
    }

    return (
        <div className={`rounded-2xl border border-[var(--border)] bg-white p-6 ${className}`} aria-busy="true" aria-label="Loading card">
            <div className="h-4 w-40 skeleton rounded" />
            <div className="mt-3 space-y-2">
                {Array.from({ length: rows }).map((_, index) => (
                    <div key={index} className="h-4 skeleton rounded" />
                ))}
            </div>
        </div>
    );
}

export function InlineLoader({ label = 'Loading…' }: { label?: string }) {
    return (
        <span className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)]" role="status" aria-live="polite">
            <Loader2 className="h-3.5 w-3.5 text-[var(--primary)] motion-safe:animate-spin" />
            {label}
        </span>
    );
}

type FileUploadProgressProps = {
    label?: string;
    progress?: number | null;
};

export function FileUploadProgress({ label = 'Uploading file…', progress = null }: FileUploadProgressProps) {
    const normalized = typeof progress === 'number' && Number.isFinite(progress)
        ? Math.max(0, Math.min(100, Math.round(progress)))
        : null;

    return (
        <div className="rounded-xl border border-[var(--info-border)] bg-[var(--surface-soft)] px-3 py-2.5" role="status" aria-live="polite">
            <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-[var(--text)]">{label}</p>
                <span className="text-xs text-[var(--text-secondary)]">{normalized !== null ? `${normalized}%` : 'In progress'}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--border)]">
                <div
                    className={`h-full rounded-full bg-[var(--navy)] ${normalized === null ? 'w-1/3 motion-safe:animate-pulse' : ''}`}
                    style={normalized !== null ? { width: `${normalized}%` } : undefined}
                />
            </div>
        </div>
    );
}

type DocumentGenerationLoaderProps = {
    label?: string;
    progress?: number | null;
};

export function DocumentGenerationLoader({ label = 'Generating PDF…', progress = null }: DocumentGenerationLoaderProps) {
    const normalized = typeof progress === 'number' && Number.isFinite(progress)
        ? Math.max(0, Math.min(100, Math.round(progress)))
        : null;

    return (
        <div className="inline-flex items-center gap-2 rounded-lg border border-[var(--info-border)] bg-[var(--primary-soft)] px-3 py-2 text-sm text-[var(--text)]" role="status" aria-live="polite">
            <Loader2 className="h-4 w-4 text-[var(--primary)] motion-safe:animate-spin" />
            <span>{label}</span>
            {normalized !== null && <span className="text-xs font-semibold text-[var(--primary)]">{normalized}%</span>}
        </div>
    );
}
