import { createCustomerResult, type CustomerRecord } from '@/services/customer.service';
import type { PartyRecord } from '@/services/party.service';
import type { ServiceResult } from '@/services/serviceResult';

/**
 * Projects, invoices and payments use a customer's billing record. It is made from the contact the first time;
 * the server gives back the one that is there already.
 */
export async function billingCustomerOf(party: PartyRecord): Promise<ServiceResult<CustomerRecord>> {
    // A contact may be saved without a mobile number, but an invoice and a receipt need one
    if (!(party.mobile ?? '').trim()) return { ok: false, error: `Add a 10-digit mobile number to ${party.name} first.`, status: 400 };
    return createCustomerResult(party.companyId, {
        name: party.name,
        email: party.email ?? '',
        mobile: party.mobile ?? '',
        address: party.address ?? '',
        city: party.city ?? '',
        state: party.state ?? '',
        pincode: party.pincode ?? '',
        gstin: party.gstin ?? '',
        gstRegistrationType: party.gstRegistrationType ?? '',
        gstStateCode: party.gstStateCode ?? '',
        partyId: party.id,
    });
}
