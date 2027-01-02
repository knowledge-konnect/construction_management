import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { bookingStatusTransitionError, saveFlatBillingToDatabase } from '../server/src/flatBilling.ts';
import { validateFlatBillingPayload } from '../server/src/validation.ts';

const validBooking = (extra: Record<string, unknown> = {}) => ({
    id: 'doc1', projectId: 'p1', projectName: 'Skyline', projectUnitId: 'u1', buyerName: 'Ravi Kumar', buyerPhone: '9876543210',
    flatNo: 'A1', areaSqft: 1000, ratePerSqft: 5000, date: '2026-12-01', bookingStatus: 'Draft',
    payments: [{ stage: 'Booking Advance', amount: 500000, dueDate: '' }, { stage: 'Possession', amount: 1000000, dueDate: '' }],
    ...extra,
});

describe('booking payload rules', () => {
    test('a normal booking passes', () => assert.equal(validateFlatBillingPayload(validBooking()), null));

    test('a draft can still be saved without a unit, an active booking cannot', () => {
        assert.equal(validateFlatBillingPayload(validBooking({ projectUnitId: '' })), null);
        for (const bookingStatus of ['Confirmed', 'Completed']) {
            assert.match(String(validateFlatBillingPayload(validBooking({ projectUnitId: '', bookingStatus }))), /Select the flat/);
        }
        assert.equal(validateFlatBillingPayload(validBooking({ bookingStatus: 'Confirmed' })), null);
    });

    test('agreement value must be positive, and may differ from area x rate (negotiated price)', () => {
        assert.match(String(validateFlatBillingPayload(validBooking({ agreementValue: 0 }))), /Agreement value/);
        assert.match(String(validateFlatBillingPayload(validBooking({ agreementValue: -5 }))), /Agreement value/);
        assert.equal(validateFlatBillingPayload(validBooking({ agreementValue: 4800000, payments: [{ stage: 'Advance', amount: 4800000 }] })), null);
    });

    test('balance due cannot be negative or above the agreement value', () => {
        assert.match(String(validateFlatBillingPayload(validBooking({ balanceDue: -1 }))), /negative/);
        assert.match(String(validateFlatBillingPayload(validBooking({ balanceDue: 5000001 }))), /more than the agreement/);
        assert.equal(validateFlatBillingPayload(validBooking({ balanceDue: 5000000 })), null);
        assert.equal(validateFlatBillingPayload(validBooking({ balanceDue: '' })), null);
    });

    test('the payment schedule cannot exceed the agreement value, but may fall short of it', () => {
        assert.match(String(validateFlatBillingPayload(validBooking({ payments: [{ stage: 'All', amount: 5000001 }] }))), /schedule total/);
        assert.equal(validateFlatBillingPayload(validBooking({ payments: [{ stage: 'All', amount: 5000000 }] })), null);
        assert.equal(validateFlatBillingPayload(validBooking({ payments: [{ stage: 'Advance', amount: 1 }] })), null);
    });

    test('blank schedule rows do not count towards the schedule total', () => {
        assert.equal(validateFlatBillingPayload(validBooking({ payments: [{ stage: 'All', amount: 5000000 }, { stage: '', amount: 0 }] })), null);
    });
});

describe('booking status transitions', () => {
    test('new bookings start as Draft or Confirmed only', () => {
        assert.equal(bookingStatusTransitionError(null, 'Draft'), null);
        assert.equal(bookingStatusTransitionError(null, 'Confirmed'), null);
        assert.match(String(bookingStatusTransitionError(null, 'Completed')), /cannot start/);
        assert.match(String(bookingStatusTransitionError(null, 'Cancelled')), /cannot start/);
    });

    test('existing workflows are allowed', () => {
        for (const [from, to] of [['Draft', 'Confirmed'], ['Draft', 'Cancelled'], ['Confirmed', 'Completed'], ['Confirmed', 'Cancelled'], ['Confirmed', 'Draft'], ['Completed', 'Cancelled'], ['Cancelled', 'Draft'], ['Confirmed', 'Confirmed']]) {
            assert.equal(bookingStatusTransitionError(from, to), null, `${from} -> ${to}`);
        }
    });

    test('invalid jumps are refused', () => {
        for (const [from, to] of [['Draft', 'Completed'], ['Completed', 'Draft'], ['Completed', 'Confirmed'], ['Cancelled', 'Confirmed'], ['Cancelled', 'Completed']]) {
            assert.match(String(bookingStatusTransitionError(from, to)), /cannot be changed/, `${from} -> ${to}`);
        }
    });
});

type TableData = { one?: any; rows?: any[] };
let tables: Record<string, TableData> = {};
let accessed: string[] = [];
let writes: Array<{ table: string; kind: string; values?: any }> = [];
const original = (supabaseAdmin as any).from;

function fakeFrom(table: string) {
    accessed.push(table);
    const data = tables[table] ?? {};
    const write = (kind: string) => (values?: any) => { writes.push({ table, kind, values }); return chain; };
    const chain: any = {
        select: () => chain, eq: () => chain, neq: () => chain, in: () => chain, order: () => chain, limit: () => chain, is: () => chain,
        upsert: write('upsert'), insert: write('insert'), update: write('update'), delete: write('delete'),
        maybeSingle: async () => ({ data: data.one ?? null, error: null }),
        single: async () => ({ data: data.one ?? null, error: null }),
        then: (resolve: (value: unknown) => void) => resolve({ data: data.rows ?? [], error: null }),
    };
    return chain;
}

const linkedBuyer = { id: 'c1', company_id: 'co1', name: 'Ravi Kumar', mobile: '9876543210', address: null, is_deleted: false };

function baseTables(overrides: Record<string, TableData> = {}): Record<string, TableData> {
    return {
        documents: { one: { id: 'doc1', company_id: 'co1', document_number: 'BR/2026/001', customer_id: 'c1', is_deleted: false, document_type: 'BookingReceipt', project_id: 'p1' } },
        booking_receipt_details: { one: { project_unit_id: 'u1', booking_status: 'Draft' }, rows: [] },
        projects: { one: { id: 'p1', company_id: 'co1', business_model: 'property_development', deleted_at: null } },
        company_settings: { one: { enabled_business_models: ['property_development'] } },
        project_units: { one: { id: 'u1', company_id: 'co1', project_id: 'p1', flat_no: 'A1', floor: null, block_tower: null } },
        customers: { one: linkedBuyer, rows: [linkedBuyer] },
        ...overrides,
    };
}

describe('booking save checks', () => {
    beforeEach(() => { accessed = []; writes = []; (supabaseAdmin as any).from = fakeFrom; });
    afterEach(() => { (supabaseAdmin as any).from = original; });

    const save = (extra: Record<string, unknown> = {}) => saveFlatBillingToDatabase(validBooking(extra) as any, 'co1');
    const assertRejected = async (extra: Record<string, unknown>, statusCode: number, message: RegExp) => {
        await assert.rejects(save(extra), (err: any) => err.statusCode === statusCode && message.test(err.message));
        assert.deepEqual(writes, [], 'nothing is written');
        assert.ok(!accessed.includes('document_sequences'), 'no document number is used');
    };

    test('a deleted project takes no new booking', async () => {
        tables = baseTables({ documents: {}, projects: { one: { id: 'p1', company_id: 'co1', business_model: 'property_development', deleted_at: '2026-01-01' } } });
        await assertRejected({}, 400, /deleted/);
    });

    test('a booking already on a now-deleted project can still be edited', async () => {
        tables = baseTables({ projects: { one: { id: 'p1', company_id: 'co1', business_model: 'property_development', deleted_at: '2026-01-01' } }, documents: { one: { id: 'doc1', company_id: 'co1', document_number: 'BR/2026/001', customer_id: 'c1', is_deleted: false, document_type: 'BookingReceipt', project_id: 'p1' } } });
        // Not reaching the upsert here would still prove the deleted-project check did not block it.
        await save().catch(() => undefined);
        assert.ok(writes.some((w) => w.table === 'documents' && w.kind === 'upsert'));
    });

    test('a non-property-development project is refused', async () => {
        tables = baseTables({ projects: { one: { id: 'p1', company_id: 'co1', business_model: 'contract_construction', deleted_at: null } } });
        await assertRejected({}, 403, /property development/);
    });

    test('a cancelled booking cannot jump straight back to Confirmed', async () => {
        tables = baseTables({ booking_receipt_details: { one: { project_unit_id: 'u1', booking_status: 'Cancelled' }, rows: [] } });
        await assertRejected({ bookingStatus: 'Confirmed' }, 409, /Cancelled booking cannot be changed to Confirmed/);
    });

    test('a new booking cannot start as Completed', async () => {
        tables = baseTables({ documents: {}, booking_receipt_details: {} });
        await assertRejected({ bookingStatus: 'Completed' }, 409, /cannot start as Completed/);
    });

    test('the same buyer cannot open a second booking on the same flat', async () => {
        tables = baseTables({
            booking_receipt_details: { one: { project_unit_id: 'u1', booking_status: 'Draft' }, rows: [{ document_id: 'doc2', booking_status: 'Draft', documents: { customer_id: 'c1', is_deleted: false } }] },
        });
        await assertRejected({}, 409, /already has a booking/);
    });

    test('a flat that another buyer has confirmed cannot be confirmed again, and nothing is half-saved', async () => {
        const held = (is_deleted: boolean) => baseTables({
            booking_receipt_details: { one: { project_unit_id: 'u1', booking_status: 'Draft' }, rows: [{ document_id: 'doc2', booking_status: 'Confirmed', documents: { customer_id: 'c9', is_deleted } }] },
        });
        tables = held(false);
        await assertRejected({ bookingStatus: 'Confirmed' }, 409, /already booked by another buyer/);
        tables = held(true);
        await save({ bookingStatus: 'Confirmed' }).catch(() => undefined);
        assert.ok(writes.some((w) => w.table === 'documents'), 'a deleted booking does not hold the flat');
    });

    test('another buyer, or a deleted booking, on the same flat does not block the save', async () => {
        tables = baseTables({
            booking_receipt_details: { one: { project_unit_id: 'u1', booking_status: 'Draft' }, rows: [
                { document_id: 'doc2', booking_status: 'Draft', documents: { customer_id: 'c9', is_deleted: false } },
                { document_id: 'doc3', booking_status: 'Draft', documents: { customer_id: 'c1', is_deleted: true } },
            ] },
            documents: { one: { id: 'doc1', company_id: 'co1', document_number: 'BR/2026/001', customer_id: 'c1', is_deleted: false, document_type: 'BookingReceipt', project_id: 'p1' } },
        });
        const result = await save({ payments: [{ stage: 'Advance', amount: 100 }, { stage: '  ', amount: 0 }] }).catch((err) => err);
        assert.ok(!(result instanceof Error) || !/already has a booking/.test(result.message));
        const schedule = writes.find((w) => w.table === 'payment_schedules' && w.kind === 'insert');
        assert.equal(schedule?.values?.length, 1, 'the blank stage row is not saved');
    });
});
