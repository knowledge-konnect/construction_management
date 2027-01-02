import assert from 'node:assert/strict';
import test from 'node:test';
import { findSavedContact, flatNumbersOf, searchPeople } from '../src/lib/contactMatch';
import { mergeCustomerOptions } from '../src/lib/customerOptions';

const people = [
    { id: 'a', name: 'Ravi Kumar', mobile: '+91 98480 11223' },
    { id: 'b', name: 'Kumar Steels', mobile: '9848099999' },
    { id: 'c', name: 'Lakshmi', mobile: null },
];

test('a saved name is found whatever its capitals and spaces, before the mobile', () => {
    assert.deepEqual(findSavedContact(people, '  ravi   KUMAR ', '9848099999'), { by: 'name', person: people[0] });
});

test('a shared mobile is found with and without the country code', () => {
    assert.deepEqual(findSavedContact(people, 'Sita', '919848011223'), { by: 'mobile', person: people[0] });
    assert.equal(findSavedContact(people, 'Sita', '98480'), null);
    assert.equal(findSavedContact(people, 'Sita', ''), null);
});

test('search finds a part of the name or mobile, names that start with it first', () => {
    assert.deepEqual(searchPeople(people, 'kumar').map((one) => one.id), ['b', 'a']);
    assert.deepEqual(searchPeople(people, '11223').map((one) => one.id), ['a']);
    assert.equal(searchPeople(people, '').length, 3);
});

test('flat numbers are read from commas and spaces, each once', () => {
    assert.deepEqual(flatNumbersOf('101, 102 103,,101'), ['101', '102', '103']);
});

test('a contact and its billing record are one customer, and a contact without one is offered too', () => {
    const merged = mergeCustomerOptions(
        [{ id: 'bill-a', partyId: 'a', name: 'Ravi Kumar', mobile: '9848011223' }],
        [{ ...people[0], isActive: true }, { ...people[2], isActive: false }],
    );
    assert.deepEqual(merged.customerOptions.map((one) => one.id), ['c', 'bill-a']);
    assert.equal(merged.customerAlias.get('a'), 'bill-a');
    assert.deepEqual([...merged.inactiveOptionIds], ['c']);
});
