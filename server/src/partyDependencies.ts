import { supabaseAdmin } from './auth.js';
import { contactError } from './contactRules.js';

export type UsageRole = 'customer' | 'supplier' | 'investor' | 'landowner';

export interface UsageItem {
    role: UsageRole;
    singular: string;
    plural: string;
    count: number;
}

async function countRows(table: string, apply: (query: any) => any): Promise<number> {
    const { count, error } = await apply(supabaseAdmin.from(table).select('id', { count: 'exact', head: true }));
    if (error) throw error;
    return count ?? 0;
}

/**
 * Live records that use these finance customer records: invoices that are not cancelled, receipts that are not
 * voided, quotations and bookings that are not deleted, and projects that are not deleted.
 */
export async function getCustomerUsage(companyId: string, customerIds: string[]): Promise<UsageItem[]> {
    if (customerIds.length === 0) return [];
    const [invoices, receipts, documents, projects] = await Promise.all([
        countRows('invoices', (q) => q.eq('company_id', companyId).in('customer_id', customerIds).neq('status', 'Cancelled')),
        countRows('project_receipts', (q) => q.eq('company_id', companyId).in('customer_id', customerIds).is('voided_at', null)),
        countRows('documents', (q) => q.eq('company_id', companyId).in('customer_id', customerIds).eq('is_deleted', false)),
        countRows('projects', (q) => q.eq('company_id', companyId).in('customer_id', customerIds).is('deleted_at', null)),
    ]);
    return [
        { role: 'customer' as const, singular: 'invoice', plural: 'invoices', count: invoices },
        { role: 'customer' as const, singular: 'receipt', plural: 'receipts', count: receipts },
        { role: 'customer' as const, singular: 'quotation or booking', plural: 'quotations and bookings', count: documents },
        { role: 'customer' as const, singular: 'project', plural: 'projects', count: projects },
    ].filter((item) => item.count > 0);
}

/**
 * What a contact is still used for. `roles` limits the check (a role change only looks at the role being removed);
 * a delete checks every role plus its use as a project landowner.
 */
export async function getPartyUsage(companyId: string, partyId: string, roles: UsageRole[] = ['customer', 'supplier', 'investor', 'landowner']): Promise<UsageItem[]> {
    const items: UsageItem[] = [];

    if (roles.includes('customer')) {
        const { data, error } = await supabaseAdmin
            .from('customers')
            .select('id')
            .eq('company_id', companyId)
            .eq('party_id', partyId)
            .eq('is_deleted', false);
        if (error) throw error;
        const customerIds = (data ?? []).map((row: any) => String(row.id));
        items.push(...await getCustomerUsage(companyId, customerIds));
        const quotations = await countRows('documents', (q) => q.eq('company_id', companyId).eq('party_id', partyId).eq('is_deleted', false));
        if (quotations > 0 && !items.some((item) => item.plural === 'quotations and bookings')) {
            items.push({ role: 'customer', singular: 'quotation or booking', plural: 'quotations and bookings', count: quotations });
        }
    }

    if (roles.includes('supplier')) {
        const [orders, receipts, expenses] = await Promise.all([
            countRows('purchase_orders', (q) => q.eq('company_id', companyId).eq('supplier_party_id', partyId).neq('status', 'cancelled')),
            countRows('material_receipts', (q) => q.eq('company_id', companyId).eq('supplier_party_id', partyId).neq('status', 'rejected')),
            countRows('project_expenses', (q) => q.eq('company_id', companyId).eq('party_id', partyId).is('voided_at', null).neq('status', 'void')),
        ]);
        items.push(
            { role: 'supplier' as const, singular: 'purchase order', plural: 'purchase orders', count: orders },
            { role: 'supplier' as const, singular: 'material receipt', plural: 'material receipts', count: receipts },
            { role: 'supplier' as const, singular: 'expense or supplier bill', plural: 'expenses and supplier bills', count: expenses },
        );
    }

    if (roles.includes('investor')) {
        // Removing an investor from a project only deactivates the row, so contributions stay attached to it.
        // Active investments and every contribution ever recorded (including voided ones, which are audit history)
        // keep the contact's investor role and the contact itself in place.
        const { data: investorRows, error: investorError } = await supabaseAdmin
            .from('project_investors')
            .select('id, is_active')
            .eq('company_id', companyId)
            .eq('party_id', partyId);
        if (investorError) throw investorError;
        const investorIds = (investorRows ?? []).map((row: any) => String(row.id));
        const activeInvestments = (investorRows ?? []).filter((row: any) => row.is_active).length;
        items.push({ role: 'investor', singular: 'active project investment', plural: 'active project investments', count: activeInvestments });
        if (investorIds.length > 0) {
            const contributions = await countRows('project_investor_contributions', (q) => q.eq('company_id', companyId).in('project_investor_id', investorIds));
            items.push({ role: 'investor', singular: 'investor contribution on record', plural: 'investor contributions on record', count: contributions });
        }
    }

    if (roles.includes('landowner')) {
        const projects = await countRows('projects', (q) => q.eq('company_id', companyId).eq('landowner_party_id', partyId).is('deleted_at', null));
        items.push({ role: 'landowner', singular: 'project as landowner', plural: 'projects as landowner', count: projects });
    }

    return items.filter((item) => item.count > 0);
}

export function describeUsage(items: UsageItem[]): string {
    return items.map((item) => `${item.count} ${item.count === 1 ? item.singular : item.plural}`).join(', ');
}

/** Throws a 409 that names what still uses the record. */
export function assertUnused(items: UsageItem[], subject: string, action: string, hint: string): void {
    if (items.length === 0) return;
    throw contactError(`${subject} cannot ${action} because it is still used by ${describeUsage(items)}. ${hint}`, 409);
}
