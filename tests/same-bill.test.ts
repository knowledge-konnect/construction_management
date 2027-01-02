import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findSameBill } from '../src/lib/sameBill.ts';

const saved = [
    { id: 'a', supplierPartyId: 's1', supplierName: 'Sri Cements', supplierBillNumber: 'INV-012', status: 'unpaid' as const },
    { id: 'b', supplierPartyId: 's1', supplierName: 'Sri Cements', supplierBillNumber: 'INV-013', status: 'void' as const },
    { id: 'c', supplierPartyId: null, supplierName: 'Raju Hardware', supplierBillNumber: '77', status: 'paid' as const },
];
const bill = { expenseType: 'supplier_bill', supplierPartyId: 's1', supplierName: 'Sri Cements', supplierBillNumber: 'inv/012 ' };

test('the same number of the same supplier is found, whatever its case, spaces and signs', () => assert.equal(findSameBill(bill, saved)?.id, 'a'));
test('another supplier can have the same number', () => assert.equal(findSameBill({ ...bill, supplierPartyId: 's2', supplierName: 'Other' }, saved), undefined));
test('a cancelled bill does not count', () => assert.equal(findSameBill({ ...bill, supplierBillNumber: 'INV-013' }, saved), undefined));
test('a bill is not the same as itself when it is edited', () => assert.equal(findSameBill({ ...bill, id: 'a' }, saved), undefined));
test('a direct expense is compared by the typed name, also with a supplier bill', () => {
    assert.equal(findSameBill({ expenseType: 'direct', supplierName: 'raju hardware', supplierBillNumber: '77' }, saved)?.id, 'c');
    assert.equal(findSameBill({ expenseType: 'direct', supplierName: 'Sri Cements', supplierBillNumber: 'INV012' }, saved)?.id, 'a');
});
test('without a number or a name there is nothing to compare', () => {
    assert.equal(findSameBill({ ...bill, supplierBillNumber: ' - ' }, saved), undefined);
    assert.equal(findSameBill({ expenseType: 'direct', supplierName: '', supplierBillNumber: '77' }, saved), undefined);
});
