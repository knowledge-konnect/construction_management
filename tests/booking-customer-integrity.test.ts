import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { customerUpdatesFromBuyer, resolveBookingCustomer } from '../server/src/flatBilling.ts';

// An in-memory customers table: eq filters, the duplicate-check .or(), update and insert behave like the real queries.
type Row = Record<string, any>;
let customers: Row[] = [];
let inserts = 0;
let updates: Array<{ id: string; values: Row }> = [];
const original = (supabaseAdmin as any).from;

function fakeTable(table: string) {
    if (table !== 'customers') throw new Error(`unexpected table ${table}`);
    const filters: Array<(row: Row) => boolean> = [];
    let pendingUpdate: Row | null = null;
    let pendingInsert: Row | null = null;
    const matches = () => customers.filter((row) => filters.every((keep) => keep(row)));
    const run = () => {
        if (pendingInsert) {
            const row = { id: `cust-${customers.length + 1}`, created_at: new Date(Date.now() + customers.length).toISOString(), ...pendingInsert };
            customers.push(row);
            inserts += 1;
            return [row];
        }
        if (pendingUpdate) {
            const rows = matches();
            for (const row of rows) {
                Object.assign(row, pendingUpdate);
                updates.push({ id: row.id, values: pendingUpdate });
            }
            return rows;
        }
        return matches();
    };
    const chain: any = {
        select: () => chain,
        order: () => chain,
        limit: () => chain,
        neq: (column: string, value: unknown) => { filters.push((row) => row[column] !== value); return chain; },
        eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return chain; },
        or: (expression: string) => {
            const parts = expression.split(',').map((part) => part.split('.eq.')).filter(([, value]) => value);
            filters.push((row) => parts.some(([column, value]) => row[column] === value));
            return chain;
        },
        update: (values: Row) => { pendingUpdate = values; return chain; },
        insert: (values: Row) => { pendingInsert = values; return chain; },
        maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
        single: async () => ({ data: run()[0] ?? null, error: null }),
        then: (resolve: (value: unknown) => void) => resolve({ data: run(), error: null }),
    };
    return chain;
}

beforeEach(() => {
    customers = [];
    inserts = 0;
    updates = [];
    (supabaseAdmin as any).from = fakeTable;
});
afterEach(() => { (supabaseAdmin as any).from = original; });

const ravi = (extra: Row = {}) => ({
    id: 'cust-ravi', company_id: 'co1', name: 'Ravi Kumar', mobile: '9876543210', email: 'ravi@example.com',
    address: 'Plot 4', city: 'Pune', state: 'Maharashtra', pincode: '411001', gstin: null, is_deleted: false,
    created_at: '2026-01-01T00:00:00Z', ...extra,
});

test('updating a booking keeps the customer email, city, state and pincode', async () => {
    customers.push(ravi());
    const id = await resolveBookingCustomer('co1', 'cust-ravi', { buyerName: 'Ravi Kumar', buyerPhone: '98765 43210', buyerAddress: '' });
    assert.equal(id, 'cust-ravi');
    assert.deepEqual(
        { email: customers[0].email, city: customers[0].city, state: customers[0].state, pincode: customers[0].pincode, address: customers[0].address },
        { email: 'ravi@example.com', city: 'Pune', state: 'Maharashtra', pincode: '411001', address: 'Plot 4' },
    );
    assert.equal(updates.length, 0, 'nothing changed, so nothing is written');
});

test('updating a booking still saves a real change to the buyer name or address', async () => {
    customers.push(ravi());
    await resolveBookingCustomer('co1', 'cust-ravi', { buyerName: 'Ravi K. Kumar', buyerPhone: '9876543210', buyerAddress: 'Flat 302, Tower B' });
    assert.equal(customers[0].name, 'Ravi K. Kumar');
    assert.equal(customers[0].address, 'Flat 302, Tower B');
    assert.equal(customers[0].email, 'ravi@example.com');
    assert.equal(customers[0].city, 'Pune');
});

test('a second booking for the same buyer reuses the existing customer instead of failing or duplicating', async () => {
    customers.push(ravi());
    const first = await resolveBookingCustomer('co1', null, { buyerName: 'Ravi Kumar', buyerPhone: '9876543210', buyerAddress: 'Flat 101' });
    const second = await resolveBookingCustomer('co1', null, { buyerName: 'Ravi', buyerPhone: '98765-43210', buyerAddress: 'Flat 205' });
    assert.equal(first, 'cust-ravi');
    assert.equal(second, 'cust-ravi');
    assert.equal(inserts, 0);
    assert.equal(customers.length, 1);
    // A reused customer is only filled in where empty: the saved name and address stay.
    assert.equal(customers[0].name, 'Ravi Kumar');
    assert.equal(customers[0].address, 'Plot 4');
});

test('a new buyer is created once, and their next booking reuses that record', async () => {
    const first = await resolveBookingCustomer('co1', null, { buyerName: 'Meena', buyerPhone: '9123456780', buyerAddress: 'Flat 401' });
    const second = await resolveBookingCustomer('co1', null, { buyerName: 'Meena', buyerPhone: '9123456780', buyerAddress: '' });
    assert.equal(first, second);
    assert.equal(inserts, 1);
    assert.equal(customers[0].address, 'Flat 401');
    assert.equal(customers[0].email, null);
});

test('a reused customer with no address gets the booking address filled in', async () => {
    customers.push(ravi({ address: null }));
    await resolveBookingCustomer('co1', null, { buyerName: 'Ravi Kumar', buyerPhone: '9876543210', buyerAddress: 'Flat 101' });
    assert.equal(customers[0].address, 'Flat 101');
});

test('different buyers on one apartment project stay separate customers', async () => {
    customers.push(ravi());
    const a = await resolveBookingCustomer('co1', null, { buyerName: 'Ravi Kumar', buyerPhone: '9876543210', buyerAddress: '' });
    const b = await resolveBookingCustomer('co1', null, { buyerName: 'Suresh', buyerPhone: '9000000001', buyerAddress: 'Flat 102' });
    const c = await resolveBookingCustomer('co1', null, { buyerName: 'Anita', buyerPhone: '9000000002', buyerAddress: 'Flat 103' });
    assert.equal(new Set([a, b, c]).size, 3);
    assert.equal(customers.length, 3);
});

test('a customer with the same mobile in another company is never reused or changed', async () => {
    customers.push(ravi({ id: 'cust-other-company', company_id: 'co2' }));
    const id = await resolveBookingCustomer('co1', null, { buyerName: 'Ravi Kumar', buyerPhone: '9876543210', buyerAddress: 'Flat 101' });
    assert.notEqual(id, 'cust-other-company');
    assert.equal(customers.find((row) => row.id === id)?.company_id, 'co1');
    assert.equal(customers.find((row) => row.id === 'cust-other-company')?.address, 'Plot 4');
});

test('a booking linked to another company\'s customer is not updated through it', async () => {
    customers.push(ravi({ id: 'cust-foreign', company_id: 'co2' }));
    const id = await resolveBookingCustomer('co1', 'cust-foreign', { buyerName: 'Ravi Kumar', buyerPhone: '9876543210', buyerAddress: 'Changed' });
    assert.notEqual(id, 'cust-foreign');
    assert.equal(customers.find((row) => row.id === 'cust-foreign')?.address, 'Plot 4');
});

test('changing a booking phone to another customer\'s number is refused, not merged silently', async () => {
    customers.push(ravi(), ravi({ id: 'cust-suresh', name: 'Suresh', mobile: '9000000001' }));
    await assert.rejects(
        resolveBookingCustomer('co1', 'cust-ravi', { buyerName: 'Ravi Kumar', buyerPhone: '9000000001', buyerAddress: '' }),
        (err: any) => err.statusCode === 409,
    );
    assert.equal(customers[0].mobile, '9876543210');
});

test('a booking keeps its existing customer link', async () => {
    customers.push(ravi(), ravi({ id: 'cust-older-duplicate', created_at: '2025-01-01T00:00:00Z' }));
    const id = await resolveBookingCustomer('co1', 'cust-ravi', { buyerName: 'Ravi Kumar', buyerPhone: '9876543210', buyerAddress: '' });
    assert.equal(id, 'cust-ravi');
});

test('only non-blank name, mobile and address are ever written from a booking', () => {
    const existing = { name: 'Ravi', mobile: '9876543210', address: 'Plot 4', email: 'ravi@example.com' };
    assert.deepEqual(customerUpdatesFromBuyer(existing, { name: 'Ravi', mobile: null, address: null }, 'sync'), {});
    assert.deepEqual(customerUpdatesFromBuyer(existing, { name: 'Ravi Kumar', mobile: '9876543210', address: 'Flat 1' }, 'sync'), { name: 'Ravi Kumar', address: 'Flat 1' });
    assert.deepEqual(customerUpdatesFromBuyer(existing, { name: 'Ravi Kumar', mobile: '9876543210', address: 'Flat 1' }, 'fill'), {});
    assert.deepEqual(customerUpdatesFromBuyer({ ...existing, address: '' }, { name: 'X', mobile: null, address: 'Flat 1' }, 'fill'), { address: 'Flat 1' });
});
