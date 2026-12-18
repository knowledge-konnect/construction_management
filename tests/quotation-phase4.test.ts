import assert from 'node:assert/strict';
import test from 'node:test';
import { isQuotationExpired as serverExpired, todayInIndia as serverToday } from '../server/src/quotationRules.ts';
import { isQuotationExpired, todayInIndia } from '../src/lib/quotationStatus.ts';

test('only Generated and Sent expire, and only after the valid-until date', () => {
    const today = '2026-12-17';
    assert.equal(isQuotationExpired('SENT', '2026-12-16', today), true);
    assert.equal(isQuotationExpired('GENERATED', '2026-12-16', today), true);
    assert.equal(isQuotationExpired('SENT', '2026-12-17', today), false); // valid through the whole last day
    assert.equal(isQuotationExpired('SENT', '2026-12-18', today), false);
    for (const status of ['DRAFT', 'ACCEPTED', 'REJECTED'] as const) assert.equal(isQuotationExpired(status, '2020-01-01', today), false, status);
});

test('a legacy stored Expired status still counts as expired; a missing or bad date never expires', () => {
    assert.equal(isQuotationExpired('EXPIRED', '2030-01-01', '2026-12-17'), true);
    assert.equal(isQuotationExpired('SENT', '', '2026-12-17'), false);
    assert.equal(isQuotationExpired('SENT', null, '2026-12-17'), false);
    assert.equal(isQuotationExpired('SENT', 'soon', '2026-12-17'), false);
    assert.equal(isQuotationExpired('SENT', '2026-12-16T00:00:00Z', '2026-12-17'), true);
});

test('expiry is decided on the India date, so a quotation lasts until midnight IST', () => {
    assert.equal(isQuotationExpired('SENT', '2026-12-17', todayInIndia(new Date('2026-12-17T18:29:00Z'))), false); // 23:59 IST
    assert.equal(isQuotationExpired('SENT', '2026-12-17', todayInIndia(new Date('2026-12-17T18:31:00Z'))), true); // 00:01 IST next day
});

test('the server and client expiry rules agree', () => {
    const now = new Date('2026-12-17T10:00:00Z');
    assert.equal(serverToday(now), todayInIndia(now));
    for (const [db, ui] of [['Draft', 'DRAFT'], ['Generated', 'GENERATED'], ['Sent', 'SENT'], ['Accepted', 'ACCEPTED'], ['Rejected', 'REJECTED'], ['Expired', 'EXPIRED']] as const) {
        for (const date of ['2026-12-16', '2026-12-17', '2026-12-18', '']) {
            assert.equal(serverExpired(db, date, '2026-12-17'), isQuotationExpired(ui, date, '2026-12-17'), `${db} ${date}`);
        }
    }
});
