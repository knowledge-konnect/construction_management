import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { supabaseAdmin } from '../server/src/auth.ts';
import { lastActivityDate, moveInOrder, resolveStageUpdate, sequenceChanges } from '../server/src/projects/projectRules.ts';
import { createProjectStageForProject, deleteProjectStageRow, updateProjectStageRow } from '../server/src/projects/stages.ts';

const TODAY = '2026-12-17';
const ok = (result: ReturnType<typeof resolveStageUpdate>) => {
    assert.equal(result.ok, true, result.ok ? '' : result.error);
    return (result as { ok: true; updates: Record<string, unknown> }).updates;
};
const error = (result: ReturnType<typeof resolveStageUpdate>) => {
    assert.equal(result.ok, false);
    return (result as { ok: false; error: string }).error;
};

// ─── Status, percentage and dates ────────────────────────────────────────────

test('completed is always 100% and gets actual dates', () => {
    const updates = ok(resolveStageUpdate({ status: 'in_progress', completion_percentage: 40, actual_start_date: '2026-12-01' }, { status: 'completed', completionPercentage: 40 }, TODAY));
    assert.equal(updates.status, 'completed');
    assert.equal(updates.completion_percentage, 100);
    assert.equal(updates.actual_start_date, '2026-12-01');
    assert.equal(updates.actual_end_date, TODAY);
});

test('starting work sets the actual start date; going back to pending clears progress and dates', () => {
    const started = ok(resolveStageUpdate({ status: 'pending', completion_percentage: 0 }, { status: 'in_progress', completionPercentage: 10 }, TODAY));
    assert.equal(started.actual_start_date, TODAY);
    assert.equal(started.actual_end_date, null);

    const reset = ok(resolveStageUpdate({ status: 'in_progress', completion_percentage: 30, actual_start_date: '2026-12-01' }, { status: 'pending' }, TODAY));
    assert.equal(reset.completion_percentage, 0);
    assert.equal(reset.actual_start_date, null);
    assert.equal(reset.actual_end_date, null);
});

test('reopening a completed stage clears the end date and the 100%', () => {
    const updates = ok(resolveStageUpdate(
        { status: 'completed', completion_percentage: 100, actual_start_date: '2026-12-01', actual_end_date: '2026-12-10' },
        { completionPercentage: 60 },
        TODAY,
    ));
    assert.equal(updates.status, 'in_progress');
    assert.equal(updates.completion_percentage, 60);
    assert.equal(updates.actual_end_date, null);
    assert.equal(updates.actual_start_date, '2026-12-01');
});

test('a percentage on its own moves the status: 100 completes, above 0 starts', () => {
    assert.equal(ok(resolveStageUpdate({ status: 'in_progress', completion_percentage: 50 }, { completionPercentage: 100 }, TODAY)).status, 'completed');
    assert.equal(ok(resolveStageUpdate({ status: 'pending', completion_percentage: 0 }, { completionPercentage: 5 }, TODAY)).status, 'in_progress');
    // A stage on hold or skipped keeps its status.
    assert.equal(ok(resolveStageUpdate({ status: 'on_hold', completion_percentage: 20 }, { completionPercentage: 100 }, TODAY)).status, 'on_hold');
    assert.equal(ok(resolveStageUpdate({ status: 'skipped', completion_percentage: 0 }, { completionPercentage: 30 }, TODAY)).status, 'skipped');
});

test('contradictory status and percentage are refused with a clear message', () => {
    assert.match(error(resolveStageUpdate({ status: 'in_progress', completion_percentage: 20 }, { status: 'pending', completionPercentage: 20 }, TODAY)), /pending stage cannot have progress/);
    assert.match(error(resolveStageUpdate({ status: 'in_progress', completion_percentage: 20 }, { status: 'in_progress', completionPercentage: 100 }, TODAY)), /100% must be marked Completed/);
});

test('invalid input is refused: status, percentage, name and dates', () => {
    assert.match(error(resolveStageUpdate(null, { name: 'Footing', status: 'done' }, TODAY)), /status must be one of/);
    for (const completionPercentage of [-1, 101, 'abc', null, Number.NaN]) {
        assert.match(error(resolveStageUpdate({ status: 'pending' }, { completionPercentage }, TODAY)), /between 0 and 100/, String(completionPercentage));
    }
    assert.match(error(resolveStageUpdate(null, { name: '   ' }, TODAY)), /name is required/);
    assert.match(error(resolveStageUpdate(null, {}, TODAY)), /name is required/);
    assert.match(error(resolveStageUpdate({ status: 'pending', name: 'A' }, { name: 'x'.repeat(201) }, TODAY)), /200 characters/);
    assert.match(error(resolveStageUpdate({ status: 'pending' }, { plannedStartDate: '2026-12-10', plannedEndDate: '2026-12-01' }, TODAY)), /Planned end date cannot be earlier/);
    assert.match(error(resolveStageUpdate({ status: 'in_progress', actual_start_date: '2026-12-10' }, { actualEndDate: '2026-12-01' }, TODAY)), /Actual end date cannot be earlier/);
    assert.match(error(resolveStageUpdate({ status: 'pending' }, { plannedStartDate: 'tomorrow' }, TODAY)), /valid dates/);
});

test('an unrelated edit does not touch status, percentage or dates', () => {
    const legacy = { status: 'completed', completion_percentage: 40, actual_start_date: '2026-12-01', actual_end_date: null, name: 'Old' };
    assert.deepEqual(ok(resolveStageUpdate(legacy, { name: 'Renamed' }, TODAY)), { name: 'Renamed' });
});

test('a new stage defaults to pending at 0%', () => {
    const updates = ok(resolveStageUpdate(null, { name: 'Excavation', status: 'pending', completionPercentage: 0, plannedStartDate: '2026-12-20' }, TODAY));
    assert.equal(updates.name, 'Excavation');
    assert.equal(updates.status, 'pending');
    assert.equal(updates.completion_percentage, 0);
    assert.equal(updates.planned_start_date, '2026-12-20');
});

// ─── Ordering ────────────────────────────────────────────────────────────────

test('moveInOrder places a stage at a 1-based position and clamps', () => {
    assert.deepEqual(moveInOrder(['a', 'b', 'c'], 'a', 3), ['b', 'c', 'a']);
    assert.deepEqual(moveInOrder(['a', 'b', 'c'], 'c', 1), ['c', 'a', 'b']);
    assert.deepEqual(moveInOrder(['a', 'b', 'c'], 'b', 99), ['a', 'c', 'b']);
    assert.deepEqual(moveInOrder(['a', 'b', 'c'], 'b', 0), ['b', 'a', 'c']);
});

test('sequenceChanges lists only the rows that must be renumbered, closing gaps', () => {
    const current = new Map([['a', 1], ['b', 3], ['c', 4]]);
    assert.deepEqual(sequenceChanges(['a', 'b', 'c'], current), [{ id: 'b', sequence: 2 }, { id: 'c', sequence: 3 }]);
});

// A small in-memory project_stages table that enforces the unique (project_id, sequence_number) key.
type StageRow = Record<string, any>;
function installStageTable(initial: StageRow[], extras: Record<string, unknown> = {}) {
    const rows: StageRow[] = initial.map((row, index) => ({ created_at: `2026-12-0${index + 1}`, status: 'pending', completion_percentage: 0, actual_start_date: null, actual_end_date: null, project_id: 'p1', ...row }));
    let nextId = 1;
    const original = (supabaseAdmin as any).from;
    const checkUnique = () => {
        const seen = new Set<string>();
        for (const row of rows) {
            const key = `${row.project_id}:${row.sequence_number}`;
            if (seen.has(key)) throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
            seen.add(key);
        }
    };
    (supabaseAdmin as any).from = (table: string) => {
        if (table !== 'project_stages') {
            const one = extras[table] ?? null;
            const chain: any = new Proxy({}, { get(_t, prop) {
                if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: one, error: null });
                if (prop === 'then') return (resolve: (value: unknown) => void) => resolve({ data: [], error: null });
                return () => chain;
            } });
            return chain;
        }
        const state: { filters: Array<[string, unknown]>; mode: 'select' | 'update' | 'insert' | 'delete'; payload?: StageRow; failed?: unknown; within?: [string, unknown[]] } = { filters: [], mode: 'select' };
        const matching = () => rows.filter((row) => state.filters.every(([column, value]) => row[column] === value) && (!state.within || state.within[1].includes(row[state.within[0]])));
        const run = () => {
            try {
                if (state.mode === 'update') { for (const row of matching()) Object.assign(row, state.payload); checkUnique(); return { data: null, error: null }; }
                if (state.mode === 'delete') { for (const row of matching()) rows.splice(rows.indexOf(row), 1); return { data: null, error: null }; }
                return { data: matching().map((row): StageRow => ({ ...row, projects: { id: row.project_id, company_id: 'c1' } })).sort((a, b) => a.sequence_number - b.sequence_number), error: null };
            } catch (error) {
                return { data: null, error };
            }
        };
        const chain: any = new Proxy({}, { get(_t, prop) {
            if (prop === 'select') return () => chain;
            if (prop === 'eq') return (column: string, value: unknown) => { state.filters.push([column, value]); return chain; };
            if (prop === 'in') return (column: string, values: unknown[]) => { state.within = [column, values]; return chain; };
            if (prop === 'update') return (payload: StageRow) => { state.mode = 'update'; state.payload = payload; return chain; };
            if (prop === 'delete') return () => { state.mode = 'delete'; return chain; };
            if (prop === 'insert') return (payload: StageRow) => {
                state.mode = 'insert';
                const row = { id: `new-${nextId++}`, created_at: '2026-12-31', status: 'pending', completion_percentage: 0, ...payload };
                try { rows.push(row); checkUnique(); state.filters = [['id', row.id]]; state.mode = 'select'; } catch (error) { rows.pop(); state.failed = error; }
                return chain;
            };
            if (prop === 'single' || prop === 'maybeSingle') return async () => {
                if (state.failed) return { data: null, error: state.failed };
                const result: any = run();
                return { data: result.data?.[0] ?? null, error: result.error };
            };
            if (prop === 'then') return (resolve: (value: unknown) => void) => resolve(run());
            return () => chain;
        } });
        return chain;
    };
    return { rows, restore: () => { (supabaseAdmin as any).from = original; } };
}

let restore: (() => void) | null = null;
afterEach(() => { restore?.(); restore = null; });

const sequences = (rows: StageRow[]) => rows.slice().sort((a, b) => a.sequence_number - b.sequence_number).map((row) => `${row.id}:${row.sequence_number}`);
const project = { projects: { id: 'p1', company_id: 'c1', status: 'in_progress' } };

test('a stage can be moved after another stage was deleted (the gap no longer causes a conflict)', async () => {
    // Sequences 1, 3, 4: stage 2 was deleted earlier. Moving "a" to position 3 used to park it on 4 and collide.
    const table = installStageTable([
        { id: 'a', sequence_number: 1, name: 'A' }, { id: 'b', sequence_number: 3, name: 'B' }, { id: 'c', sequence_number: 4, name: 'C' },
    ], project);
    restore = table.restore;
    await updateProjectStageRow('a', 'c1', { sequenceNumber: 3 });
    assert.deepEqual(sequences(table.rows), ['b:1', 'c:2', 'a:3']);
});

test('deleting a stage renumbers the rest to 1..n', async () => {
    const table = installStageTable([
        { id: 'a', sequence_number: 1, name: 'A' }, { id: 'b', sequence_number: 2, name: 'B' }, { id: 'c', sequence_number: 3, name: 'C' },
    ], project);
    restore = table.restore;
    await deleteProjectStageRow('b', 'c1');
    assert.deepEqual(sequences(table.rows), ['a:1', 'c:2']);
});

test('a stage with progress cannot be deleted and the reason says to skip it', async () => {
    const table = installStageTable([
        { id: 'a', sequence_number: 1, name: 'A', status: 'in_progress', completion_percentage: 30 },
    ], project);
    restore = table.restore;
    await assert.rejects(deleteProjectStageRow('a', 'c1'), (e: any) => e.statusCode === 409 && /Mark it as skipped/.test(e.message));
    assert.equal(table.rows.length, 1);
});

test('adding a stage at a position shifts the others and keeps numbers unique', async () => {
    const table = installStageTable([
        { id: 'a', sequence_number: 1, name: 'A' }, { id: 'b', sequence_number: 3, name: 'B' },
    ], project);
    restore = table.restore;
    const created = await createProjectStageForProject('p1', 'c1', { name: 'Inserted', sequenceNumber: 1 }, 'u1');
    assert.equal(created.sequence_number, 1);
    assert.deepEqual(sequences(table.rows).sort(), ['a:2', 'b:3', `${created.id}:1`].sort());
});

test('a new stage is added at the end by default and bad input is a 400, not a 500', async () => {
    const table = installStageTable([{ id: 'a', sequence_number: 1, name: 'A' }], project);
    restore = table.restore;
    const created = await createProjectStageForProject('p1', 'c1', { name: 'Last' }, 'u1');
    assert.equal(created.sequence_number, 2);
    await assert.rejects(createProjectStageForProject('p1', 'c1', { name: '' }, 'u1'), (e: any) => e.statusCode === 400);
    await assert.rejects(createProjectStageForProject('p1', 'c1', { name: 'X', completionPercentage: 500 }, 'u1'), (e: any) => e.statusCode === 400);
    await assert.rejects(createProjectStageForProject('p1', 'c1', { name: 'X', sequenceNumber: 0 }, 'u1'), (e: any) => e.statusCode === 400);
    assert.equal(table.rows.length, 2);
});

test('completing a stage through the service saves 100% and the actual dates', async () => {
    const table = installStageTable([
        { id: 'a', sequence_number: 1, name: 'A', status: 'in_progress', completion_percentage: 40, actual_start_date: '2026-12-01' },
    ], project);
    restore = table.restore;
    const updated = await updateProjectStageRow('a', 'c1', { status: 'completed', completionPercentage: 40 });
    assert.equal(updated.status, 'completed');
    assert.equal(Number(updated.completion_percentage), 100);
    assert.ok(updated.actual_end_date);
    assert.equal(updated.projectStatusSuggestion, 'completed');
});

test('starting at a later stage finishes the waiting stages before it, and only those', async () => {
    const table = installStageTable([
        { id: 'a', sequence_number: 1, name: 'Design' },
        { id: 'b', sequence_number: 2, name: 'Approvals', status: 'skipped' },
        { id: 'c', sequence_number: 3, name: 'Foundation' },
        { id: 'd', sequence_number: 4, name: 'Roof' },
    ], project);
    restore = table.restore;
    await updateProjectStageRow('c', 'c1', { status: 'in_progress', finishEarlier: true });
    assert.deepEqual(table.rows.map((row) => `${row.id}:${row.status}`), ['a:completed', 'b:skipped', 'c:in_progress', 'd:pending']);
    assert.equal(table.rows[0].completion_percentage, 100);
    assert.equal(table.rows[0].actual_end_date, null);
});

test('without that choice the stages before it stay as they are', async () => {
    const table = installStageTable([{ id: 'a', sequence_number: 1, name: 'Design' }, { id: 'b', sequence_number: 2, name: 'Foundation' }], project);
    restore = table.restore;
    await updateProjectStageRow('b', 'c1', { status: 'in_progress' });
    assert.equal(table.rows[0].status, 'pending');
});

test('last activity is the newest of the site update, the stage dates and the day the project was added', () => {
    assert.equal(lastActivityDate({ created_at: '2026-12-01T08:00:00Z' }, [], null), '2026-12-01');
    assert.equal(lastActivityDate({ created_at: '2026-12-01T08:00:00Z' }, [{ actual_start_date: '2026-12-05', actual_end_date: null }], '2026-12-03'), '2026-12-05');
    assert.equal(lastActivityDate({}, [], null), null);
});
