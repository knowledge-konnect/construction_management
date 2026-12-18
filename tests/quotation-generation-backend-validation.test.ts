import assert from 'node:assert/strict';
import test from 'node:test';
import { toSaveError } from '../server/src/quotationPayload.ts';
import { validateQuotationPayload } from '../server/src/validation.ts';

const completeQuotation = () => ({
    id: 'quotation-1',
    quotationNumber: 'DOC/QTN/2026/001',
    status: 'GENERATED',
    quotationDate: '2026-12-15',
    validUntil: '2027-01-14',
    customer: { name: 'Asha Kumar', mobile: '9876543210', email: '', pincode: '' },
    project: { name: 'House Construction' },
    boqSections: [{
        items: [{ description: 'Foundation', quantity: 1, rate: 100000 }],
    }],
    additionalCharges: [],
    discount: { type: 'None', value: 0 },
    tax: { applicable: false, name: '', rate: 0 },
    paymentSchedule: [{ name: 'Full payment', percentage: 100 }],
});

test('backend allows incomplete draft saves', () => {
    assert.equal(validateQuotationPayload({ id: 'quotation-1', status: 'DRAFT' }), null);
});

test('backend rejects incomplete generated quotations', () => {
    const quotation = completeQuotation();
    quotation.customer.mobile = '';
    assert.match(validateQuotationPayload(quotation) ?? '', /Indian mobile number.*starting with 6–9/i);
});

test('backend accepts a complete generated quotation', () => {
    assert.equal(validateQuotationPayload(completeQuotation()), null);
});

test('database full-quotation quota rejection maps to HTTP 403', () => {
    const error = toSaveError({
        code: 'P0403',
        message: 'You have reached your 3 generated quotation limit for this month. Drafts can still be saved.',
    });

    assert.equal(error.statusCode, 403);
    assert.equal(error.code, 'QUOTATION_LIMIT_REACHED');
    assert.match(error.message, /generated quotation limit/i);
});

test('backend applies matching Indian mobile and optional PIN validation to generated quotations', () => {
    const quotation = completeQuotation();
    quotation.customer.mobile = '0123456789';
    assert.match(validateQuotationPayload(quotation) ?? '', /Indian mobile number.*starting with 6–9/i);

    quotation.customer.mobile = '9876543210';
    quotation.customer.pincode = '1234';
    assert.match(validateQuotationPayload(quotation) ?? '', /PIN code must be exactly 6 digits/i);

    quotation.customer.pincode = '530001';
    assert.equal(validateQuotationPayload(quotation), null);
});
