import { clearTokens, getToken, refreshAccessToken } from '@/services/auth.service';
import { networkErrorMessage, timeoutErrorMessage, toUserFacingApiError } from '@/services/errorMessages';

// Use VITE_API_URL for custom backend hosts, otherwise use relative paths in hosted builds.
const API_BASE = import.meta.env.VITE_API_URL ?? '';

export interface ApiResult<T> {
    data?: T;
    error?: string;
    code?: string;
    status?: number;
}

/** Downloads a file from the API, such as a PDF, and saves it under the given name. Gives the error, if any. */
export async function downloadFile(path: string, filename: string): Promise<string | null> {
    try {
        let res = await doFetch(path, {}, getToken());
        if (res.status === 401) {
            const refreshed = await refreshAccessToken();
            if (refreshed) res = await doFetch(path, {}, refreshed);
        }
        if (!res.ok) return toUserFacingApiError({ status: res.status, error: (await res.json().catch(() => null))?.error });
        const url = URL.createObjectURL(await res.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        return null;
    } catch {
        return networkErrorMessage();
    }
}

async function doFetch(path: string, init: RequestInit, token: string | null): Promise<Response> {
    return fetch(`${API_BASE}${path}`, {
        ...init,
        headers: {
            ...(init.headers ?? {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
    });
}

/**
 * Authenticated request helper used by document/customer/company services.
 * On a 401 (expired 15-minute access token) it transparently exchanges the
 * refresh token for a new access token via /api/refresh and retries the
 * request ONCE — this is what keeps a user from being unexpectedly logged
 * out while actively working on a quotation. If the refresh itself fails
 * (refresh token expired/revoked), the stored tokens are cleared and the
 * original 401 is surfaced so the app can redirect to login.
 */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
    try {
        const token = getToken();
        let res = await doFetch(path, init, token);

        if (res.status === 401) {
            const refreshedToken = await refreshAccessToken();
            if (refreshedToken) {
                res = await doFetch(path, init, refreshedToken);
            } else {
                clearTokens();
            }
        }

        const json = await res.json().catch(() => null);
        if (!res.ok) {
            return {
                error: toUserFacingApiError({ status: res.status, error: json?.error }),
                code: json?.code,
                status: res.status,
            };
        }
        return { data: json as T, status: res.status };
    } catch (err) {
        const message = err instanceof DOMException && err.name === 'AbortError'
            ? timeoutErrorMessage()
            : networkErrorMessage();
        return { error: message };
    }
}

export async function apiGet<T>(path: string): Promise<ApiResult<T>> {
    return apiRequest<T>(path, { method: 'GET' });
}

function newIdempotencyKey(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

// Identical POSTs that are still running share one request. A double click (or a button
// that is not disabled quickly enough) therefore sends a single request, and every click
// gets the same result. Each request also carries an Idempotency-Key so the server can
// recognise a repeat of the same request and save it only once.
const inFlightPosts = new Map<string, Promise<ApiResult<unknown>>>();

export function apiPost<T>(path: string, body: unknown): Promise<ApiResult<T>> {
    const payload = JSON.stringify(body);
    const flightKey = `${path}\n${payload}`;

    const running = inFlightPosts.get(flightKey);
    if (running) return running as Promise<ApiResult<T>>;

    const request = apiRequest<T>(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': newIdempotencyKey() },
        body: payload,
    }).finally(() => {
        inFlightPosts.delete(flightKey);
    });
    inFlightPosts.set(flightKey, request as Promise<ApiResult<unknown>>);
    return request;
}

export async function apiPut<T>(path: string, body: unknown): Promise<ApiResult<T>> {
    return apiRequest<T>(path, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}

export async function apiDelete<T>(path: string, body?: unknown): Promise<ApiResult<T>> {
    if (body === undefined) return apiRequest<T>(path, { method: 'DELETE' });
    return apiRequest<T>(path, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}
