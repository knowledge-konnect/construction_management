import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    buildNextProjectState,
    computeStageProgress,
    describeDeleteBlockers,
    isProjectNumberConflict,
    nextProjectNumber,
    normalizeProjectBody,
    pickField,
} from '../server/src/projects/projectRules.ts';
import { validateProjectPayload } from '../server/src/validation.ts';

const contractProject = {
    name: 'Villa',
    business_model: 'contract_construction',
    site_address: '12 MG Road',
    customer_id: 'cust-1',
    source_document_id: 'quote-1',
    status: 'planned',
    contract_amount: 1000,
    budget_amount: 700,
    development_arrangement: null,
    landowner_party_id: null,
};

const jointProject = {
    ...contractProject,
    business_model: 'property_development',
    development_arrangement: 'joint_development',
    landowner_party_id: 'party-1',
    jda_agreement_reference: 'JDA-1',
    jda_agreement_document_url: 'https://example.com/jda',
    jda_agreement_date: '2026-01-01',
    total_project_flats: 10,
    builder_share_units: 6,
    landowner_share_units: 4,
};

test('pickField keeps an explicit null so a field can be cleared', () => {
    assert.equal(pickField({ site_address: null }, 'site_address', 'siteAddress'), null);
    assert.equal(pickField({ siteAddress: null }, 'site_address', 'siteAddress'), null);
    assert.equal(pickField({ site_address: 'A', siteAddress: 'B' }, 'site_address', 'siteAddress'), 'A');
    assert.equal(pickField({}, 'site_address', 'siteAddress'), undefined);
});

test('normalizeProjectBody drops unsent fields and keeps nulls', () => {
    const body = normalizeProjectBody({ status: 'on_hold', siteAddress: null, customer_id: undefined });
    assert.deepEqual(body, { status: 'on_hold', site_address: null });
});

test('a status-only update is a valid project state', () => {
    const { next } = buildNextProjectState(contractProject, normalizeProjectBody({ status: 'on_hold' }));
    assert.equal(validateProjectPayload(next), null);
    assert.equal(next.status, 'on_hold');
    assert.equal(next.name, 'Villa');
});

test('an optional field can be cleared by sending null', () => {
    const changes = normalizeProjectBody({ site_address: null, customerId: null });
    const { next } = buildNextProjectState(contractProject, changes);
    assert.equal(next.site_address, null);
    assert.equal(next.customer_id, null);
    assert.equal(validateProjectPayload(next), null);
});

test('switching from joint to self development clears landowner, JDA and flat fields', () => {
    const changes = normalizeProjectBody({ development_arrangement: 'self' });
    const { next, forcedNulls } = buildNextProjectState(jointProject, changes);
    assert.equal(next.landowner_party_id, null);
    assert.equal(next.jda_agreement_reference, null);
    assert.equal(next.total_project_flats, null);
    assert.equal(next.builder_share_units, null);
    assert.equal(next.development_arrangement, 'self');
    assert.ok(forcedNulls.includes('landowner_party_id'));
    assert.equal(validateProjectPayload(next), null);
});

test('switching away from property development clears every development field', () => {
    const changes = normalizeProjectBody({ business_model: 'contract_construction' });
    const { next, forcedNulls } = buildNextProjectState(jointProject, changes);
    assert.equal(next.development_arrangement, null);
    assert.equal(next.landowner_party_id, null);
    assert.ok(forcedNulls.includes('development_arrangement'));
    assert.equal(validateProjectPayload(next), null);
});

test('a joint development project must keep its landowner and flat split', () => {
    const changes = normalizeProjectBody({ landowner_share_units: 3 });
    const { next } = buildNextProjectState(jointProject, changes);
    assert.match(String(validateProjectPayload(next)), /add up/);
});

test('an update cannot blank the project name', () => {
    const { next } = buildNextProjectState(contractProject, normalizeProjectBody({ name: '  ' }));
    assert.match(String(validateProjectPayload(next)), /name is required/i);
});

test('next project number counts every project, including deleted ones', () => {
    assert.equal(nextProjectNumber([]), 'PRJ-001');
    assert.equal(nextProjectNumber(['PRJ-001', 'PRJ-007', 'PRJ-003']), 'PRJ-008');
    assert.equal(nextProjectNumber(['PRJ-999']), 'PRJ-1000');
    assert.equal(nextProjectNumber([null, undefined, 'custom']), 'PRJ-001');
});

test('only a project number collision is retried', () => {
    assert.equal(isProjectNumberConflict({ code: '23505', message: 'duplicate key value violates unique constraint "projects_company_id_project_number_key"' }), true);
    assert.equal(isProjectNumberConflict({ code: '23505', message: 'duplicate key value violates unique constraint "ux_projects_company_source_document"' }), false);
    assert.equal(isProjectNumberConflict({ code: '42501', message: 'project_number' }), false);
    assert.equal(isProjectNumberConflict(null), false);
});

test('a project with financial records cannot be deleted, and the reason names them', () => {
    const none = { clientReceipts: 0, supplierBills: 0, investorContributions: 0, bookingReceipts: 0, purchaseOrders: 0, materialReceipts: 0 };
    assert.equal(describeDeleteBlockers(none), null);
    const message = describeDeleteBlockers({ ...none, clientReceipts: 2, supplierBills: 1 });
    assert.match(String(message), /2 customer receipts, 1 supplier bill/);
    assert.match(String(message), /Cancelled/);
});

test('stage progress: completed counts 100, skipped is left out, others use their own percentage', () => {
    assert.deepEqual(computeStageProgress([]), { percent: null, countedStages: 0, completedStages: 0, totalStages: 0 });
    assert.equal(computeStageProgress([{ status: 'skipped', completion_percentage: 0 }]).percent, null);
    const progress = computeStageProgress([
        { status: 'completed', completion_percentage: 0 },
        { status: 'in_progress', completion_percentage: 50 },
        { status: 'pending', completion_percentage: 0 },
        { status: 'skipped', completion_percentage: 0 },
    ]);
    assert.equal(progress.percent, 50);
    assert.equal(progress.countedStages, 3);
    assert.equal(progress.completedStages, 1);
    assert.equal(progress.totalStages, 4);
});

test('stage progress accepts camelCase rows and clamps bad values', () => {
    const progress = computeStageProgress([
        { status: 'in_progress', completionPercentage: 150 },
        { status: 'on_hold', completionPercentage: -20 },
    ]);
    assert.equal(progress.percent, 50);
});
