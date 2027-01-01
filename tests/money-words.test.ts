import assert from 'node:assert/strict';
import { test } from 'node:test';
import { invoiceTaxLines } from '../src/lib/billingPdf.ts';
import { formatINR, taxLabel } from '../src/lib/utils.ts';

test('an amount with paise is shown in full, so it can be typed back', () => {
    assert.equal(formatINR(145600.5), '₹1,45,600.50');
    assert.equal(formatINR(4435106.7), '₹44,35,106.70');
    assert.equal(formatINR(18500), '₹18,500');
    assert.equal(formatINR(0.1 + 0.2), '₹0.30');
    assert.equal(formatINR(Number.NaN), '₹0');
});

test('the tax rate is written once, and it is the rate that is charged', () => {
    assert.equal(taxLabel('GST', 18), 'GST 18%');
    assert.equal(taxLabel('GST 18%', 18), 'GST 18%');
    assert.equal(taxLabel('GST (18%)', 5), 'GST 5%');
    assert.equal(taxLabel('', 18), 'Tax 18%');
    assert.equal(taxLabel('GST', 0), 'GST');
});

test('an invoice shows its CGST and SGST, or one GST line when there is no split', () => {
    assert.deepEqual(invoiceTaxLines({ tax_amount: 18, cgst_amount: 9, sgst_amount: 9, igst_amount: 0 }), [['CGST', 9], ['SGST', 9]]);
    assert.deepEqual(invoiceTaxLines({ tax_amount: 18 }), [['GST', 18]]);
    assert.deepEqual(invoiceTaxLines({ tax_amount: 0 }), []);
});
