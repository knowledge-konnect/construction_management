import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSavePayload, toSaveError } from '../server/src/quotationPayload.ts';
import { allowedNextStatuses as serverNext, checkStatusTransition, normalizeDbStatus, todayInIndia, type QuotationDbStatus } from '../server/src/quotationRules.ts';
import { validateQuotationPayload } from '../server/src/validation.ts';
import { createEmptyQuotation } from '../src/lib/defaults.ts';
import type { QuotationStatus } from '../src/lib/models.ts';
import { parseDocumentRow } from '../src/lib/quotationMapper.ts';
import { allowedNextStatuses as clientNext } from '../src/lib/quotationStatus.ts';
import { validateQuotationForGeneration } from '../src/lib/quotationValidation.ts';

const DB: QuotationDbStatus[] = ['Draft', 'Generated', 'Sent', 'Accepted', 'Rejected', 'Expired'];
const ctx = { isManager: false, hasLinkedProject: false };

const complete = (status: string, schedule: Array<{ name: string; percentage: number }>) => ({
    id: 'q-1',
    status,
    quotationDate: '2026-12-15',
    validUntil: '2027-01-14',
    customer: { name: 'Asha Kumar', mobile: '9876543210', email: '', pincode: '' },
    project: { name: 'House Construction' },
    boqSections: [{ items: [{ description: 'Foundation', quantity: 1, rate: 100000 }] }],
    additionalCharges: [],
    discount: { type: 'None', value: 0 },
    tax: { applicable: false, name: '', rate: 0 },
    paymentSchedule: schedule,
});

test('status moves follow Draft → Generated → Sent → Accepted/Rejected', () => {
    assert.equal(checkStatusTransition('Draft', 'Generated', ctx).ok, true);
    assert.equal(checkStatusTransition('Generated', 'Sent', ctx).ok, true);
    assert.equal(checkStatusTransition('Generated', 'Accepted', ctx).ok, true);
    assert.equal(checkStatusTransition('Sent', 'Accepted', ctx).ok, true);
    assert.equal(checkStatusTransition('Sent', 'Rejected', { ...ctx, statusNote: 'Too costly' }).ok, true);
    assert.equal(checkStatusTransition('Rejected', 'Draft', ctx).ok, true);
    assert.equal(checkStatusTransition('Expired', 'Draft', ctx).ok, true);
    assert.equal(checkStatusTransition('Sent', 'Draft', ctx).ok, true);
});

test('a draft cannot jump to Sent or Accepted, and a final status cannot jump around', () => {
    for (const to of ['Sent', 'Accepted', 'Rejected'] as const) {
        const result = checkStatusTransition('Draft', to, ctx);
        assert.equal(result.ok, false);
        assert.equal(!result.ok && result.statusCode, 409);
    }
    assert.equal(checkStatusTransition('Rejected', 'Sent', ctx).ok, false);
    assert.equal(checkStatusTransition('Sent', 'Generated', ctx).ok, false);
    assert.equal(checkStatusTransition('Accepted', 'Draft', { ...ctx, isManager: true }).ok, false);
});

test('saving without a status change is always allowed; a new quotation starts as Draft or Generated', () => {
    for (const status of DB) assert.equal(checkStatusTransition(status, status, ctx).ok, true);
    assert.equal(checkStatusTransition(null, 'Draft', ctx).ok, true);
    assert.equal(checkStatusTransition(null, 'Generated', ctx).ok, true);
    assert.equal(checkStatusTransition(null, 'Accepted', ctx).ok, false);
});

test('rejecting needs a reason', () => {
    const missing = checkStatusTransition('Sent', 'Rejected', { ...ctx, statusNote: '  ' });
    assert.equal(missing.ok, false);
    assert.equal(!missing.ok && missing.statusCode, 400);
});

test('an accepted quotation can be reopened as Sent only by an owner/admin and only without a project', () => {
    const staff = checkStatusTransition('Accepted', 'Sent', ctx);
    assert.equal(!staff.ok && staff.statusCode, 403);
    const linked = checkStatusTransition('Accepted', 'Sent', { isManager: true, hasLinkedProject: true });
    assert.equal(!linked.ok && linked.statusCode, 409);
    assert.equal(checkStatusTransition('Accepted', 'Sent', { isManager: true, hasLinkedProject: false }).ok, true);
});

test('the client status table equals the server table', () => {
    const upper = (status: QuotationDbStatus) => status.toUpperCase() as QuotationStatus;
    for (const status of DB) {
        assert.deepEqual(clientNext(upper(status), false), serverNext(status).map(upper), status);
    }
    assert.deepEqual(clientNext('ACCEPTED', true), ['SENT']);
    assert.equal(normalizeDbStatus('SENT'), 'Sent');
    assert.equal(normalizeDbStatus('unknown'), 'Draft');
});

test('customer-facing statuses need a payment schedule of exactly 100%', () => {
    const full = [{ name: 'Advance', percentage: 40 }, { name: 'Handover', percentage: 60 }];
    const partial = [{ name: 'Advance', percentage: 40 }, { name: 'Handover', percentage: 40 }];
    for (const status of ['GENERATED', 'SENT', 'ACCEPTED']) {
        assert.equal(validateQuotationPayload(complete(status, full)), null, status);
        assert.match(validateQuotationPayload(complete(status, partial)) ?? '', /must total 100%/, status);
        assert.match(validateQuotationPayload(complete(status, [])) ?? '', /must total 100%/, status);
    }
    assert.match(validateQuotationPayload(complete('GENERATED', [{ name: 'A', percentage: 60 }, { name: 'B', percentage: 50 }])) ?? '', /more than 100%/);
});

test('drafts and rejected quotations may keep an incomplete schedule', () => {
    const partial = [{ name: 'Advance', percentage: 40 }];
    assert.equal(validateQuotationPayload(complete('DRAFT', partial)), null);
    assert.equal(validateQuotationPayload(complete('DRAFT', [])), null);
    assert.equal(validateQuotationPayload(complete('REJECTED', partial)), null);
});

test('the editor applies the same 100% rule before generating', () => {
    const quotation = createEmptyQuotation();
    quotation.quotationDate = '2026-12-15';
    quotation.validUntil = '2027-01-14';
    quotation.discount = { type: 'None', value: 0 };
    quotation.customer.name = 'Asha Kumar';
    quotation.customer.mobile = '9876543210';
    quotation.project.name = 'House Construction';
    quotation.boqSections = [{ id: 's', title: 'Civil', displayOrder: 0, items: [{ id: 'i', description: 'Foundation', quantity: 1, unit: 'Nos', rate: 1000, amount: 1000, displayOrder: 0 }] }];
    quotation.paymentSchedule = [{ id: 'p', name: 'Advance', percentage: 60, notes: '', displayOrder: 0 }];
    assert.ok(validateQuotationForGeneration(quotation).some((issue) => issue.step === 'payment' && /100%/.test(issue.message)));
    quotation.paymentSchedule[0].percentage = 100;
    assert.deepEqual(validateQuotationForGeneration(quotation), []);
});

test('a duplicate quotation number maps to 409; other unique violations do not', () => {
    const duplicate = toSaveError({ code: '23505', message: 'duplicate key value violates unique constraint "documents_company_id_document_number_key"' });
    assert.equal(duplicate.statusCode, 409);
    assert.equal(duplicate.code, 'DUPLICATE_NUMBER');
    assert.match(duplicate.message, /already in use/);
    const other = toSaveError({ code: '23505', message: 'duplicate key value violates unique constraint "document_items_pkey"' });
    assert.equal(other.statusCode, undefined);
});

test('save payload carries the typed number, acceptance date and note', () => {
    const quotation = createEmptyQuotation();
    quotation.numberOverride = 'DOC/QTN/2026/900';
    quotation.acceptedAt = '2026-12-17';
    quotation.statusNote = 'Verbal approval on site';
    const payload = buildSavePayload(quotation, 'Accepted', null, null);
    assert.equal(payload.number_override, 'DOC/QTN/2026/900');
    assert.equal(payload.accepted_at, '2026-12-17');
    assert.equal(payload.status_note, 'Verbal approval on site');
    assert.equal(buildSavePayload(createEmptyQuotation(), 'Draft', null, null).number_override, null);
});

test('acceptance date and note reload', () => {
    const quotation = parseDocumentRow({ id: 'q', status: 'Accepted', accepted_at: '2026-12-17', status_note: 'ok', document_sections: [] });
    assert.equal(quotation?.acceptedAt, '2026-12-17');
    assert.equal(quotation?.statusNote, 'ok');
    assert.equal(parseDocumentRow({ id: 'q', status: 'Draft', document_sections: [] })?.acceptedAt, null);
});

test("today's date is taken in India time", () => {
    assert.equal(todayInIndia(new Date('2026-12-17T20:00:00Z')), '2026-12-18');
    assert.equal(todayInIndia(new Date('2026-12-17T18:29:00Z')), '2026-12-17');
});
