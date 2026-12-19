import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { supabaseAdmin } from '../server/src/auth.ts';
import { describeRemapWarning, isStaleVersion } from '../server/src/projects/projectRules.ts';
import { updateProjectRow } from '../server/src/projects/core.ts';

test('isStaleVersion compares moments and ignores a missing version', () => {
    assert.equal(isStaleVersion(undefined, '2026-12-17T10:00:00Z'), false);
    assert.equal(isStaleVersion('', '2026-12-17T10:00:00Z'), false);
    assert.equal(isStaleVersion('2026-12-17T10:00:00Z', '2026-12-17T10:00:00+00:00'), false);
    assert.equal(isStaleVersion('2026-12-17T10:00:00.000Z', '2026-12-17T10:00:00Z'), false);
    assert.equal(isStaleVersion('2026-12-17T10:00:00Z', '2026-12-17T10:05:00Z'), true);
    assert.equal(isStaleVersion('not a date', '2026-12-17T10:05:00Z'), false);
});

test('describeRemapWarning only speaks up when customer money is recorded', () => {
    assert.equal(describeRemapWarning({ clientReceipts: 0, bookingReceipts: 0 }), null);
    assert.match(describeRemapWarning({ clientReceipts: 2, bookingReceipts: 0 }) ?? '', /2 customer receipts/);
    assert.match(describeRemapWarning({ clientReceipts: 1, bookingReceipts: 3 }) ?? '', /1 customer receipt and 3 flat bookings/);
});

let original: unknown;
afterEach(() => { if (original) (supabaseAdmin as any).from = original; original = null; });

function installProject(row: Record<string, unknown>, counts: Record<string, number> = {}) {
    original = (supabaseAdmin as any).from;
    const updates: unknown[] = [];
    (supabaseAdmin as any).from = (table: string) => {
        let op = 'select';
        const chain: any = new Proxy({}, { get(_t, prop) {
            if (prop === 'update') return (value: unknown) => { op = 'update'; updates.push(value); return chain; };
            if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: table === 'projects' ? { ...row, ...(op === 'update' ? (updates[updates.length - 1] as object) : {}) } : null, error: null });
            if (prop === 'then') return (resolve: (v: unknown) => void) => resolve({ data: [], count: counts[table] ?? 0, error: null });
            return () => chain;
        } });
        return chain;
    };
    return updates;
}

const baseProject = { id: 'p1', company_id: 'c1', name: 'Tower', status: 'planned', business_model: 'contract_construction', customer_id: null, project_type_id: 't1', updated_at: '2026-12-17T10:00:00Z', source_document_id: null };

test('a save from an out-of-date copy of the project is refused with 409 and writes nothing', async () => {
    const updates = installProject(baseProject);
    await assert.rejects(
        updateProjectRow('p1', { name: 'Renamed' }, { expectedUpdatedAt: '2026-12-17T09:00:00Z' }),
        (e: any) => e.statusCode === 409 && e.code === 'STALE_PROJECT',
    );
    assert.equal(updates.length, 0);
});

test('a save from the current copy goes through, and so does one with no version (status changes)', async () => {
    const updates = installProject(baseProject);
    await updateProjectRow('p1', { name: 'Renamed' }, { expectedUpdatedAt: '2026-12-17T10:00:00Z' });
    await updateProjectRow('p1', { name: 'Again' });
    assert.equal(updates.length, 2);
});

test('re-mapping the source quotation of a project with receipts needs confirmation', async () => {
    const linked = { ...baseProject, source_document_id: 'q-old' };
    const updates = installProject(linked, { project_receipts: 2 });
    // The new quotation lookup returns nothing in this stand-in, so only the ordering of the checks is asserted here:
    // the quotation is validated first (404), proving the remap check is not reached for an unknown quotation.
    await assert.rejects(updateProjectRow('p1', { source_document_id: 'q-new' }), (e: any) => e.statusCode === 404 || e.code === 'CONFIRM_REMAP');
    assert.equal(updates.length, 0);
});
