import assert from 'node:assert/strict';
import test from 'node:test';

import { createAlerts, problemOfLog, withoutPersonal } from '../server/src/errorAlerts.ts';

const HOUR = 60 * 60 * 1000;

test('names, emails, numbers, ids and tokens never go into an alert', () => {
    const text = withoutPersonal('Key (name)=(Ramesh Kumar) exists, ramesh@mail.in, +91 98480 12345, 409af912-395a-4cde-8abc-1234567890ab, eyJhbGciOi.eyJzdWIi.abc-1 at /invite?token=secret');
    for (const secret of ['Ramesh', 'ramesh@', '98480', '409af912', 'eyJ', 'secret']) assert.ok(!text.includes(secret), secret);
    assert.ok(text.includes('exists'));
});

test('the same problem is told once in six hours, then again with how often it happened', async () => {
    let now = 0;
    const sent: string[] = [];
    const alert = createAlerts(async (_subject, body) => void sent.push(body), () => now);
    const problem = { where: 'server', message: 'Failed for a@b.in', detail: 'Error\n at x.ts:1' } as const;
    assert.equal(await alert(problem), true);
    assert.equal(await alert({ ...problem, message: 'Failed for other@b.in' }), false); // another person, the same problem
    now = 7 * HOUR;
    assert.equal(await alert(problem), true);
    assert.match(sent[1], /1 more times/);
});

test('never more than 20 emails in a day', async () => {
    let now = 0;
    let sent = 0;
    const alert = createAlerts(async () => void (sent += 1), () => now);
    for (let i = 0; i < 50; i += 1) await alert({ where: 'website', message: `Problem ${'x'.repeat(i + 1)}` });
    assert.equal(sent, 20);
    now = 25 * HOUR;
    await alert({ where: 'website', message: 'A new one' });
    assert.equal(sent, 21);
});

test('a logged error keeps its words, code and place', () => {
    const err = Object.assign(new Error('boom'), { code: '42703' });
    const direct = problemOfLog([err, 'Failed to load']);
    assert.equal(direct.message, 'Failed to load (42703) boom');
    assert.match(direct.detail!, /error-alerts/);
    assert.equal(problemOfLog([{ err }, 'Failed']).message, 'Failed (42703) boom');
    assert.equal(problemOfLog(['only words']).message, 'only words');
});
