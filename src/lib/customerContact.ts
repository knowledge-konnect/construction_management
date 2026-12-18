import type { Quotation } from '@/lib/models';

const FIELDS: Array<[keyof Quotation['customer'], string]> = [
  ['name', 'name'], ['mobile', 'mobile'], ['email', 'email'], ['address', 'address'], ['city', 'city'], ['state', 'state'], ['pincode', 'PIN code'],
];

type ContactLike = Partial<Record<keyof Quotation['customer'], string | null | undefined>>;

/** Names of the customer fields on a quotation that differ from the saved contact. A blank quotation field never counts as a difference. */
export function contactDifferences(contact: ContactLike, customer: Quotation['customer']): string[] {
  return FIELDS
    .filter(([key]) => (customer[key] ?? '').trim() !== '' && (customer[key] ?? '').trim() !== (contact[key] ?? '').trim())
    .map(([, label]) => label);
}
