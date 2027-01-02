/**
 * Auth service — talks to the Fastify backend (/api/login, /api/signup, /api/me,
 * /api/refresh, /api/logout, /api/password-reset/*).
 *
 * The backend issues a short-lived (15 min) access token (JWT) plus a
 * longer-lived, revocable refresh token. Both are stored in localStorage and
 * the access token is sent as a Bearer token on subsequent requests.
 * apiClient.ts transparently uses refreshAccessToken() below to renew an
 * expired access token without interrupting the user.
 */

import { networkErrorMessage, timeoutErrorMessage, toUserFacingApiError } from '@/services/errorMessages';

// Use VITE_API_URL for custom backend hosts, otherwise use relative paths in hosted builds.
const API_BASE = import.meta.env.VITE_API_URL ?? '';
const TOKEN_KEY = 'builderdocs.auth.token';
const REFRESH_TOKEN_KEY = 'builderdocs.auth.refreshToken';

export type AuthRole = 'user' | 'owner' | 'admin' | 'staff' | 'client' | 'investor';

export interface AuthUser {
    id: string;
    email: string | null;
    phone?: string | null;
    userName: string;
    role: AuthRole;
    mustChangePassword: boolean;
}

export interface AuthResult {
    ok: boolean;
    user?: AuthUser;
    error?: string;
    message?: string;
}

// ─── Token helpers ─────────────────────────────────────────────────────────────

export function getToken(): string | null {
    return localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
    return localStorage.getItem(REFRESH_TOKEN_KEY);
}

/**
 * Decodes the (unverified) JWT payload purely to read the `sub` claim for
 * scoping client-side data (e.g. localStorage draft keys — see
 * src/lib/storage.ts). This is NOT used for any authorization decision —
 * every real permission check happens server-side against the verified
 * token — so signature verification isn't needed here.
 */
export function getCurrentUserIdFromToken(): string | null {
    const token = getToken();
    if (!token) return null;
    try {
        const payload = token.split('.')[1];
        if (!payload) return null;
        const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
        const json = JSON.parse(atob(normalized));
        return typeof json?.sub === 'string' ? json.sub : null;
    } catch {
        return null;
    }
}

function saveTokens(token: string, refreshToken?: string | null) {
    localStorage.setItem(TOKEN_KEY, token);
    if (refreshToken) localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
}

export function clearTokens() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
}

function buildAuthUser(raw: { id: string; email?: string | null; phone?: string | null; fullName?: string | null; role?: AuthRole; mustChangePassword?: boolean }): AuthUser {
    const role = raw.role === 'client' || raw.role === 'investor' || raw.role === 'owner' || raw.role === 'admin' || raw.role === 'staff' || raw.role === 'user'
        ? raw.role
        : 'user';

    return {
        id: raw.id,
        email: raw.email ?? null,
        phone: raw.phone ?? null,
        userName: raw.fullName ?? raw.email?.split('@')[0] ?? 'User',
        role,
        mustChangePassword: !!raw.mustChangePassword,
    };
}

// ─── API helpers ───────────────────────────────────────────────────────────────
// Deliberately self-contained (not built on apiClient.ts) — apiClient's
// refresh-and-retry logic calls back into refreshAccessToken() below, so
// this file must not depend on apiClient to avoid a circular refresh loop.

async function apiPost<T>(path: string, body: unknown, token?: string | null): Promise<{ data?: T; error?: string; status?: number }> {
    try {
        const res = await fetch(`${API_BASE}${path}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(body),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) return { error: toUserFacingApiError({ status: res.status, error: json?.error }), status: res.status };
        return { data: json as T };
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
            return { error: timeoutErrorMessage() };
        }
        return { error: networkErrorMessage() };
    }
}

async function apiGet<T>(path: string, token: string): Promise<{ data?: T; error?: string; status?: number }> {
    try {
        const res = await fetch(`${API_BASE}${path}`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) return { error: toUserFacingApiError({ status: res.status, error: json?.error }), status: res.status };
        return { data: json as T };
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
            return { error: timeoutErrorMessage() };
        }
        return { error: networkErrorMessage() };
    }
}

// The sign-in itself was refused. Too many requests, a broken server and no answer at all are not that.
const isRefused = (status?: number) => status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;

// ─── Refresh ────────────────────────────────────────────────────────────────────

// De-dupes concurrent 401s (e.g. several requests firing at once) into a
// single /api/refresh call instead of a stampede of parallel refreshes,
// each of which would rotate (and invalidate) the previous one's token.
let inFlightRefresh: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
    if (inFlightRefresh) return inFlightRefresh;

    const refreshToken = getRefreshToken();
    if (!refreshToken) {
        clearTokens();
        return null;
    }

    inFlightRefresh = (async () => {
        const { data, status } = await apiPost<{ token: string; refreshToken: string }>('/api/refresh', { refreshToken });
        if (!data?.token) {
            // Only the server's "no" ends the sign-in. A lost connection or a busy server does not.
            if (isRefused(status)) clearTokens();
            return null;
        }
        saveTokens(data.token, data.refreshToken);
        return data.token;
    })();

    try {
        return await inFlightRefresh;
    } finally {
        inFlightRefresh = null;
    }
}

// ─── Public API ────────────────────────────────────────────────────────────────

export async function login(email: string, password: string): Promise<AuthResult> {
    const { data, error } = await apiPost<{ token: string; refreshToken?: string; user: { id: string; email: string | null; phone?: string | null; fullName?: string | null; mustChangePassword?: boolean } }>(
        '/api/login',
        { email, password },
    );
    if (error || !data) return { ok: false, error: error ?? 'Login failed.' };
    saveTokens(data.token, data.refreshToken);
    return { ok: true, user: buildAuthUser(data.user) };
}

export async function register(email: string, password: string, fullName?: string): Promise<AuthResult> {
    const { data, error } = await apiPost<{ token: string; refreshToken?: string; user: { id: string; email: string | null; phone?: string | null; fullName?: string | null; mustChangePassword?: boolean } }>(
        '/api/signup',
        { email, password, fullName },
    );
    if (error || !data) return { ok: false, error: error ?? 'Registration failed.' };
    saveTokens(data.token, data.refreshToken);
    return { ok: true, user: buildAuthUser(data.user) };
}

export async function logout(): Promise<AuthResult> {
    const refreshToken = getRefreshToken();
    clearTokens();
    if (refreshToken) {
        // Best-effort revoke — the tokens are already cleared locally either way.
        apiPost('/api/logout', { refreshToken }).catch(() => undefined);
    }
    return { ok: true };
}

/** Step 1 of password reset: request a reset token (delivered by email in production). */
export async function resetPassword(email: string): Promise<AuthResult> {
    const { data, error } = await apiPost<{ ok: boolean; message?: string }>('/api/password-reset/request', { email });
    if (error || !data) return { ok: false, error: error ?? 'Could not request a password reset.' };
    return { ok: true, message: data.message };
}

/** Step 2 of password reset: exchange the token (from the email link) for a new password. */
export async function confirmPasswordReset(token: string, newPassword: string): Promise<AuthResult> {
    const { data, error } = await apiPost<{ ok: boolean }>('/api/password-reset/confirm', { token, newPassword });
    if (error || !data) return { ok: false, error: error ?? 'Could not reset password.' };
    return { ok: true };
}

/**
 * Self-service password change for an already-authenticated user — used for
 * the forced first-login flow after an admin creates a teammate's account
 * (see must_change_password), and usable as a general "change my password"
 * action. Requires the current password, unlike the token-based reset flow.
 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<AuthResult> {
    const token = getToken();
    if (!token) return { ok: false, error: 'Not signed in.' };

    const { data, error } = await apiPost<{ ok: boolean; token?: string }>('/api/change-password', { currentPassword, newPassword }, token);
    if (error || !data) return { ok: false, error: error ?? 'Could not change password.' };
    if (data.token) {
        // Swap in the freshly-signed access token (mustChangePassword now
        // false) so the app can drop the forced redirect immediately.
        saveTokens(data.token);
    }
    return { ok: true };
}

type MeAnswer = { user: { id: string; email: string | null; phone?: string | null; fullName?: string | null; mustChangePassword?: boolean } };
const TRY_FOR_MS = 90_000; // the server may need a minute to wake up
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function getCurrentUser(): Promise<AuthUser | null> {
    const started = Date.now();
    let renewed = false;
    while (true) {
        const token = getToken();
        if (!token) return null;
        const { data, status } = await apiGet<MeAnswer>('/api/me', token);
        if (data) return buildAuthUser(data.user);
        if (isRefused(status)) {
            // The access token may simply have expired: renew it once, now that the server answers
            if (!renewed && (await refreshAccessToken())) {
                renewed = true;
                continue;
            }
            // Refused for good. After a lost connection the refresh token is still here, and the next visit tries again.
            if (renewed) clearTokens();
            return null;
        }
        if (Date.now() - started > TRY_FOR_MS) return null;
        await wait(2000);
    }
}

export async function updateProfile(input: { fullName: string; phone: string | null }): Promise<AuthResult> {
    const token = getToken();
    if (!token) return { ok: false, error: 'Not signed in.' };

    try {
        const res = await fetch(`${API_BASE}/api/me`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(input),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
            return { ok: false, error: toUserFacingApiError({ status: res.status, error: json?.error }) };
        }
        return { ok: true, user: buildAuthUser(json.user) };
    } catch {
        return { ok: false, error: networkErrorMessage() };
    }
}
