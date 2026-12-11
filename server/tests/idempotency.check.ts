// Run with:  npx tsx tests/idempotency.check.ts
// Exercises the duplicate-request protection against an in-memory store (no database needed).
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerIdempotency, type ClaimInput, type ClaimResult, type IdempotencyStore } from '../src/idempotency.js';

function memoryStore(options: { failing?: boolean } = {}): IdempotencyStore {
    const rows = new Map<string, { hash: string; status: 'in_progress' | 'completed'; code?: number; body?: unknown; at: number }>();
    return {
        async claim({ scope, key, requestHash, ttlMs }: ClaimInput): Promise<ClaimResult> {
            if (options.failing) throw new Error('store down');
            const id = `${scope}|${key}`;
            const row = rows.get(id);
            if (row) {
                const age = Date.now() - row.at;
                const expired = row.status === 'completed' ? age > ttlMs : age > 120000;
                if (!expired) {
                    if (row.hash !== requestHash) return { kind: 'mismatch' };
                    if (row.status === 'completed') return { kind: 'replay', status: row.code ?? 200, body: row.body };
                    return { kind: 'in_progress' };
                }
            }
            rows.set(id, { hash: requestHash, status: 'in_progress', at: Date.now() });
            return { kind: 'claimed' };
        },
        async complete(scope, key, status, body) {
            const row = rows.get(`${scope}|${key}`);
            if (row) Object.assign(row, { status: 'completed', code: status, body, at: Date.now() });
        },
        async release(scope, key) {
            rows.delete(`${scope}|${key}`);
        },
    };
}

async function build(store: IdempotencyStore) {
    const app = Fastify();
    app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, body, done) => {
        (request as any).rawBody = body;
        try { done(null, body.length ? JSON.parse(body.toString('utf8')) : {}); } catch (e) { done(e as Error, undefined); }
    });
    registerIdempotency(app, {
        store,
        resolveScope: (request) => {
            const h = request.headers.authorization;
            return h?.startsWith('Bearer ') ? h.slice(7) : null;
        },
    });
    const counter = { payments: 0, other: 0 };
    app.post('/api/project-receipts', async (request, reply) => {
        counter.payments++;
        await new Promise((r) => setTimeout(r, 80));
        const body = request.body as { amount?: number };
        if (body.amount === -1) return reply.status(400).send({ error: 'bad amount' });
        return reply.status(201).send({ receipt: { id: `r${counter.payments}`, amount: body.amount } });
    });
    app.post('/api/customers', async (_request, reply) => {
        counter.other++;
        return reply.status(201).send({ ok: true });
    });
    await app.ready();
    return { app, counter };
}

const post = (app: Awaited<ReturnType<typeof build>>['app'], url: string, payload: object, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url, payload, headers: { authorization: 'Bearer userA', ...headers } });

let passed = 0;
const ok = (name: string) => { passed++; console.log(`ok  ${name}`); };

{
    const { app, counter } = await build(memoryStore());
    const [a, b] = await Promise.all([
        post(app, '/api/project-receipts', { amount: 500 }, { 'idempotency-key': 'key-double-click-1' }),
        post(app, '/api/project-receipts', { amount: 500 }, { 'idempotency-key': 'key-double-click-1' }),
    ]);
    assert.equal(counter.payments, 1);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [201, 409]);
    ok('double click with the same key saves once (the other call gets 409)');

    const again = await post(app, '/api/project-receipts', { amount: 500 }, { 'idempotency-key': 'key-double-click-1' });
    assert.equal(counter.payments, 1);
    assert.equal(again.statusCode, 201);
    assert.equal(again.headers['idempotent-replay'], 'true');
    assert.equal(again.json().receipt.id, 'r1');
    ok('a later retry with the same key replays the saved result');

    const mismatch = await post(app, '/api/project-receipts', { amount: 999 }, { 'idempotency-key': 'key-double-click-1' });
    assert.equal(mismatch.statusCode, 422);
    assert.equal(counter.payments, 1);
    ok('same key with different details is refused (422)');

    const other = await post(app, '/api/project-receipts', { amount: 500 }, { 'idempotency-key': 'key-another-click-2' });
    assert.equal(other.statusCode, 201);
    assert.equal(counter.payments, 2);
    ok('a new key is a new payment');

    const bad = await post(app, '/api/project-receipts', { amount: 500 }, { 'idempotency-key': 'x' });
    assert.equal(bad.statusCode, 400);
    ok('malformed key is rejected (400)');

    const userB = await app.inject({ method: 'POST', url: '/api/project-receipts', payload: { amount: 500 }, headers: { authorization: 'Bearer userB', 'idempotency-key': 'key-double-click-1' } });
    assert.equal(userB.statusCode, 201);
    ok('another user can use the same key');

    const anon = await app.inject({ method: 'POST', url: '/api/project-receipts', payload: { amount: 1 } });
    assert.equal(anon.statusCode, 201); // the handler (not this layer) is what rejects anonymous calls in the real app
    ok('requests without a signed-in user skip the layer');
    await app.close();
}
{
    const { app, counter } = await build(memoryStore());
    const [a, b] = await Promise.all([
        post(app, '/api/project-receipts', { amount: 700 }),
        post(app, '/api/project-receipts', { amount: 700 }),
    ]);
    assert.equal(counter.payments, 1);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [201, 409]);
    ok('no key: identical requests at the same moment save once');

    const replay = await post(app, '/api/project-receipts', { amount: 700 });
    assert.equal(counter.payments, 1);
    assert.equal(replay.headers['idempotent-replay'], 'true');
    ok('no key: identical request moments later is not saved again');

    const different = await post(app, '/api/project-receipts', { amount: 701 });
    assert.equal(different.statusCode, 201);
    assert.equal(counter.payments, 2);
    ok('no key: a different amount is a different payment');
    await app.close();
}
{
    const { app, counter } = await build(memoryStore());
    const first = await post(app, '/api/project-receipts', { amount: -1 }, { 'idempotency-key': 'key-fix-and-retry' });
    assert.equal(first.statusCode, 400);
    const retry = await post(app, '/api/project-receipts', { amount: -1 }, { 'idempotency-key': 'key-fix-and-retry' });
    assert.equal(retry.statusCode, 400);
    assert.equal(counter.payments, 2);
    ok('a failed request is not remembered, so it can be corrected and retried');

    await post(app, '/api/customers', { n: 1 });
    await post(app, '/api/customers', { n: 1 });
    assert.equal(counter.other, 2);
    ok('routes that are not protected are untouched');
    await app.close();
}
{
    const { app, counter } = await build(memoryStore({ failing: true }));
    const res = await post(app, '/api/project-receipts', { amount: 5 }, { 'idempotency-key': 'key-store-down-1' });
    assert.equal(res.statusCode, 201);
    assert.equal(counter.payments, 1);
    ok('if the store is down, payments still go through');
    await app.close();
}
console.log(`\n${passed} checks passed`);
