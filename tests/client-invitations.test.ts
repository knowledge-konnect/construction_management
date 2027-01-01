import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { resolveProjectScopedAccess } from '../server/src/authz.ts';
import { createProjectClientAccessForProject, listProjectClientAccessForProject, revokeProjectClientAccessRow } from '../server/src/projects/clientAccess.ts';
import { acceptClientInvitation, getClientInvitationPreview } from '../server/src/projects/clientInvitations.ts';
import { createFakeDb } from './fake-supabase.ts';

const original = (supabaseAdmin as any).from;
let db = createFakeDb();
const t = () => db.state.tables;
const invite = (email = 'ramesh@x.test') => createProjectClientAccessForProject('pr1', 'co1', { email }, 'admin') as Promise<any>;
const accessOf = async (userId: string) => (await resolveProjectScopedAccess(userId))?.authorizedProjectIds ?? [];

beforeEach(() => {
    db = createFakeDb();
    (supabaseAdmin as any).from = db.from;
    t().projects = [{ id: 'pr1', company_id: 'co1', name: 'Ramesh House', business_model: 'contract_construction', customer_id: 'c1' }];
    t().parties = [{ id: 'p1', company_id: 'co1', email: 'ramesh@x.test', is_customer: true, is_active: true, is_deleted: false }];
    t().customers = [{ id: 'c1', company_id: 'co1', party_id: 'p1', is_deleted: false }];
    t().users = [
        { id: 'u1', email: 'ramesh@x.test', role: 'user', is_active: true },
        { id: 'u2', email: 'other@x.test', role: 'user', is_active: true },
    ];
    t().company_users = [];
    t().project_client_access = [];
    t().project_investors = [];
});
afterEach(() => { (supabaseAdmin as any).from = original; });

test('a customer without an account gets a link; only the invited email can use it, once', async () => {
    const { invitation, ...row } = await invite();
    assert.equal(row.invitation_status, 'pending');
    assert.equal('invitation_token_hash' in row, false);
    assert.notEqual(t().project_client_access[0].invitation_token_hash, invitation.token);
    assert.equal((await getClientInvitationPreview(invitation.token))?.maskedEmail, 'r***@x.test');

    await assert.rejects(acceptClientInvitation(invitation.token, 'u2'), /different email address/);
    assert.deepEqual(await accessOf('u1'), []);
    assert.deepEqual(await acceptClientInvitation(invitation.token, 'u1'), { kind: 'client', projectId: 'pr1' });
    assert.equal(t().users[0].role, 'client');
    assert.equal(t().users[1].role, 'user');
    assert.deepEqual(await accessOf('u1'), ['pr1']);
    assert.equal(await acceptClientInvitation(invitation.token, 'u1'), null);
    await assert.rejects(invite(), (e: any) => e.statusCode === 409);
});

test('inviting again replaces the old link; an expired link does nothing', async () => {
    const first = await invite();
    const second = await invite();
    assert.equal(t().project_client_access.length, 1);
    assert.equal(await getClientInvitationPreview(first.invitation.token), null);
    t().project_client_access[0].invitation_expires_at = new Date(Date.now() - 1000).toISOString();
    assert.equal(await acceptClientInvitation(second.invitation.token, 'u1'), null);
});

test('a company account is refused, and only a customer contact of the company can be invited', async () => {
    t().company_users = [{ id: 'm1', company_id: 'co9', user_id: 'u1', role: 'staff' }];
    const { invitation } = await invite();
    await assert.rejects(acceptClientInvitation(invitation.token, 'u1'), /Company accounts cannot/);
    assert.equal(t().users[0].role, 'user');
    await assert.rejects(invite('other@x.test'), (e: any) => e.statusCode === 400);
    await assert.rejects(createProjectClientAccessForProject('pr1', 'co2', { email: 'ramesh@x.test' }, 'admin'), (e: any) => e.statusCode === 404);
});

test('access can be removed, and an existing customer account gets it back at once', async () => {
    const { invitation } = await invite();
    await acceptClientInvitation(invitation.token, 'u1');
    t().project_client_access[0].projects = { id: 'pr1', company_id: 'co1' };
    await revokeProjectClientAccessRow(t().project_client_access[0].id, 'co1');
    assert.deepEqual(await accessOf('u1'), []);
    const again = await invite();
    assert.equal(again.invitation, undefined);
    assert.deepEqual(await accessOf('u1'), ['pr1']);
    assert.equal((await listProjectClientAccessForProject('pr1', 'co1')).length, 1);
});
