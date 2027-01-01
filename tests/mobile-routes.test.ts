import assert from 'node:assert/strict';
import Fastify from '../server/node_modules/fastify/fastify.js';
import type { FastifyInstance } from '../server/node_modules/fastify/fastify.js';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { signJwt, supabaseAdmin } from '../server/src/auth.ts';
import { registerMobileRoutes } from '../server/src/routes/mobile.ts';
import { createFakeDb } from './fake-supabase.ts';

// The mobile app's site photo upload: who may use it, and that one photo is saved once.
const project = '00000000-0000-4000-8000-0000000000d1';
const otherProject = '00000000-0000-4000-8000-0000000000d2';
const stage = '00000000-0000-4000-8000-0000000000e1';
const update = '11111111-1111-4111-8111-111111111111';
const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');

let app: FastifyInstance;
let db = createFakeDb();
let uploads: string[] = [];
const originalFrom = (supabaseAdmin as any).from;
const originalStorage = (supabaseAdmin as any).storage;

beforeEach(async () => {
    db = createFakeDb();
    uploads = [];
    (supabaseAdmin as any).from = db.from;
    (supabaseAdmin as any).storage = {
        createBucket: async () => ({ error: null }),
        from: () => ({ upload: async (path: string) => { uploads.push(path); return { error: null }; } }),
    };
    db.state.tables.company_users = [
        { company_id: 'co1', user_id: 'staff', role: 'staff', is_active: true },
        { company_id: 'co1', user_id: 'owner', role: 'owner', is_active: true },
        { company_id: 'co1', user_id: 'gone', role: 'staff', is_active: false },
    ];
    db.state.tables.projects = [
        { id: project, company_id: 'co1', deleted_at: null },
        { id: otherProject, company_id: 'co2', deleted_at: null },
    ];
    db.state.tables.project_stages = [{ id: stage, project_id: project, name: 'Slab work' }];
    app = Fastify();
    registerMobileRoutes(app);
    await app.ready();
});
afterEach(async () => {
    (supabaseAdmin as any).from = originalFrom;
    Object.defineProperty(supabaseAdmin, 'storage', { value: originalStorage, configurable: true, writable: true });
    await app.close();
});

const send = (userId: string | null, body: object = {}) =>
    app.inject({
        method: 'POST',
        url: '/api/mobile/site-updates',
        headers: userId ? { authorization: `Bearer ${signJwt({ sub: userId })}` } : {},
        payload: { id: update, projectId: project, stageId: stage, note: ' Done ', photo, ...body },
    });
const saved = () => db.state.tables.project_progress_updates ?? [];

describe('mobile site photos', () => {
    test('staff save a photo with its stage and note, hidden from the customer', async () => {
        assert.equal((await send('staff')).statusCode, 201);
        assert.equal(saved().length, 1);
        const { title, description, visibility_status, created_by } = saved()[0];
        assert.deepEqual({ title, description, visibility_status, created_by }, { title: 'Slab work', description: 'Done', visibility_status: 'draft', created_by: 'staff' });
        assert.deepEqual(uploads, [`co1/${project}/${update}.jpg`]);
    });

    test('the same photo sent again is saved once', async () => {
        await send('staff');
        assert.equal((await send('staff')).statusCode, 201);
        assert.equal(saved().length, 1);
        assert.equal(uploads.length, 1);
    });

    test('a person cannot replace a photo of someone else', async () => {
        await send('staff');
        assert.equal((await send('owner')).statusCode, 409);
        assert.equal(uploads.length, 1);
    });

    test('refuses people outside the company and projects of other companies', async () => {
        assert.equal((await send(null)).statusCode, 401);
        assert.equal((await send('gone')).statusCode, 403);
        assert.equal((await send('staff', { projectId: otherProject, stageId: undefined })).statusCode, 404);
        assert.equal(saved().length, 0);
    });

    test('refuses a file that is not a photo, a wrong stage and wrong ids', async () => {
        assert.equal((await send('staff', { photo: Buffer.from('<html>').toString('base64') })).statusCode, 400);
        assert.equal((await send('staff', { stageId: otherProject })).statusCode, 400);
        assert.equal((await send('staff', { id: '../x' })).statusCode, 400);
        assert.equal(uploads.length, 0);
    });
});
