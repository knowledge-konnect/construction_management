import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyQuotation } from '../src/lib/defaults.ts';
import { buildProjectPrefillFromQuotation, getAvailableSourceQuotations, hasPrefillEdits } from '../src/lib/projectQuotationLinking.ts';
import { computeStageProgress } from '../src/lib/stageProgress.ts';

function quote(id: string, customerId: string, status: 'DRAFT' | 'ACCEPTED' = 'ACCEPTED') {
    return {
        ...createEmptyQuotation(),
        id,
        customerId,
        status,
        quotationNumber: `Q-${id}`,
    };
}

test('source quotation options include only accepted quotes for the selected customer that are not linked', () => {
    const quotes = [
        quote('accepted-current', 'customer-1'),
        quote('accepted-other', 'customer-2'),
        quote('draft-current', 'customer-1', 'DRAFT'),
        quote('already-linked', 'customer-1'),
    ];

    const available = getAvailableSourceQuotations(
        quotes,
        new Set(['already-linked']),
        'customer-1',
    );

    assert.deepEqual(available.map((quotation) => quotation.id), ['accepted-current']);
});

test('every eligible quotation is offered when no customer is selected yet', () => {
    const quotes = [quote('a', 'customer-1'), quote('b', 'customer-2'), quote('d', 'customer-1', 'DRAFT')];
    assert.deepEqual(getAvailableSourceQuotations(quotes, new Set(), '').map((item) => item.id), ['a', 'b']);
});

test('a quotation without a customer is never offered', () => {
    const noCustomer = { ...quote('x', 'customer-1'), customerId: null };
    assert.deepEqual(getAvailableSourceQuotations([noCustomer], new Set(), ''), []);
});

test('a revision of a linked quotation is not offered again', () => {
    const original = quote('orig', 'customer-1');
    const revision = { ...quote('rev', 'customer-1'), revisionOf: 'orig' };
    assert.deepEqual(getAvailableSourceQuotations([original, revision], new Set(['orig']), 'customer-1'), []);
    assert.deepEqual(getAvailableSourceQuotations([original, revision], new Set(['rev']), 'customer-1'), []);
});

test('prefill takes customer, name, address and the grand total, but not notes', () => {
    const source = quote('q1', 'customer-1');
    source.project = { ...source.project, name: 'Green Villa', address: '12 MG Road', projectType: 'Villa' };
    source.customerNotes = 'Customer-facing note';
    source.grandTotal = 1180000;
    const prefill = buildProjectPrefillFromQuotation(source);
    assert.equal(prefill.sourceQuotationId, 'q1');
    assert.equal(prefill.customerId, 'customer-1');
    assert.equal(prefill.name, 'Green Villa');
    assert.equal(prefill.siteAddress, '12 MG Road');
    assert.equal(prefill.contractAmount, '1180000');
    assert.equal('description' in prefill, false);
    assert.equal('businessModel' in prefill, false);
});

test('edits are detected against an empty form or the last prefill', () => {
    assert.equal(hasPrefillEdits({ name: '', siteAddress: '', contractAmount: '' }, null), false);
    assert.equal(hasPrefillEdits({ name: 'My project' }, null), true);
    const applied = { name: 'Green Villa', siteAddress: '12 MG Road', contractAmount: '1180000', projectTypeId: 'pt', projectTypeSnapshot: 'Villa' };
    assert.equal(hasPrefillEdits({ ...applied }, applied), false);
    assert.equal(hasPrefillEdits({ ...applied, name: 'Green Villa Phase 2' }, applied), true);
    assert.equal(hasPrefillEdits({ ...applied, contractAmount: '1200000' }, applied), true);
});

test('UI stage progress matches the rule used by the Projects list', () => {
    assert.equal(computeStageProgress([]).percent, null);
    const progress = computeStageProgress([
        { status: 'completed', completionPercentage: 0 },
        { status: 'in_progress', completionPercentage: 50 },
        { status: 'pending', completionPercentage: 0 },
        { status: 'skipped', completionPercentage: 0 },
    ]);
    assert.equal(progress.percent, 50);
    assert.equal(progress.completedStages, 1);
    assert.equal(progress.totalStages, 4);
});

test('the city of the quotation is part of the site address', () => {
    const source = quote('q1', 'customer-1');
    source.project = { ...source.project, address: '', city: 'Visakhapatnam' };
    assert.equal(buildProjectPrefillFromQuotation(source).siteAddress, 'Visakhapatnam');
    source.project = { ...source.project, address: '12 MG Road' };
    assert.equal(buildProjectPrefillFromQuotation(source).siteAddress, '12 MG Road, Visakhapatnam');
});
