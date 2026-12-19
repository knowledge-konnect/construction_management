export type PageRole = 'customer' | 'supplier' | 'investor';

export interface RoleFlags {
    isCustomer: boolean;
    isSupplier: boolean;
    isInvestor: boolean;
}

/**
 * Role flags to send when a role page (Customers, Suppliers, Investors) saves a contact: the page's own role is
 * switched on and every other role the contact already holds is kept, so editing a customer never strips its
 * supplier or investor role.
 */
export function roleFlagsForPage(pageRole: PageRole, existing?: Partial<RoleFlags> | null): RoleFlags {
    return {
        isCustomer: pageRole === 'customer' || Boolean(existing?.isCustomer),
        isSupplier: pageRole === 'supplier' || Boolean(existing?.isSupplier),
        isInvestor: pageRole === 'investor' || Boolean(existing?.isInvestor),
    };
}
