import { supabaseAdmin } from './auth.js';
import { normalizeCustomerMobile } from './customers.js';

export const BUYER_WITHOUT_BOOKING_MESSAGE =
    'This customer has no booking on this apartment project. Choose a buyer with a booking on the project, or record the booking first.';

export const CUSTOMER_PROJECT_MISMATCH_MESSAGE =
    "This project belongs to a different customer. Choose the project's customer or a different project.";

// A project with a customer only takes invoices and receipts for that customer.
// Company-level records (no project), projects with no customer set and apartment projects are not restricted.
export function customerProjectMismatchError(projectCustomerId: unknown, customerId: unknown): string | null {
    if (!projectCustomerId || !customerId) return null;
    return String(projectCustomerId) === String(customerId) ? null : CUSTOMER_PROJECT_MISMATCH_MESSAGE;
}

// Apartment (property development) projects sell flats to many buyers, so the project's single customer
// field does not restrict who can be invoiced or paid there; the buyer's booking does (customerHasBookingOnProject).
export function projectRestrictsCustomer(project: { business_model?: unknown } | null | undefined): boolean {
    return Boolean(project) && project?.business_model !== 'property_development';
}

export async function getProjectCustomerId(companyId: string, projectId: string | null | undefined): Promise<string | null> {
    if (!projectId) return null;
    const { data, error } = await supabaseAdmin
        .from('projects')
        .select('customer_id, business_model')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();
    if (error) throw error;
    return projectRestrictsCustomer(data) ? data?.customer_id ?? null : null;
}

/**
 * True when the customer holds a (non-deleted) booking on this project, inside this company. A booking may be
 * linked to another customer record of the same person, so customers with the same mobile number count too,
 * the identity rule bookings use for buyers. The project's own customer field is never used here.
 */
export async function customerHasBookingOnProject(companyId: string, projectId: string, customerId: string): Promise<boolean> {
    const { data: customer, error: customerError } = await supabaseAdmin
        .from('customers')
        .select('id, mobile')
        .eq('id', customerId)
        .eq('company_id', companyId)
        .maybeSingle();
    if (customerError) throw customerError;
    if (!customer) return false;

    const ids = new Set<string>([String(customer.id)]);
    const mobile = normalizeCustomerMobile(customer.mobile);
    if (mobile) {
        const { data: sameMobile, error: mobileError } = await supabaseAdmin
            .from('customers')
            .select('id')
            .eq('company_id', companyId)
            .eq('mobile', mobile)
            .eq('is_deleted', false);
        if (mobileError) throw mobileError;
        for (const row of sameMobile ?? []) ids.add(String(row.id));
    }

    const { data: bookings, error: bookingError } = await supabaseAdmin
        .from('documents')
        .select('id')
        .eq('company_id', companyId)
        .eq('project_id', projectId)
        .eq('document_type', 'BookingReceipt')
        .eq('is_deleted', false)
        .in('customer_id', [...ids])
        .limit(1);
    if (bookingError) throw bookingError;
    return (bookings ?? []).length > 0;
}

export async function assertCustomerMatchesProject(
    companyId: string,
    projectId: string | null | undefined,
    customerId: string | null | undefined,
): Promise<void> {
    if (!projectId || !customerId) return;
    const { data: project, error } = await supabaseAdmin
        .from('projects')
        .select('business_model')
        .eq('id', projectId)
        .eq('company_id', companyId)
        .maybeSingle();
    if (error) throw error;
    if (project?.business_model === 'property_development') {
        if (!(await customerHasBookingOnProject(companyId, projectId, customerId))) {
            const err: any = new Error(BUYER_WITHOUT_BOOKING_MESSAGE);
            err.statusCode = 400;
            throw err;
        }
        return;
    }
    const message = customerProjectMismatchError(await getProjectCustomerId(companyId, projectId), customerId);
    if (message) {
        const err: any = new Error(message);
        err.statusCode = 400;
        throw err;
    }
}
