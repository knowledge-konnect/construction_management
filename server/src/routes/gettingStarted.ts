import type { FastifyInstance } from 'fastify';
import { supabaseAdmin } from '../auth.js';
import { authorizeCompany, COMPANY_MANAGEMENT_ROLES } from '../authz.js';
import { chainIdsFrom } from '../quotationChain.js';

// The start guide on the dashboard: which first steps are done, and accepted quotations that wait for a project.
export function registerGettingStartedRoutes(app: FastifyInstance) {
    app.get('/api/getting-started', async (request, reply) => {
        const membership = await authorizeCompany(request, reply, { allowedRoles: COMPANY_MANAGEMENT_ROLES });
        if (!membership) return;
        const rows = (table: string, columns: string) => supabaseAdmin.from(table).select(columns).eq('company_id', membership.companyId);
        try {
            const results = await Promise.all([
                rows('parties', 'id').eq('is_customer', true).eq('is_deleted', false).limit(1),
                rows('customers', 'id').eq('is_deleted', false).limit(1),
                rows('documents', 'id').eq('document_type', 'Quotation').eq('is_deleted', false).neq('status', 'Draft').limit(1),
                rows('projects', 'id').is('deleted_at', null).limit(1),
                rows('project_receipts', 'id').is('voided_at', null).limit(1),
                rows('documents', 'id, document_number, project_name, customers(name)').eq('document_type', 'Quotation').eq('is_deleted', false).eq('status', 'Accepted').order('accepted_at', { ascending: false }).limit(50),
                rows('projects', 'source_document_id').is('deleted_at', null).not('source_document_id', 'is', null),
                rows('documents', 'id, revision_of').eq('document_type', 'Quotation').not('revision_of', 'is', null),
            ]);
            for (const { error } of results) if (error) throw error;
            const [contact, customer, quotation, project, payment, accepted, linked, versions] = results.map(({ data }) => (data ?? []) as any[]);
            // A project made from one version of a quotation covers every version of it
            const used = new Set(linked.flatMap((row) => chainIdsFrom(row.source_document_id, versions)));
            return reply.send({
                done: { customer: contact.length + customer.length > 0, quotation: quotation.length > 0, project: project.length > 0, payment: payment.length > 0 },
                readyForProject: accepted.filter((row) => !used.has(row.id)).slice(0, 3).map((row) => ({
                    quotationId: row.id,
                    number: row.document_number,
                    projectName: row.project_name ?? null,
                    customerName: [row.customers].flat()[0]?.name ?? null,
                })),
            });
        } catch (err: any) {
            app.log.error(err, 'Failed to load the start guide');
            return reply.status(500).send({ error: 'Failed to load the start guide.' });
        }
    });
}
