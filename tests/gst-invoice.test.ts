import assert from 'node:assert/strict';
import test from 'node:test';

import { emptyWork, hasFixedLines, problemOf, sumsOf, toPayload, workOf } from '../src/lib/invoiceForm.ts';
import { gstDetailsFor, validateGstStateCodes } from '../server/src/invoices.ts';

const seller = { gstin: '37ABCDE1234F1Z5', stateCode: '37' };

test('the server fills in the company GST number and state, and CGST + SGST for work in the same state', () => {
    assert.deepEqual(gstDetailsFor({ is_gst_invoice: true, place_of_supply_state_code: '37' }, seller), {
        supplier_gstin_snapshot: '37ABCDE1234F1Z5', supplier_state_code_snapshot: '37', supply_type: 'intra_state',
    });
});

test('work in another state is IGST', () => {
    assert.equal(gstDetailsFor({ is_gst_invoice: true, place_of_supply_state_code: '36' }, seller).supply_type, 'inter_state');
});

test('a GST invoice needs the company GST number, an ordinary one does not', () => {
    assert.throws(() => gstDetailsFor({ is_gst_invoice: true, place_of_supply_state_code: '37' }, null), /GST number in Settings/);
    assert.deepEqual(gstDetailsFor({ is_gst_invoice: false }, null), {});
});

test('a draft keeps the GST number it was made with, and a new place of supply changes the tax type', () => {
    const existing = { is_gst_invoice: true, supplier_gstin_snapshot: '27AAAAA0000A1Z5', supplier_state_code_snapshot: '27', place_of_supply_state_code: '27', supply_type: 'intra_state' };
    assert.deepEqual(gstDetailsFor({ notes: 'x' }, seller, existing), {});
    assert.deepEqual(gstDetailsFor({ place_of_supply_state_code: '37' }, seller, existing), { supply_type: 'inter_state' });
});

test('what is sent and filled in passes the state code check', () => {
    const sent = { is_gst_invoice: true, place_of_supply_state_code: '36' };
    assert.equal(validateGstStateCodes({ ...sent, ...gstDetailsFor(sent, seller) }), null);
});

const line = (change: object) => ({ key: 1, description: 'Work', hsn: '9954', quantity: '1', unit: 'nos', rate: '1000', gst: 18, ...change });

test('two lines with different rates and a discount', () => {
    const work = { isGst: true, place: '37', lines: [line({ quantity: '10', rate: '1000' }), line({ key: 2, rate: '5000', gst: 5 })], discountKind: 'percent' as const, discount: '10' };
    const sums = sumsOf(work, '37')!;
    assert.equal(sums.financials.subtotal, 13500);
    assert.equal(sums.financials.cgst_amount, 922.5); // (9000 × 18% + 4500 × 5%) ÷ 2
    assert.equal(sums.financials.sgst_amount, 922.5);
    assert.equal(sums.financials.grand_total, 15345);
    assert.equal(sumsOf({ ...work, place: '36' }, '37')!.financials.igst_amount, 1845);
});

test('without GST the lines are sent without tax or HSN', () => {
    const [item] = toPayload({ isGst: false, place: '', lines: [line({})], discountKind: 'none', discount: '' }).items;
    assert.equal(item.tax_percentage, 0);
    assert.equal(item.hsn_sac_code, null);
});

test('a saved draft opens with the same lines, GST and discount', () => {
    const invoice = { is_gst_invoice: true, place_of_supply_state_code: '37', discount_percentage: 0, discount_amount: 500, items: [{ description: 'Slab', quantity: 2, unit: 'Job', rate: 1000, tax_percentage: 5, hsn_sac_code: '9954', tax_treatment: 'taxable' }] };
    const sent = toPayload(workOf(invoice, 18));
    assert.deepEqual(sent, { is_gst_invoice: true, place_of_supply_state_code: '37', discount_percentage: 0, discount_amount: 500, items: [{ description: 'Slab', quantity: 2, unit: 'Job', rate: 1000, tax_percentage: 5, hsn_sac_code: '9954' }] });
});

test('lines with tax inside the price, or tax on an ordinary invoice, are not opened for editing', () => {
    assert.equal(hasFixedLines({ tax_inclusive: true, is_gst_invoice: true, items: [] }), true);
    assert.equal(hasFixedLines({ tax_inclusive: false, is_gst_invoice: false, tax_amount: 180, items: [] }), true);
    assert.equal(hasFixedLines({ tax_inclusive: false, is_gst_invoice: true, tax_amount: 180, items: [{ tax_treatment: 'taxable' }] }), false);
});

test('problems are found before saving', () => {
    const work = { ...emptyWork('37ABCDE1234F1Z5', 18), lines: [line({})] };
    assert.equal(problemOf(work), null);
    assert.match(problemOf({ ...work, place: '' })!, /place of supply/);
    assert.match(problemOf({ ...work, lines: [line({ rate: '' })] })!, /greater than zero/);
    assert.match(problemOf({ ...work, discountKind: 'amount', discount: '2000' })!, /more than the amount/);
    assert.match(problemOf({ ...work, lines: [line({}), line({ key: 2, description: '' })] })!, /what each line/);
});
