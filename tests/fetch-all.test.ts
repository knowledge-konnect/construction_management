import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fetchAllRows, fetchAllRowsForIds } from '../server/src/fetchAll.ts';

// A fake table that behaves like PostgREST: exact count, and a hard cap on rows per response.
function fakeTable(total: number, serverCap: number) {
    const rows = Array.from({ length: total }, (_, i) => ({ id: i }));
    const calls: Array<[number, number]> = [];
    const query = async (from: number, to: number) => {
        calls.push([from, to]);
        return { data: rows.slice(from, Math.min(to, from + serverCap - 1) + 1), error: null, count: total };
    };
    return { query, calls };
}

test('reads every row past a 1000-row page', async () => {
    const { query } = fakeTable(2500, 1000);
    const rows = await fetchAllRows(query);
    assert.equal(rows.length, 2500);
    assert.equal(new Set(rows.map((r) => r.id)).size, 2500);
});

test('still reads everything when the server caps a response below the page size', async () => {
    const { query } = fakeTable(950, 100);
    const rows = await fetchAllRows(query, 1000);
    assert.equal(rows.length, 950);
    assert.deepEqual(rows.map((r) => r.id), Array.from({ length: 950 }, (_, i) => i));
});

test('an empty table returns an empty list after one request', async () => {
    const { query, calls } = fakeTable(0, 1000);
    assert.deepEqual(await fetchAllRows(query), []);
    assert.equal(calls.length, 1);
});

test('a database error is thrown, never returned as an empty list', async () => {
    const boom = { message: 'permission denied' };
    await assert.rejects(() => fetchAllRows(async () => ({ data: null, error: boom, count: null })), (err) => err === boom);
});

test('a short read is an error, not a partial list', async () => {
    let call = 0;
    await assert.rejects(
        () => fetchAllRows(async () => (call++ === 0 ? { data: [{ id: 1 }], error: null, count: 3 } : { data: [], error: null, count: 3 })),
        /Incomplete read: received 1 of 3/,
    );
});

test('without a count it stops at the first short page', async () => {
    const rows = await fetchAllRows(async (from) => ({ data: from === 0 ? [{ id: 1 }, { id: 2 }] : [], error: null, count: null }), 5);
    assert.equal(rows.length, 2);
});

test('id lists are split into chunks and each chunk is read in full', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`);
    const seen: number[] = [];
    const rows = await fetchAllRowsForIds(ids, async (chunk) => {
        seen.push(chunk.length);
        return { data: chunk.map((id) => ({ id })), error: null, count: chunk.length };
    });
    assert.deepEqual(seen, [100, 100, 50]);
    assert.equal(rows.length, 250);
});

test('duplicate and empty ids are dropped; no ids means no request', async () => {
    let requests = 0;
    const query = async (chunk: string[]) => {
        requests++;
        return { data: chunk.map((id) => ({ id })), error: null, count: chunk.length };
    };
    assert.deepEqual(await fetchAllRowsForIds([], query), []);
    assert.equal(requests, 0);
    const rows = await fetchAllRowsForIds(['a', 'a', '', 'b'], query);
    assert.deepEqual(rows.map((r) => r.id), ['a', 'b']);
});
