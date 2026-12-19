import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import {
    createInvestorContributionForInvestor,
    deleteInvestorContributionRow,
    getInvestorContributionHistory,
    listInvestorContributionsForInvestor,
    updateInvestorContributionRow,
} from '../server/src/projects/investors.ts';
import { createFakeDb } from './fake-supabase.ts';

const original = (supabaseAdmin as any).from;
let db = createFakeDb();
const t = () => db.state.tables;

beforeEach(() => {
    db = createFakeDb();
    (supabaseAdmin as any).from = db.from;
    t().projects = [{ id: 'pr1', company_id: 'co1' }, { id: 'pr2', company_id: 'co2' }];
    t().project_investors = [
        { id: 'inv1', project_id: 'pr1', company_id: 'co1', is_active: true },
        { id: 'inv2', project_id: 'pr1', company_id: 'co1', is_active: false },
        { id: 'invX', project_id: 'pr2', company_id: 'co2', is_active: true },
    ];
    t().project_investor_contributions = [
        { id: 'c1', project_investor_id: 'inv1', project_id: 'pr1', company_id: 'co1', amount: 100, contribution_date: '2026-01-01', created_by: 'u1', created_at: '2026-01-01T00:00:00Z', voided_at: null },
        { id: 'c2', project_investor_id: 'inv1', project_id: 'pr1', company_id: 'co1', amount: 50, contribution_date: '2026-01-02', created_by: 'u1', created_at: '2026-01-02T00:00:00Z', voided_at: '2026-02-01T00:00:00Z', voided_by: 'u2', void_reason: 'Entered twice' },
        { id: 'cX', project_investor_id: 'invX', project_id: 'pr2', company_id: 'co2', amount: 999, contribution_date: '2026-01-01', created_at: '2026-01-01T00:00:00Z', voided_at: null },
    ];
    t().project_investor_contribution_edits = [
        { id: 'e1', contribution_id: 'c1', company_id: 'co1', old_amount: 90, new_amount: 100, old_contribution_date: '2026-01-01', new_contribution_date: '2026-01-01', old_reference_number: null, new_reference_number: 'UTR1', old_notes: null, new_notes: null, edited_by: 'u2', edited_at: '2026-01-05T00:00:00Z' },
    ];
    t().users = [{ id: 'u1', email: 'owner@example.com' }, { id: 'u2', email: 'admin@example.com' }];
    t().user_profiles = [{ user_id: 'u2', full_name: 'Asha Admin' }];
});
afterEach(() => { (supabaseAdmin as any).from = original; });

describe('contribution listing', () => {
    test('voided entries are hidden unless asked for', async () => {
        assert.deepEqual((await listInvestorContributionsForInvestor('inv1', 'co1')).map((r: any) => r.id), ['c1']);
        assert.deepEqual((await listInvestorContributionsForInvestor('inv1', 'co1', true)).map((r: any) => r.id).sort(), ['c1', 'c2']);
    });

    test("another company's investor lists nothing", async () => {
        assert.deepEqual(await listInvestorContributionsForInvestor('invX', 'co1', true), []);
    });
});

describe('contribution history', () => {
    test('lists the recording, each edit with old and new values, and the void with actor and reason', async () => {
        const events = await getInvestorContributionHistory('c1', 'co1');
        assert.deepEqual(events.map((e) => e.type), ['created', 'edited']);
        assert.equal(events[0].by, 'owner@example.com');
        assert.equal(events[1].by, 'Asha Admin');
        assert.deepEqual(events[1].changes, [
            { field: 'amount', from: 90, to: 100 },
            { field: 'referenceNumber', from: null, to: 'UTR1' },
        ]);

        const voided = await getInvestorContributionHistory('c2', 'co1');
        assert.deepEqual(voided.map((e) => e.type), ['created', 'voided']);
        assert.equal(voided[1].by, 'Asha Admin');
        assert.equal(voided[1].reason, 'Entered twice');
    });

    test('history of another company is refused', async () => {
        await assert.rejects(getInvestorContributionHistory('cX', 'co1'), (err: any) => err.statusCode === 403);
        await assert.rejects(getInvestorContributionHistory('missing', 'co1'), (err: any) => err.statusCode === 404);
    });
});

describe('contribution rules', () => {
    test('amount and date are validated, and a removed investor cannot receive money', async () => {
        const reject = (payload: any, investor = 'inv1') => assert.rejects(createInvestorContributionForInvestor(investor, 'co1', payload, 'u1'), (err: any) => err.statusCode === 400);
        await reject({ amount: 0 });
        await reject({ amount: 1e15 });
        await reject({ amount: 10, contributionDate: '2026-02-31' });
        await reject({ amount: 10, contributionDate: '2999-01-01' });
        await reject({ amount: 10 }, 'inv2');
        const created = await createInvestorContributionForInvestor('inv1', 'co1', { amount: 10.456, contributionDate: '2026-01-10' }, 'u1');
        assert.equal(created.amount, 10.46);
    });

    test('an edit stamps who changed it, and a voided entry cannot be edited or re-voided into a change', async () => {
        const updated = await updateInvestorContributionRow('c1', 'co1', { amount: 120 }, 'u2');
        assert.equal(updated.amount, 120);
        assert.equal(updated.updated_by, 'u2');
        await assert.rejects(updateInvestorContributionRow('c2', 'co1', { amount: 1 }, 'u2'), (err: any) => err.statusCode === 409);
        await assert.rejects(updateInvestorContributionRow('c1', 'co1', { contributionDate: null }, 'u2'), (err: any) => err.statusCode === 400);
        await deleteInvestorContributionRow('c2', 'co1', { userId: 'u3', reason: 'x' });
        assert.equal(t().project_investor_contributions.find((r) => r.id === 'c2')!.voided_by, 'u2');
    });
});
