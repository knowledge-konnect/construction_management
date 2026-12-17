// Run with:  npx tsx tests/autosaveController.check.ts
import assert from 'node:assert/strict';
import { AutosaveController, type AutosaveHost, type SaveOutcome } from '../src/lib/autosaveController.ts';

interface Q { id: string; text: string; version?: number; status?: string; quotationNumber?: string }

// A fake clock and a fake server, so every scenario is deterministic.
function setup(opts: { serverVersion?: number } = {}) {
  let now = 0;
  let nextTimerId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const server = { version: opts.serverVersion as number | undefined, text: '' };
  const calls: Array<{ expected: number | undefined; text: string; status?: string }> = [];
  let inFlight = 0, peak = 0;
  const pending: Array<(o: SaveOutcome) => void> = [];
  const behaviour = { mode: 'manual' as 'manual' | 'auto', failNext: false, conflictNext: false };
  const events: string[] = [];

  const respond = (call: { expected: number | undefined; text: string }): SaveOutcome => {
    if (behaviour.failNext) { behaviour.failNext = false; return { ok: false, error: 'network down' }; }
    if (behaviour.conflictNext || (call.expected !== undefined && server.version !== undefined && call.expected !== server.version)) {
      behaviour.conflictNext = false;
      return { ok: false, code: 'VERSION_CONFLICT', error: 'changed elsewhere' };
    }
    server.version = (server.version ?? 0) + 1;
    server.text = call.text;
    return { ok: true, version: server.version, documentNumber: 'QTN/2026/001', savedAt: 'now' };
  };

  const host: AutosaveHost<Q> = {
    debounceMs: 1000,
    setTimer: (fn, ms) => { const id = nextTimerId++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimer: (h) => { timers.delete(h as number); },
    save: (snapshot) => {
      const call = { expected: snapshot.version, text: snapshot.text, status: snapshot.status };
      calls.push(call);
      inFlight++; peak = Math.max(peak, inFlight);
      return new Promise<SaveOutcome>((resolve) => {
        const finish = (o: SaveOutcome) => { inFlight--; resolve(o); };
        if (behaviour.mode === 'auto') finish(respond(call));
        else pending.push(() => finish(respond(call)));
      });
    },
    applySaved: (latest, outcome, patch) => ({ ...latest, ...(patch ?? {}), quotationNumber: outcome.documentNumber ?? latest.quotationNumber }),
    onStatus: (s) => events.push(`status:${s}`),
    onConflict: () => events.push('conflict'),
    onFailure: () => events.push('failure'),
  };

  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
  };
  const tick = () => new Promise((r) => setImmediate(r));
  const answerNext = async () => { const next = pending.shift(); assert.ok(next, 'a request was expected'); next({ ok: true }); await tick(); await tick(); };
  return { ctrl: new AutosaveController<Q>(host), advance, tick, answerNext, calls, server, behaviour, events, peak: () => peak, pendingCount: () => pending.length, timersLeft: () => timers.size };
}

let passed = 0;
const ok = (n: string) => { passed++; console.log(`ok  ${n}`); };

{ // THE reported bug: an edit made while a save is running used to be sent later with the OLD version.
  const t = setup({ serverVersion: 1 });
  t.ctrl.reset({ id: 'q', text: 'a', version: 1 });
  t.ctrl.update({ id: 'q', text: 'ab', version: 1 });
  t.advance(1000); await t.tick();                      // save #1 starts, expecting version 1
  t.ctrl.update({ id: 'q', text: 'abc', version: 1 });  // edit while save #1 is in flight (state still has version 1)
  await t.answerNext();                                 // save #1 finishes -> server version 2
  t.advance(1000); await t.tick();                      // the waiting save fires
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].expected, 2, 'second save must carry the version confirmed by the first');
  assert.equal(t.calls[1].text, 'abc');
  await t.answerNext();
  assert.deepEqual(t.events.filter((e) => e === 'conflict'), []);
  ok('an edit made during a save is sent later with the NEWEST version (no self-inflicted 40001)');
}
{ // Never two saves at once, even when the timer fires and the user clicks Save during a request.
  const t = setup({ serverVersion: 1 });
  t.ctrl.reset({ id: 'q', text: 'a', version: 1 });
  t.ctrl.update({ id: 'q', text: 'b', version: 1 });
  t.advance(1000); await t.tick();
  t.ctrl.update({ id: 'q', text: 'c', version: 1 });
  t.advance(1000); await t.tick();                      // timer fires while save #1 still running
  const flushed = t.ctrl.flush();                       // user presses Save Draft meanwhile
  assert.equal(t.peak(), 1);
  assert.equal(t.calls.length, 1);
  await t.answerNext();                                 // first finishes -> exactly ONE follow-up
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].expected, 2);
  assert.equal(t.calls[1].text, 'c');
  await t.answerNext();
  assert.equal((await flushed).ok, true);
  assert.equal(t.peak(), 1);
  assert.equal(t.calls.length, 2);
  ok('only one request is ever in flight; overlapping triggers coalesce into one follow-up save');
}
{ // Save Draft right after typing, then more typing: nothing is lost, nothing conflicts.
  const t = setup({ serverVersion: 3 }); t.behaviour.mode = 'auto';
  t.ctrl.reset({ id: 'q', text: 'a', version: 3 });
  for (let i = 0; i < 5; i++) { t.ctrl.update({ id: 'q', text: `edit${i}`, version: 3 }); await t.ctrl.flush(); }
  assert.deepEqual(t.calls.map((c) => c.expected), [3, 4, 5, 6, 7]);
  assert.equal(t.server.text, 'edit4');
  ok('five quick saves in a row use versions 3,4,5,6,7 and end with the last edit');
}
{ // A conflict pauses autosave: nothing more is sent with the stale version, and edits stay unsaved.
  const t = setup({ serverVersion: 5 }); t.behaviour.mode = 'auto';
  t.ctrl.reset({ id: 'q', text: 'a', version: 2 });     // this tab is behind (server is at 5)
  t.ctrl.update({ id: 'q', text: 'mine', version: 2 });
  t.advance(1000); await t.tick(); await t.tick();
  assert.equal(t.calls.length, 1);
  assert.deepEqual(t.events.filter((e) => e === 'conflict'), ['conflict']);
  assert.equal(t.ctrl.isPaused(), true);
  for (let i = 0; i < 4; i++) { t.ctrl.update({ id: 'q', text: `more${i}`, version: 2 }); t.advance(5000); await t.tick(); }
  const blocked = await t.ctrl.flush();
  assert.equal(blocked.code, 'VERSION_CONFLICT');
  assert.equal(t.calls.length, 1, 'no further request while the conflict is unresolved');
  assert.equal(t.timersLeft(), 0);
  assert.equal(t.ctrl.getLatest()?.text, 'more3', 'the latest edits are kept in memory');
  assert.equal(t.ctrl.hasUnsavedChanges(), true);
  ok('after a conflict autosave is paused, nothing is retried with the stale version, edits are kept');
}
{ // "Keep my edits": adopts the server version once, saves once.
  const t = setup({ serverVersion: 5 }); t.behaviour.mode = 'auto';
  t.ctrl.reset({ id: 'q', text: 'a', version: 2 });
  t.ctrl.update({ id: 'q', text: 'mine', version: 2 });
  await t.ctrl.flush();
  assert.equal(t.ctrl.isPaused(), true);
  const result = await t.ctrl.resumeAfterConflict(5);
  assert.equal(result.ok, true);
  assert.equal(t.calls[t.calls.length - 1].expected, 5);
  assert.equal(t.server.text, 'mine');
  assert.equal(t.ctrl.hasUnsavedChanges(), false);
  ok('"keep my edits" saves once against the version the user was just shown');
}
{ // "Load latest": the controller adopts the server copy and works normally.
  const t = setup({ serverVersion: 5 }); t.behaviour.mode = 'auto';
  t.ctrl.reset({ id: 'q', text: 'a', version: 2 });
  await t.ctrl.update({ id: 'q', text: 'mine', version: 2 }); await t.ctrl.flush();
  t.ctrl.reset({ id: 'q', text: 'server copy', version: 5 });
  assert.equal(t.ctrl.isPaused(), false);
  assert.equal(t.ctrl.hasUnsavedChanges(), false);
  t.ctrl.update({ id: 'q', text: 'server copy +1', version: 5 });
  await t.ctrl.flush();
  assert.equal(t.calls[t.calls.length - 1].expected, 5);
  ok('after loading the latest version, saving works again from that version');
}
{ // A failed save is not retried by itself; the next edit sends the newest content.
  const t = setup({ serverVersion: 1 }); t.behaviour.mode = 'auto';
  t.ctrl.reset({ id: 'q', text: 'a', version: 1 });
  t.behaviour.failNext = true;
  t.ctrl.update({ id: 'q', text: 'b', version: 1 });
  t.advance(1000); await t.tick(); await t.tick();
  assert.equal(t.calls.length, 1);
  t.advance(60000); await t.tick();
  assert.equal(t.calls.length, 1, 'no automatic retry');
  assert.equal(t.ctrl.hasUnsavedChanges(), true);
  assert.deepEqual(t.events.filter((e) => e === 'failure'), ['failure']);
  t.ctrl.update({ id: 'q', text: 'c', version: 1 });
  t.advance(1000); await t.tick(); await t.tick();
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].text, 'c');
  assert.equal(t.calls[1].expected, 1);
  assert.equal(t.ctrl.hasUnsavedChanges(), false);
  ok('a failed save is not retried automatically; the next edit sends the newest content');
}
{ // A one-off patch (Generate PDF) is part of the save only, and only sticks if the save worked.
  const t = setup({ serverVersion: 1 }); t.behaviour.mode = 'auto';
  t.ctrl.reset({ id: 'q', text: 'a', version: 1, status: 'DRAFT' });
  t.behaviour.failNext = true;
  const failed = await t.ctrl.flush({ status: 'GENERATED' });
  assert.equal(failed.ok, false);
  assert.equal(t.ctrl.getLatest()?.status, 'DRAFT', 'a failed save must not leave the quotation marked generated');
  const success = await t.ctrl.flush({ status: 'GENERATED' });
  assert.equal(success.ok, true);
  assert.equal(t.ctrl.getLatest()?.status, 'GENERATED');
  assert.equal(t.calls[t.calls.length - 1].status, 'GENERATED');
  ok('"Generate PDF" status is only applied when the save succeeds (and a failure is reported)');
}
{ // A flush that arrives during an autosave waits for it, then saves the patch.
  const t = setup({ serverVersion: 1 });
  t.ctrl.reset({ id: 'q', text: 'a', version: 1, status: 'DRAFT' });
  t.ctrl.update({ id: 'q', text: 'b', version: 1, status: 'DRAFT' });
  t.advance(1000); await t.tick();
  const generating = t.ctrl.flush({ status: 'GENERATED' });
  assert.equal(t.calls.length, 1);
  await t.answerNext();
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].status, 'GENERATED');
  assert.equal(t.calls[1].expected, 2);
  await t.answerNext();
  assert.equal((await generating).ok, true);
  ok('Generate PDF during an autosave waits for it and then saves with the newest version');
}
{ // New quotation (no version yet): a double Save sends one request.
  const t = setup(); t.behaviour.mode = 'manual';
  t.ctrl.reset({ id: 'q', text: 'new' });
  const a = t.ctrl.flush(); const b = t.ctrl.flush();
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].expected, undefined);
  await t.answerNext();
  await Promise.all([a, b]);
  assert.equal(t.calls.length, 1);
  ok('a double click on Save for a brand-new quotation sends one request');
}
{ // A version never goes backwards, and results from a replaced quotation are ignored.
  const t = setup({ serverVersion: 7 }); t.behaviour.mode = 'auto';
  t.ctrl.reset({ id: 'q', text: 'a', version: 7 });
  t.ctrl.update({ id: 'q', text: 'b', version: 7 });
  await t.ctrl.flush();
  assert.equal(t.ctrl.getLatest()?.version, 8);
  const t2 = setup({ serverVersion: 1 });
  t2.ctrl.reset({ id: 'q', text: 'old', version: 1 });
  t2.ctrl.update({ id: 'q', text: 'old-edited', version: 1 });
  const inflight = t2.ctrl.flush();
  t2.ctrl.reset({ id: 'q', text: 'reloaded', version: 9 });
  await t2.answerNext(); await inflight;
  assert.equal(t2.ctrl.getLatest()?.text, 'reloaded');
  assert.equal(t2.ctrl.getLatest()?.version, 9);
  ok('versions only move forward and a result for a replaced copy is ignored');
}
{ // Leaving the page with unsaved edits flushes them.
  const t = setup({ serverVersion: 1 }); t.behaviour.mode = 'auto';
  t.ctrl.reset({ id: 'q', text: 'a', version: 1 });
  t.ctrl.flushIfDirty(); await t.tick();
  assert.equal(t.calls.length, 0, 'nothing is saved when there are no edits');
  t.ctrl.update({ id: 'q', text: 'typed just before leaving', version: 1 });
  t.ctrl.flushIfDirty(); await t.tick(); await t.tick();
  assert.equal(t.calls.length, 1);
  assert.equal(t.server.text, 'typed just before leaving');
  ok('closing the editor saves edits typed in the last second, and saves nothing when there are none');
}
{ // An unchanged saved quotation should not generate a duplicate manual Save Draft request.
  const t = setup({ serverVersion: 3 }); t.behaviour.mode = 'auto';
  t.ctrl.reset({ id: 'q', text: 'saved', version: 3 });
  const unchanged = await t.ctrl.flush();
  assert.equal(unchanged.ok, true);
  assert.equal(t.calls.length, 0);
  ok('unchanged Save Draft does not create a duplicate save request');
}
console.log(`\n${passed} checks passed`);
