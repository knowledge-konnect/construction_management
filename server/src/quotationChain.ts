import { supabaseAdmin } from './auth.js';

interface RevisionLink {
    id: string;
    revision_of: string | null;
}

/**
 * Every quotation in the same revision chain as `id`: the original, all its revisions, and revisions of revisions.
 * `links` are the company's quotations that have a revision_of (originals do not need to be listed).
 */
export function chainIdsFrom(id: string, links: RevisionLink[]): string[] {
    const parentOf = new Map<string, string>();
    const childrenOf = new Map<string, string[]>();
    for (const link of links) {
        if (!link.revision_of) continue;
        parentOf.set(link.id, link.revision_of);
        childrenOf.set(link.revision_of, [...(childrenOf.get(link.revision_of) ?? []), link.id]);
    }

    let root = id;
    const seen = new Set<string>([id]);
    while (parentOf.has(root)) {
        root = parentOf.get(root)!;
        if (seen.has(root)) break; // defensive: a cycle cannot be saved, but never loop forever
        seen.add(root);
    }

    const chain = new Set<string>([root]);
    const queue = [root];
    while (queue.length > 0) {
        for (const child of childrenOf.get(queue.shift()!) ?? []) {
            if (!chain.has(child)) {
                chain.add(child);
                queue.push(child);
            }
        }
    }
    return [...chain];
}

/**
 * A quotation, and every revision of it, may be the source of only one project. A later revision changes the
 * contract through an approved amendment, not through a second project.
 */
export async function assertQuotationChainNotLinked(companyId: string, quotationId: string, excludeProjectId?: string) {
    const { data: links, error: linksError } = await supabaseAdmin
        .from('documents')
        .select('id, revision_of')
        .eq('company_id', companyId)
        .eq('document_type', 'Quotation')
        .not('revision_of', 'is', null);
    if (linksError) throw linksError;

    const chain = chainIdsFrom(quotationId, links ?? []);
    let query = supabaseAdmin
        .from('projects')
        .select('id')
        .eq('company_id', companyId)
        .in('source_document_id', chain)
        .is('deleted_at', null)
        .limit(1);
    if (excludeProjectId) query = query.neq('id', excludeProjectId);
    const { data: linked, error: linkedError } = await query;
    if (linkedError) throw linkedError;

    if ((linked ?? []).length > 0) {
        const error = new Error('This quotation, or another version of it, is already linked to a project.') as Error & { statusCode?: number };
        error.statusCode = 409;
        throw error;
    }
}
