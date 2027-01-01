// A small in-memory stand-in for supabaseAdmin.from(): eq / neq / in / is / ilike filters, head counts,
// insert, update and delete, enough for the contact and dependency tests.
export type Row = Record<string, any>;

export function createFakeDb() {
    const state = { tables: {} as Record<string, Row[]>, counter: 0 };

    const likeToRegex = (pattern: string) => {
        let source = '';
        for (let i = 0; i < pattern.length; i += 1) {
            const char = pattern[i];
            if (char === '\\' && i + 1 < pattern.length) { source += pattern[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i += 1; continue; }
            if (char === '%') { source += '.*'; continue; }
            if (char === '_') { source += '.'; continue; }
            source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        }
        return new RegExp(`^${source}$`, 'i');
    };

    const from = (name: string) => {
        const rows = (state.tables[name] ??= []);
        const filters: Array<(row: Row) => boolean> = [];
        let pendingUpdate: Row | null = null;
        let pendingInsert: Row | null = null;
        let pendingDelete = false;
        let page: [number, number] | null = null;
        const matches = () => rows.filter((row) => filters.every((keep) => keep(row)));
        const run = () => {
            if (pendingInsert) {
                const row = { id: `${name}-${++state.counter}`, created_at: new Date().toISOString(), ...pendingInsert };
                rows.push(row);
                return [row];
            }
            if (pendingUpdate) {
                const hit = matches();
                for (const row of hit) Object.assign(row, pendingUpdate);
                return hit;
            }
            if (pendingDelete) {
                const hit = matches();
                for (const row of hit) rows.splice(rows.indexOf(row), 1);
                return hit;
            }
            return matches();
        };
        const chain: any = {
            select: () => chain,
            order: () => chain,
            limit: () => chain,
            range: (from: number, to: number) => { page = [from, to]; return chain; },
            eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return chain; },
            neq: (column: string, value: unknown) => { filters.push((row) => row[column] !== value); return chain; },
            in: (column: string, values: unknown[]) => { filters.push((row) => values.includes(row[column])); return chain; },
            is: (column: string, value: unknown) => { filters.push((row) => (row[column] ?? null) === value); return chain; },
            ilike: (column: string, pattern: string) => { const re = likeToRegex(pattern); filters.push((row) => typeof row[column] === 'string' && re.test(row[column])); return chain; },
            // .or() is not evaluated: it matches nothing extra, which suits tests that only need the query not to throw.
            or: () => chain,
            update: (values: Row) => { pendingUpdate = values; return chain; },
            insert: (values: Row) => { pendingInsert = values; return chain; },
            delete: () => { pendingDelete = true; return chain; },
            maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
            single: async () => ({ data: run()[0] ?? null, error: null }),
            then: (resolve: (value: unknown) => void) => { const all = run(); resolve({ data: page ? all.slice(page[0], page[1] + 1) : all, error: null, count: all.length }); },
        };
        return chain;
    };

    return { state, from };
}
