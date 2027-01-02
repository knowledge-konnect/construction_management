import assert from 'node:assert/strict';
import test from 'node:test';

import { claimedGst } from '../server/src/projects/expenseMath.ts';
import { billGstError } from '../server/src/projects/projectRules.ts';
import { gstChoiceOf, gstInside } from '../src/lib/billGst.ts';

test('the GST inside a bill, and the choice a saved bill opens with', () => {
    assert.equal(gstInside(1180, 18), 180);
    assert.equal(gstInside(1050, 5), 50);
    assert.equal(gstInside(999.99, 18), 152.54);
    assert.equal(gstChoiceOf(1180, 180), '18');
    assert.equal(gstChoiceOf(1050, 50), '5');
    assert.equal(gstChoiceOf(1000, 280), 'other');
    assert.equal(gstChoiceOf(1000, 0), '0');
});

test('GST is 0 or more and less than the bill', () => {
    assert.equal(billGstError(undefined, 100), null);
    assert.equal(billGstError(18, 118), null);
    assert.match(billGstError(118, 118)!, /less than/);
    assert.match(billGstError(-1, 118)!, /0 or more/);
    assert.match(billGstError('x', 118)!, /0 or more/);
});

test('only GST that is claimed back, on a bill that is not cancelled, is taken off the cost', () => {
    assert.equal(claimedGst({ status: 'unpaid', gst_amount: 180, gst_claim: true }), 180);
    assert.equal(claimedGst({ status: 'unpaid', gst_amount: 180, gst_claim: false }), 0);
    assert.equal(claimedGst({ status: 'void', gst_amount: 180, gst_claim: true }), 0);
    assert.equal(claimedGst({ status: 'paid' }), 0); // a database without migration 0062
});
