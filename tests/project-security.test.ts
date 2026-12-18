import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { safeHttpUrl } from '../src/lib/safeUrl.ts';
import { supabaseAdmin } from '../server/src/auth.ts';
import { createProjectAttachmentForProject } from '../server/src/projects/attachments.ts';
import { updateProjectRow } from '../server/src/projects/core.ts';
import { ensureExternalUserAccount } from '../server/src/projects/shared.ts';
import { isHttpUrl, validateProjectPayload } from '../server/src/validation.ts';

type TableResult = { one?: unknown; list?: unknown[] };

// A stand-in for the Supabase client: query methods return one chain and the awaited result comes from canned data.
function installFakeDatabase(results: Record<string, TableResult>, captured: { updates: unknown[]; inserts: unknown[] }) {
    const original = (supabaseAdmin as any).from;
    (supabaseAdmin as any).from = (table: string) => {
        const result = results[table] ?? {};
        const chain: any = new Proxy({}, {
            get(_target, property) {
                if (property === 'maybeSingle' || property === 'single') return async () => ({ data: result.one ?? null, error: null });
                if (property === 'update') return (payload: unknown) => { captured.updates.push(payload); return chain; };
                if (property === 'insert') return (payload: unknown) => { captured.inserts.push(payload); return chain; };
                if (property === 'then') return (resolve: (value: unknown) => void) => resolve({ data: result.list ?? [], error: null });
                return () => chain;
            },
        });
        return chain;
    };
    return () => { (supabaseAdmin as any).from = original; };
}

let restore: (() => void) | null = null;
afterEach(() => {
    restore?.();
    restore = null;
});

const refused = (role: string) => (error: any) => error.statusCode === 409 && new RegExp(`cannot be added as a ${role}`).test(error.message);

test('only absolute http and https links are accepted', () => {
    for (const ok of ['https://example.com/file.pdf', 'http://example.com', ' https://drive.example.com/a?b=1 ']) {
        assert.equal(isHttpUrl(ok), true, ok);
        assert.notEqual(safeHttpUrl(ok), null, ok);
    }
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>1</script>', 'file:///etc/passwd', 'ftp://example.com/a', '/uploads/a.pdf', 'example.com', '', '   ']) {
        assert.equal(isHttpUrl(bad), false, bad);
        assert.equal(safeHttpUrl(bad), null, bad);
    }
    assert.equal(isHttpUrl(null), false);
    assert.equal(safeHttpUrl(undefined), null);
});

test('a document link that is not a web link is refused', async () => {
    restore = installFakeDatabase({ projects: { one: { id: 'project-1', company_id: 'company-1' } } }, { updates: [], inserts: [] });
    await assert.rejects(
        createProjectAttachmentForProject('project-1', 'company-1', { storagePath: 'javascript:alert(document.cookie)', originalFilename: 'x' }, 'user-1'),
        (error: any) => error.statusCode === 400 && /http:\/\/ or https:\/\//.test(error.message),
    );
});

test('a web document link is saved', async () => {
    const captured = { updates: [], inserts: [] as any[] };
    restore = installFakeDatabase({ projects: { one: { id: 'project-1', company_id: 'company-1' } } }, captured);
    await createProjectAttachmentForProject('project-1', 'company-1', { storagePath: 'https://files.example.com/plan.pdf', originalFilename: 'Plan' }, 'user-1');
    assert.equal(captured.inserts[0].storage_path, 'https://files.example.com/plan.pdf');
});

test('the JDA document link must be a web link', () => {
    assert.match(String(validateProjectPayload({
        name: 'A', business_model: 'property_development', development_arrangement: 'joint_development',
        total_project_flats: 10, builder_share_units: 6, landowner_share_units: 4, landowner_party_id: 'p1',
        jda_agreement_document_url: 'javascript:alert(1)',
    })), /JDA document link/);
    assert.equal(validateProjectPayload({
        name: 'A', business_model: 'property_development', development_arrangement: 'joint_development',
        total_project_flats: 10, builder_share_units: 6, landowner_share_units: 4, landowner_party_id: 'p1',
        jda_agreement_document_url: 'https://example.com/jda.pdf',
    }), null);
});

test('an older project with a non-web JDA link can still change status, but not save a new bad link', async () => {
    const project = {
        id: 'project-1', company_id: 'company-1', name: 'Tower', business_model: 'property_development', development_arrangement: 'joint_development',
        total_project_flats: 10, builder_share_units: 6, landowner_share_units: 4, landowner_party_id: 'p1',
        jda_agreement_document_url: 'legacy-file-path', status: 'planned', project_type_id: 't1', customer_id: null, source_document_id: null,
    };
    const captured = { updates: [] as unknown[], inserts: [] };
    restore = installFakeDatabase({ projects: { one: project }, project_units: { list: [] }, parties: { one: { id: 'p1', company_id: 'company-1', is_active: true, is_deleted: false } } }, captured);
    await updateProjectRow('project-1', { status: 'on_hold' });
    assert.deepEqual(captured.updates, [{ status: 'on_hold' }]);
    await assert.rejects(
        updateProjectRow('project-1', { jda_agreement_document_url: 'javascript:alert(1)' }),
        (error: any) => error.statusCode === 400 && /JDA document link/.test(error.message),
    );
});

test('adding a client or investor never changes an existing user', async () => {
    const captured = { updates: [] as unknown[], inserts: [] };

    // No account.
    restore = installFakeDatabase({ users: { one: null } }, captured);
    await assert.rejects(ensureExternalUserAccount('nobody@example.com', 'client'), refused('client'));
    restore();

    // An account with another role (for example an owner or a staff user) is refused, not converted.
    restore = installFakeDatabase({ users: { one: { id: 'u1', email: 'staff@example.com', role: 'user' } } }, captured);
    await assert.rejects(ensureExternalUserAccount('staff@example.com', 'client'), refused('client'));
    restore();

    // The right role, but already a member of a company.
    restore = installFakeDatabase({ users: { one: { id: 'u2', email: 'member@example.com', role: 'client' } }, company_users: { list: [{ id: 'm1' }] } }, captured);
    await assert.rejects(ensureExternalUserAccount('member@example.com', 'client'), refused('client'));
    restore();

    // An investor account cannot be added as a client either.
    restore = installFakeDatabase({ users: { one: { id: 'u3', email: 'inv@example.com', role: 'investor' } } }, captured);
    await assert.rejects(ensureExternalUserAccount('inv@example.com', 'client'), refused('client'));

    assert.deepEqual(captured.updates, [], 'no user row was updated');
});

test('an existing external account with no company membership is accepted unchanged', async () => {
    const captured = { updates: [] as unknown[], inserts: [] };
    restore = installFakeDatabase({ users: { one: { id: 'u4', email: 'client@example.com', role: 'client' } }, company_users: { list: [] } }, captured);
    const user = await ensureExternalUserAccount(' Client@Example.com ', 'client');
    assert.equal((user as any).id, 'u4');
    assert.deepEqual(captured.updates, []);
});

test('the refusal message is the same whether or not the email is registered', async () => {
    const messages: string[] = [];
    for (const row of [null, { id: 'u1', email: 'a@example.com', role: 'user' }]) {
        restore = installFakeDatabase({ users: { one: row } }, { updates: [], inserts: [] });
        await ensureExternalUserAccount('a@example.com', 'investor').catch((error) => messages.push(error.message));
        restore();
        restore = null;
    }
    assert.equal(messages.length, 2);
    assert.equal(messages[0], messages[1]);
});
