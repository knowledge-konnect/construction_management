import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSavePayload, toSaveError } from '../server/src/quotationPayload.ts';
import { chainIdsFrom } from '../server/src/quotationChain.ts';
import { createEmptyQuotation } from '../src/lib/defaults.ts';
import type { Quotation } from '../src/lib/models.ts';
import { getAvailableSourceQuotations } from '../src/lib/projectQuotationLinking.ts';
import { parseDocumentRow } from '../src/lib/quotationMapper.ts';

test('a revision is sent with the id of the quotation it replaces; an original sends none', () => {
    const revision = createEmptyQuotation();
    revision.revisionOf = 'orig-1';
    assert.equal(buildSavePayload(revision, 'Draft', null, null).revision_of, 'orig-1');
    assert.equal(buildSavePayload(createEmptyQuotation(), 'Draft', null, null).revision_of, null);
});

test('revision link and number reload; a plain quotation is revision 1', () => {
    const revision = parseDocumentRow({ id: 'r', status: 'Draft', revision_of: 'orig-1', revision_number: 3, document_sections: [] });
    assert.equal(revision?.revisionOf, 'orig-1');
    assert.equal(revision?.revisionNumber, 3);
    const plain = parseDocumentRow({ id: 'p', status: 'Draft', document_sections: [] });
    assert.equal(plain?.revisionOf, null);
    assert.equal(plain?.revisionNumber, 1);
});

test('the lock error maps to 409 QUOTATION_LOCKED and a revision already in progress to 409', () => {
    const locked = toSaveError({ code: 'P0410', message: 'This quotation has been accepted and is locked. Create a revision to change it.' });
    assert.equal(locked.statusCode, 409);
    assert.equal(locked.code, 'QUOTATION_LOCKED');
    assert.equal(toSaveError({ code: 'P0409', message: 'A revision of this quotation is already in progress.' }).statusCode, 409);
});

test('an outdated version maps to 409 VERSION_CONFLICT, with the code of migration 0061 and the one before it', () => {
    for (const code of ['P0412', '40001']) {
        const conflict = toSaveError({ code, message: 'This quotation was changed elsewhere. Reload it before saving.' });
        assert.equal(conflict.statusCode, 409);
        assert.equal(conflict.code, 'VERSION_CONFLICT');
    }
});

test('the revision chain covers the original, its revisions and revisions of revisions, from any member', () => {
    const links = [{ id: 'r1', revision_of: 'o' }, { id: 'r2', revision_of: 'r1' }, { id: 'other-r', revision_of: 'other' }];
    for (const start of ['o', 'r1', 'r2']) assert.deepEqual(chainIdsFrom(start, links).sort(), ['o', 'r1', 'r2']);
    assert.deepEqual(chainIdsFrom('other', links).sort(), ['other', 'other-r']);
    assert.deepEqual(chainIdsFrom('alone', links), ['alone']);
});

test('the chain walk stops on a corrupt cycle instead of looping', () => {
    assert.ok(chainIdsFrom('a', [{ id: 'a', revision_of: 'b' }, { id: 'b', revision_of: 'a' }]).length >= 1);
});

test('project picker offers an accepted quotation once: a linked original hides its revisions, and a linked revision hides the original', () => {
    const make = (id: string, revisionOf: string | null): Quotation => ({ ...createEmptyQuotation(), id, status: 'ACCEPTED', customerId: 'c', revisionOf });
    const quotations = [make('o', null), make('r1', 'o'), make('x', null)];
    const run = (linked: string[]) => getAvailableSourceQuotations(quotations, new Set(linked), 'c').map((q) => q.id);
    assert.deepEqual(run([]).sort(), ['o', 'r1', 'x']);
    assert.deepEqual(run(['o']), ['x']);
    assert.deepEqual(run(['r1']), ['x']);
});
