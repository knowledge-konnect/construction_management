import ConfirmDialog from '@/components/ConfirmDialog';
import InviteLinkModal, { type PortalInvite } from '@/components/projects/InviteLinkModal';
import { AppButton, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { Field, Select, TextInput } from '@/components/ui/Form';
import RowMenu from '@/components/ui/RowMenu';
import { useToast } from '@/context/ToastContext';
import { mobileDigits } from '@/lib/contactMatch';
import { investorAccessStatus } from '@/lib/investorStatus';
import { listFlatBillings } from '@/services/flatBilling.service';
import { createPartyResult, listParties, updatePartyResult, type PartyRecord } from '@/services/party.service';
import type { ProjectRecord } from '@/services/project.service';
import {
    createProjectClientAccessResult,
    createProjectInvestorResult,
    inviteProjectInvestor,
    listProjectClientAccess,
    listProjectInvestors,
    revokeProjectClientAccessResult,
    revokeProjectInvestorAccess,
    type ProjectClientAccessRecord,
    type ProjectInvestorRecord,
} from '@/services/projectCost.service';
import { Ban, Link2, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

const NEW = 'new';
type Kind = 'customer' | 'investor';
type Form = { kind: Kind; people: PartyRecord[]; personId: string; fixed: boolean; name: string; mobile: string; email: string };
const clientStatus = {
    accepted: { label: 'Accepted', tone: 'success' },
    pending: { label: 'Invited', tone: 'info' },
    expired: { label: 'Invite expired', tone: 'warning' },
    revoked: { label: 'Access removed', tone: 'warning' },
} as const;

/** Who outside the company can open this project, and the way to invite them from here. */
export default function ProjectPeopleCard({ project }: { project: ProjectRecord }) {
    const { push } = useToast();
    const navigate = useNavigate();
    const [clients, setClients] = useState<ProjectClientAccessRecord[]>([]);
    const [investors, setInvestors] = useState<ProjectInvestorRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [form, setForm] = useState<Form | null>(null);
    const [invite, setInvite] = useState<PortalInvite | null>(null);
    const [removing, setRemoving] = useState<{ kind: Kind; id: string; label: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [needsBooking, setNeedsBooking] = useState(false);
    const isApartment = project.businessModel === 'property_development';
    const customer = project.customer ?? null;

    const load = useCallback(async () => {
        const [clientRows, investorRows] = await Promise.all([listProjectClientAccess(project.id), listProjectInvestors(project.id)]);
        setClients(clientRows.filter((row) => row.invitationStatus !== 'revoked'));
        setInvestors(investorRows.filter((row) => row.isActive));
        setLoading(false);
    }, [project.id]);
    useEffect(() => void load(), [load]);

    const openForm = async (kind: Kind) => {
        setBusy(true);
        const all = await listParties(undefined, kind, '', { activeOnly: true });
        setBusy(false);
        // A house has one customer, so only that customer can be invited. An apartment has many buyers, each with a booking.
        const phones = kind === 'customer' && isApartment ? new Set((await listFlatBillings(project.companyId, project.id)).filter((one) => one.bookingStatus !== 'Cancelled').map((one) => mobileDigits(one.buyerPhone))) : null;
        const own = kind !== 'customer' ? all : phones ? all.filter((party) => phones.has(mobileDigits(party.mobile))) : all.filter((party) => party.id === customer?.partyId);
        if (kind === 'customer' && own.length === 0) {
            if (isApartment) setNeedsBooking(true);
            else push('error', 'Save this customer once in Customers, then invite again.');
            return;
        }
        const fixed = kind === 'customer' && !isApartment;
        const first = fixed ? own[0] : null;
        setForm({ kind, people: own, fixed, personId: first?.id ?? (kind === 'investor' && own.length === 0 ? NEW : ''), name: first?.name ?? '', mobile: first?.mobile ?? '', email: first?.email ?? '' });
    };

    const choose = (personId: string) => setForm((current) => {
        if (!current) return current;
        const person = current.people.find((party) => party.id === personId);
        return { ...current, personId, name: person?.name ?? '', mobile: person?.mobile ?? '', email: person?.email ?? '' };
    });

    const inviteInvestor = async (row: ProjectInvestorRecord, mobile = '') => {
        const result = await inviteProjectInvestor(row.id);
        if (!result.ok) return push('error', result.error);
        setInvite({ name: row.name, email: row.email ?? '', mobile, ...result.data, what: 'follow your investment' });
    };

    const giveAccess = async (email: string, name: string, mobile: string) => {
        const result = await createProjectClientAccessResult({ projectId: project.id, email });
        if (!result.ok) {
            push('error', result.error);
            return false;
        }
        if (result.data.invitation) setInvite({ name, email, mobile, ...result.data.invitation, what: 'see your project' });
        else push('success', `${name} can now see this project.`);
        return true;
    };

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!form || busy) return;
        const email = form.email.trim().toLowerCase();
        const name = form.name.trim();
        if (!form.personId || !name || !email) return push('error', 'Enter the name and email.');
        setBusy(true);
        try {
            // The invitation goes to the email of the contact, so save a new person or a missing email first
            const known = form.people.find((party) => party.id === form.personId);
            if (!known) {
                const saved = await createPartyResult({ name, email, mobile: form.mobile.trim() || null, isCustomer: false, isSupplier: false, isInvestor: true, partyType: 'investor' });
                if (!saved.ok) return push('error', saved.error);
                setForm({ ...form, people: [...form.people, saved.data], personId: saved.data.id });
            } else if (known.email.trim().toLowerCase() !== email) {
                const saved = await updatePartyResult(known.id, { email });
                if (!saved.ok) return push('error', saved.error);
                setForm({ ...form, people: form.people.map((party) => (party.id === known.id ? saved.data : party)) });
            }
            if (form.kind === 'customer') {
                if (!(await giveAccess(email, name, form.mobile))) return;
            } else {
                const existing = investors.find((row) => row.email?.toLowerCase() === email);
                const row = existing ? { ok: true as const, data: existing } : await createProjectInvestorResult({
                    projectId: project.id, userId: null, name, email, phone: form.mobile.trim() || null, investmentPercentage: null,
                    canViewFinancials: false, canApprovePayments: false, canViewClientReceipts: false, isActive: true,
                });
                if (!row.ok) return push('error', row.error);
                await inviteInvestor(row.data, form.mobile);
            }
            setForm(null);
            await load();
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (!removing) return;
        const { kind, id } = removing;
        setRemoving(null);
        const result = kind === 'customer' ? await revokeProjectClientAccessResult(id) : await revokeProjectInvestorAccess(id);
        if (!result.ok) return push('error', result.error);
        push('success', 'Access removed.');
        await load();
    };

    const people = [
        ...clients.map((row) => ({
            key: row.id, kind: 'customer' as Kind, id: row.id, name: row.email === customer?.email?.toLowerCase() ? customer.name : row.email, role: 'Customer',
            status: clientStatus[row.invitationStatus], again: row.invitationStatus !== 'accepted',
            send: () => void giveAccess(row.email, customer?.name ?? row.email, customer?.mobile ?? '').then(load),
        })),
        ...investors.map((row) => ({
            key: row.id, kind: 'investor' as Kind, id: row.id, name: row.name, role: 'Investor',
            status: investorAccessStatus(row), again: row.invitationStatus !== 'accepted',
            send: () => void inviteInvestor(row, row.phone ?? '').then(load),
        })),
    ];
    const canInviteCustomer = isApartment || (!!customer && clients.length === 0);

    return (
        <PremiumCard className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-base font-semibold text-[var(--text)]">Who can see this project</h2>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">They see the work, the photos and papers you share, and their own payments. Never your costs.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {canInviteCustomer ? <AppButton variant="secondary" disabled={busy} onClick={() => void openForm('customer')}><UserPlus className="h-4 w-4" /> Invite customer</AppButton> : null}
                    <AppButton variant="secondary" disabled={busy} onClick={() => void openForm('investor')}><UserPlus className="h-4 w-4" /> Invite investor</AppButton>
                </div>
            </div>

            {!loading && people.length > 0 ? (
                <ul className="mt-3 divide-y divide-[var(--border)]">
                    {people.map((person) => (
                        <li key={person.key} className="flex items-center gap-3 py-2.5 last:pb-0">
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium text-[var(--text)]">{person.name}</p>
                                <p className="text-xs text-[var(--text-muted)]">{person.role}</p>
                            </div>
                            <StatusPill label={person.status.label} tone={person.status.tone} />
                            <RowMenu
                                label={`More actions for ${person.name}`}
                                items={[
                                    ...(person.again ? [{ label: 'Get a new link', icon: <Link2 className="h-4 w-4" />, onSelect: person.send }] : []),
                                    { label: 'Remove access', icon: <Ban className="h-4 w-4" />, danger: true, onSelect: () => setRemoving({ kind: person.kind, id: person.id, label: person.name }) },
                                ]}
                            />
                        </li>
                    ))}
                </ul>
            ) : null}
            {!loading && !isApartment && !customer ? (
                <p className="mt-3 text-sm text-[var(--text-secondary)]">This project has no customer yet. <Link className="font-medium text-[var(--primary-fg)] underline" to={`/projects/${project.id}/edit`}>Add the customer</Link> to invite them.</p>
            ) : null}

            {needsBooking ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3">
                    <p className="text-sm text-[var(--text)]">A buyer can be invited after a flat is booked for them.</p>
                    <AppButton onClick={() => navigate('/flat-billing/new', { state: { newProjectId: project.id } })}>Book a flat</AppButton>
                </div>
            ) : null}

            {form ? (
                <Modal title={form.kind === 'customer' ? 'Invite the customer' : 'Invite an investor'} onClose={() => setForm(null)} size="md">
                    <form onSubmit={(event) => void submit(event)} className="space-y-4">
                        {form.fixed ? null : (
                            <Field label={form.kind === 'customer' ? 'Buyer' : 'Investor'} required>
                                <Select value={form.personId} onChange={(event) => choose(event.target.value)}>
                                    <option value="">Choose</option>
                                    {form.people.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}
                                    {form.kind === 'investor' ? <option value={NEW}>Add a new investor</option> : null}
                                </Select>
                            </Field>
                        )}
                        {form.personId === NEW ? (
                            <>
                                <Field label="Name" required><TextInput value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
                                <Field label="Mobile"><TextInput inputMode="numeric" value={form.mobile} onChange={(event) => setForm({ ...form, mobile: event.target.value })} /></Field>
                            </>
                        ) : form.fixed ? <p className="text-base font-semibold text-[var(--text)]">{form.name}</p> : null}
                        {form.personId ? (
                            <Field label="Email" required description="They sign in with this email."><TextInput type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></Field>
                        ) : null}
                        <p className="text-sm text-[var(--text-secondary)]">You get a link to send on WhatsApp.</p>
                        <div className="flex justify-end gap-2">
                            <AppButton variant="secondary" onClick={() => setForm(null)}>Cancel</AppButton>
                            <AppButton type="submit" loading={busy} loadingText="Making the link…" disabled={!form.personId}>Invite</AppButton>
                        </div>
                    </form>
                </Modal>
            ) : null}
            {invite ? <InviteLinkModal invite={invite} onClose={() => setInvite(null)} /> : null}
            <ConfirmDialog
                open={!!removing}
                title="Remove access?"
                message={`${removing?.label} can no longer open ${project.name}. You can invite them again later.`}
                danger
                confirmLabel="Remove access"
                onConfirm={() => void remove()}
                onCancel={() => setRemoving(null)}
            />
        </PremiumCard>
    );
}
