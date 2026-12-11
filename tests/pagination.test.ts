import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyTotalCountHeader, pageBounds, parsePageRequest } from '../server/src/pagination.ts';

test('no page/limit means no pagination (backward compatible)', () => {
    assert.equal(parsePageRequest({}), null);
    assert.equal(parsePageRequest(undefined), null);
    assert.equal(parsePageRequest({ projectId: 'abc' }), null);
});

test('defaults and clamping', () => {
    assert.deepEqual(parsePageRequest({ page: '1' }), { page: 1, limit: 50 });
    assert.deepEqual(parsePageRequest({ limit: '25' }), { page: 1, limit: 25 });
    assert.deepEqual(parsePageRequest({ page: '0', limit: '9999' }), { page: 1, limit: 200 });
    assert.deepEqual(parsePageRequest({ page: '-3', limit: '-1' }), { page: 1, limit: 1 });
    assert.deepEqual(parsePageRequest({ page: 'abc', limit: 'xyz' }), { page: 1, limit: 50 });
    assert.deepEqual(parsePageRequest({ page: '2', pageSize: '10' }), { page: 2, limit: 10 });
});

test('pageBounds are inclusive and contiguous', () => {
    assert.deepEqual(pageBounds({ page: 1, limit: 25 }), { from: 0, to: 24 });
    assert.deepEqual(pageBounds({ page: 3, limit: 25 }), { from: 50, to: 74 });
});

test('X-Total-Count header only when paging and total known', () => {
    const headers: Record<string, string> = {};
    const reply = { header: (k: string, v: string) => { headers[k] = v; } };
    applyTotalCountHeader(reply, null);
    applyTotalCountHeader(reply, { page: 1, limit: 10 });
    assert.deepEqual(headers, {});
    applyTotalCountHeader(reply, { page: 1, limit: 10, total: 137 });
    assert.deepEqual(headers, { 'X-Total-Count': '137' });
});
