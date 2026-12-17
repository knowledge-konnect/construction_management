import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSavePayload } from '../server/src/quotationPayload.ts';
import { createEmptyQuotation, defaultCustomer, defaultProject, newBOQItem } from '../src/lib/defaults.ts';

test('new quotation dropdown-backed fields start unselected', () => {
    const quotation = createEmptyQuotation();
    assert.equal(quotation.validity, '');
    assert.equal(quotation.discount.type, '');
    assert.equal(quotation.customer.state, '');
    assert.equal(quotation.project.projectType, '');
    assert.equal(quotation.project.floors, '');
    assert.equal(quotation.project.builtupAreaUnit, '');
    assert.equal(quotation.project.state, '');
    assert.equal(newBOQItem(0).unit, '');
});

test('new customer reset clears all customer fields and leaves state unselected', () => {
    assert.deepEqual(defaultCustomer(), {
        name: '',
        mobile: '',
        email: '',
        address: '',
        city: '',
        state: '',
        pincode: '',
    });
});

test('new project defaults leave dropdown-backed project details unselected', () => {
    const project = defaultProject();
    assert.equal(project.projectType, '');
    assert.equal(project.floors, '');
    assert.equal(project.builtupAreaUnit, '');
    assert.equal(project.state, '');
});

test('an unselected discount is persisted as no discount for draft compatibility', () => {
    const quotation = createEmptyQuotation();
    const payload = buildSavePayload(quotation, 'Draft', null, null);
    assert.equal(payload.discount_type, 'None');
});
