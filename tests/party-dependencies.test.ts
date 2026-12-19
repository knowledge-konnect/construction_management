import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { supabaseAdmin } from '../server/src/auth.ts';
import { deleteCustomerRow } from '../server/src/customers.ts';
import { deletePartyRow, updatePartyRow } from '../server/src/parties.ts';
import { getPartyUsage } from '../server/src/partyDependencies.ts';
import { deleteSupplierRow } from '../server/src/suppliers.ts';
import { createFakeDb, type Row } from './fake-supabase.ts';

const original = (supabaseAdmin as any).from;
let db = createFakeDb();
const t = () => db.state.tables;

beforeEach(() => {
    db = createFakeDb();
    (supabaseAdmin as any).from = db.from;
    t().parties = [{ id: 'p1', company_id: 'co1', name: 'Acme Infra', is_customer: true, is_supplier: true, is_investor: true, is_active: true, is_deleted: false }];
    t().customers = [{ id: 'c1', company_id: 'co1', party_id: 'p1', name: 'Acme Infra', is_deleted: false }];
    for (const table of ['invoices', 'project_receipts', 'documents', 'projects', 'purchase_orders', 'material_receipts', 'project_expenses', 'project_investors', 'project_investor_contributions', 'suppliers']) t()[table] = [];
});
afterEach(() => { (supabaseAdmin as any).from = original; });

const REJECTS = (fn: () => Promise<unknown>, status: number, message: RegExp) =>
    assert.rejects(fn(), (err: any) => { assert.equal(err.statusCode, status); assert.match(err.message, message); return true; });

describe('deleting a contact', () => {
    test('an unused contact is deleted together with its linked customer record', async () => {
        await deletePartyRow('p1', 'u1');
        assert.equal(t().parties[0].is_deleted, true);
        assert.equal(t().parties[0].deleted_by, 'u1');
        assert.equal(t().customers[0].is_deleted, true);
        assert.equal(t().customers[0].deleted_by, 'u1');
    });

    test('invoices block the delete and nothing is changed', async () => {
        t().invoices = [{ id: 'i1', company_id: 'co1', customer_id: 'c1', status: 'Issued' }, { id: 'i2', company_id: 'co1', customer_id: 'c1', status: 'Draft' }];
        await REJECTS(() => deletePartyRow('p1', 'u1'), 409, /2 invoices/);
        assert.equal(t().parties[0].is_deleted, false);
        assert.equal(t().customers[0].is_deleted, false);
    });

    test('cancelled invoices, voided receipts and deleted documents do not block', async () => {
        t().invoices = [{ id: 'i1', company_id: 'co1', customer_id: 'c1', status: 'Cancelled' }];
        t().project_receipts = [{ id: 'r1', company_id: 'co1', customer_id: 'c1', voided_at: '2026-01-01' }];
        t().documents = [{ id: 'd1', company_id: 'co1', customer_id: 'c1', is_deleted: true }];
        await deletePartyRow('p1', 'u1');
        assert.equal(t().parties[0].is_deleted, true);
    });

    test('receipts, quotations and bookings, and projects each block, and the message names them all', async () => {
        t().project_receipts = [{ id: 'r1', company_id: 'co1', customer_id: 'c1', voided_at: null }];
        t().documents = [{ id: 'd1', company_id: 'co1', customer_id: 'c1', is_deleted: false }];
        t().projects = [{ id: 'pr1', company_id: 'co1', customer_id: 'c1', deleted_at: null }];
        await REJECTS(() => deletePartyRow('p1', 'u1'), 409, /1 receipt, 1 quotation or booking, 1 project\b/);
    });

    test('supplier use blocks: purchase orders, material receipts, expenses', async () => {
        t().purchase_orders = [{ id: 'po1', company_id: 'co1', supplier_party_id: 'p1', status: 'approved' }, { id: 'po2', company_id: 'co1', supplier_party_id: 'p1', status: 'cancelled' }];
        t().material_receipts = [{ id: 'm1', company_id: 'co1', supplier_party_id: 'p1', status: 'accepted' }];
        t().project_expenses = [{ id: 'e1', company_id: 'co1', party_id: 'p1', voided_at: null, status: 'unpaid' }, { id: 'e2', company_id: 'co1', party_id: 'p1', voided_at: '2026-01-01', status: 'void' }];
        await REJECTS(() => deletePartyRow('p1', 'u1'), 409, /1 purchase order, 1 material receipt, 1 expense or supplier bill/);
    });

    test('an active investment or a landowner role blocks; an inactive investment does not', async () => {
        t().project_investors = [{ id: 'pi1', company_id: 'co1', party_id: 'p1', is_active: false }];
        await deletePartyRow('p1', 'u1');
        assert.equal(t().parties[0].is_deleted, true);

        t().parties[0].is_deleted = false;
        t().project_investors[0].is_active = true;
        await REJECTS(() => deletePartyRow('p1', 'u1'), 409, /1 active project investment/);

        t().project_investors = [];
        t().projects = [{ id: 'pr1', company_id: 'co1', landowner_party_id: 'p1', deleted_at: null }];
        await REJECTS(() => deletePartyRow('p1', 'u1'), 409, /1 project as landowner/);
    });

    test('records of another company never count', async () => {
        t().invoices = [{ id: 'i1', company_id: 'co2', customer_id: 'c1', status: 'Issued' }];
        await deletePartyRow('p1', 'u1');
        assert.equal(t().parties[0].is_deleted, true);
    });

    test('the message points to marking the contact inactive', async () => {
        t().invoices = [{ id: 'i1', company_id: 'co1', customer_id: 'c1', status: 'Issued' }];
        await REJECTS(() => deletePartyRow('p1', 'u1'), 409, /mark the contact inactive/);
    });

    test('a missing contact is a 404', async () => {
        await REJECTS(() => deletePartyRow('nope', 'u1'), 404, /not found/);
    });
});

describe('removing a role', () => {
    test('is blocked while records use that role, and allowed for roles that are unused', async () => {
        t().purchase_orders = [{ id: 'po1', company_id: 'co1', supplier_party_id: 'p1', status: 'draft' }];
        await REJECTS(() => updatePartyRow('p1', { is_customer: true, is_supplier: false, is_investor: true }), 409, /supplier role.*1 purchase order/);
        assert.equal(t().parties[0].is_supplier, true);

        const saved = await updatePartyRow('p1', { is_customer: false, is_supplier: true, is_investor: true });
        assert.equal(saved.is_customer, false);
    });

    test('adding a role, keeping roles, and marking inactive are never blocked', async () => {
        t().invoices = [{ id: 'i1', company_id: 'co1', customer_id: 'c1', status: 'Issued' }];
        t().purchase_orders = [{ id: 'po1', company_id: 'co1', supplier_party_id: 'p1', status: 'draft' }];
        const kept = await updatePartyRow('p1', { is_customer: true, is_supplier: true, is_investor: true, notes: 'ok' });
        assert.equal(kept.notes, 'ok');
        const inactive = await updatePartyRow('p1', { is_active: false });
        assert.equal(inactive.is_active, false);
    });

    test('usage can be limited to the roles being removed', async () => {
        t().invoices = [{ id: 'i1', company_id: 'co1', customer_id: 'c1', status: 'Issued' }];
        assert.deepEqual(await getPartyUsage('co1', 'p1', ['supplier']), []);
        assert.equal((await getPartyUsage('co1', 'p1', ['customer']))[0].count, 1);
    });
});

describe('deleting a finance customer or a legacy supplier', () => {
    test('a customer with live records is refused, an unused one is soft-deleted', async () => {
        t().customers = [{ id: 'c1', company_id: 'co1', party_id: null, name: 'Ravi', is_deleted: false }];
        t().invoices = [{ id: 'i1', company_id: 'co1', customer_id: 'c1', status: 'Issued' }];
        await REJECTS(() => deleteCustomerRow('c1', 'u1'), 409, /1 invoice\b/);
        t().invoices = [];
        await deleteCustomerRow('c1', 'u1');
        assert.equal(t().customers[0].is_deleted, true);
    });

    test('a legacy supplier used by an expense is refused, an unused one is removed', async () => {
        t().suppliers = [{ id: 's1', company_id: 'co1', name: 'Sri Cements' }];
        t().project_expenses = [{ id: 'e1', company_id: 'co1', supplier_id: 's1', voided_at: null, status: 'unpaid' }];
        await REJECTS(() => deleteSupplierRow('s1'), 409, /1 expense or supplier bill/);
        assert.equal(t().suppliers.length, 1);
        t().project_expenses = [];
        await deleteSupplierRow('s1');
        assert.equal(t().suppliers.length, 0);
    });
});

describe('investor history is preserved', () => {
    const investment = (extra: Row = {}) => ({ id: 'pi1', company_id: 'co1', party_id: 'p1', is_active: false, ...extra });

    test('a removed investor with contributions keeps the contact from being deleted', async () => {
        t().project_investors = [investment()];
        t().project_investor_contributions = [{ id: 'k1', company_id: 'co1', project_investor_id: 'pi1', voided_at: null }];
        await REJECTS(() => deletePartyRow('p1', 'u1'), 409, /1 investor contribution on record/);
        assert.equal(t().parties[0].is_deleted, false);
        assert.equal(t().customers[0].is_deleted, false);
    });

    test('voided contributions are still history and still block', async () => {
        t().project_investors = [investment()];
        t().project_investor_contributions = [{ id: 'k1', company_id: 'co1', project_investor_id: 'pi1', voided_at: '2026-02-01' }];
        await REJECTS(() => deletePartyRow('p1', 'u1'), 409, /investor contribution/);
    });

    test('the investor role cannot be removed while contributions exist, but other roles can', async () => {
        t().project_investors = [investment()];
        t().project_investor_contributions = [{ id: 'k1', company_id: 'co1', project_investor_id: 'pi1', voided_at: null }, { id: 'k2', company_id: 'co1', project_investor_id: 'pi1', voided_at: null }];
        await REJECTS(() => updatePartyRow('p1', { is_customer: true, is_supplier: true, is_investor: false }), 409, /investor role.*2 investor contributions on record/);
        assert.equal(t().parties[0].is_investor, true);
        const saved = await updatePartyRow('p1', { is_customer: false, is_supplier: true, is_investor: true });
        assert.equal(saved.is_customer, false);
    });

    test('an inactive investor with no contributions, and other companies\' contributions, do not block', async () => {
        t().project_investors = [investment()];
        t().project_investor_contributions = [{ id: 'k1', company_id: 'co2', project_investor_id: 'pi1', voided_at: null }];
        await deletePartyRow('p1', 'u1');
        assert.equal(t().parties[0].is_deleted, true);
    });

    test('nothing is changed when the delete is refused: investor rows and contributions stay as they were', async () => {
        t().project_investors = [investment({ is_active: true })];
        t().project_investor_contributions = [{ id: 'k1', company_id: 'co1', project_investor_id: 'pi1', voided_at: null }];
        await assert.rejects(deletePartyRow('p1', 'u1'));
        assert.equal(t().project_investors.length, 1);
        assert.equal(t().project_investor_contributions.length, 1);
        assert.equal(t().project_investors[0].party_id, 'p1');
    });
});
