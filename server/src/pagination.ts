/**
 * Optional, backward-compatible pagination for list endpoints.
 *
 * Existing clients that send no `page`/`limit` still receive the full list. Clients that do send them
 * get one page, plus an `X-Total-Count` response header with the total row count.
 */
export interface PageRequest {
    page: number;
    limit: number;
    /** Filled in by the list function from the DB count, so the route can expose it as a header. */
    total?: number;
}

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 200;

export function parsePageRequest(query: unknown): PageRequest | null {
    const q = (query ?? {}) as { page?: unknown; limit?: unknown; pageSize?: unknown };
    const rawLimit = q.limit ?? q.pageSize;
    if (q.page === undefined && rawLimit === undefined) return null;

    const page = Math.max(1, Math.floor(Number(q.page ?? 1)) || 1);
    const limit = Math.min(MAX_PAGE_LIMIT, Math.max(1, Math.floor(Number(rawLimit ?? DEFAULT_PAGE_LIMIT)) || DEFAULT_PAGE_LIMIT));
    return { page, limit };
}

export function pageBounds(paging: PageRequest): { from: number; to: number } {
    const from = (paging.page - 1) * paging.limit;
    return { from, to: from + paging.limit - 1 };
}

/** Sets X-Total-Count (when a page was requested and the total is known). */
export function applyTotalCountHeader(reply: { header: (name: string, value: string) => unknown }, paging: PageRequest | null): void {
    if (paging && typeof paging.total === 'number') reply.header('X-Total-Count', String(paging.total));
}
