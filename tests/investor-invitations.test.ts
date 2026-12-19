import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { resolveProjectScopedAccess } from '../server/src/authz.ts';
import {
    acceptInvestorInvitation,
    getInvestorInvitationPreview,
    hashInvitationToken,
    inviteProjectInvestor,
    investorRowGrantsAccess,
    revokeProjectInvestorAccess,
} from '../server/src/projects/investorInvitations.ts';
import { createFakeDb } from './fake-supabase.ts';

const original = (supabaseAdmin as any).from;
let db = createFakeDb();
const t = () => db.state.tables;
const row = (id: string) => t().project_investors.find((r) => r.id === id)!;
const GENERIC = /invalid or has expired/;

beforeEach(() => {
    db = createFakeDb();
    (supabaseAdmin as any).from = db.from;
    t().projects = [{ id: 'pr1', company_id: 'co1', name: 'Tower A' }, { id: 'pr2', company_id: 'co1', name: 'Tower B' }, { id: 'pr3', company_id: 'co2', name: 'Other' }];
    t().users = [
        { id: 'admin', email: 'admin@co1.test', role: 'user', is_active: true },
        { id: 'u1', email: 'ravi@x.test', role: 'user', is_active: true },
        { id: 'u2', email: 'other@x.test', role: 'user', is_active: true },
        { id: 'u3', email: 'member@x.test', role: 'user', is_active: true },
        { id: 'u4', email: 'client@x.test', role: 'client', is_active: true },
    ];
    t().company_users = [{ id: 'm1', company_id: 'co1', user_id: 'admin', role: 'admin' }, { id: 'm2', company_id: 'co1', user_id: 'u3', role: 'staff' }];
    t().project_investors = [
        { id: 'i1', project_id: 'pr1', company_id: 'co1', name: 'Ravi', email: 'ravi@x.test', user_id: null, is_active: true, invitation_status: 'none' },
        { id: 'i2', project_id: 'pr2', company_id: 'co1', name: 'Ravi', email: 'ravi@x.test', user_id: null, is_active: true, invitation_status: 'none' },
        { id: 'i3', project_id: 'pr1', company_id: 'co1', name: 'Member', email: 'member@x.test', user_id: null, is_active: true, invitation_status: 'none' },
        { id: 'i4', project_id: 'pr1', company_id: 'co1', name: 'Client', email: 'client@x.test', user_id: null, is_active: true, invitation_status: 'none' },
        { id: 'i5', project_id: 'pr3', company_id: 'co2', name: 'Foreign', email: 'f@x.test', user_id: null, is_active: true, invitation_status: 'none' },
    ];
});
afterEach(() => { (supabaseAdmin as any).from = original; });

describe('inviting', () => {
    test('stores only the token hash and a 7 day expiry; re-inviting invalidates the old token', async () => {
        const first = await inviteProjectInvestor('i1', 'co1', 'admin');
        assert.equal(row('i1').invitation_status, 'pending');
        assert.equal(row('i1').invitation_token_hash, hashInvitationToken(first.token));
        assert.notEqual(row('i1').invitation_token_hash, first.token);
        const days = (new Date(first.expiresAt).getTime() - Date.now()) / 86_400_000;
        assert.ok(days > 6.99 && days <= 7);
        assert.equal('invitation_token_hash' in first.investor, false);

        const second = await inviteProjectInvestor('i1', 'co1', 'admin');
        assert.notEqual(second.token, first.token);
        await assert.rejects(getInvestorInvitationPreview(first.token), GENERIC);
        assert.equal((await getInvestorInvitationPreview(second.token)).maskedEmail, 'r***@x.test');
    });

    test("another company's investor, a removed investor and a missing email are refused", async () => {
        await assert.rejects(inviteProjectInvestor('i5', 'co1', 'admin'), (e: any) => e.statusCode === 404);
        row('i2').is_active = false;
        await assert.rejects(inviteProjectInvestor('i2', 'co1', 'admin'), (e: any) => e.statusCode === 400);
        row('i1').email = null;
        await assert.rejects(inviteProjectInvestor('i1', 'co1', 'admin'), (e: any) => e.statusCode === 400);
    });

    test('an investor who already has access cannot be invited again', async () => {
        Object.assign(row('i1'), { user_id: 'u1', invitation_status: 'accepted' });
        await assert.rejects(inviteProjectInvestor('i1', 'co1', 'admin'), (e: any) => e.statusCode === 409);
    });
});

describe('accepting', () => {
    test('the exact email links the account once, promotes a plain user, and never marks the email verified', async () => {
        const { token } = await inviteProjectInvestor('i1', 'co1', 'admin');
        assert.deepEqual(await acceptInvestorInvitation(token, 'u1'), { projectId: 'pr1' });
        assert.equal(row('i1').user_id, 'u1');
        assert.equal(row('i1').invitation_status, 'accepted');
        assert.equal(row('i1').invitation_token_hash, null);
        assert.equal(t().users.find((u) => u.id === 'u1')!.role, 'investor');
        assert.equal('email_verified' in t().users.find((u) => u.id === 'u1')!, false);
        await assert.rejects(acceptInvestorInvitation(token, 'u1'), GENERIC);
    });

    test('a different email, a company member and another role are refused with the reason; bad or expired tokens stay generic', async () => {
        const { token } = await inviteProjectInvestor('i1', 'co1', 'admin');
        await assert.rejects(acceptInvestorInvitation(token, 'u2'), /different email address/);
        const member = await inviteProjectInvestor('i3', 'co1', 'admin');
        await assert.rejects(acceptInvestorInvitation(member.token, 'u3'), /Company accounts cannot/);
        const client = await inviteProjectInvestor('i4', 'co1', 'admin');
        await assert.rejects(acceptInvestorInvitation(client.token, 'u4'), /type of account/);
        await assert.rejects(acceptInvestorInvitation('x'.repeat(96), 'u1'), GENERIC);
        row('i1').invitation_expires_at = new Date(Date.now() - 1000).toISOString();
        await assert.rejects(acceptInvestorInvitation(token, 'u1'), GENERIC);
        assert.equal(row('i1').user_id, null);
        assert.equal(t().users.find((u) => u.id === 'u2')!.role, 'user');
    });

    test('one account can accept invitations for several projects', async () => {
        const a = await inviteProjectInvestor('i1', 'co1', 'admin');
        const b = await inviteProjectInvestor('i2', 'co1', 'admin');
        await acceptInvestorInvitation(a.token, 'u1');
        await acceptInvestorInvitation(b.token, 'u1');
        const scope = await resolveProjectScopedAccess('u1');
        assert.deepEqual([...(scope?.authorizedProjectIds ?? [])].sort(), ['pr1', 'pr2']);
    });
});

describe('revoking and re-inviting', () => {
    test('revoking keeps user_id, blocks portal access, and clears any token', async () => {
        row('i2').is_active = false; // keep the email fallback of the second project out of this check
        const { token } = await inviteProjectInvestor('i1', 'co1', 'admin');
        await acceptInvestorInvitation(token, 'u1');
        assert.deepEqual((await resolveProjectScopedAccess('u1'))?.authorizedProjectIds, ['pr1']);

        await revokeProjectInvestorAccess('i1', 'co1');
        assert.equal(row('i1').user_id, 'u1');
        assert.equal(row('i1').invitation_status, 'revoked');
        assert.equal(row('i1').invitation_token_hash, null);
        assert.deepEqual((await resolveProjectScopedAccess('u1'))?.authorizedProjectIds ?? [], []);
    });

    test('a re-invited investor stays blocked until accepting, then regains access', async () => {
        row('i2').is_active = false; // keep the email fallback of the second project out of this check
        const first = await inviteProjectInvestor('i1', 'co1', 'admin');
        await acceptInvestorInvitation(first.token, 'u1');
        await revokeProjectInvestorAccess('i1', 'co1');

        const again = await inviteProjectInvestor('i1', 'co1', 'admin');
        assert.equal(row('i1').user_id, 'u1');
        assert.deepEqual((await resolveProjectScopedAccess('u1'))?.authorizedProjectIds ?? [], []);
        await assert.rejects(acceptInvestorInvitation(first.token, 'u1'), GENERIC);

        await acceptInvestorInvitation(again.token, 'u1');
        assert.deepEqual((await resolveProjectScopedAccess('u1'))?.authorizedProjectIds, ['pr1']);
    });

    test('revoking an email-matched, not yet linked investor also blocks the email fallback', async () => {
        t().users.find((u) => u.id === 'u1')!.role = 'investor';
        assert.deepEqual((await resolveProjectScopedAccess('u1'))?.authorizedProjectIds.sort(), ['pr1', 'pr2']);
        await revokeProjectInvestorAccess('i1', 'co1');
        assert.deepEqual((await resolveProjectScopedAccess('u1'))?.authorizedProjectIds, ['pr2']);
    });
});

describe('access rule', () => {
    test('revoked and linked-but-pending rows give no access; unlinked and plain rows keep it', () => {
        assert.equal(investorRowGrantsAccess({ invitation_status: 'revoked', user_id: 'u' }), false);
        assert.equal(investorRowGrantsAccess({ invitation_status: 'revoked', user_id: null }), false);
        assert.equal(investorRowGrantsAccess({ invitation_status: 'pending', user_id: 'u' }), false);
        assert.equal(investorRowGrantsAccess({ invitation_status: 'pending', user_id: null }), true);
        assert.equal(investorRowGrantsAccess({ invitation_status: 'accepted', user_id: 'u' }), true);
        assert.equal(investorRowGrantsAccess({ invitation_status: 'none', user_id: 'u' }), true);
        assert.equal(investorRowGrantsAccess({ user_id: 'u' }), true);
    });
});
