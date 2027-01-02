// One person can be a contact and a billing customer. In a form they are one name.

export type CustomerOption = { id: string; name: string; email?: string; mobile?: string; address?: string; city?: string; state?: string; pincode?: string; gstin?: string };

/** Customer records and contacts together: one entry for a person, with the billing record's id when there is one. */
export function mergeCustomerOptions(customers: any[], partyCustomers: any[]) {
    const toOption = (row: any): CustomerOption => ({
        id: row.id,
        name: row.name ?? 'Unknown customer',
        email: row.email ?? '',
        mobile: row.mobile ?? '',
        address: row.address ?? '',
        city: row.city ?? '',
        state: row.state ?? '',
        pincode: row.pincode ?? '',
        gstin: row.gstin ?? '',
    });
    const identityKey = (row: any, option: CustomerOption) => {
        const partyId = row.partyId ?? row.party_id ?? null;
        if (partyId) return `party:${partyId}`;
        const name = option.name.trim().toLowerCase();
        const contact = (option.mobile || option.email || '').trim().toLowerCase();
        return `name:${name}|${contact}`;
    };

    // Customer records and party records describe the same person, so one person gets one dropdown entry.
    const byKey = new Map<string, CustomerOption>();
    const lookup = new Map<string, CustomerOption>();
    const alias = new Map<string, string>();
    const register = (row: any, keys: string[]) => {
        if (!row?.id) return;
        const option = toOption(row);
        lookup.set(option.id, option);
        const existing = keys.map((key) => byKey.get(key)).find(Boolean);
        if (existing) {
            alias.set(option.id, existing.id);
            keys.forEach((key) => { if (!byKey.has(key)) byKey.set(key, existing); });
            return;
        }
        keys.forEach((key) => byKey.set(key, option));
    };

    for (const customer of customers) {
        const option = toOption(customer);
        const keys = [identityKey(customer, option)];
        if (customer?.partyId) keys.push(`party:${customer.partyId}`);
        register(customer, keys);
    }
    for (const party of partyCustomers) {
        const option = toOption(party);
        register(party, [`party:${party.id}`, identityKey({}, option)]);
    }

    const options = Array.from(new Set(byKey.values())).sort((left, right) => left.name.localeCompare(right.name));

    // A person whose contact was marked inactive is not offered for new invoices (history is untouched).
    const inactive = new Set<string>();
    for (const party of partyCustomers) {
        if (party.isActive === false) {
            const canonical = byKey.get(`party:${party.id}`);
            if (canonical) inactive.add(canonical.id);
        }
    }
    return { customerOptions: options, customerMap: lookup, customerAlias: alias, inactiveOptionIds: inactive };
}
