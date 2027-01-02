// Sends email through Brevo's API. Needs BREVO_API_KEY, MAIL_FROM (a sender verified in Brevo) and APP_URL.

export const canSendEmail = () => Boolean(process.env.BREVO_API_KEY && process.env.MAIL_FROM && process.env.APP_URL);

/** A page of the website. The address comes from the settings, never from the request, so a link cannot be pointed elsewhere. */
export const appLink = (path: string) => `${String(process.env.APP_URL).replace(/\/+$/, '')}${path}`;

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** An email with one sentence and one button. */
export async function sendLinkEmail({ to, subject, message, button, link, note }: { to: string; subject: string; message: string; button: string; link: string; note: string }): Promise<void> {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY!, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
            sender: { name: 'BuilderDocs', email: process.env.MAIL_FROM },
            to: [{ email: to }],
            subject,
            textContent: `${message}\n\n${link}\n\n${note}`,
            htmlContent: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1E2A32;max-width:480px">
<p>${escapeHtml(message)}</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#8C6B38;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${escapeHtml(button)}</a></p>
<p style="font-size:14px;color:#5E6870">${escapeHtml(note)}</p>
</div>`,
        }),
        signal: AbortSignal.timeout(15_000),
    });
    // The answer may repeat the address, so only the status is kept for the log.
    if (!response.ok) throw new Error(`Email was not accepted (status ${response.status}).`);
}

/** A plain email, for the maker of BuilderDocs only. */
export async function sendTextEmail({ to, subject, body }: { to: string; subject: string; body: string }): Promise<void> {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY!, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { name: 'BuilderDocs', email: process.env.MAIL_FROM }, to: [{ email: to }], subject, textContent: body }),
        signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Email was not accepted (status ${response.status}).`);
}
