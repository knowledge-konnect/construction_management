/**
 * Runs async tasks that share a key one after another (first come, first served), while tasks with
 * different keys run in parallel. A task that throws does not block the ones queued behind it.
 *
 * Used to stop two overlapping saves of the same quotation from both taking the "brand new
 * quotation" path (which would create a second customer and use a second free-plan slot).
 * It works inside one server process; the database function adds its own lock for the rest.
 */
export function createKeyedLock() {
    const tails = new Map<string, Promise<void>>();

    return async function runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
        const previous = tails.get(key) ?? Promise.resolve();
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const tail = previous.then(() => gate);
        tails.set(key, tail);

        await previous;
        try {
            return await task();
        } finally {
            release();
            if (tails.get(key) === tail) tails.delete(key);
        }
    };
}
