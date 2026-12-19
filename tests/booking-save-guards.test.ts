import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { isCancelledBooking, saveFlatBillingToDatabase } from '../server/src/flatBilling.ts';

const original = (supabaseAdmin as any).from;
afterEach(() => { (supabaseAdmin as any).from = original; });

test('isCancelledBooking reads the status from the details row, as an object or an array', () => {
    assert.equal(isCancelledBooking({ booking_receipt_details: [{ booking_status: 'Cancelled' }] }), true);
    assert.equal(isCancelledBooking({ booking_receipt_details: { booking_status: 'cancelled' } }), true);
    assert.equal(isCancelledBooking({ booking_receipt_details: [{ booking_status: 'Confirmed' }] }), false);
    assert.equal(isCancelledBooking({ booking_receipt_details: [] }), false);
    assert.equal(isCancelledBooking({}), false);
});

test('saving a booking over a quotation id is refused and writes nothing', async () => {
    let writes = 0;
    (supabaseAdmin as any).from = (table: string) => {
        const chain: any = {
            select: () => chain,
            eq: () => chain,
            maybeSingle: async () => ({ data: { id: 'doc1', company_id: 'co1', document_number: 'Q-1', customer_id: null, is_deleted: false, document_type: 'Quotation' }, error: null }),
            upsert: () => { writes += 1; return chain; },
            insert: () => { writes += 1; return chain; },
            delete: () => { writes += 1; return chain; },
        };
        if (table !== 'documents') throw new Error(`unexpected table ${table}`);
        return chain;
    };
    await assert.rejects(
        saveFlatBillingToDatabase({ id: 'doc1', buyerName: 'Ravi' } as any, 'co1'),
        (err: any) => err.statusCode === 409,
    );
    assert.equal(writes, 0);
});
