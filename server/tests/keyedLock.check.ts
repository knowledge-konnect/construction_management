// Run with:  npx tsx tests/keyedLock.check.ts
import assert from 'node:assert/strict';
import { createKeyedLock } from '../src/keyedLock.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const ok = (name: string) => { passed++; console.log(`ok  ${name}`); };

{
    const run = createKeyedLock();
    const log: string[] = [];
    await Promise.all([
        run('q1', async () => { log.push('a-start'); await sleep(60); log.push('a-end'); }),
        run('q1', async () => { log.push('b-start'); await sleep(10); log.push('b-end'); }),
        run('q1', async () => { log.push('c-start'); log.push('c-end'); }),
    ]);
    assert.deepEqual(log, ['a-start', 'a-end', 'b-start', 'b-end', 'c-start', 'c-end']);
    ok('tasks with the same key run one after another, in order');
}
{
    const run = createKeyedLock();
    const log: string[] = [];
    await Promise.all([
        run('q1', async () => { log.push('q1-start'); await sleep(60); log.push('q1-end'); }),
        run('q2', async () => { log.push('q2-start'); log.push('q2-end'); }),
    ]);
    assert.deepEqual(log, ['q1-start', 'q2-start', 'q2-end', 'q1-end']);
    ok('tasks with different keys do not wait for each other');
}
{
    const run = createKeyedLock();
    const results = await Promise.allSettled([
        run('q1', async () => { await sleep(20); throw new Error('boom'); }),
        run('q1', async () => 'second ran'),
    ]);
    assert.equal(results[0].status, 'rejected');
    assert.deepEqual(results[1], { status: 'fulfilled', value: 'second ran' });
    ok('a failing task does not block the one queued behind it');
}
{
    const run = createKeyedLock();
    assert.equal(await run('q1', async () => 1), 1);
    assert.equal(await run('q1', async () => 2), 2);
    ok('the lock can be reused after it has been released');
}
{
    const run = createKeyedLock();
    let running = 0, peak = 0;
    await Promise.all(Array.from({ length: 20 }, () => run('same', async () => { running++; peak = Math.max(peak, running); await sleep(2); running--; })));
    assert.equal(peak, 1);
    ok('20 overlapping calls never run at the same time');
}
console.log(`\n${passed} checks passed`);
