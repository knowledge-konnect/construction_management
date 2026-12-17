/**
 * Decides WHEN and WITH WHICH VERSION a quotation is saved. It contains no React code so it can
 * be tested on its own.
 *
 * Rules it enforces:
 *  - Only one save request is in flight at a time. Edits made meanwhile are coalesced into one
 *    follow-up save that carries the newest content.
 *  - The version sent is always the newest version the server has confirmed, read at the moment
 *    the request is sent (never a copy captured when the edit was made).
 *  - A version only ever moves forward.
 *  - After a version conflict autosave is PAUSED. Nothing is retried automatically with the old
 *    version, and the user's edits stay in memory until they choose what to do.
 *  - A failed save is not retried automatically either. The edits stay marked as unsaved and go
 *    out with the next edit or the next explicit save.
 */

export interface SaveOutcome {
  ok: boolean;
  version?: number;
  documentNumber?: string;
  savedAt?: string;
  code?: string;
  error?: string;
}

export type SaveStatus = 'saving' | 'saved' | 'error';

export interface AutosaveHost<T extends { version?: number }> {
  /** Sends one save request. A thrown error counts as a failed save. */
  save(snapshot: T): Promise<SaveOutcome>;
  /** Merges what the server decided (number, version) and any one-off patch into the quotation. */
  applySaved(latest: T, outcome: SaveOutcome, patch: Partial<T> | null): T;
  onStatus?(status: SaveStatus): void;
  onSaved?(latest: T, outcome: SaveOutcome): void;
  onConflict?(outcome: SaveOutcome): void;
  onFailure?(outcome: SaveOutcome): void;
  debounceMs?: number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
}

export const VERSION_CONFLICT = 'VERSION_CONFLICT';

function stableSnapshot<T>(value: T): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(value, (_key, nested) => {
    if (nested && typeof nested === 'object') {
      if (seen.has(nested)) return undefined;
      seen.add(nested);
      if (!Array.isArray(nested)) {
        return Object.keys(nested).sort().reduce<Record<string, unknown>>((result, key) => {
          result[key] = (nested as Record<string, unknown>)[key];
          return result;
        }, {});
      }
    }
    return nested;
  });
}

export class AutosaveController<T extends { version?: number }> {
  private latest: T | null = null;
  private baseline: T | null = null;
  private knownVersion: number | undefined;
  private dirty = false;
  private paused = false;
  private failed = false;
  private timer: unknown = null;
  private running: Promise<SaveOutcome> | null = null;
  private rerun = false;
  private forcedPatch: Partial<T> | null = null;
  private generation = 0;

  constructor(private readonly host: AutosaveHost<T>) { }

  /** Starts from a loaded (or freshly created) quotation. Also used to adopt the server's copy. */
  reset(quotation: T): void {
    this.generation++;
    this.cancelTimer();
    this.latest = quotation;
    this.baseline = quotation;
    this.knownVersion = quotation.version;
    this.dirty = false;
    this.paused = false;
    this.failed = false;
    this.forcedPatch = null;
    this.rerun = false;
  }

  getLatest(): T | null {
    return this.latest;
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** True while the user has content that is not safely on the server. */
  hasUnsavedChanges(): boolean {
    return this.dirty || this.running !== null || this.paused || this.failed;
  }

  /** The user edited the quotation. */
  update(next: T): void {
    this.latest = next;
    if (this.baseline && stableSnapshot(next) === stableSnapshot(this.baseline)) {
      this.dirty = false;
      this.cancelTimer();
      if (this.running) this.rerun = false;
      return;
    }
    this.dirty = true;
    if (this.paused) return;
    this.cancelTimer();
    const setTimer = this.host.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.timer = setTimer(() => {
      this.timer = null;
      void this.run();
    }, this.host.debounceMs ?? 2000);
  }

  /**
   * Saves now and resolves when the save has finished.
   * `patch` is applied to this one save only, and only becomes part of the quotation if the save
   * succeeds.
   */
  flush(patch?: Partial<T>): Promise<SaveOutcome> {
    if (!this.latest) return Promise.resolve({ ok: false, error: 'Nothing to save.' });
    this.cancelTimer();
    if (this.paused) {
      return Promise.resolve({ ok: false, code: VERSION_CONFLICT, error: 'This quotation was changed elsewhere.' });
    }
    if (patch) this.forcedPatch = { ...(this.forcedPatch ?? {}), ...patch };
    if (!patch && !this.dirty && !this.running && this.knownVersion !== undefined
      && this.latest && this.baseline
      && stableSnapshot(this.latest) === stableSnapshot(this.baseline)) {
      return Promise.resolve({ ok: true, version: this.knownVersion });
    }
    // With nothing in flight an explicit save always sends (a brand-new quotation may have no edits yet).
    // With a save already in flight, just wait for it: a follow-up goes out only if there are newer
    // edits or a one-off patch, so a double click never produces a second identical request.
    if (!this.running) this.dirty = true;
    return this.run();
  }

  /** Flushes only if there are unsaved edits (used when the editor is closed). */
  flushIfDirty(): void {
    if (this.dirty && !this.paused) void this.flush();
  }

  /**
   * The user chose to keep their edits after a conflict. Adopts the server's current version number
   * (which they have just been shown) and saves once.
   */
  resumeAfterConflict(serverVersion: number): Promise<SaveOutcome> {
    this.knownVersion = serverVersion;
    this.paused = false;
    return this.flush();
  }

  dispose(): void {
    this.cancelTimer();
  }

  private cancelTimer(): void {
    if (this.timer === null) return;
    const clear = this.host.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    clear(this.timer);
    this.timer = null;
  }

  private run(): Promise<SaveOutcome> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    const loop = this.loop().finally(() => {
      this.running = null;
    });
    this.running = loop;
    return loop;
  }

  private async loop(): Promise<SaveOutcome> {
    let outcome: SaveOutcome = { ok: true };
    for (; ;) {
      this.rerun = false;
      if (!this.latest || this.paused || (!this.dirty && !this.forcedPatch)) break;

      const patch = this.forcedPatch;
      this.forcedPatch = null;
      this.dirty = false;
      const snapshot = { ...this.latest, ...(patch ?? {}), version: this.knownVersion } as T;
      const generation = this.generation;

      this.host.onStatus?.('saving');
      try {
        outcome = await this.host.save(snapshot);
      } catch (error) {
        outcome = { ok: false, error: error instanceof Error ? error.message : 'Save failed.' };
      }

      if (generation !== this.generation) break; // the quotation was replaced while saving: ignore this result

      if (outcome.ok) {
        this.failed = false;
        if (typeof outcome.version === 'number') {
          this.knownVersion = Math.max(this.knownVersion ?? 0, outcome.version);
        }
        const merged = this.host.applySaved(this.latest as T, outcome, patch);
        this.latest = { ...merged, version: this.knownVersion };
        this.baseline = this.latest;
        this.host.onSaved?.(this.latest, outcome);
        this.host.onStatus?.('saved');
        if (this.rerun && (this.dirty || this.forcedPatch)) continue; // edits arrived during the save: send them now, once
        break;
      }

      // Not saved. Keep the content marked as unsaved and do not retry on our own.
      this.dirty = true;
      this.failed = true;
      this.forcedPatch = null;
      if (outcome.code === VERSION_CONFLICT) {
        this.paused = true;
        this.cancelTimer();
        this.host.onStatus?.('error');
        this.host.onConflict?.(outcome);
      } else {
        this.host.onStatus?.('error');
        this.host.onFailure?.(outcome);
      }
      break;
    }
    return outcome;
  }
}
