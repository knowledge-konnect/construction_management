import { supabaseAdmin } from '../auth.js';
import { projectRestrictsCustomer } from '../customerProjectMatch.js';
import { normalizeCustomerMobile } from '../customers.js';
import { listInvoicesForCompany } from '../invoices.js';

export interface ClientPortalMoney {
    contractValue: number;
    receipts: any[];
    /** Every issued invoice, paid ones too. */
    invoices: any[];
    nextPaymentDueDate: string | null;
}

/** The customer records of this company that belong to the signed-in customer: same contact email, or the same mobile number. */
async function findOwnCustomerIds(companyId: string, email: string): Promise<Set<string>> {
    const { data: contacts, error: contactError } = await supabaseAdmin
        .from('parties')
        .select('id')
        .eq('company_id', companyId)
        .eq('is_customer', true)
        .eq('is_deleted', false)
        .ilike('email', email.replace(/[\\%_]/g, (ch) => `\\${ch}`));
    if (contactError) throw contactError;
    if (!contacts?.length) return new Set();

    const { data: customers, error } = await supabaseAdmin
        .from('customers')
        .select('id, party_id, mobile')
        .eq('company_id', companyId)
        .eq('is_deleted', false);
    if (error) throw error;
    const contactIds = new Set(contacts.map((row: any) => String(row.id)));
    const linked = (customers ?? []).filter((row: any) => contactIds.has(String(row.party_id)));
    const mobiles = new Set(linked.map((row: any) => normalizeCustomerMobile(row.mobile)).filter(Boolean));
    return new Set((customers ?? [])
        .filter((row: any) => contactIds.has(String(row.party_id)) || mobiles.has(normalizeCustomerMobile(row.mobile)))
        .map((row: any) => String(row.id)));
}

/**
 * What a customer may see of a project's money. An apartment project has many buyers, so there a buyer gets only
 * their own bookings, payments and invoices. Any other project has one customer, who sees all of it.
 */
export async function getClientPortalMoney(project: any, projectReceipts: any[], email: string): Promise<ClientPortalMoney> {
    const companyId = String(project.company_id);
    const invoices = (await listInvoicesForCompany(companyId, project.id) as any[])
        .filter((invoice) => invoice.status !== 'Draft' && invoice.status !== 'Cancelled');
    const firstDue = (rows: any[]) => rows.filter((row) => Number(row.outstanding_amount ?? 0) > 0).map((row) => row.due_date).filter(Boolean).sort()[0] ?? null;
    const receipts = projectReceipts.filter((row) => !row?.voided_at);

    if (projectRestrictsCustomer(project)) {
        return { contractValue: Number(project.contract_amount ?? 0), receipts, invoices, nextPaymentDueDate: firstDue(invoices) };
    }

    const own = await findOwnCustomerIds(companyId, email);
    if (own.size === 0) return { contractValue: 0, receipts: [], invoices: [], nextPaymentDueDate: null };
    const { data: bookings, error } = await supabaseAdmin
        .from('documents')
        .select('grand_total, customer_id, booking_receipt_details(booking_status)')
        .eq('company_id', companyId)
        .eq('project_id', project.id)
        .eq('document_type', 'BookingReceipt')
        .eq('is_deleted', false)
        .in('customer_id', [...own]);
    if (error) throw error;
    const isCancelled = (row: any) => [row.booking_receipt_details].flat()[0]?.booking_status === 'Cancelled';
    const isOwn = (row: any) => own.has(String(row.customer_id));
    return {
        contractValue: (bookings ?? []).filter((row: any) => !isCancelled(row)).reduce((sum: number, row: any) => sum + Number(row.grand_total ?? 0), 0),
        receipts: receipts.filter(isOwn),
        invoices: invoices.filter(isOwn),
        nextPaymentDueDate: firstDue(invoices.filter(isOwn)),
    };
}
