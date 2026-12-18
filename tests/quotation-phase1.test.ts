import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSavePayload } from '../server/src/quotationPayload.ts';
import { validateQuotationPayload } from '../server/src/validation.ts';
import { createEmptyQuotation } from '../src/lib/defaults.ts';
import { parseDocumentRow } from '../src/lib/quotationMapper.ts';
import { validateQuotationForGeneration } from '../src/lib/quotationValidation.ts';
import { calcCommercial } from '../src/lib/utils.ts';

const fullSchedule = [{ id: 'p1', name: 'Full payment', percentage: 100, notes: '', displayOrder: 0 }];

const baseRow = () => ({
    id: 'q-1',
    document_number: 'DOC/QTN/2026/001',
    status: 'Draft',
    version: 3,
    quotation_date: '2026-12-15',
    valid_until: '2027-01-14',
    project_name: 'House',
    project_location: 'Plot 5',
    project_city: 'Visakhapatnam',
    project_state: 'Andhra Pradesh',
    tax_name: 'GST',
    tax_percentage: 0,
    tax_applicable: true,
    discount_type: 'None',
    discount: 0,
    document_sections: [],
});

test('save payload carries the project site city and state and the tax flag', () => {
    const quotation = createEmptyQuotation();
    quotation.project.city = 'Visakhapatnam';
    quotation.project.state = 'Andhra Pradesh';
    quotation.tax = { applicable: true, name: 'GST', rate: 0 };
    const payload = buildSavePayload(quotation, 'Draft', null, null);
    assert.equal(payload.project_city, 'Visakhapatnam');
    assert.equal(payload.project_state, 'Andhra Pradesh');
    assert.equal(payload.tax_applicable, true);
});

test('project city and state survive a reload', () => {
    const quotation = parseDocumentRow(baseRow());
    assert.equal(quotation?.project.city, 'Visakhapatnam');
    assert.equal(quotation?.project.state, 'Andhra Pradesh');
});

test('tax switched on at 0% reloads as applicable; rows without the stored flag fall back to rate > 0', () => {
    assert.equal(parseDocumentRow(baseRow())?.tax.applicable, true);
    assert.equal(parseDocumentRow({ ...baseRow(), tax_applicable: false })?.tax.applicable, false);

    const { tax_applicable: _unused, ...legacy } = baseRow();
    assert.equal(parseDocumentRow({ ...legacy, tax_percentage: 0 })?.tax.applicable, false);
    assert.equal(parseDocumentRow({ ...legacy, tax_percentage: 18 })?.tax.applicable, true);
});

test('sections, rows, specifications, scope, payment stages and terms reload in their saved order', () => {
    const quotation = parseDocumentRow({
        ...baseRow(),
        document_sections: [
            { id: 's2', section_name: 'Second', display_order: 1, document_items: [] },
            {
                id: 's1', section_name: 'First', display_order: 0,
                document_items: [
                    { id: 'i2', description: 'b', quantity: 1, rate: 1, amount: 1, display_order: 1, row_type: 'item' },
                    { id: 'i1', description: 'a note', quantity: 0, rate: 0, amount: 0, display_order: 0, row_type: 'note' },
                ],
            },
        ],
        document_specifications: [
            { id: 'p2', specification_type: 'B', description: '', display_order: 1 },
            { id: 'p1', specification_type: 'A', description: '', display_order: 0 },
        ],
        document_inclusions: [{ description: 'two', display_order: 1 }, { description: 'one', display_order: 0 }],
        document_exclusions: [{ description: 'y', display_order: 1 }, { description: 'x', display_order: 0 }],
        payment_schedules: [
            { id: 'a2', stage_name: 'Slab', percentage: 60, display_order: 1 },
            { id: 'a1', stage_name: 'Advance', percentage: 40, display_order: 0 },
        ],
        document_terms: [
            { id: 't2', description: 'second', display_order: 1 },
            { id: 't1', description: 'first', display_order: 0 },
        ],
    });
    assert.ok(quotation);
    assert.deepEqual(quotation.boqSections.map((s) => s.title), ['First', 'Second']);
    assert.deepEqual(quotation.boqSections[0].items.map((i) => i.id), ['i1', 'i2']);
    assert.equal(quotation.boqSections[0].items[0].rowType, 'note');
    assert.deepEqual(quotation.specifications.map((s) => s.title), ['A', 'B']);
    assert.deepEqual(quotation.inclusions, ['one', 'two']);
    assert.deepEqual(quotation.exclusions, ['x', 'y']);
    assert.deepEqual(quotation.paymentSchedule.map((p) => p.name), ['Advance', 'Slab']);
    assert.deepEqual(quotation.terms.map((t) => t.text), ['first', 'second']);
});

test('a note row never changes the totals', () => {
    const quotation = createEmptyQuotation();
    const section = {
        id: 's1', title: 'Civil', displayOrder: 0,
        items: [
            { id: 'i1', description: 'Foundation', quantity: 2, unit: 'Nos', rate: 1000, amount: 2000, displayOrder: 0 },
            { id: 'i2', description: 'Rates exclude water', quantity: 0, unit: '', rate: 0, amount: 0, displayOrder: 1, rowType: 'note' as const },
        ],
    };
    quotation.boqSections = [section];
    quotation.tax = { applicable: true, name: 'GST', rate: 18 };
    assert.equal(calcCommercial(quotation).boqSubtotal, 2000);
    assert.equal(calcCommercial(quotation).grandTotal, 2360);
});

test('quotation numbers are assigned by the server, so a missing number is not a validation error', () => {
    const quotation = createEmptyQuotation();
    quotation.quotationNumber = '';
    quotation.quotationDate = '2026-12-15';
    quotation.validUntil = '2027-01-14';
    quotation.discount = { type: 'None', value: 0 };
    quotation.customer.name = 'Asha Kumar';
    quotation.customer.mobile = '9876543210';
    quotation.project.name = 'House Construction';
    quotation.paymentSchedule = fullSchedule;
    quotation.boqSections = [{
        id: 'section-1', title: 'Civil work', displayOrder: 0,
        items: [{ id: 'item-1', description: 'Foundation', quantity: 1, unit: 'Nos', rate: 100000, amount: 100000, displayOrder: 0 }],
    }];
    assert.deepEqual(validateQuotationForGeneration(quotation), []);

    assert.equal(validateQuotationPayload({
        id: 'q-1',
        status: 'GENERATED',
        quotationNumber: '',
        quotationDate: '2026-12-15',
        validUntil: '2027-01-14',
        customer: { name: 'Asha Kumar', mobile: '9876543210', email: '', pincode: '' },
        project: { name: 'House Construction' },
        boqSections: [{ items: [{ description: 'Foundation', quantity: 1, rate: 100000 }] }],
        additionalCharges: [],
        discount: { type: 'None', value: 0 },
        tax: { applicable: false, name: '', rate: 0 },
        paymentSchedule: [{ name: 'Full payment', percentage: 100 }],
    }), null);
});

test('a text-only row must be an explicit note; a plain row with no quantity is still rejected', () => {
    const quotation = createEmptyQuotation();
    quotation.quotationDate = '2026-12-15';
    quotation.validUntil = '2027-01-14';
    quotation.discount = { type: 'None', value: 0 };
    quotation.customer.name = 'Asha Kumar';
    quotation.customer.mobile = '9876543210';
    quotation.project.name = 'House Construction';
    quotation.paymentSchedule = fullSchedule;
    const item = { id: 'i1', description: 'Foundation', quantity: 1, unit: 'Nos', rate: 1000, amount: 1000, displayOrder: 0 };
    const text = { id: 'i2', description: 'Rates exclude water', quantity: 0, unit: '', rate: 0, amount: 0, displayOrder: 1 };

    quotation.boqSections = [{ id: 's', title: 'Civil', displayOrder: 0, items: [item, text] }];
    assert.ok(validateQuotationForGeneration(quotation).some((issue) => issue.step === 'boq'));

    quotation.boqSections = [{ id: 's', title: 'Civil', displayOrder: 0, items: [item, { ...text, rowType: 'note' }] }];
    assert.deepEqual(validateQuotationForGeneration(quotation), []);
});
