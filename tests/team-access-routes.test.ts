import assert from 'node:assert/strict';
import Fastify from '../server/node_modules/fastify/fastify.js';
import type { FastifyInstance } from '../server/node_modules/fastify/fastify.js';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { signJwt, supabaseAdmin } from '../server/src/auth.ts';
import { registerPartyRoutes } from '../server/src/routes/parties.ts';
import { registerTeamRoutes } from '../server/src/routes/team.ts';
import { registerAccessRoutes } from '../server/src/routes/projectResources/access.ts';
import { registerInvestorsRoutes } from '../server/src/routes/projectResources/investors.ts';
import { createFakeDb } from './fake-supabase.ts';

// Route-level checks (login, role, tenant) for the team, access and contact routes, over the in-memory database.
let app: FastifyInstance;
let db = createFakeDb();
const original = (supabaseAdmin as any).from;
const t = () => db.state.tables;
const as = (userId: string) => ({ authorization: `Bearer ${signJwt({ sub: userId })}` });

beforeEach(async () => {
    db = createFakeDb();
    (supabaseAdmin as any).from = db.from;
    t().company_users = [
        { id: 'm1', company_id: 'co1', user_id: 'owner', role: 'owner', is_active: true },
        { id: 'm2', company_id: 'co1', user_id: 'admin', role: 'admin', is_active: true },
        { id: 'm3', company_id: 'co1', user_id: 'staff', role: 'staff', is_active: true },
        { id: 'm4', company_id: 'co1', user_id: 'gone', role: 'staff', is_active: false },
        { id: 'm5', company_id: 'co2', user_id: 'other', role: 'owner', is_active: true },
    ];
    t().users = [{ id: 'owner', email: 'o@x.test', role: 'user' }, { id: 'admin', email: 'a@x.test', role: 'user' }, { id: 'staff', email: 's@x.test', role: 'user' }];
    t().user_profiles = [];
    t().projects = [{ id: 'pr1', company_id: 'co1', business_model: 'contract_construction', customer_id: 'cu1' }];
    t().parties = [
        { id: 'c1', company_id: 'co1', name: 'Cust', is_customer: true, is_supplier: false, is_investor: false, is_active: true, is_deleted: false },
        { id: 'i1', company_id: 'co1', name: 'Invest', is_customer: false, is_supplier: false, is_investor: true, is_active: true, is_deleted: false },
        { id: 'b1', company_id: 'co1', name: 'Both', is_customer: true, is_supplier: false, is_investor: true, is_active: true, is_deleted: false },
        { id: 'x1', company_id: 'co2', name: 'Other tenant', is_customer: true, is_supplier: false, is_investor: false, is_active: true, is_deleted: false },
    ];
    t().project_investors = [{ id: 'pi1', project_id: 'pr1', company_id: 'co1', name: 'Invest', email: 'i@x.test' }];
    t().project_client_access = [];
    app = Fastify();
    registerPartyRoutes(app);
    registerTeamRoutes(app);
    registerAccessRoutes(app);
    registerInvestorsRoutes(app);
    await app.ready();
});
afterEach(async () => {
    (supabaseAdmin as any).from = original;
    await app.close();
});

const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, userId: string | null, payload?: unknown) =>
    app.inject({ method, url, headers: userId ? as(userId) : {}, payload: payload as any });
const names = (res: any) => (res.json().parties as any[]).map((p) => p.name).sort();

describe('investor contacts are hidden from staff', () => {
    test('staff see customers but not investor-only contacts, and the investor role is not shown on shared contacts', async () => {
        const res = await call('GET', '/api/parties', 'staff');
        assert.equal(res.statusCode, 200);
        assert.deepEqual(names(res), ['Both', 'Cust']);
        assert.equal(res.json().parties.find((p: any) => p.name === 'Both').is_investor, false);
    });

    test('owners and admins see every contact', async () => {
        for (const user of ['owner', 'admin']) {
            const res = await call('GET', '/api/parties', user);
            assert.deepEqual(names(res), ['Both', 'Cust', 'Invest']);
            assert.equal(res.json().parties.find((p: any) => p.name === 'Both').is_investor, true);
        }
    });

    test('staff asking for the investor list get nothing; admins get the investors', async () => {
        assert.deepEqual((await call('GET', '/api/parties?type=investor', 'staff')).json().parties, []);
        assert.deepEqual(names(await call('GET', '/api/parties?type=investor', 'admin')), ['Both', 'Invest']);
    });

    test('staff cannot open an investor-only contact, but can open a shared one', async () => {
        assert.equal((await call('GET', '/api/parties/i1', 'staff')).statusCode, 404);
        assert.equal((await call('GET', '/api/parties/i1', 'admin')).statusCode, 200);
        const shared = await call('GET', '/api/parties/b1', 'staff');
        assert.equal(shared.statusCode, 200);
        assert.equal(shared.json().party.is_investor, false);
    });

    test('staff cannot edit an investor-only contact', async () => {
        const res = await call('PUT', '/api/parties/i1', 'staff', { name: 'Changed' });
        assert.equal(res.statusCode, 404);
        assert.equal(t().parties[1].name, 'Invest');
    });

    test('staff saving a shared contact keeps its investor role', async () => {
        // The staff form sees is_investor=false and sends it back.
        const res = await call('PUT', '/api/parties/b1', 'staff', { name: 'Both Renamed', is_customer: true, is_supplier: false, is_investor: false });
        assert.equal(res.statusCode, 200);
        assert.equal(t().parties[2].name, 'Both Renamed');
        assert.equal(t().parties[2].is_investor, true);
        assert.equal(res.json().party.is_investor, false);
    });

    test('staff cannot create an investor contact or turn a customer into one', async () => {
        assert.equal((await call('POST', '/api/parties', 'staff', { name: 'New Inv', is_investor: true })).statusCode, 403);
        assert.equal((await call('POST', '/api/parties', 'staff', { name: 'New Inv', party_type: 'investor' })).statusCode, 403);
        const res = await call('PUT', '/api/parties/c1', 'staff', { is_customer: true, is_investor: true });
        assert.equal(res.statusCode, 200);
        assert.equal(t().parties[0].is_investor, false);
    });

    test('staff still create ordinary customer contacts', async () => {
        const res = await call('POST', '/api/parties', 'staff', { name: 'Fresh Customer', is_customer: true });
        assert.equal(res.statusCode, 201);
    });

    test("another company's contact is never visible", async () => {
        assert.equal((await call('GET', '/api/parties/x1', 'admin')).statusCode, 403);
    });
});

describe('investor and access routes', () => {
    test('staff cannot read investors, contributions or client access', async () => {
        for (const url of ['/api/project-investors?projectId=pr1', '/api/investor-contributions?investorId=pi1', '/api/project-client-access?projectId=pr1']) {
            assert.equal((await call('GET', url, 'staff')).statusCode, 403, url);
            assert.equal((await call('GET', url, null)).statusCode, 401, url);
            assert.equal((await call('GET', url, 'admin')).statusCode, 200, url);
        }
    });

    test('staff cannot grant or revoke access', async () => {
        assert.equal((await call('POST', '/api/project-client-access', 'staff', { projectId: 'pr1', email: 'c@x.test' })).statusCode, 403);
        assert.equal((await call('DELETE', '/api/project-client-access/a1', 'staff')).statusCode, 403);
        assert.equal((await call('POST', '/api/project-investors', 'staff', { projectId: 'pr1', name: 'X' })).statusCode, 403);
        assert.equal((await call('PUT', '/api/project-investors/pi1', 'staff', { canViewFinancials: true })).statusCode, 403);
        assert.equal((await call('DELETE', '/api/project-investors/pi1', 'staff')).statusCode, 403);
    });

    test('a deactivated member is refused', async () => {
        assert.equal((await call('GET', '/api/project-investors?projectId=pr1', 'gone')).statusCode, 403);
    });
});

describe('team routes', () => {
    test('staff cannot list or change the team', async () => {
        assert.equal((await call('GET', '/api/company/co1/users', 'staff')).statusCode, 403);
        assert.equal((await call('POST', '/api/company/co1/users', 'staff', { email: 'n@x.test', role: 'staff', password: 'password1' })).statusCode, 403);
        assert.equal((await call('PUT', '/api/company/co1/users/gone', 'staff', { isActive: true })).statusCode, 403);
    });

    test('a company id from another tenant is refused', async () => {
        assert.equal((await call('GET', '/api/company/co2/users', 'admin')).statusCode, 403);
    });

    test('an admin cannot add an admin, change the owner, change themselves or another admin', async () => {
        assert.equal((await call('POST', '/api/company/co1/users', 'admin', { email: 'n@x.test', role: 'admin', password: 'password1' })).statusCode, 403);
        assert.equal((await call('PUT', '/api/company/co1/users/owner', 'admin', { role: 'staff' })).statusCode, 400);
        assert.equal((await call('PUT', '/api/company/co1/users/admin', 'admin', { isActive: false })).statusCode, 400);
        assert.equal(t().company_users[1].is_active, true);
    });

    test('an owner cannot change their own membership either', async () => {
        assert.equal((await call('PUT', '/api/company/co1/users/owner', 'owner', { role: 'staff' })).statusCode, 400);
        assert.equal(t().company_users[0].role, 'owner');
    });

    test('an admin can deactivate staff', async () => {
        const res = await call('PUT', '/api/company/co1/users/staff', 'admin', { isActive: false });
        assert.equal(res.statusCode, 200);
        assert.equal(t().company_users[2].is_active, false);
    });
});
