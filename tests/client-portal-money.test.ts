import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { getClientPortalMoney } from '../server/src/projects/clientPortalMoney.ts';
import { createFakeDb } from './fake-supabase.ts';

const original = (supabaseAdmin as any).from;
let db = createFakeDb();
beforeEach(() => {
    db = createFakeDb();
    (supabaseAdmin as any).from = db.from;
    const t = db.state.tables;
    t.parties = [{ id: 'p1', company_id: 'co1', email: 'a@x.test', is_customer: true, is_deleted: false }, { id: 'p2', company_id: 'co1', email: 'b@x.test', is_customer: true, is_deleted: false }];
    t.customers = [{ id: 'c1', company_id: 'co1', party_id: 'p1', mobile: '9000000001', is_deleted: false }, { id: 'c2', company_id: 'co1', party_id: 'p2', mobile: '9000000002', is_deleted: false }];
    t.documents = [
        { id: 'd1', company_id: 'co1', project_id: 'pr1', document_type: 'BookingReceipt', is_deleted: false, customer_id: 'c1', grand_total: 4000000, booking_receipt_details: { booking_status: 'Booked' } },
        { id: 'd2', company_id: 'co1', project_id: 'pr1', document_type: 'BookingReceipt', is_deleted: false, customer_id: 'c2', grand_total: 5000000, booking_receipt_details: { booking_status: 'Booked' } },
        { id: 'd3', company_id: 'co1', project_id: 'pr1', document_type: 'BookingReceipt', is_deleted: false, customer_id: 'c1', grand_total: 900000, booking_receipt_details: { booking_status: 'Cancelled' } },
    ];
    t.invoices = [
        { id: 'i1', company_id: 'co1', project_id: 'pr1', customer_id: 'c1', status: 'Issued', grand_total: 100, due_date: '2027-03-01' },
        { id: 'i2', company_id: 'co1', project_id: 'pr1', customer_id: 'c2', status: 'Issued', grand_total: 100, due_date: '2027-02-01' },
        { id: 'i3', company_id: 'co1', project_id: 'pr1', customer_id: 'c1', status: 'Draft', grand_total: 100, due_date: '2027-01-01' },
    ];
    t.payment_allocations = [];
});
afterEach(() => { (supabaseAdmin as any).from = original; });

const receipts = [{ id: 'r1', customer_id: 'c1', amount: 10, voided_at: null }, { id: 'r2', customer_id: 'c2', amount: 20, voided_at: null }, { id: 'r3', customer_id: 'c1', amount: 30, voided_at: '2027-01-01' }];

test('a flat buyer sees only their own booking, payments and due date', async () => {
    const money = await getClientPortalMoney({ id: 'pr1', company_id: 'co1', business_model: 'property_development', contract_amount: 99 }, receipts, 'a@x.test');
    assert.equal(money.contractValue, 4000000);
    assert.deepEqual(money.receipts.map((row) => row.id), ['r1']);
    assert.equal(money.nextPaymentDueDate, '2027-03-01');
    assert.deepEqual(money.invoices.map((row) => row.id), ['i1']);
});

test('a customer with no record of their own sees no money on an apartment project', async () => {
    const money = await getClientPortalMoney({ id: 'pr1', company_id: 'co1', business_model: 'property_development' }, receipts, 'z@x.test');
    assert.deepEqual(money, { contractValue: 0, receipts: [], invoices: [], nextPaymentDueDate: null });
});

test('on a project with one customer, all its payments and the first unpaid due date show', async () => {
    const money = await getClientPortalMoney({ id: 'pr1', company_id: 'co1', business_model: 'contract_construction', contract_amount: 500 }, receipts, 'a@x.test');
    assert.deepEqual([money.contractValue, money.receipts.length, money.nextPaymentDueDate], [500, 2, '2027-02-01']);
});
