import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readDocument } from '../server/src/projectDocuments.ts';
import { websiteUrl, weeklyMessage } from '../server/src/weeklyUpdate.ts';

const plan = [{ id: 'a', name: 'Slab', percentage: 30, amount: 300000, status: 'not_asked', paid: 0, invoiceId: null, invoiceNumber: null, dueDate: null }] as any[];
const base = {
    customer: 'Lakshmi', project: 'Villa', company: 'Fix Homes', today: '2027-01-10', plan, nextSteps: [] as any[], link: null,
    stages: [
        { name: 'Footing', status: 'completed', actual_end_date: '2027-01-05', completion_percentage: 100 },
        { name: 'Design', status: 'completed', actual_end_date: '2027-01-03', completion_percentage: 100 },
        { name: 'Permit', status: 'completed', actual_end_date: null, completion_percentage: 100 },
        { name: 'Walls', status: 'in_progress', actual_end_date: null, completion_percentage: 0 },
    ],
};

test('the weekly message tells only the work finished in the last 7 days, the work going on and the next payment', () => {
    assert.equal(weeklyMessage(base), ['Hello Lakshmi,', 'This week at Villa (75% done):', 'Finished: Footing.', 'Going on: Walls.', 'Next payment: ₹3,00,000 for Slab.', 'Fix Homes'].join('\n'));
});

test('a payment that was asked for comes before the next one, and the link shows only when there is one', () => {
    const text = weeklyMessage({ ...base, nextSteps: [{ kind: 'collect', stageName: 'Advance', amount: 500.5, dueDate: '2027-01-12', overdue: false }], link: 'https://x.test/login' });
    assert.match(text, /Payment to make: ₹500\.50 for Advance, due on 12\/01\/2027\./);
    assert.ok(!text.includes('Next payment'));
    assert.match(text, /Photos and papers: https:\/\/x\.test\/login/);
});

test('the website address is a real https address, never a pattern or localhost', () => {
    const before = [process.env.APP_URL, process.env.ALLOWED_ORIGINS];
    try {
        delete process.env.APP_URL;
        process.env.ALLOWED_ORIGINS = 'http://localhost:5173, https://*.vercel.app, https://builder.test/';
        assert.equal(websiteUrl(), 'https://builder.test');
        process.env.ALLOWED_ORIGINS = 'http://localhost:5173';
        assert.equal(websiteUrl(), null);
    } finally {
        for (const [index, name] of ['APP_URL', 'ALLOWED_ORIGINS'].entries()) {
            if (before[index] === undefined) delete process.env[name];
            else process.env[name] = before[index];
        }
    }
});

test('a document is kept only when its name and its content are an allowed kind', () => {
    const base64 = (text: string) => Buffer.from(text, 'latin1').toString('base64');
    assert.deepEqual([readDocument('../../Plan.PDF', base64('%PDF-1.7 x')).mime, readDocument('a/b.pdf', base64('%PDF-1')).filename], ['application/pdf', 'a b.pdf']);
    assert.throws(() => readDocument('page.html', base64('<script>')), /Choose a PDF/);
    assert.throws(() => readDocument('plan.pdf', base64('<script>')), /could not be read/);
    assert.throws(() => readDocument('plan.pdf', ''), /empty/);
    assert.throws(() => readDocument('plan.pdf', Buffer.alloc(7 * 1024 * 1024 + 1, 0x25).toString('base64')), /7 MB/);
});
