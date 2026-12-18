import assert from 'node:assert/strict';
import Fastify from '../server/node_modules/fastify/fastify.js';
import type { FastifyInstance } from '../server/node_modules/fastify/fastify.js';
import { afterEach, beforeEach, test } from 'node:test';
import { signJwt, supabaseAdmin } from '../server/src/auth.ts';
import { registerAccessRoutes } from '../server/src/routes/projectResources/access.ts';
import { registerStagesRoutes } from '../server/src/routes/projectResources/stages.ts';

// Route-level checks through Fastify's inject, with the database replaced by canned rows per table.
type Rows = Record<string, { one?: unknown; list?: unknown[] }>;
let app: FastifyInstance;
let original: unknown;
let writes: Array<{ table: string; op: string }>;

function install(rows: Rows) {
    original = (supabaseAdmin as any).from;
    writes = [];
    (supabaseAdmin as any).from = (table: string) => {
        let op = 'select';
        const chain: any = new Proxy({}, { get(_t, prop) {
            if (prop === 'update' || prop === 'insert' || prop === 'delete') return () => { op = String(prop); writes.push({ table, op }); return chain; };
            if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: rows[table]?.one ?? null, error: null });
            if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: rows[table]?.list ?? [], count: (rows[table]?.list ?? []).length, error: null });
            return () => chain;
        } });
        return chain;
    };
}

const bearer = (userId: string) => ({ authorization: `Bearer ${signJwt({ sub: userId })}` });
const member = (role: string, companyId = 'c1') => ({ company_users: { list: [{ company_id: companyId, user_id: 'u1', role, is_active: true }] } });
const stageInCompany2 = { id: 's1', project_id: 'p9', sequence_number: 1, status: 'pending', completion_percentage: 0, name: 'Foundation', projects: { id: 'p9', company_id: 'c2' } };

beforeEach(async () => {
    app = Fastify();
    registerStagesRoutes(app);
    registerAccessRoutes(app);
    await app.ready();
});
afterEach(async () => {
    if (original) (supabaseAdmin as any).from = original;
    original = null;
    await app.close();
});

test('stage routes need a login', async () => {
    install({});
    const res = await app.inject({ method: 'PUT', url: '/api/project-stages/s1', payload: { stage: { name: 'x' } } });
    assert.equal(res.statusCode, 401);
});

test("a member of another company cannot change a stage of this company's project", async () => {
    install({ ...member('owner', 'c1'), project_stages: { one: stageInCompany2 } });
    const res = await app.inject({ method: 'PUT', url: '/api/project-stages/s1', headers: bearer('u1'), payload: { stage: { name: 'Hacked' } } });
    assert.equal(res.statusCode, 403);
    assert.equal(writes.length, 0);
});

test('a missing stage is a 404', async () => {
    install({ ...member('owner') });
    const res = await app.inject({ method: 'DELETE', url: '/api/project-stages/nope', headers: bearer('u1') });
    assert.equal(res.statusCode, 404);
});

test('bad stage input comes back as a 400 with the reason', async () => {
    install({ ...member('staff', 'c1'), project_stages: { one: { ...stageInCompany2, projects: { id: 'p1', company_id: 'c1' }, project_id: 'p1' } } });
    const res = await app.inject({ method: 'PUT', url: '/api/project-stages/s1', headers: bearer('u1'), payload: { stage: { completionPercentage: 250 } } });
    assert.equal(res.statusCode, 400);
    assert.match(res.json().error, /between 0 and 100/);
    assert.equal(writes.filter((w) => w.op === 'update').length, 0);
});

test('a user with no company membership cannot manage stages', async () => {
    install({ project_stages: { one: { ...stageInCompany2, projects: { id: 'p1', company_id: 'c1' }, project_id: 'p1' } } });
    const res = await app.inject({ method: 'PUT', url: '/api/project-stages/s1', headers: bearer('u1'), payload: { stage: { name: 'x' } } });
    assert.equal(res.statusCode, 403);
    assert.equal(writes.length, 0);
});

test('client access: adding someone who is a company member is a 409, not a 500', async () => {
    install({
        ...member('owner', 'c1'),
        projects: { one: { id: 'p1', company_id: 'c1' } },
        users: { one: { id: 'u2', email: 'a@b.test', role: 'client' } },
    });
    // users.one is a client, but company_users has a row for them in this stand-in, so the add is refused.
    const res = await app.inject({ method: 'POST', url: '/api/project-client-access', headers: bearer('u1'), payload: { access: { projectId: 'p1', email: 'a@b.test' } } });
    assert.ok([409, 400].includes(res.statusCode), `status ${res.statusCode}: ${res.body}`);
    assert.notEqual(res.statusCode, 500);
});
