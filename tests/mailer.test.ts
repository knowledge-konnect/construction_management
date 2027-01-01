import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { appLink, canSendEmail, sendLinkEmail } from '../server/src/mailer.ts';

const realFetch = globalThis.fetch;
const keys = ['BREVO_API_KEY', 'MAIL_FROM', 'APP_URL'] as const;
afterEach(() => { globalThis.fetch = realFetch; for (const key of keys) delete process.env[key]; });
const mail = { to: 'a@x.test', subject: 'S', message: 'Hi <b>', button: 'Open', link: 'https://app.test/reset-password?token=abc', note: 'N' };

test('email is ready only with the key, the sender and the website address', () => {
    assert.equal(canSendEmail(), false);
    process.env.BREVO_API_KEY = 'k'; process.env.MAIL_FROM = 'from@x.test';
    assert.equal(canSendEmail(), false);
    process.env.APP_URL = 'https://app.test/';
    assert.equal(canSendEmail(), true);
    assert.equal(appLink('/reset-password?token=abc'), 'https://app.test/reset-password?token=abc');
});

test('sends the link to one person, with the words escaped', async () => {
    process.env.BREVO_API_KEY = 'k'; process.env.MAIL_FROM = 'from@x.test';
    let sent: any;
    globalThis.fetch = (async (url: string, init: RequestInit) => { sent = { url, init, body: JSON.parse(String(init.body)) }; return new Response('{}', { status: 201 }); }) as typeof fetch;
    await sendLinkEmail(mail);
    assert.equal(sent.url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(sent.init.headers['api-key'], 'k');
    assert.deepEqual(sent.body.to, [{ email: 'a@x.test' }]);
    assert.ok(sent.body.htmlContent.includes('Hi &#60;b&#62;') && sent.body.textContent.includes(mail.link));
});

test('a refused email is an error that does not repeat the address or the link', async () => {
    globalThis.fetch = (async () => new Response('{"message":"a@x.test"}', { status: 401 })) as typeof fetch;
    await assert.rejects(sendLinkEmail(mail), (err: Error) => err.message === 'Email was not accepted (status 401).');
});
