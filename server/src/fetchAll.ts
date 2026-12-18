/**
 * Reads every row of a query, page by page.
 *
 * PostgREST (Supabase) silently caps one response at its max-rows setting (1000 by default), so an
 * unpaged `select` returns a truncated list with no error. Report and dashboard totals must never be
 * built from such a list. These helpers keep reading until the exact row count is reached, advance by
 * the number of rows actually returned (so a lower server cap still works), and throw on any error or
 * on a short read instead of returning a partial list.
 *
 * Callers must build the query with `{ count: 'exact' }` and a unique, stable `.order(...)`
 * (end it with `.order('id')`) so pages never overlap or skip.
 */
export interface PagedQueryResult {
    data: any[] | null;
    error: any;
    count: number | null;
}

export type PagedQueryFactory = (from: number, to: number) => PromiseLike<PagedQueryResult>;

export const FETCH_ALL_PAGE_SIZE = 1000;
/** Ids sent in one `.in(...)` filter. Keeps the request URL well under common 8 KB limits. */
export const FETCH_ALL_ID_CHUNK = 100;

export async function fetchAllRows(makeQuery: PagedQueryFactory, pageSize: number = FETCH_ALL_PAGE_SIZE): Promise<any[]> {
    const rows: any[] = [];
    let total: number | null = null;

    for (;;) {
        const { data, error, count } = await makeQuery(rows.length, rows.length + pageSize - 1);
        if (error) throw error;
        if (typeof count === 'number') total = count;

        const page = data ?? [];
        rows.push(...page);

        if (page.length === 0) break;
        if (total !== null && rows.length >= total) break;
        if (total === null && page.length < pageSize) break;
    }

    if (total !== null && rows.length < total) {
        throw new Error(`Incomplete read: received ${rows.length} of ${total} rows.`);
    }
    return rows;
}

/** Same, for a filter on a list of ids: the list is split into chunks and each chunk is read in full. */
export async function fetchAllRowsForIds(
    ids: readonly string[],
    makeQuery: (idChunk: string[], from: number, to: number) => PromiseLike<PagedQueryResult>,
    chunkSize: number = FETCH_ALL_ID_CHUNK,
): Promise<any[]> {
    const unique = [...new Set(ids.filter(Boolean))];
    const rows: any[] = [];
    for (let i = 0; i < unique.length; i += chunkSize) {
        const chunk = unique.slice(i, i + chunkSize);
        rows.push(...(await fetchAllRows((from, to) => makeQuery(chunk, from, to))));
    }
    return rows;
}
