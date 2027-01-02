import type { FastifyInstance } from 'fastify';
import { reportProblem } from '../errorAlerts.js';

const words = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : '');

/** A page of the website or the app that broke tells it here. Open to everyone, because the login page can break too. */
export function registerProblemRoutes(app: FastifyInstance) {
    app.post('/api/problems', { bodyLimit: 20 * 1024, config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } }, async (request, reply) => {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const message = words(body.message, 500);
        if ((body.where !== 'website' && body.where !== 'app') || !message) return reply.status(400).send({ error: 'Nothing to report.' });
        const problem = { where: body.where, message, detail: words(body.detail, 4000), page: words(body.page, 200) } as const;
        void reportProblem(problem);
        return reply.status(202).send({ ok: true });
    });
}
