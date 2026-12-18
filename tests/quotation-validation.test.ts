import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyQuotation } from '../src/lib/defaults.ts';
import { validateQuotationForGeneration } from '../src/lib/quotationValidation.ts';

test('PDF generation requires complete customer, project, date, and BOQ details', () => {
    const quotation = createEmptyQuotation();
    const issues = validateQuotationForGeneration(quotation);

    assert.ok(issues.some((issue) => issue.message.includes('Customer name is required')));
    assert.ok(issues.some((issue) => issue.message.includes('valid Indian mobile number')));
    assert.ok(issues.some((issue) => issue.message.includes('Project name is required')));
    assert.ok(issues.some((issue) => issue.message.includes('at least one complete BOQ item')));
});

test('complete quotation is valid for PDF generation', () => {
    const quotation = createEmptyQuotation();
    quotation.quotationNumber = 'DOC/QTN/2026/001';
    quotation.quotationDate = '2026-12-15';
    quotation.validUntil = '2027-01-14';
    quotation.discount = { type: 'None', value: 0 };
    quotation.customer.name = 'Asha Kumar';
    quotation.customer.mobile = '9876543210';
    quotation.project.name = 'House Construction';
    quotation.boqSections = [{
        id: 'section-1',
        title: 'Civil work',
        displayOrder: 0,
        items: [{ id: 'item-1', description: 'Foundation', quantity: 1, unit: 'Nos', rate: 100000, amount: 100000, displayOrder: 0 }],
    }];

    quotation.paymentSchedule = [{ id: 'p1', name: 'Full payment', percentage: 100, notes: '', displayOrder: 0 }];
    assert.deepEqual(validateQuotationForGeneration(quotation), []);
});

test('PDF generation rejects invalid commercial totals and payment schedules', () => {
    const quotation = createEmptyQuotation();
    quotation.quotationNumber = 'DOC/QTN/2026/001';
    quotation.quotationDate = '2026-12-15';
    quotation.validUntil = '2027-01-14';
    quotation.discount = { type: 'None', value: 0 };
    quotation.customer.name = 'Asha Kumar';
    quotation.customer.mobile = '9876543210';
    quotation.project.name = 'House Construction';
    quotation.boqSections = [{
        id: 'section-1',
        title: 'Civil work',
        displayOrder: 0,
        items: [{ id: 'item-1', description: 'Foundation', quantity: 1, unit: 'Nos', rate: 100000, amount: 100000, displayOrder: 0 }],
    }];
    quotation.discount = { type: 'Fixed Amount', value: 100001 };
    quotation.paymentSchedule = [
        { id: 'stage-1', name: 'Advance', percentage: 60, notes: '', displayOrder: 0 },
        { id: 'stage-2', name: 'Completion', percentage: 50, notes: '', displayOrder: 1 },
    ];

    const issues = validateQuotationForGeneration(quotation);
    assert.ok(issues.some((issue) => issue.message.includes('Fixed discount cannot exceed')));
    assert.ok(issues.some((issue) => issue.message.includes('cannot total more than 100%')));
});

test('PDF generation rejects invalid Indian mobile numbers and entered PIN codes', () => {
    const quotation = createEmptyQuotation();
    quotation.quotationNumber = 'DOC/QTN/2026/001';
    quotation.quotationDate = '2026-12-15';
    quotation.validUntil = '2027-01-14';
    quotation.discount = { type: 'None', value: 0 };
    quotation.customer.name = 'Asha Kumar';
    quotation.customer.mobile = '0123456789';
    quotation.customer.pincode = '1234';
    quotation.project.name = 'House Construction';
    quotation.boqSections = [{
        id: 'section-1',
        title: 'Civil work',
        displayOrder: 0,
        items: [{ id: 'item-1', description: 'Foundation', quantity: 1, unit: 'Nos', rate: 100000, amount: 100000, displayOrder: 0 }],
    }];

    const issues = validateQuotationForGeneration(quotation);
    assert.ok(issues.some((issue) => issue.message.includes('starting with 6–9')));
    assert.ok(issues.some((issue) => issue.message.includes('PIN code must be exactly 6 digits')));
});
