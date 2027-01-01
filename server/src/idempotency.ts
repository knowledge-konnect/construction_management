import type { FastifyInstance, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';

/**
 * Duplicate-request protection for payment and other money-moving endpoints.
 *
 * Each protected POST is "claimed" before its handler runs:
 *  - the same request while the first is still running  -> 409 (not processed twice)
 *  - the same request after the first finished           -> the saved response is replayed
 *  - the same key sent with different details            -> 422
 * Only successful (2xx) results are remembered; a failed request releases its claim so the
 * user can correct it and try again.
 *
 * The app sends an `Idempotency-Key` header (see apiClient.ts). If a client sends none, the
 * request itself is fingerprinted and an identical request from the same user within
 * AUTO_TTL_MS is treated as an accidental duplicate.
 *
 * If the store is unavailable (for example the migration has not been run yet), protected
 * money-moving requests are rejected with 503 so they are never executed without duplicate protection.
 */

export const PROTECTED_ROUTES = new Set<string>([
    '/api/project-receipts',
    '/api/receipts',
    '/api/receipts/:id/allocations',
    '/api/invoices',
    '/api/invoices/:id/issue',
    '/api/invoices/:id/cancel',
    '/api/project-expenses',
    '/api/project-expense-payments',
    '/api/company-expenses',
    '/api/investor-contributions',
    '/api/flat-billings',
    '/api/project-purchase-orders',
    '/api/project-purchase-orders/:id/cancel',
    '/api/project-material-receipts',
    '/api/projects/:projectId/payment-plan/:stageId/ask',
    '/api/projects/:projectId/extra-works',
    '/api/subscription/checkout',
    '/api/subscription/verify',
]);

const KEY_TTL_MS = 24 * 60 * 60 * 1000; // a client-supplied key is remembered for a day
const AUTO_TTL_MS = 10 * 1000; // an identical key-less request within 10s is a duplicate
const STALE_IN_PROGRESS_MS = 2 * 60 * 1000; // a claim older than this belongs to a crashed request
const KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

export type ClaimResult =
    | { kind: 'claimed' }
    | { kind: 'replay'; status: number; body: unknown }
    | { kind: 'in_progress' }
    | { kind: 'mismatch' };

export interface ClaimInput {
    scope: string;
    key: string;
    method: string;
    path: string;
    requestHash: string;
    ttlMs: number;
}

export interface IdempotencyStore {
    claim(input: ClaimInput): Promise<ClaimResult>;
    complete(scope: string, key: string, status: number, body: unknown): Promise<void>;
    release(scope: string, key: string): Promise<void>;
}

export interface IdempotencyDeps {
    store: IdempotencyStore;
    /** Returns the signed-in user's id, or null when the request is not authenticated. */
    resolveScope: (request: FastifyRequest) => string | null;
}

function sha256(...parts: Array<string | Buffer>): string {
    const hash = crypto.createHash('sha256');
    for (const part of parts) {
        hash.update(part);
        hash.update('\n');
    }
    return hash.digest('hex');
}

function parseStoredBody(payload: unknown): unknown {
    const text = Buffer.isBuffer(payload) ? payload.toString('utf8') : typeof payload === 'string' ? payload : null;
    if (text === null) return payload ?? null;
    try {
        return JSON.parse(text);
    } catch {
        return { raw: text };
    }
}

type RequestWithClaim = FastifyRequest & { idempotencyClaim?: { scope: string; key: string } };

export function registerIdempotency(app: FastifyInstance, deps: IdempotencyDeps): void {
    app.addHook('preHandler', async (request, reply) => {
        if (request.method !== 'POST') return;
        const route = request.routeOptions?.url;
        if (!route || !PROTECTED_ROUTES.has(route)) return;

        const scope = deps.resolveScope(request);
        if (!scope) return; // not signed in: the handler answers 401

        const rawBody = (request as FastifyRequest & { rawBody?: Buffer }).rawBody;
        const bodyBytes = rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));
        const requestHash = sha256(request.method, request.url, bodyBytes);

        const headerValue = request.headers['idempotency-key'];
        const header = Array.isArray(headerValue) ? headerValue[0] : headerValue;
        if (header !== undefined && !KEY_PATTERN.test(header)) {
            return reply.status(400).send({ error: 'Invalid Idempotency-Key header.' });
        }

        const key = header ?? `auto:${requestHash}`;
        const ttlMs = header ? KEY_TTL_MS : AUTO_TTL_MS;

        let result: ClaimResult;
        try {
            result = await deps.store.claim({ scope, key, method: request.method, path: request.url, requestHash, ttlMs });
        } catch (err) {
            request.log.error({ err }, 'Idempotency store unavailable; rejecting protected request');
            return reply.status(503).send({
                error: 'This operation is temporarily unavailable. Please try again.',
                code: 'IDEMPOTENCY_STORE_UNAVAILABLE',
            });
        }

        if (result.kind === 'claimed') {
            (request as RequestWithClaim).idempotencyClaim = { scope, key };
            return;
        }
        if (result.kind === 'replay') {
            return reply.status(result.status).header('Idempotent-Replay', 'true').send(result.body);
        }
        if (result.kind === 'in_progress') {
            return reply.status(409).send({
                error: 'This request is already being processed. Please wait a moment.',
                code: 'REQUEST_IN_PROGRESS',
            });
        }
        return reply.status(422).send({
            error: 'This request was already used with different details. Please refresh and try again.',
            code: 'IDEMPOTENCY_KEY_REUSED',
        });
    });

    app.addHook('onSend', async (request, reply, payload) => {
        const claim = (request as RequestWithClaim).idempotencyClaim;
        if (!claim) return payload;
        (request as RequestWithClaim).idempotencyClaim = undefined;

        try {
            if (reply.statusCode >= 200 && reply.statusCode < 300) {
                await deps.store.complete(claim.scope, claim.key, reply.statusCode, parseStoredBody(payload));
            } else {
                await deps.store.release(claim.scope, claim.key);
            }
        } catch (err) {
            request.log.warn({ err }, 'Could not record idempotent response');
        }
        return payload;
    });
}

/* ------------------------------ Supabase store ------------------------------ */

const TABLE = 'idempotency_keys';
const CLEANUP_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

// Minimal shape of the Supabase client used here (keeps this file easy to test).
interface DbClient {
    from: (table: string) => any;
}

export function createSupabaseIdempotencyStore(db: DbClient): IdempotencyStore {
    return {
        async claim({ scope, key, method, path, requestHash, ttlMs }) {
            for (let attempt = 0; attempt < 3; attempt++) {
                const { error } = await db.from(TABLE).insert({
                    scope,
                    key,
                    method,
                    path,
                    request_hash: requestHash,
                    status: 'in_progress',
                });
                if (!error) {
                    if (Math.random() < 0.02) {
                        // Occasional housekeeping so the table does not grow forever.
                        void db
                            .from(TABLE)
                            .delete()
                            .lt('updated_at', new Date(Date.now() - CLEANUP_AFTER_MS).toISOString())
                            .then(undefined, () => undefined);
                    }
                    return { kind: 'claimed' };
                }
                if (error.code !== '23505') throw error; // anything but "already exists"

                const { data: row, error: readError } = await db
                    .from(TABLE)
                    .select('request_hash, status, response_status, response_body, updated_at')
                    .eq('scope', scope)
                    .eq('key', key)
                    .maybeSingle();
                if (readError) throw readError;
                if (!row) continue; // removed between our insert and read: try again

                const age = Date.now() - new Date(row.updated_at).getTime();
                const expired = row.status === 'completed' ? age > ttlMs : age > STALE_IN_PROGRESS_MS;
                if (expired) {
                    // Take the old row over; the updated_at check means only one caller can win.
                    const { data: taken, error: takeError } = await db
                        .from(TABLE)
                        .update({
                            method,
                            path,
                            request_hash: requestHash,
                            status: 'in_progress',
                            response_status: null,
                            response_body: null,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('scope', scope)
                        .eq('key', key)
                        .eq('updated_at', row.updated_at)
                        .select('key')
                        .maybeSingle();
                    if (takeError) throw takeError;
                    if (taken) return { kind: 'claimed' };
                    continue;
                }

                if (row.request_hash !== requestHash) return { kind: 'mismatch' };
                if (row.status === 'completed') {
                    return { kind: 'replay', status: row.response_status ?? 200, body: row.response_body };
                }
                return { kind: 'in_progress' };
            }
            return { kind: 'in_progress' };
        },

        async complete(scope, key, status, body) {
            const { error } = await db
                .from(TABLE)
                .update({ status: 'completed', response_status: status, response_body: body, updated_at: new Date().toISOString() })
                .eq('scope', scope)
                .eq('key', key);
            if (error) throw error;
        },

        async release(scope, key) {
            const { error } = await db.from(TABLE).delete().eq('scope', scope).eq('key', key);
            if (error) throw error;
        },
    };
}
