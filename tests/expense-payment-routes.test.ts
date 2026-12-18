import assert from 'node:assert/strict';
import Fastify from '../server/node_modules/fastify/fastify.js';
import type { FastifyInstance } from '../server/node_modules/fastify/fastify.js';
import { afterEach, beforeEach, test } from 'node:test';
import { signJwt, supabaseAdmin } from '../server/src/auth.ts';
import { registerExpensePaymentsRoutes } from '../server/src/routes/projectResources/expensePayments.ts';

// Route-level authorization for supplier payments: login, role (owner/admin only) and company isolation,
// with the database replaced by canned rows and the atomic apply_expense_change call recorded.
type Rows = Record<string, { one?: unknown; list?: unknown[] }>;
let app: FastifyInstance;
let originalFrom: unknown;
let originalRpc: unknown;
let writes: Array<{ table: string; op: string }>;
let rpcCalls: any[];

function install(rows: Rows) {
    originalFrom = (supabaseAdmin as any).from;
    originalRpc = (supabaseAdmin as any).rpc;
    writes = [];
    rpcCalls = [];
    (supabaseAdmin as any).from = (table: string) => {
        const chain: any = new Proxy({}, { get(_t, prop) {
            if (prop === 'update' || prop === 'insert' || prop === 'delete') return () => { writes.push({ table, op: String(prop) }); return chain; };
            if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: rows[table]?.one ?? null, error: null });
            if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: rows[table]?.list ?? [], count: (rows[table]?.list ?? []).length, error: null });
            return () => chain;
        } });
        return chain;
    };
    (supabaseAdmin as any).rpc = async (fn: string, args: any) => {
        rpcCalls.push({ fn, args });
        return { data: { before: { id: args.p_entity_id }, after: { id: args.p_entity_id ?? 'new1', ...args.p_values } }, error: null };
    };
}

const bearer = (userId: string) => ({ authorization: `Bearer ${signJwt({ sub: userId })}` });
const member = (role: string, companyId = 'c1') => ({ company_users: { list: [{ company_id: companyId, user_id: 'u1', role, is_active: true }] } });
const paymentIn = (companyId: string, extra: Record<string, unknown> = {}) => ({
    id: 'pay1', project_expense_id: 'e1', company_id: companyId, amount: 300, voided_at: null,
    project_expenses: { id: 'e1', project_id: 'p1', projects: { id: 'p1', company_id: companyId } }, ...extra,
});
const billIn = (companyId: string) => ({ id: 'e1', project_id: 'p1', expense_type: 'supplier_bill', status: 'unpaid', bill_amount: 1000, projects: { id: 'p1', company_id: companyId } });

beforeEach(async () => {
    app = Fastify();
    registerExpensePaymentsRoutes(app);
    await app.ready();
});
afterEach(async () => {
    if (originalFrom) (supabaseAdmin as any).from = originalFrom;
    if (originalRpc) (supabaseAdmin as any).rpc = originalRpc;
    originalFrom = null;
    originalRpc = null;
    await app.close();
});

test('supplier payment routes need a login', async () => {
    install({});
    for (const [method, url] of [['GET', '/api/project-expense-payments?projectExpenseId=e1'], ['POST', '/api/project-expense-payments'], ['PUT', '/api/project-expense-payments/pay1'], ['DELETE', '/api/project-expense-payments/pay1']] as const) {
        const res = await app.inject({ method, url, payload: method === 'GET' ? undefined : {} });
        assert.equal(res.statusCode, 401, `${method} ${url}`);
    }
    assert.equal(rpcCalls.length, 0);
});

test('staff cannot record, change or cancel supplier payments (owner/admin only)', async () => {
    install({ ...member('staff'), project_expense_payments: { one: paymentIn('c1') }, project_expenses: { one: billIn('c1') } });
    const post = await app.inject({ method: 'POST', url: '/api/project-expense-payments', headers: bearer('u1'), payload: { payment: { projectExpenseId: 'e1', amount: 10 } } });
    const put = await app.inject({ method: 'PUT', url: '/api/project-expense-payments/pay1', headers: bearer('u1'), payload: { payment: { notes: 'x', reason: 'r' } } });
    const del = await app.inject({ method: 'DELETE', url: '/api/project-expense-payments/pay1', headers: bearer('u1'), payload: { reason: 'r' } });
    assert.deepEqual([post.statusCode, put.statusCode, del.statusCode], [403, 403, 403]);
    assert.equal(rpcCalls.length, 0);
    assert.equal(writes.length, 0);
});

test("an owner of another company cannot change, cancel or pay this company's records", async () => {
    install({ ...member('owner', 'c1'), project_expense_payments: { one: paymentIn('c2') }, project_expenses: { one: billIn('c2') } });
    const put = await app.inject({ method: 'PUT', url: '/api/project-expense-payments/pay1', headers: bearer('u1'), payload: { payment: { notes: 'x', reason: 'r' } } });
    const del = await app.inject({ method: 'DELETE', url: '/api/project-expense-payments/pay1', headers: bearer('u1'), payload: { reason: 'r' } });
    const post = await app.inject({ method: 'POST', url: '/api/project-expense-payments', headers: bearer('u1'), payload: { payment: { projectExpenseId: 'e1', amount: 10 } } });
    assert.deepEqual([put.statusCode, del.statusCode, post.statusCode], [403, 403, 403]);
    assert.equal(rpcCalls.length, 0);
});

test('cancelling without a reason is a 400; with one it is a single audited call for the caller company and user', async () => {
    install({ ...member('owner', 'c1'), project_expense_payments: { one: paymentIn('c1') } });
    const missing = await app.inject({ method: 'DELETE', url: '/api/project-expense-payments/pay1', headers: bearer('u1') });
    assert.equal(missing.statusCode, 400);
    assert.match(missing.json().error, /reason/);
    assert.equal(rpcCalls.length, 0);

    const ok = await app.inject({ method: 'DELETE', url: '/api/project-expense-payments/pay1', headers: bearer('u1'), payload: { reason: 'paid twice' } });
    assert.equal(ok.statusCode, 200);
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].args.p_company_id, 'c1');
    assert.equal(rpcCalls[0].args.p_actor_id, 'u1');
    assert.equal(rpcCalls[0].args.p_action, 'void');
    assert.equal(writes.length, 0);
});

test('editing a voided payment is a 409 and writes nothing', async () => {
    install({ ...member('admin', 'c1'), project_expense_payments: { one: paymentIn('c1', { voided_at: '2026-12-02T00:00:00Z' }) } });
    const res = await app.inject({ method: 'PUT', url: '/api/project-expense-payments/pay1', headers: bearer('u1'), payload: { payment: { notes: 'x', reason: 'r' } } });
    assert.equal(res.statusCode, 409);
    assert.equal(rpcCalls.length, 0);
});
