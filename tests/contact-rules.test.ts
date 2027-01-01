import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import {
    escapeLikePattern,
    gstStateCodeFromGstin,
    investmentPercentageError,
    investmentTotalError,
    normalizeMobileLoose,
    normalizeMobileStrict,
    resolveRoleFlags,
    sanitizeSearchTerm,
    uniqueViolationToConflict,
} from '../server/src/contactRules.ts';
import { createCustomerForCompany, normalizeCustomerMobile, updateCustomerRow } from '../server/src/customers.ts';
import { createPartyForCompany, updatePartyRow } from '../server/src/parties.ts';
import { createSupplierForCompany } from '../server/src/suppliers.ts';
import { createProjectInvestorForProject, updateProjectInvestorRow } from '../server/src/projects/investors.ts';
import { validatePartyPayload } from '../server/src/validation.ts';
import { roleFlagsForPage } from '../src/lib/partyRoles.ts';

// ─── In-memory tables: eq / neq / ilike / is filters, insert, update, and the select shapes the code uses ────────────
type Row = Record<string, any>;
let tables: Record<string, Row[]> = {};
let idCounter = 0;
const original = (supabaseAdmin as any).from;

function likeToRegex(pattern: string): RegExp {
    let source = '';
    for (let i = 0; i < pattern.length; i += 1) {
        const char = pattern[i];
        if (char === '\\' && i + 1 < pattern.length) { source += pattern[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i += 1; continue; }
        if (char === '%') { source += '.*'; continue; }
        if (char === '_') { source += '.'; continue; }
        source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`^${source}$`, 'i');
}

function fakeTable(name: string) {
    const rows = (tables[name] ??= []);
    const filters: Array<(row: Row) => boolean> = [];
    let pendingUpdate: Row | null = null;
    let pendingInsert: Row | null = null;
    const matches = () => rows.filter((row) => filters.every((keep) => keep(row)));
    const run = () => {
        if (pendingInsert) {
            const row = { id: `${name}-${++idCounter}`, created_at: new Date().toISOString(), ...pendingInsert };
            rows.push(row);
            return [row];
        }
        if (pendingUpdate) {
            const hit = matches();
            for (const row of hit) Object.assign(row, pendingUpdate);
            return hit;
        }
        return matches();
    };
    const chain: any = {
        select: () => chain,
        order: () => chain,
        limit: () => chain,
        eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return chain; },
        neq: (column: string, value: unknown) => { filters.push((row) => row[column] !== value); return chain; },
        is: (column: string, value: unknown) => { filters.push((row) => (row[column] ?? null) === value); return chain; },
        ilike: (column: string, pattern: string) => { const re = likeToRegex(pattern); filters.push((row) => typeof row[column] === 'string' && re.test(row[column])); return chain; },
        update: (values: Row) => { pendingUpdate = values; return chain; },
        insert: (values: Row) => { pendingInsert = values; return chain; },
        maybeSingle: async () => ({ data: structuredClone(run()[0] ?? null), error: null }),
        single: async () => ({ data: structuredClone(run()[0] ?? null), error: null }),
        then: (resolve: (value: unknown) => void) => resolve({ data: run(), error: null }),
    };
    return chain;
}

beforeEach(() => {
    tables = {};
    idCounter = 0;
    (supabaseAdmin as any).from = fakeTable;
});
afterEach(() => { (supabaseAdmin as any).from = original; });

const REJECTS = (fn: () => unknown | Promise<unknown>, status: number, message?: RegExp) =>
    assert.rejects(Promise.resolve().then(fn), (err: any) => {
        assert.equal(err.statusCode, status);
        if (message) assert.match(err.message, message);
        return true;
    });

// ─── Pure rules ─────────────────────────────────────────────────────────────────────────────────────────────────────
describe('mobile numbers are never truncated', () => {
    test('strict: blank is null, 10 digits kept, anything else rejected', () => {
        assert.equal(normalizeMobileStrict(''), null);
        assert.equal(normalizeMobileStrict(null), null);
        assert.equal(normalizeMobileStrict('98765 43210'), '9876543210');
        assert.throws(() => normalizeMobileStrict('+91 98765 43210'), (e: any) => e.statusCode === 400);
        assert.throws(() => normalizeMobileStrict('98765'), (e: any) => e.statusCode === 400);
    });
    test('lookup normalisation returns null instead of a truncated number', () => {
        assert.equal(normalizeMobileLoose('9876543210'), '9876543210');
        assert.equal(normalizeMobileLoose('+919876543210'), null);
        assert.equal(normalizeCustomerMobile('+919876543210'), null);
    });
});

describe('filter safety', () => {
    test('search terms lose the characters that could rewrite an .or() filter', () => {
        assert.equal(sanitizeSearchTerm('Sharma, K & Sons'), 'Sharma K & Sons');
        assert.equal(sanitizeSearchTerm('a),is_deleted.eq.true,(b'), 'a is deleted.eq.true b');
        assert.equal(sanitizeSearchTerm('100%_off\\"'), '100 off');
    });
    test('like wildcards are escaped for exact name matching', () => {
        assert.equal(escapeLikePattern('50%_x\\'), '50\\%\\_x\\\\');
    });
});

describe('multiple roles', () => {
    test('explicit flags are used as sent; party_type is only a single-role hint', () => {
        assert.deepEqual(resolveRoleFlags({ is_customer: true, is_supplier: true }), { is_customer: true, is_supplier: true, is_investor: false });
        assert.deepEqual(resolveRoleFlags({ party_type: 'supplier' }), { is_customer: false, is_supplier: true, is_investor: false });
        assert.deepEqual(resolveRoleFlags({ party_type: 'general' }), { is_customer: false, is_supplier: false, is_investor: false });
        assert.equal(resolveRoleFlags({}), null);
    });
    test('the payload rule no longer rejects more than one role', () => {
        assert.equal(validatePartyPayload({ name: 'Acme', is_customer: true, is_supplier: true }), null);
        assert.match(String(validatePartyPayload({ name: 'Acme', party_type: 'vendor' })), /valid party role/);
    });
    test('a role page keeps the roles the contact already holds', () => {
        assert.deepEqual(roleFlagsForPage('customer', { isCustomer: false, isSupplier: true, isInvestor: true }), { isCustomer: true, isSupplier: true, isInvestor: true });
        assert.deepEqual(roleFlagsForPage('supplier', null), { isCustomer: false, isSupplier: true, isInvestor: false });
    });
});

describe('investor share rules', () => {
    test('percentage must be a number from 0 to 100', () => {
        assert.equal(investmentPercentageError(25), null);
        assert.equal(investmentPercentageError(''), null);
        assert.match(String(investmentPercentageError(101)), /between 0 and 100/);
        assert.match(String(investmentPercentageError(-1)), /between 0 and 100/);
        assert.match(String(investmentPercentageError('abc')), /number/);
    });
    test('active shares of a project may not exceed 100%', () => {
        assert.equal(investmentTotalError([40, 35, null], 25), null);
        assert.match(String(investmentTotalError([40, 35], 26)), /more than 100%/);
        assert.equal(investmentTotalError([40], null), null);
    });
});

describe('GST state code', () => {
    test('is the first two digits of a GSTIN', () => {
        assert.equal(gstStateCodeFromGstin('27ABCDE1234F1Z5'), '27');
        assert.equal(gstStateCodeFromGstin(null), null);
        assert.equal(gstStateCodeFromGstin('XXABCDE1234F1Z5'), null);
    });
});

// ─── Contacts (parties) ─────────────────────────────────────────────────────────────────────────────────────────────
describe('contact duplicates', () => {
    const party = (extra: Row = {}) => ({ id: 'p-existing', company_id: 'co1', name: 'Ramesh Traders', email: 'ramesh@example.com', mobile: '9876543210', gstin: null, is_deleted: false, is_customer: false, is_supplier: true, is_investor: false, ...extra });

    test('a shorter name no longer collides with a longer one', async () => {
        tables.parties = [party()];
        const created = await createPartyForCompany('co1', { name: 'Ram', is_customer: true });
        assert.equal(created.name, 'Ram');
    });

    test('the same name is a duplicate whatever the case, and role is ignored', async () => {
        tables.parties = [party()];
        await REJECTS(() => createPartyForCompany('co1', { name: ' ramesh TRADERS ', is_customer: true }), 409, /same name/);
    });

    test('the same email or GSTIN is a duplicate', async () => {
        tables.parties = [party({ gstin: '27ABCDE1234F1Z5' })];
        await REJECTS(() => createPartyForCompany('co1', { name: 'Other', email: 'RAMESH@example.com' }), 409, /same email/);
        await REJECTS(() => createPartyForCompany('co1', { name: 'Other', gstin: '27 abcde1234f1z5' }), 409, /same GSTIN/);
    });

    test('the same mobile number is not a duplicate', async () => {
        tables.parties = [party()];
        const created = await createPartyForCompany('co1', { name: 'Suresh', mobile: '98765 43210', is_customer: true });
        assert.equal(created.mobile, '9876543210');
        assert.equal(tables.parties.length, 2);
    });

    test('names with commas, brackets and wildcards are matched literally, inside the company only', async () => {
        tables.parties = [party({ id: 'other-co', company_id: 'co2', name: 'Sharma, K (Sons) 50%' })];
        const created = await createPartyForCompany('co1', { name: 'Sharma, K (Sons) 50%', is_supplier: true });
        assert.equal(created.company_id, 'co1');
        await REJECTS(() => createPartyForCompany('co1', { name: 'Sharma, K (Sons) 50%' }), 409);
        const wildcard = await createPartyForCompany('co1', { name: 'Sharma%' });
        assert.equal(wildcard.name, 'Sharma%');
    });

    test('a contact can hold customer and supplier roles together', async () => {
        const created = await createPartyForCompany('co1', { name: 'Builder & Sons', is_customer: true, is_supplier: true });
        assert.equal(created.is_customer, true);
        assert.equal(created.is_supplier, true);
        assert.equal(created.is_investor, false);
    });

    test('an invalid mobile is rejected, not truncated', async () => {
        await REJECTS(() => createPartyForCompany('co1', { name: 'X', mobile: '+91 98765 43210' }), 400, /10 digits/);
    });

    test('a changed detail reaches the linked customer record, and only what was changed', async () => {
        tables.parties = [party({ is_customer: true })];
        tables.customers = [
            { id: 'c1', company_id: 'co1', party_id: 'p-existing', name: 'Ramesh (site office)', mobile: '9876543210', is_deleted: false },
            { id: 'c2', company_id: 'co1', party_id: 'p-other', name: 'Other', mobile: '9000000000', is_deleted: false },
        ];
        await updatePartyRow('p-existing', { name: 'Ramesh Traders', mobile: '9876500000', gstin: '27ABCDE1234F1Z5' });
        assert.deepEqual(tables.customers.map((row) => [row.name, row.mobile, row.gstin]), [['Ramesh (site office)', '9876500000', '27ABCDE1234F1Z5'], ['Other', '9000000000', undefined]]);
    });

    test('editing checks a changed name, email or GSTIN against the other contacts', async () => {
        tables.parties = [party(), party({ id: 'p2', name: 'Suresh', email: 'suresh@example.com' })];
        await REJECTS(() => updatePartyRow('p2', { name: 'ramesh traders' }), 409, /same name/);
        await REJECTS(() => updatePartyRow('p2', { email: 'ramesh@example.com' }), 409, /same email/);
        const renamed = await updatePartyRow('p2', { name: 'Suresh Kumar' });
        assert.equal(renamed.name, 'Suresh Kumar');
    });

    test('saving a record unchanged is not blocked by a legacy duplicate', async () => {
        tables.parties = [party(), party({ id: 'p2', name: 'Ramesh Traders' })];
        const saved = await updatePartyRow('p2', { name: 'Ramesh Traders', notes: 'updated' });
        assert.equal(saved.notes, 'updated');
    });

    test('an update without role information leaves the roles alone; flags replace them', async () => {
        tables.parties = [party({ is_customer: true, is_supplier: true })];
        const untouched = await updatePartyRow('p-existing', { notes: 'x' });
        assert.equal(untouched.is_customer, true);
        assert.equal(untouched.is_supplier, true);
        const changed = await updatePartyRow('p-existing', { is_customer: true, is_supplier: false, is_investor: true });
        assert.deepEqual([changed.is_customer, changed.is_supplier, changed.is_investor], [true, false, true]);
    });
});

// ─── Customers (finance records) ────────────────────────────────────────────────────────────────────────────────────
describe('customer records', () => {
    test('a customer created from a contact keeps the GSTIN and gets its state code', async () => {
        tables.parties = [{ id: 'p1', company_id: 'co1', is_customer: true, is_active: true, is_deleted: false }];
        const created = await createCustomerForCompany('co1', {
            name: 'Acme Infra', mobile: '9876543210', party_id: 'p1', gstin: '27abcde1234f1z5', gst_registration_type: 'Regular',
        });
        assert.equal(created.gstin, '27ABCDE1234F1Z5');
        assert.equal(created.gst_state_code, '27');
        assert.equal(created.gst_registration_type, 'Regular');
    });

    test('an explicit state code is kept over the derived one', async () => {
        const created = await createCustomerForCompany('co1', { name: 'Acme', mobile: '9876543210', gstin: '27ABCDE1234F1Z5', gst_state_code: '29' });
        assert.equal(created.gst_state_code, '29');
    });

    test('a shared mobile number does not block a new customer; a shared email or GSTIN does', async () => {
        tables.customers = [{ id: 'c1', company_id: 'co1', name: 'Ravi', mobile: '9876543210', email: 'ravi@example.com', gstin: null, is_deleted: false }];
        const sameMobile = await createCustomerForCompany('co1', { name: 'Ravi Junior', mobile: '9876543210' });
        assert.equal(sameMobile.mobile, '9876543210');
        await REJECTS(() => createCustomerForCompany('co1', { name: 'Someone', mobile: '9000000001', email: 'RAVI@example.com' }), 409, /same email/);
    });

    test('a contact-linked customer is not blocked by an unlinked record that shares its email', async () => {
        tables.customers = [{ id: 'c1', company_id: 'co1', name: 'Ravi (booking)', mobile: '9876543210', email: 'ravi@example.com', is_deleted: false, party_id: null }];
        tables.parties = [{ id: 'p1', company_id: 'co1', is_customer: true, is_active: true, is_deleted: false }];
        const created = await createCustomerForCompany('co1', { name: 'Ravi', mobile: '9876543210', email: 'ravi@example.com', party_id: 'p1' });
        assert.equal(created.party_id, 'p1');
    });

    test('editing a customer cannot take another customer\'s email or GSTIN, and rejects a bad mobile', async () => {
        tables.customers = [
            { id: 'c1', company_id: 'co1', name: 'A', mobile: '9000000001', email: 'a@example.com', gstin: null, is_deleted: false },
            { id: 'c2', company_id: 'co1', name: 'B', mobile: '9000000002', email: 'b@example.com', gstin: null, is_deleted: false },
        ];
        await REJECTS(() => updateCustomerRow('c2', { email: 'A@example.com' }), 409, /same email/);
        await REJECTS(() => updateCustomerRow('c2', { mobile: '+91 9000000002' }), 400, /10 digits/);
        const ok = await updateCustomerRow('c2', { name: 'B2', gstin: '29ABCDE1234F1Z5' });
        assert.equal(ok.gst_state_code, '29');
    });
});

// ─── Legacy suppliers ───────────────────────────────────────────────────────────────────────────────────────────────
describe('legacy supplier records', () => {
    test('an exact name is a duplicate, a name that merely contains another is not, and mobile is not an identity', async () => {
        tables.suppliers = [{ id: 's1', company_id: 'co1', name: 'Sri Cements', mobile: '9876543210', gstin: null }];
        await REJECTS(() => createSupplierForCompany('co1', { name: 'sri cements', mobile: '9000000009' }), 409, /same name/);
        const shorter = await createSupplierForCompany('co1', { name: 'Sri', mobile: '9876543210' });
        assert.equal(shorter.name, 'Sri');
    });
});

// ─── Investors on a project ─────────────────────────────────────────────────────────────────────────────────────────
describe('project investors', () => {
    const seed = (investors: Row[] = []) => {
        tables.projects = [{ id: 'pr1', company_id: 'co1' }];
        tables.parties = [{ id: 'party1', company_id: 'co1', is_investor: true, is_active: true, is_deleted: false }];
        tables.investors = [];
        tables.project_investors = investors;
    };
    const holder = (extra: Row = {}) => ({ id: 'pi1', project_id: 'pr1', company_id: 'co1', party_id: null, name: 'Existing', email: null, phone: null, investment_percentage: 60, is_active: true, ...extra });

    test('a share over 100% is rejected before anything is saved', async () => {
        seed();
        await REJECTS(() => createProjectInvestorForProject('pr1', 'co1', { name: 'Big', investmentPercentage: 101 }, 'u1'), 400, /between 0 and 100/);
        assert.equal(tables.project_investors.length, 0);
    });

    test('active shares may not add up to more than 100%', async () => {
        seed([holder()]);
        await REJECTS(() => createProjectInvestorForProject('pr1', 'co1', { name: 'New', investmentPercentage: 45 }, 'u1'), 400, /more than 100%/);
        const ok = await createProjectInvestorForProject('pr1', 'co1', { name: 'New', investmentPercentage: 40 }, 'u1');
        assert.equal(Number(ok.investment_percentage), 40);
    });

    test('an inactive share does not count towards the total', async () => {
        seed([holder({ is_active: false })]);
        const ok = await createProjectInvestorForProject('pr1', 'co1', { name: 'New', investmentPercentage: 90 }, 'u1');
        assert.equal(Number(ok.investment_percentage), 90);
    });

    test('re-adding a removed investor contact brings the old row back instead of inserting', async () => {
        seed([holder({ id: 'pi-old', party_id: 'party1', is_active: false, investment_percentage: 10 })]);
        const restored = await createProjectInvestorForProject('pr1', 'co1', { name: 'Back', partyId: 'party1', investmentPercentage: 20 }, 'u1');
        assert.equal(restored.id, 'pi-old');
        assert.equal(restored.is_active, true);
        assert.equal(Number(restored.investment_percentage), 20);
        assert.equal(tables.project_investors.length, 1);
    });

    test('an already active investor contact is still a conflict', async () => {
        seed([holder({ party_id: 'party1' })]);
        await REJECTS(() => createProjectInvestorForProject('pr1', 'co1', { name: 'Dup', partyId: 'party1' }, 'u1'), 409, /already attached/);
    });

    test('an invalid email or phone is rejected on create', async () => {
        seed();
        await REJECTS(() => createProjectInvestorForProject('pr1', 'co1', { name: 'X', partyId: 'party1', email: 'not-an-email' }, 'u1'), 400, /email/i);
        await REJECTS(() => createProjectInvestorForProject('pr1', 'co1', { name: 'X', partyId: 'party1', phone: '12345' }, 'u1'), 400, /10 digits/);
    });

    test('editing a share checks the project total, excluding the row itself', async () => {
        seed([holder({ investment_percentage: 60 }), holder({ id: 'pi2', name: 'Second', investment_percentage: 30 })]);
        await REJECTS(() => updateProjectInvestorRow('pi2', 'co1', { investmentPercentage: 45 }), 400, /more than 100%/);
        const ok = await updateProjectInvestorRow('pi2', 'co1', { investmentPercentage: 40 });
        assert.equal(Number(ok.investment_percentage), 40);
        await REJECTS(() => updateProjectInvestorRow('pi2', 'co1', { investmentPercentage: 120 }), 400, /between 0 and 100/);
    });

    test('contact details are validated only when they change', async () => {
        seed([holder({ phone: '+91-legacy', email: 'old@example.com' })]);
        const same = await updateProjectInvestorRow('pi1', 'co1', { phone: '+91-legacy', email: 'old@example.com', canViewFinancials: true });
        assert.equal(same.can_view_financials, true);
        await REJECTS(() => updateProjectInvestorRow('pi1', 'co1', { phone: '12345' }), 400, /10 digits/);
        await REJECTS(() => updateProjectInvestorRow('pi1', 'co1', { email: 'bad' }), 400, /email/i);
    });
});

describe('unique index violations from a simultaneous save', () => {
    test('an email or GSTIN violation becomes the same 409 the duplicate check gives', () => {
        const email = uniqueViolationToConflict({ code: '23505', constraint: 'idx_parties_company_email_unique' }, 'contact');
        assert.equal(email?.statusCode, 409);
        assert.match(String(email?.message), /same email/);
        const gstin = uniqueViolationToConflict({ code: '23505', constraint: 'idx_customers_company_gstin_unlinked_unique' }, 'customer');
        assert.equal(gstin?.statusCode, 409);
        assert.match(String(gstin?.message), /same GSTIN/);
    });
    test('other errors and other unique constraints are left to the caller', () => {
        assert.equal(uniqueViolationToConflict({ code: '23505', constraint: 'idx_customers_company_party_unique' }, 'customer'), null);
        assert.equal(uniqueViolationToConflict({ code: '42P01', constraint: 'idx_email' }, 'contact'), null);
        assert.equal(uniqueViolationToConflict(null, 'contact'), null);
    });
});
