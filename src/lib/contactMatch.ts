/** Finding a contact that is saved already, before a second one is made from inside a form. */
type Person = { id: string; name: string; mobile?: string | null };

export const mobileDigits = (mobile?: string | null) => (mobile ?? '').replace(/\D/g, '').slice(-10);
const plain = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The server refuses a second contact with the same name. A mobile number may be shared by a family or an office,
 * so a match by mobile is only a question for the person who types, never a refusal.
 */
export function findSavedContact<T extends Person>(people: T[], name: string, mobile: string): { by: 'name' | 'mobile'; person: T } | null {
    const sameName = people.find((one) => plain(one.name) === plain(name));
    if (sameName) return { by: 'name', person: sameName };
    const digits = mobileDigits(mobile);
    const sameMobile = digits.length === 10 ? people.find((one) => mobileDigits(one.mobile) === digits) : undefined;
    return sameMobile ? { by: 'mobile', person: sameMobile } : null;
}

/** People whose name or mobile has what was typed, the ones that start with it first. */
export function searchPeople<T extends Person>(people: T[], typed: string): T[] {
    const query = plain(typed);
    if (!query) return people;
    const digits = typed.replace(/\D/g, '');
    return people
        .filter((one) => plain(one.name).includes(query) || (digits.length >= 3 && mobileDigits(one.mobile).includes(digits)))
        .sort((a, b) => Number(plain(b.name).startsWith(query)) - Number(plain(a.name).startsWith(query)));
}

/** "101, 102 103" is three flats. */
export const flatNumbersOf = (typed: string) => [...new Set(typed.split(/[,\s]+/).map((one) => one.trim()).filter(Boolean))];
