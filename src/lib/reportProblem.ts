const API_BASE = import.meta.env.VITE_API_URL ?? '';
const told = new Set<string>();

/** Tells the server that a page broke. Only the error and the page's address are sent, each problem once. */
export function reportProblem(error: unknown, detail = '') {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    // Not ours: a browser extension, a lost connection, or a page that is old because a new version was put online
    if (!import.meta.env.PROD || told.has(message) || told.size >= 5 || /ResizeObserver|Script error|Failed to fetch|NetworkError|Load failed|dynamically imported module|AbortError/i.test(message)) return;
    told.add(message);
    void fetch(`${API_BASE}/api/problems`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ where: 'website', message: message.slice(0, 500), detail: `${error instanceof Error ? error.stack ?? '' : ''}\n${detail}`.slice(0, 4000), page: window.location.pathname }),
        keepalive: true,
    }).catch(() => undefined);
}

export function watchForProblems() {
    window.addEventListener('error', (event) => reportProblem(event.error ?? event.message));
    window.addEventListener('unhandledrejection', (event) => reportProblem(event.reason));
}
