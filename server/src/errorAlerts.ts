import { createHash } from 'node:crypto';
import { sendTextEmail } from './mailer.js';

// Tells the maker of BuilderDocs by email when something breaks: on the server, the website or the app. Needs
// ALERT_EMAIL, and BREVO_API_KEY and MAIL_FROM as for the other emails. Without them problems are only in the log.
// Every error-level log line comes here (index.ts), so a route only has to log its error as it already does.

export type Problem = { where: 'server' | 'website' | 'app'; message: string; detail?: string; page?: string };

const AGAIN_MS = 6 * 60 * 60 * 1000; // the same problem is told once in six hours
const MOST_A_DAY = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Takes out what could be about a person: emails, ids, long numbers, tokens, links with a query, and quoted values. */
export function withoutPersonal(text: string, most = 2000): string {
    return text
        .slice(0, most * 2)
        .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi, '[email]')
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
        .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[token]')
        .replace(/\b[0-9a-f]{32,}\b/gi, '[token]')
        .replace(/\?[^\s)'"]*/g, '?…')
        .replace(/=\((.*?)\)/g, '=(…)') // Postgres: Key (name)=(Ramesh) already exists
        .replace(/\+?\d[\d -]{6,}\d/g, '[number]')
        .slice(0, most);
}

/** Decides what is sent: each problem once in six hours, and never more than 20 emails in a day. */
export function createAlerts(send: (subject: string, body: string) => Promise<void>, now: () => number = Date.now) {
    const told = new Map<string, { at: number; more: number }>();
    let sent: number[] = [];
    return async (problem: Problem): Promise<boolean> => {
        const message = withoutPersonal(problem.message, 300) || 'Unknown problem';
        const detail = withoutPersonal(problem.detail ?? '');
        // The same place in the code is the same problem, also with another name or number in the message
        const key = createHash('sha256').update(`${problem.where}|${message}|${detail.split('\n').slice(0, 3).join('\n')}`).digest('hex');
        const before = told.get(key);
        if (before && now() - before.at < AGAIN_MS) {
            before.more += 1;
            return false;
        }
        sent = sent.filter((at) => now() - at < DAY_MS);
        if (sent.length >= MOST_A_DAY) return false;
        if (told.size > 500) told.clear();
        told.set(key, { at: now(), more: 0 });
        sent.push(now());
        const page = problem.page ? withoutPersonal(problem.page, 200) : '';
        await send(
            `BuilderDocs problem on the ${problem.where}: ${message.slice(0, 80)}`,
            [message, page && `Page: ${page}`, `When: ${new Date(now()).toISOString()}`, before?.more ? `It happened ${before.more} more times since the last email.` : '', detail].filter(Boolean).join('\n\n'),
        );
        return true;
    };
}

const canAlert = () => Boolean(process.env.ALERT_EMAIL && process.env.BREVO_API_KEY && process.env.MAIL_FROM);
const alert = createAlerts((subject, body) => sendTextEmail({ to: process.env.ALERT_EMAIL!, subject, body }));

/** Never throws and never waits, so a broken email cannot break the request. */
export function reportProblem(problem: Problem): Promise<void> {
    if (!canAlert()) return Promise.resolve();
    return alert(problem).then(() => undefined, (err) => console.error('The alert email was not sent:', err?.message));
}

/** What a call like log.error(err, 'Failed to…') or log.error({ err }, '…') says. */
export function problemOfLog(args: unknown[]): Problem {
    const [first, second] = args as [any, unknown];
    const err = first instanceof Error ? first : first?.err ?? first?.error ?? (first && typeof first === 'object' ? first : null);
    const words = [typeof first === 'string' ? first : null, typeof second === 'string' ? second : null, err?.code ? `(${err.code})` : null, err?.message].filter(Boolean);
    return { where: 'server', message: words.join(' '), detail: typeof err?.stack === 'string' ? err.stack : '' };
}
