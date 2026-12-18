import assert from 'node:assert/strict';
import test from 'node:test';
import { contactDifferences } from '../src/lib/customerContact.ts';
import { defaultCustomer } from '../src/lib/defaults.ts';

const contact = { name: 'Asha Kumar', mobile: '9876543210', email: 'asha@example.com', address: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' };

test('identical details show no difference, ignoring surrounding spaces', () => {
    assert.deepEqual(contactDifferences(contact, { ...defaultCustomer(), ...contact, city: ' Pune ' }), []);
});

test('changed details are listed by name', () => {
    assert.deepEqual(contactDifferences(contact, { ...defaultCustomer(), ...contact, email: 'new@example.com', pincode: '411002' }), ['email', 'PIN code']);
});

test('a blank quotation field is not treated as a change, and a new value for an empty contact field is', () => {
    assert.deepEqual(contactDifferences(contact, { ...defaultCustomer(), ...contact, address: '' }), []);
    assert.deepEqual(contactDifferences({ ...contact, email: '' }, { ...defaultCustomer(), ...contact }), ['email']);
});
