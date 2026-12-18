import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { supabaseAdmin } from '../server/src/auth.ts';
import { createProjectForCompany, updateProjectRow } from '../server/src/projects/core.ts';
import { contractAmountForModel, stageSetupNotice } from '../server/src/projects/projectRules.ts';
import { validateProjectDates, validateProjectPayload } from '../server/src/validation.ts';

type TableResult = { one?: unknown; list?: unknown[] };

// A stand-in for the Supabase client: every query method returns the same chain, and the awaited result comes
// from the canned data for that table. No network call is made.
function installFakeDatabase(results: Record<string, TableResult>, captured: { updates: unknown[]; rpc: Record<string, unknown>[] }) {
    const original = { from: (supabaseAdmin as any).from, rpc: (supabaseAdmin as any).rpc };
    (supabaseAdmin as any).from = (table: string) => {
        const result = results[table] ?? {};
        const chain: any = new Proxy({}, {
            get(_target, property) {
                if (property === 'maybeSingle' || property === 'single') return async () => ({ data: result.one ?? null, error: null });
                if (property === 'update') return (payload: unknown) => { captured.updates.push(payload); return chain; };
                if (property === 'then') return (resolve: (value: unknown) => void) => resolve({ data: result.list ?? [], error: null, count: (result.list ?? []).length });
                return () => chain;
            },
        });
        return chain;
    };
    (supabaseAdmin as any).rpc = async (_name: string, args: Record<string, unknown>) => {
        captured.rpc.push(args);
        return { data: 'new-project-id', error: null };
    };
    return () => {
        (supabaseAdmin as any).from = original.from;
        (supabaseAdmin as any).rpc = original.rpc;
    };
}

let restore: (() => void) | null = null;
afterEach(() => {
    restore?.();
    restore = null;
});

const newProject = {
    name: 'Villa',
    business_model: 'contract_construction',
    project_type_id: 'type-1',
    project_type_snapshot: 'Independent House',
    contract_amount: 5000000,
};

test('expected completion date cannot be earlier than the start date', () => {
    assert.equal(validateProjectDates('2026-05-10', '2026-05-09'), 'Expected completion date cannot be earlier than the start date.');
    assert.equal(validateProjectDates('2026-05-10', '2026-05-10'), null);
    assert.equal(validateProjectDates('2026-05-10', '2026-06-01'), null);
    assert.equal(validateProjectDates(null, '2026-06-01'), null);
    assert.equal(validateProjectDates('2026-05-10', ''), null);
    assert.equal(validateProjectDates('not-a-date', null), 'Start date must be a valid date.');
});

test('the project payload validator rejects out-of-order dates in snake and camel case', () => {
    assert.match(String(validateProjectPayload({ name: 'A', start_date: '2026-05-10', expected_end_date: '2026-05-01' })), /earlier than the start date/);
    assert.match(String(validateProjectPayload({ name: 'A', startDate: '2026-05-10', expectedEndDate: '2026-05-01' })), /earlier than the start date/);
    assert.equal(validateProjectPayload({ name: 'A', start_date: '2026-05-01', expected_end_date: '2026-05-10' }), null);
});

test('a property development project has no contract amount', () => {
    assert.equal(contractAmountForModel('property_development', 9000000), 0);
    assert.equal(contractAmountForModel(' Property_Development ', '12'), 0);
    assert.equal(contractAmountForModel('contract_construction', '12.5'), 12.5);
    assert.equal(contractAmountForModel('civil_works_contract', undefined), 0);
});

test('the stage notice appears only when no stages were created', () => {
    assert.match(String(stageSetupNotice(0)), /No stage template exists/);
    assert.equal(stageSetupNotice(6), null);
});

test('creating a project requires a project category', async () => {
    restore = installFakeDatabase({}, { updates: [], rpc: [] });
    await assert.rejects(
        createProjectForCompany('company-1', { ...newProject, project_type_id: null, project_type_snapshot: null }, 'user-1'),
        (error: any) => error.statusCode === 400 && /category is required/i.test(error.message),
    );
});

test('a customer from another company is rejected with a clear message', async () => {
    restore = installFakeDatabase({ customers: { one: null } }, { updates: [], rpc: [] });
    await assert.rejects(
        createProjectForCompany('company-1', { ...newProject, customer_id: 'foreign-customer' }, 'user-1'),
        (error: any) => error.statusCode === 400 && /customer was not found for this company/i.test(error.message),
    );
});

test('a project category of another company is rejected with a clear message', async () => {
    restore = installFakeDatabase(
        { project_types: { one: { id: 'type-1', company_id: 'other-company', is_active: true } } },
        { updates: [], rpc: [] },
    );
    await assert.rejects(
        createProjectForCompany('company-1', newProject, 'user-1'),
        (error: any) => error.statusCode === 400 && /category is not available for this company/i.test(error.message),
    );
});

test('a built-in category and the company\'s own customer create the project', async () => {
    const captured = { updates: [], rpc: [] as Record<string, unknown>[] };
    restore = installFakeDatabase(
        {
            customers: { one: { id: 'customer-1' } },
            project_types: { one: { id: 'type-1', company_id: null, is_active: true } },
            projects: { one: { id: 'new-project-id' }, list: [] },
        },
        captured,
    );
    const project = await createProjectForCompany('company-1', { ...newProject, customer_id: 'customer-1' }, 'user-1');
    assert.equal((project as any).id, 'new-project-id');
    assert.equal(captured.rpc[0].p_project_type_id, 'type-1');
    assert.equal(captured.rpc[0].p_contract_amount, 5000000);
});

test('the server stores no contract amount for a property development project', async () => {
    const captured = { updates: [], rpc: [] as Record<string, unknown>[] };
    restore = installFakeDatabase(
        {
            project_types: { one: { id: 'type-1', company_id: null, is_active: true } },
            projects: { one: { id: 'new-project-id' }, list: [] },
        },
        captured,
    );
    await createProjectForCompany(
        'company-1',
        { ...newProject, business_model: 'property_development', development_arrangement: 'self', contract_amount: 9000000 },
        'user-1',
    );
    assert.equal(captured.rpc[0].p_contract_amount, 0);
});

const existingProject = {
    id: 'project-1',
    company_id: 'company-1',
    name: 'Villa',
    business_model: 'contract_construction',
    project_type_id: 'type-1',
    customer_id: null,
    source_document_id: null,
    contract_amount: 100,
    start_date: '2026-06-01',
    expected_end_date: '2026-05-01',
    status: 'planned',
};

test('changing a date to an earlier end is rejected on update', async () => {
    restore = installFakeDatabase({ projects: { one: existingProject }, project_units: { list: [] } }, { updates: [], rpc: [] });
    await assert.rejects(
        updateProjectRow('project-1', { expected_end_date: '2026-04-01' }),
        (error: any) => error.statusCode === 400 && /earlier than the start date/.test(error.message),
    );
});

test('a status change still works on an older project whose dates are out of order', async () => {
    const captured = { updates: [] as unknown[], rpc: [] };
    restore = installFakeDatabase({ projects: { one: existingProject }, project_units: { list: [] } }, captured);
    await updateProjectRow('project-1', { status: 'on_hold' });
    assert.deepEqual(captured.updates, [{ status: 'on_hold' }]);
});

test('update ignores a contract amount sent for a property development project', async () => {
    const captured = { updates: [] as unknown[], rpc: [] };
    const developmentProject = { ...existingProject, business_model: 'property_development', development_arrangement: 'self', start_date: null, expected_end_date: null };
    restore = installFakeDatabase({ projects: { one: developmentProject }, project_units: { list: [] } }, captured);
    await updateProjectRow('project-1', { name: 'Tower', contract_amount: 777 });
    assert.deepEqual(captured.updates, [{ name: 'Tower' }]);
});

test('update refuses to clear the project category and to use a foreign customer', async () => {
    restore = installFakeDatabase({ projects: { one: existingProject }, project_units: { list: [] }, customers: { one: null } }, { updates: [], rpc: [] });
    await assert.rejects(
        updateProjectRow('project-1', { project_type_id: null }),
        (error: any) => error.statusCode === 400 && /category is required/i.test(error.message),
    );
    await assert.rejects(
        updateProjectRow('project-1', { customer_id: 'foreign-customer' }),
        (error: any) => error.statusCode === 400 && /customer was not found for this company/i.test(error.message),
    );
});
