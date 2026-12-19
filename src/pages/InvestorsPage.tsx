import ConfirmDialog from '@/components/ConfirmDialog';
import DataTable, { CellStack, CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import { AppButton, Modal, PageHeader } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import { Checkbox, Field, Select, TextInput } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { INDIAN_STATES } from '@/lib/constants';
import { formatDate, isValidEmail, isValidMobile, isValidPincode } from '@/lib/utils';
import {
    createPartyResult,
    deletePartyResult,
    listParties,
    roleFlagsForPage,
    updatePartyResult,
    type PartyRecord,
} from '@/services/party.service';
import { Building2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

type ContactPrimaryRole = 'customer' | 'supplier' | 'investor';

const EMPTY_FORM = {
    name: '',
    entityType: 'person' as 'person' | 'business',
    primaryRole: 'investor' as ContactPrimaryRole,
  isActive: true,
    email: '',
    mobile: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    gstin: '',
    contactPersonName: '',
    notes: '',
};

const PARTY_PAGE_SIZE = 10;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// Investor contacts are limited to owners and admins on the server, so staff get a notice instead of an empty page.
export default function InvestorsPage() {
  const { company } = useCompany();
  if (company?.callerRole !== 'owner' && company?.callerRole !== 'admin') {
    return (
      <div className="space-y-6">
        <PageHeader title="Investors" description="Investor contacts are visible to company owners and admins only." />
      </div>
    );
  }
  return <InvestorsPageContent />;
}

function InvestorsPageContent() {
    const { push } = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [parties, setParties] = useState<PartyRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState(searchParams.get('search') ?? '');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [showForm, setShowForm] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [page, setPage] = useState(1);

    const currentRole: ContactPrimaryRole = 'investor';

    const refresh = async () => {
        setLoading(true);
        setParties(await listParties(undefined, 'investor', search));
        setLoading(false);
    };

    useEffect(() => { void refresh(); }, [search]);

    useEffect(() => {
        setSearch(searchParams.get('search') ?? '');
    }, [searchParams]);

    const handleSearchChange = (value: string) => {
        setSearch(value);
        if (value.trim()) {
            setSearchParams({ search: value.trim() }, { replace: true });
            return;
        }
        setSearchParams({}, { replace: true });
    };

    const filtered = useMemo(() => {
        const term = search.trim().toLowerCase();
        return parties.filter((party) => {
            if (!party.isInvestor) return false;
            if (!term) return true;
            return (
                party.name.toLowerCase().includes(term) ||
                (party.mobile ?? '').toLowerCase().includes(term) ||
                (party.email ?? '').toLowerCase().includes(term) ||
                (party.gstin ?? '').toLowerCase().includes(term)
            );
        });
    }, [parties, search]);


    useEffect(() => {
        const totalPages = Math.max(1, Math.ceil(filtered.length / PARTY_PAGE_SIZE));
        if (page > totalPages) setPage(totalPages);
    }, [filtered.length, page]);

    const openCreate = () => {
        setEditingId(null);
        setForm({ ...EMPTY_FORM, primaryRole: currentRole });
        setShowForm(true);
    };

    const openEdit = (party: PartyRecord) => {
        setEditingId(party.id);
        setForm({
            name: party.name,
            entityType: party.entityType,
            primaryRole: currentRole,
            isActive: party.isActive,
            email: party.email,
            mobile: party.mobile,
            address: party.address,
            city: party.city ?? '',
            state: party.state ?? '',
            pincode: party.pincode ?? '',
            gstin: party.gstin ?? '',
            contactPersonName: party.contactPersonName ?? '',
            notes: party.notes ?? '',
        });
        setShowForm(true);
    };

    const closeForm = () => {
        setShowForm(false);
        setEditingId(null);
        setForm(EMPTY_FORM);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const normalizedName = form.name.trim();
        const normalizedEmail = form.email.trim();
        const normalizedMobile = form.mobile.trim();
        const normalizedAddress = form.address.trim();
        const normalizedCity = form.city.trim();
        const normalizedState = form.state.trim();
        const normalizedPincode = form.pincode.trim();
        const normalizedGstin = form.gstin.trim().toUpperCase();
        const normalizedContactPerson = form.contactPersonName.trim();
        const normalizedNotes = form.notes.trim();

        if (!normalizedName) {
            push('error', 'Investor name is required.');
            return;
        }
        if (normalizedEmail && !isValidEmail(normalizedEmail)) {
            push('error', 'Enter a valid email address.');
            return;
        }
        if (normalizedMobile && !isValidMobile(normalizedMobile)) {
            push('error', 'Enter a valid 10-digit mobile number.');
            return;
        }
        if (normalizedPincode && !isValidPincode(normalizedPincode)) {
            push('error', 'Enter a valid 6-digit PIN code.');
            return;
        }
        if (normalizedGstin && !GSTIN_REGEX.test(normalizedGstin)) {
            push('error', 'Enter a valid GSTIN.');
            return;
        }

        const payload = {
            name: normalizedName,
            entityType: form.entityType,
            contactPersonName: normalizedContactPerson || null,
            partyType: currentRole,
            ...roleFlagsForPage('investor', parties.find((candidate) => candidate.id === editingId)),
            email: normalizedEmail,
            mobile: normalizedMobile,
            address: normalizedAddress,
            city: normalizedCity,
            state: normalizedState,
            pincode: normalizedPincode,
            gstin: normalizedGstin,
            notes: normalizedNotes,
            isActive: form.isActive,
        };

        setIsSubmitting(true);
        const result = editingId ? await updatePartyResult(editingId, payload) : await createPartyResult(payload);
        setIsSubmitting(false);

        if (!result.ok) {
            push('error', result.error || (editingId
                ? 'We could not update this investor right now. Please review the details and try again.'
                : 'We could not create this investor right now. Please review the details and try again.'));
            return;
        }

        push('success', editingId ? 'Investor details updated successfully.' : 'Investor created successfully.');
        closeForm();
        void refresh();
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        const deleteResult = await deletePartyResult(deleteId);
        const ok = deleteResult.ok;
        setDeleteId(null);
        if (ok) {
            push('success', 'Investor deleted successfully.');
            void refresh();
        } else {
            push('error', deleteResult.error || 'We could not delete this investor right now. Please try again.');
        }
    };


    const columns: Column<PartyRecord>[] = [
        {
            key: 'name',
            header: 'Name',
            sortValue: (p) => p.name,
            cell: (p) => <CellStack title={p.name} subtitle={p.entityType === 'business' ? 'Business' : 'Person'} />,
        },
        {
            key: 'contact',
            header: 'Contact',
            cell: (p) => <CellStack title={p.mobile || '—'} subtitle={p.email} />,
        },
        {
            key: 'location',
            header: 'Location',
            sortValue: (p) => [p.city, p.state].filter(Boolean).join(', ') || null,
            cell: (p) => <CellText>{[p.city, p.state].filter(Boolean).join(', ')}</CellText>,
        },
        {
            key: 'added',
            header: 'Added',
            sortValue: (p) => Date.parse(p.createdAt) || null,
            cell: (p) => <CellText>{formatDate(p.createdAt)}</CellText>,
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (p) => (
                <RowActions>
                    <RowActionButton label="Edit investor" icon={<Pencil className="h-4 w-4" />} onClick={() => openEdit(p)} />
                    <RowActionButton label="Delete investor" tone="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleteId(p.id)} />
                </RowActions>
            ),
        },
    ];

    return (
        <div className="space-y-6">
            <PageHeader
                title="Investors"
                description="Manage investor records and keep funding relationships organised by project and contact history."
                actions={!showForm ? (
                    <AppButton onClick={openCreate}>
                        <Plus className="h-4 w-4" />
                        Add Investor
                    </AppButton>
                ) : undefined}
            />

            <div className="flex justify-end">
                <div className="w-full max-w-sm">
                    <label className="relative block">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]" />
                        <input
                            value={search}
                            onChange={(e) => handleSearchChange(e.target.value)}
                            placeholder="Search investors by name, mobile or email"
                            className="w-full rounded-xl border border-[var(--border-strong)] bg-white py-2.5 pl-9 pr-3 text-sm text-[var(--text)] placeholder-slate-400 focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
                        />
                    </label>
                </div>
            </div>

            {showForm && (
                <Modal eyebrow="Investor" title={editingId ? 'Edit investor' : 'Add investor'} onClose={closeForm} size="xl">
                    <form onSubmit={handleSubmit} className="space-y-5">
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <Field label={form.entityType === 'business' ? 'Business Name' : 'Investor Name'} required>
                                <TextInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={form.entityType === 'business' ? 'Business or company name' : 'Investor name'} required />
                            </Field>
                            <Field label="Entity Type">
                                <Select value={form.entityType} onChange={(e) => setForm({ ...form, entityType: e.target.value as 'person' | 'business' })}>
                                    <option value="person">Person</option>
                                    <option value="business">Business</option>
                                </Select>
                            </Field>
                        </div>

                        {form.entityType === 'business' && (
                            <Field label="Contact Person">
                                <TextInput value={form.contactPersonName} onChange={(e) => setForm({ ...form, contactPersonName: e.target.value })} placeholder="Primary contact person" />
                            </Field>
                        )}

                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <Field label="Email Address">
                                <TextInput type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Optional" />
                            </Field>
                            <Field label="Mobile Number">
                                <TextInput type="tel" inputMode="numeric" maxLength={10} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} placeholder="Optional" />
                            </Field>
                            <Field label="GSTIN">
                                <TextInput value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} placeholder="Optional" />
                            </Field>
                            <Field label="PIN Code">
                                <TextInput value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} placeholder="Optional" />
                            </Field>
                            <Field label="Address" className="md:col-span-2">
                                <TextInput value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Optional" />
                            </Field>
                            <Field label="City">
                                <TextInput value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Optional" />
                            </Field>
                            <Field label="State">
                                <Select value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })}>
                                    <option value="">Select state</option>
                                    {INDIAN_STATES.map((state) => (
                                        <option key={state} value={state}>{state}</option>
                                    ))}
                                </Select>
                            </Field>
                        </div>

                        {editingId && (
                          <Checkbox
                            label="Active (inactive contacts cannot be picked on new records; use this instead of deleting one that is in use)"
                            checked={form.isActive}
                            onChange={(checked) => setForm({ ...form, isActive: checked })}
                          />
                        )}

                        <div className="flex justify-end gap-2 pt-2">
                            <AppButton variant="secondary" onClick={closeForm}>Cancel</AppButton>
                            <AppButton type="submit" disabled={isSubmitting}>
                                {isSubmitting ? 'Saving…' : editingId ? 'Save investor' : 'Add investor'}
                            </AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <DataTable
                caption="Investors"
                columns={columns}
                rows={filtered}
                rowKey={(party) => party.id}
                loading={loading}
                defaultSort={{ key: 'name', direction: 'asc' }}
                pagination={{ page, pageSize: PARTY_PAGE_SIZE, onPageChange: setPage }}
                empty={{
                    icon: <Building2 className="h-5 w-5" />,
                    title: parties.length === 0 ? 'No investors yet' : 'No investors match your search',
                    description: parties.length === 0 ? 'Create the first investor record and keep funding relationships organised.' : 'Try a different search term or add a new investor.',
                    action: parties.length === 0 ? <AppButton onClick={openCreate}>Add investor</AppButton> : undefined,
                }}
            />

            {deleteId && (
                <ConfirmDialog
                    open={Boolean(deleteId)}
                    title="Delete investor"
                    message="This will remove the investor record from the company directory."
                    onCancel={() => setDeleteId(null)}
                    onConfirm={handleDelete}
                    confirmLabel="Delete investor"
                    danger
                />
            )}
        </div>
    );
}

