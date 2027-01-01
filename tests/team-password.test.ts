import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { supabaseAdmin } from '../server/src/auth.ts';
import { setTeamMemberPassword } from '../server/src/team.ts';
import { createFakeDb } from './fake-supabase.ts';

const original = (supabaseAdmin as any).from;
let db = createFakeDb();
beforeEach(() => {
    db = createFakeDb();
    (supabaseAdmin as any).from = db.from;
    const t = db.state.tables;
    t.company_users = [
        { company_id: 'co1', user_id: 'owner', role: 'owner', is_active: true },
        { company_id: 'co1', user_id: 'admin', role: 'admin', is_active: true },
        { company_id: 'co1', user_id: 'staff', role: 'staff', is_active: true },
        { company_id: 'co2', user_id: 'other', role: 'staff', is_active: true },
    ];
    t.users = ['owner', 'admin', 'staff', 'other'].map((id) => ({ id, password_hash: 'old', must_change_password: false }));
    t.refresh_tokens = [{ id: 'r1', user_id: 'staff', revoked_at: null }, { id: 'r2', user_id: 'other', revoked_at: null }];
});
afterEach(() => { (supabaseAdmin as any).from = original; });
const user = (id: string) => db.state.tables.users.find((row) => row.id === id)!;

test('staff get a new password, must choose their own, and are logged out', async () => {
    await setTeamMemberPassword('co1', 'staff', 'Newpass@1', 'admin');
    assert.notEqual(user('staff').password_hash, 'old');
    assert.equal(user('staff').must_change_password, true);
    assert.ok(db.state.tables.refresh_tokens[0].revoked_at);
    assert.equal(db.state.tables.refresh_tokens[1].revoked_at, null);
});

test('the owner, an admin (by an admin) and people of another company are refused', async () => {
    await assert.rejects(setTeamMemberPassword('co1', 'owner', 'Newpass@1', 'admin'), (e: any) => e.statusCode === 400);
    await assert.rejects(setTeamMemberPassword('co1', 'admin', 'Newpass@1', 'admin'), (e: any) => e.statusCode === 403);
    await assert.rejects(setTeamMemberPassword('co1', 'other', 'Newpass@1', 'owner'), (e: any) => e.statusCode === 404);
    assert.ok(db.state.tables.users.every((row) => row.password_hash === 'old'));
});
