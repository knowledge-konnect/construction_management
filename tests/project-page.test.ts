import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fourNumbers } from '../src/lib/financeDisplay.ts';
import { whatsAppUrl } from '../src/lib/whatsApp.ts';

test('the four project numbers: advances lower what is to collect, flat bookings add to it, all unpaid bills are to pay', () => {
    const numbers = Object.fromEntries(fourNumbers({ customerCollections: 500, actualCost: 300, netOutstanding: 200, bookingReceiptOutstanding: 50, totalProjectExpenseOutstanding: 120 }).map((item) => [item.label, item.value]));
    assert.deepEqual(numbers, { Received: 500, Spent: 300, 'To collect': 250, 'To pay': 120 });
});

test('a WhatsApp link adds 91 to an Indian mobile and keeps a full number', () => {
    assert.equal(whatsAppUrl('98480 11112', 'Hi & bye'), 'https://wa.me/919848011112?text=Hi%20%26%20bye');
    assert.equal(whatsAppUrl('+91 9848011112', 'x'), 'https://wa.me/919848011112?text=x');
    assert.equal(whatsAppUrl(null, 'x'), 'https://wa.me/?text=x');
});
