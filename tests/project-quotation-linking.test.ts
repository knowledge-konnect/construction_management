import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyQuotation } from '../src/lib/defaults.ts';
import { getAvailableSourceQuotations } from '../src/lib/projectQuotationLinking.ts';

function quote(id: string, customerId: string, status: 'DRAFT' | 'ACCEPTED' = 'ACCEPTED') {
    return {
        ...createEmptyQuotation(),
        id,
        customerId,
        status,
        quotationNumber: `Q-${id}`,
    };
}

test('source quotation options include only accepted quotes for the selected customer that are not linked', () => {
    const quotes = [
        quote('accepted-current', 'customer-1'),
        quote('accepted-other', 'customer-2'),
        quote('draft-current', 'customer-1', 'DRAFT'),
        quote('already-linked', 'customer-1'),
    ];

    const available = getAvailableSourceQuotations(
        quotes,
        new Set(['already-linked']),
        'customer-1',
    );

    assert.deepEqual(available.map((quotation) => quotation.id), ['accepted-current']);
});

test('no source quotation options are offered until a customer is selected', () => {
    assert.deepEqual(getAvailableSourceQuotations([quote('accepted', 'customer-1')], new Set(), ''), []);
});
