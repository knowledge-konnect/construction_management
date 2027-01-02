import type { ProjectExpenseRecord } from '@/services/projectCost.service';

/** "INV-012" and "inv/012" are the same number on a bill. The mobile app compares in the same way. */
const plain = (value: string | null | undefined) => (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

type Bill = { id?: string | null; expenseType: string; supplierPartyId?: string | null; supplierName?: string | null; supplierBillNumber?: string | null };
type Saved = Pick<ProjectExpenseRecord, 'id' | 'supplierPartyId' | 'supplierName' | 'supplierBillNumber' | 'status'>;

/** A bill of the same supplier with the same number that is saved already. Cancelled ones do not count. */
export function findSameBill<T extends Saved>(bill: Bill, saved: T[]): T | undefined {
    const number = plain(bill.supplierBillNumber);
    const name = plain(bill.supplierName);
    const partyId = bill.expenseType === 'supplier_bill' ? bill.supplierPartyId : null;
    if (!number || (!name && !partyId)) return undefined;
    return saved.find((one) => one.id !== bill.id
        && one.status !== 'void'
        && plain(one.supplierBillNumber) === number
        && ((!!partyId && one.supplierPartyId === partyId) || (!!name && plain(one.supplierName) === name)));
}
