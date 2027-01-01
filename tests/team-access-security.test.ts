import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { createProjectClientAccessForProject, revokeProjectClientAccessRow } from '../server/src/projects/clientAccess.ts';
import { createProjectInvestorForProject, updateProjectInvestorRow } from '../server/src/projects/investors.ts';
import { createOrLinkTeamMember, updateTeamMember } from '../server/src/team.ts';
import { createFakeDb } from './fake-supabase.ts';

const original = (supabaseAdmin as any).from;
let db = createFakeDb();
const t = () => db.state.tables;

beforeEach(() => {
    db = createFakeDb();
    (supabaseAdmin as any).from = db.from;
    t().users = [
        { id: 'owner', email: 'owner@co1.test', role: 'user' },
        { id: 'admin', email: 'admin@co1.test', role: 'user' },
        { id: 'staff2', email: 'staff2@other.test', role: 'user' },
        { id: 'cli1', email: 'client@x.test', role: 'client' },
        { id: 'cli2', email: 'stranger@x.test', role: 'client' },
        { id: 'inv1', email: 'investor@x.test', role: 'investor' },
    ];
    t().company_users = [
        { id: 'm1', company_id: 'co1', user_id: 'owner', role: 'owner', is_active: true },
        { id: 'm2', company_id: 'co1', user_id: 'admin', role: 'admin', is_active: true },
        { id: 'm3', company_id: 'co2', user_id: 'staff2', role: 'staff', is_active: true },
    ];
    t().projects = [{ id: 'pr1', company_id: 'co1', business_model: 'contract_construction', customer_id: 'cu1' }, { id: 'pr2', company_id: 'co2' }, { id: 'pr3', company_id: 'co1', business_model: 'property_development', customer_id: null }];
    t().parties = [
        { id: 'pa1', company_id: 'co1', email: 'client@x.test', is_customer: true, is_active: true, is_deleted: false },
        { id: 'pa2', company_id: 'co2', email: 'stranger@x.test', is_customer: true, is_active: true, is_deleted: false },
    ];
    t().project_client_access = [];
    t().project_investors = [];
    t().refresh_tokens = [{ id: 'rt1', user_id: 'admin', revoked_at: null }, { id: 'rt2', user_id: 'owner', revoked_at: null }];
    t().customers = [
        { id: 'cu1', company_id: 'co1', party_id: 'pa1', mobile: '9000000001', is_deleted: false },
        { id: 'cu9', company_id: 'co1', party_id: 'pa3', mobile: '9000000009', is_deleted: false },
    ];
    t().parties.push({ id: 'pa3', company_id: 'co1', email: 'other@x.test', is_customer: true, is_active: true, is_deleted: false });
    t().users.push({ id: 'cli3', email: 'other@x.test', role: 'client' });
    t().documents = [];
});
afterEach(() => { (supabaseAdmin as any).from = original; });

const REJECTS = (fn: () => Promise<unknown>, status: number, message: RegExp) =>
    assert.rejects(fn(), (err: any) => { assert.equal(err.statusCode, status); assert.match(err.message, message); return true; });

describe('adding a team member', () => {
    test('re-adding the owner cannot overwrite their role', async () => {
        await REJECTS(() => createOrLinkTeamMember('co1', 'owner@co1.test', 'staff', undefined, null, 'owner'), 409, /already a member/);
        assert.equal(t().company_users[0].role, 'owner');
    });

    test('re-adding an existing admin is refused', async () => {
        await REJECTS(() => createOrLinkTeamMember('co1', 'admin@co1.test', 'staff', undefined, null, 'owner'), 409, /already a member/);
        assert.equal(t().company_users[1].role, 'admin');
    });

    test('a member of another company is refused', async () => {
        await REJECTS(() => createOrLinkTeamMember('co1', 'staff2@other.test', 'staff', undefined, null, 'owner'), 409, /another company/);
    });

    test('client and investor accounts are never linked as company members', async () => {
        await REJECTS(() => createOrLinkTeamMember('co1', 'client@x.test', 'admin', undefined, null, 'owner'), 409, /customer or investor/);
        await REJECTS(() => createOrLinkTeamMember('co1', 'investor@x.test', 'admin', undefined, null, 'owner'), 409, /customer or investor/);
        assert.equal(t().company_users.length, 3);
    });
});

describe('updating a team member', () => {
    test('the owner cannot be demoted or deactivated', async () => {
        await REJECTS(() => updateTeamMember('co1', 'owner', { role: 'staff' }, 'owner'), 400, /owner/);
        await REJECTS(() => updateTeamMember('co1', 'owner', { isActive: false }, 'owner'), 400, /owner/);
        assert.equal(t().company_users[0].is_active, true);
    });

    test('a member of another company is not found', async () => {
        await REJECTS(() => updateTeamMember('co1', 'staff2', { isActive: false }, 'owner'), 404, /not found/);
        assert.equal(t().company_users[2].is_active, true);
    });

    test('invalid or empty updates are rejected', async () => {
        await REJECTS(() => updateTeamMember('co1', 'admin', { isActive: 'false' as any }, 'owner'), 400, /true or false/);
        await REJECTS(() => updateTeamMember('co1', 'admin', { role: 'owner' as any }, 'owner'), 400, /admin or staff/);
        await REJECTS(() => updateTeamMember('co1', 'admin', {}, 'owner'), 400, /Nothing to update/);
    });

    test('a valid change is applied', async () => {
        await updateTeamMember('co1', 'admin', { role: 'staff', isActive: false }, 'owner');
        assert.equal(t().company_users[1].role, 'staff');
        assert.equal(t().company_users[1].is_active, false);
    });
});

describe('customer project access', () => {
    test('an email that is not a customer contact of the company is refused', async () => {
        await REJECTS(() => createProjectClientAccessForProject('pr1', 'co1', { email: 'someone@x.test' }, 'admin'), 400, /customer contact/);
        assert.equal(t().project_client_access.length, 0);
    });

    test("another company's customer contact is refused", async () => {
        await REJECTS(() => createProjectClientAccessForProject('pr1', 'co1', { email: 'stranger@x.test' }, 'admin'), 400, /customer contact/);
    });

    test("a project of another company is not found", async () => {
        await REJECTS(() => createProjectClientAccessForProject('pr2', 'co1', { email: 'client@x.test' }, 'admin'), 404, /Project not found/);
    });

    test('an inactive or deleted customer contact is refused', async () => {
        t().parties[0].is_active = false;
        await REJECTS(() => createProjectClientAccessForProject('pr1', 'co1', { email: 'client@x.test' }, 'admin'), 400, /customer contact/);
        t().parties[0].is_active = true;
        t().parties[0].is_deleted = true;
        await REJECTS(() => createProjectClientAccessForProject('pr1', 'co1', { email: 'client@x.test' }, 'admin'), 400, /customer contact/);
    });

    test('a customer contact with a client account is granted access, matched case-insensitively', async () => {
        const row = await createProjectClientAccessForProject('pr1', 'co1', { email: 'Client@X.test' }, 'admin');
        assert.equal(row.project_id, 'pr1');
        assert.equal(row.user_id, 'cli1');
        assert.equal(row.invitation_status, 'accepted');
    });

    test('revoking access of another company is forbidden', async () => {
        t().project_client_access = [{ id: 'a1', project_id: 'pr2', email: 'x', invitation_status: 'accepted', projects: { id: 'pr2', company_id: 'co2' } }];
        await REJECTS(() => revokeProjectClientAccessRow('a1', 'co1'), 403, /different company/);
        assert.equal(t().project_client_access[0].invitation_status, 'accepted');
    });
});

describe('investor user linking', () => {
    test('a client-supplied userId must be an investor account that is not a company member', async () => {
        for (const userId of ['admin', 'cli1', 'missing']) {
            await REJECTS(() => createProjectInvestorForProject('pr1', 'co1', { name: 'Inv', userId }, 'admin'), 400, /investor account/);
        }
        assert.equal(t().project_investors.length, 0);
    });

    test('updating an investor cannot attach a non-investor user', async () => {
        t().project_investors = [{ id: 'i1', project_id: 'pr1', company_id: 'co1', user_id: null, is_active: true }];
        await REJECTS(() => updateProjectInvestorRow('i1', 'co1', { userId: 'admin' }), 400, /investor account/);
        assert.equal(t().project_investors[0].user_id, null);
    });

    test('updating an investor of another company is forbidden', async () => {
        t().project_investors = [{ id: 'i2', project_id: 'pr2', company_id: 'co2', user_id: null, is_active: true }];
        await REJECTS(() => updateProjectInvestorRow('i2', 'co1', { canViewFinancials: true }), 403, /different company/);
        assert.equal(t().project_investors[0].can_view_financials, undefined);
    });
});

describe('admin management is owner-only', () => {
    test('an admin cannot add an admin', async () => {
        await REJECTS(() => createOrLinkTeamMember('co1', 'new@x.test', 'admin', 'password1', null, 'admin'), 403, /owner/);
    });

    test('an admin cannot change or deactivate another admin, or promote staff to admin', async () => {
        t().company_users.push({ id: 'm9', company_id: 'co1', user_id: 'staff9', role: 'staff', is_active: true });
        await REJECTS(() => updateTeamMember('co1', 'admin', { isActive: false }, 'admin'), 403, /owner/);
        await REJECTS(() => updateTeamMember('co1', 'admin', { role: 'staff' }, 'admin'), 403, /owner/);
        await REJECTS(() => updateTeamMember('co1', 'staff9', { role: 'admin' }, 'admin'), 403, /owner/);
        assert.equal(t().company_users[1].role, 'admin');
        assert.equal(t().company_users[3].role, 'staff');
    });

    test('an admin can still manage staff', async () => {
        t().company_users.push({ id: 'm9', company_id: 'co1', user_id: 'staff9', role: 'staff', is_active: true });
        await updateTeamMember('co1', 'staff9', { isActive: false }, 'admin');
        assert.equal(t().company_users[3].is_active, false);
    });

    test('the owner can manage admins', async () => {
        await updateTeamMember('co1', 'admin', { role: 'staff' }, 'owner');
        assert.equal(t().company_users[1].role, 'staff');
    });
});

describe('deactivating a member ends their sessions', () => {
    test('their refresh tokens are revoked, and nobody else\'s', async () => {
        await updateTeamMember('co1', 'admin', { isActive: false }, 'owner');
        assert.ok(t().refresh_tokens[0].revoked_at);
        assert.equal(t().refresh_tokens[1].revoked_at, null);
    });

    test('a role change keeps the sessions', async () => {
        await updateTeamMember('co1', 'admin', { role: 'staff' }, 'owner');
        assert.equal(t().refresh_tokens[0].revoked_at, null);
    });
});

describe('customer access is checked against the project', () => {
    test("the project's own customer is accepted; another customer is refused", async () => {
        const row = await createProjectClientAccessForProject('pr1', 'co1', { email: 'client@x.test' }, 'admin');
        assert.equal(row.user_id, 'cli1');
        await REJECTS(() => createProjectClientAccessForProject('pr1', 'co1', { email: 'other@x.test' }, 'admin'), 400, /different customer/);
    });

    test('on an apartment project only a buyer with a booking is accepted', async () => {
        await REJECTS(() => createProjectClientAccessForProject('pr3', 'co1', { email: 'client@x.test' }, 'admin'), 400, /no booking/);
        t().documents = [{ id: 'd1', company_id: 'co1', project_id: 'pr3', document_type: 'BookingReceipt', is_deleted: false, customer_id: 'cu1' }];
        const row = await createProjectClientAccessForProject('pr3', 'co1', { email: 'client@x.test' }, 'admin');
        assert.equal(row.project_id, 'pr3');
        await REJECTS(() => createProjectClientAccessForProject('pr3', 'co1', { email: 'other@x.test' }, 'admin'), 400, /no booking/);
    });

    test('a project without an assigned customer is refused, except apartment projects', async () => {
        t().projects.push({ id: 'pr4', company_id: 'co1', business_model: 'contract_construction', customer_id: null });
        await REJECTS(() => createProjectClientAccessForProject('pr4', 'co1', { email: 'client@x.test' }, 'admin'), 400, /Assign a customer/);
        assert.equal(t().project_client_access.length, 0);
    });

    test('a contact without a customer record is refused', async () => {
        t().customers = [];
        await REJECTS(() => createProjectClientAccessForProject('pr1', 'co1', { email: 'client@x.test' }, 'admin'), 400, /no customer record/);
    });

    test('the invitation token hash is never returned', async () => {
        const row: any = await createProjectClientAccessForProject('pr1', 'co1', { email: 'client@x.test', invitationTokenHash: 'secret' }, 'admin');
        assert.equal('invitation_token_hash' in row, false);
        assert.notEqual(t().project_client_access[0].invitation_token_hash, 'secret', 'a token hash sent by the browser is never stored');
    });
});

describe('investor email must come from a contact', () => {
    beforeEach(() => {
        t().parties.push({ id: 'pi1', company_id: 'co1', email: 'investor@x.test', is_investor: true, is_active: true, is_deleted: false });
    });

    test('an email that is not an investor contact is refused', async () => {
        await REJECTS(() => createProjectInvestorForProject('pr1', 'co1', { name: 'Inv', email: 'nobody@x.test' }, 'admin'), 400, /investor contact/);
        assert.equal(t().project_investors.length, 0);
    });

    test('a linked contact must match the email sent', async () => {
        await REJECTS(() => createProjectInvestorForProject('pr1', 'co1', { name: 'Inv', partyId: 'pi1', email: 'nobody@x.test' }, 'admin'), 400, /match the linked contact/);
    });

    test('an investor contact with an investor account is granted access', async () => {
        const row = await createProjectInvestorForProject('pr1', 'co1', { name: 'Inv', email: 'Investor@x.test' }, 'admin');
        assert.equal(row.project_id, 'pr1');
    });

    test('an investor contact without an app account can be added; access comes later by invitation', async () => {
        t().parties.push({ id: 'pi2', company_id: 'co1', email: 'noaccount@x.test', is_investor: true, is_active: true, is_deleted: false });
        const row = await createProjectInvestorForProject('pr1', 'co1', { name: 'No Account', email: 'noaccount@x.test' }, 'admin');
        assert.equal(row.user_id, null);
        await REJECTS(() => createProjectInvestorForProject('pr1', 'co1', { name: 'Again', email: 'noaccount@x.test' }, 'admin'), 409, /already/);
    });

    test('changing the email of an investor to a non-contact is refused', async () => {
        t().project_investors = [{ id: 'i1', project_id: 'pr1', company_id: 'co1', user_id: null, email: null, party_id: null, is_active: true }];
        await REJECTS(() => updateProjectInvestorRow('i1', 'co1', { email: 'nobody@x.test' }), 400, /investor contact/);
        assert.equal(t().project_investors[0].email, null);
    });
});
