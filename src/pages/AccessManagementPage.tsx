import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton, Modal, PageHeader, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { Field, Select, TextInput } from '@/components/ui/Form';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { listParties, type PartyRecord } from '@/services/party.service';
import { listProjects, type ProjectRecord } from '@/services/project.service';
import {
    createProjectClientAccessResult,
    createProjectInvestorResult,
    inviteProjectInvestor,
    deleteProjectInvestorResult,
    listProjectClientAccess,
    listProjectInvestors,
    revokeProjectClientAccessResult,
    type ProjectClientAccessRecord,
    type ProjectInvestorRecord,
} from '@/services/projectCost.service';
import { formatDate } from '@/lib/utils';
import { ShieldCheck, Trash2, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

const titleCaseStatus = (value?: string | null) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : '');

export default function AccessManagementPage() {
    const { push } = useToast();
    const { company } = useCompany();
    const canManage = company?.callerRole === 'owner' || company?.callerRole === 'admin';
    const accessRequestRef = useRef(0);
    const [canViewFinancials, setCanViewFinancials] = useState(false);
    const [canViewClientReceipts, setCanViewClientReceipts] = useState(false);
    const [pendingRevoke, setPendingRevoke] = useState<{ type: 'customer' | 'investor'; id: string; label: string } | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [projects, setProjects] = useState<ProjectRecord[]>([]);
    const [customerContacts, setCustomerContacts] = useState<PartyRecord[]>([]);
    const [investorContacts, setInvestorContacts] = useState<PartyRecord[]>([]);
    const [selectedProjectId, setSelectedProjectId] = useState('');
    const [accessType, setAccessType] = useState<'customer' | 'investor'>('customer');
    const [selectedPartyId, setSelectedPartyId] = useState('');
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [invite, setInvite] = useState<{ name: string; email: string; mobile: string; url: string; expiresAt: string; what: string } | null>(null);
    const [saving, setSaving] = useState(false);
    const [loadingProjects, setLoadingProjects] = useState(true);
    const [loadingAccess, setLoadingAccess] = useState(false);
    const [customerAccessRows, setCustomerAccessRows] = useState<ProjectClientAccessRecord[]>([]);
    const [investorAccessRows, setInvestorAccessRows] = useState<ProjectInvestorRecord[]>([]);

    const availableContacts = useMemo(
        () => (accessType === 'customer' ? customerContacts : investorContacts),
        [accessType, customerContacts, investorContacts],
    );

    const loadProjects = async () => {
        setLoadingProjects(true);
        const rows = await listProjects();
        setProjects(rows);
        if (!selectedProjectId && rows[0]?.id) {
            setSelectedProjectId(rows[0].id);
        }
        setLoadingProjects(false);
    };

    const loadParties = async () => {
        const [customers, investors] = await Promise.all([
            listParties(undefined, 'customer', '', { activeOnly: true }),
            listParties(undefined, 'investor', '', { activeOnly: true }),
        ]);

        setCustomerContacts(customers.filter((party) => party.isCustomer && party.isActive));
        setInvestorContacts(investors.filter((party) => party.isInvestor && party.isActive));
    };

    const loadProjectAccess = async (projectId: string) => {
        const requestId = ++accessRequestRef.current;
        if (!projectId) {
            setCustomerAccessRows([]);
            setInvestorAccessRows([]);
            return;
        }

        setLoadingAccess(true);
        setLoadError(null);
        try {
            const [customerRows, investorRows] = await Promise.all([
                listProjectClientAccess(projectId),
                listProjectInvestors(projectId),
            ]);
            if (requestId !== accessRequestRef.current) return;
            setCustomerAccessRows(customerRows.filter((row) => row.invitationStatus === 'pending' || row.invitationStatus === 'accepted'));
            setInvestorAccessRows(investorRows.filter((row) => row.isActive));
        } catch {
            if (requestId !== accessRequestRef.current) return;
            setLoadError('Could not load access for this project. Please try again.');
        } finally {
            if (requestId === accessRequestRef.current) setLoadingAccess(false);
        }
    };

    useEffect(() => {
        void loadProjects();
        void loadParties();
    }, []);

    useEffect(() => {
        if (!selectedProjectId) return;
        void loadProjectAccess(selectedProjectId);
    }, [selectedProjectId]);

    useEffect(() => {
        setSelectedPartyId('');
        setName('');
        setEmail('');
        setCanViewFinancials(false);
        setCanViewClientReceipts(false);
    }, [selectedProjectId, accessType]);

    const handleContactSelect = (partyId: string) => {
        const target = availableContacts.find((party) => party.id === partyId);
        setSelectedPartyId(partyId);
        setName(target?.name ?? '');
        setEmail(target?.email ?? '');
    };

    const showInvite = (link: { token: string; expiresAt: string }, what: string) => {
        const contact = availableContacts.find((party) => party.id === selectedPartyId);
        setInvite({ name: name.trim(), email: email.trim(), mobile: (contact?.mobile ?? '').replace(/\D/g, ''), url: `${window.location.origin}/invite/${link.token}`, expiresAt: link.expiresAt, what });
    };
    const inviteMessage = invite
        ? [`Hello ${invite.name},`, `${company?.settings?.companyName || 'We'} invited you to ${invite.what} in BuilderDocs.`, `Open this link: ${invite.url}`, `Create an account with this email: ${invite.email}`, `The link works once, until ${formatDate(invite.expiresAt)}.`].join('\n')
        : '';
    const copyInvite = () => {
        void (navigator.clipboard?.writeText(inviteMessage) ?? Promise.reject(new Error('no clipboard'))).then(() => push('success', 'Message copied.'), () => push('error', 'Could not copy. Select the link and copy it.'));
    };

    const handleCreateAccess = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!selectedProjectId) {
            push('error', 'Select a project before granting access.');
            return;
        }

        if (!selectedPartyId) {
            push('error', `Select an existing ${accessType} contact.`);
            return;
        }

        if (accessType === 'customer') {
            const trimmedEmail = email.trim().toLowerCase();
            if (!trimmedEmail) {
                push('error', 'This contact has no email. Add an email to the customer record first.');
                return;
            }

            setSaving(true);
            const created = await createProjectClientAccessResult({ projectId: selectedProjectId, email: trimmedEmail });
            setSaving(false);

            if (!created.ok) {
                push('error', created.error || 'Could not grant customer access right now. Please try again.');
                return;
            }

            if (created.data.invitation) showInvite(created.data.invitation, 'see your project');
            else push('success', 'Customer access given. The customer can now see this project.');
            setSelectedPartyId('');
            setName('');
            setEmail('');
            await loadProjectAccess(selectedProjectId);
            return;
        }

        const trimmedName = name.trim();
        const trimmedEmail = email.trim().toLowerCase();
        if (!trimmedName || !trimmedEmail) {
            push('error', 'This contact needs a name and email. Update the investor record first.');
            return;
        }

        setSaving(true);
        const created = await createProjectInvestorResult({
            projectId: selectedProjectId,
            userId: null,
            name: trimmedName,
            email: trimmedEmail,
            phone: null,
            investmentPercentage: null,
            canViewFinancials,
            canApprovePayments: false,
            canViewClientReceipts,
            isActive: true,
        });
        setSaving(false);

        if (!created.ok) {
            push('error', created.error || 'Could not grant investor access right now. Please try again.');
            return;
        }

        const invited = await inviteProjectInvestor(created.data.id);
        if (invited.ok) showInvite(invited.data, 'follow your investment');
        else push('error', invited.error);
        setSelectedPartyId('');
        setCanViewFinancials(false);
        setCanViewClientReceipts(false);
        setName('');
        setEmail('');
        await loadProjectAccess(selectedProjectId);
    };

    const revokeCustomer = async (id: string) => {
        const result = await revokeProjectClientAccessResult(id);
        if (!result.ok) {
            push('error', result.error || 'Could not revoke customer access right now. Please try again.');
            return;
        }
        push('success', 'Customer access revoked successfully. This customer can no longer view shared project updates.');
        await loadProjectAccess(selectedProjectId);
    };

    const revokeInvestor = async (id: string) => {
        const result = await deleteProjectInvestorResult(id);
        if (!result.ok) {
            push('error', result.error || 'Could not revoke investor access right now. Please try again.');
            return;
        }
        push('success', 'Investor access revoked successfully. This investor can no longer view shared project updates.');
        await loadProjectAccess(selectedProjectId);
    };

    const confirmRevoke = async () => {
        if (!pendingRevoke) return;
        const target = pendingRevoke;
        setPendingRevoke(null);
        if (target.type === 'customer') await revokeCustomer(target.id);
        else await revokeInvestor(target.id);
    };

    const selectedProjectName = projects.find((project) => project.id === selectedProjectId)?.name ?? 'Project';

    return (
        <div className="space-y-6">
            {invite && (
                <Modal eyebrow="Portal access" title={`Send this link to ${invite.name}`} onClose={() => setInvite(null)} size="lg">
                    <div className="space-y-3 text-sm text-[var(--text-secondary)]">
                        <p>It works once, only for <span className="font-medium text-[var(--text)]">{invite.email}</span>, until {formatDate(invite.expiresAt)}. It is shown only now. If it is lost, invite the person again.</p>
                        <TextInput readOnly aria-label="Invitation link" value={invite.url} onFocus={(event) => event.currentTarget.select()} />
                        <div className="flex flex-wrap justify-end gap-2">
                            <AppButton variant="secondary" onClick={copyInvite}>Copy message</AppButton>
                            <AppButton variant="primary" onClick={() => window.open(`https://wa.me/${invite.mobile.length === 10 ? `91${invite.mobile}` : invite.mobile}?text=${encodeURIComponent(inviteMessage)}`, '_blank', 'noopener,noreferrer')}>Send on WhatsApp</AppButton>
                        </div>
                    </div>
                </Modal>
            )}
            <PageHeader
                eyebrow="Security"
                title="Portal Access"
                description="Control which customers and investors can view each project."
            />

            {!canManage && (
                <div className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-2 text-sm text-[var(--warning-fg)]">
                    Only company owners and admins can grant or revoke project access.
                </div>
            )}

            <div className="grid gap-6 xl:grid-cols-[440px_minmax(0,1fr)]">
                <PremiumCard className="p-5">
                    <div className="space-y-4">
                        <div>
                            <p className="text-base font-semibold text-[var(--text)]">Grant project access</p>
                            <p className="mt-1 text-sm text-[var(--text-muted)]">Choose the project and pick an existing customer or investor.</p>
                        </div>

                        <form onSubmit={handleCreateAccess} className="space-y-4">
                            <Field label="Project">
                                <Select
                                    value={selectedProjectId}
                                    onChange={(event) => setSelectedProjectId(event.target.value)}
                                    disabled={loadingProjects || projects.length === 0}
                                >
                                    <option value="">Select a project</option>
                                    {projects.map((project) => (
                                        <option key={project.id} value={project.id}>{project.name}</option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Access type">
                                <Select
                                    value={accessType}
                                    onChange={(event) => setAccessType(event.target.value as 'customer' | 'investor')}
                                >
                                    <option value="customer">Customer</option>
                                    <option value="investor">Investor</option>
                                </Select>
                            </Field>

                            <Field label={`Existing ${accessType}`} required>
                                <Select
                                    value={selectedPartyId}
                                    onChange={(event) => handleContactSelect(event.target.value)}
                                    disabled={!selectedProjectId || availableContacts.length === 0}
                                >
                                    <option value="">Select an existing contact</option>
                                    {availableContacts.map((party) => (
                                        <option key={party.id} value={party.id}>{party.name} — {party.email || 'No email'}</option>
                                    ))}
                                </Select>
                            </Field>

                            {accessType === 'investor' && (
                                <Field label="Investor name">
                                    <TextInput value={name} readOnly placeholder="Filled from the selected contact" />
                                </Field>
                            )}

                            <Field label={accessType === 'customer' ? 'Customer email' : 'Investor email'} description="Taken from the selected contact. Edit the contact record to change it.">
                                <TextInput type="email" value={email} readOnly placeholder="Filled from the selected contact" />
                            </Field>

                            {accessType === 'investor' && (
                                <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                                    <p className="text-sm font-medium text-[var(--text-secondary)]">Investor can see</p>
                                    <label className="flex items-center gap-2 text-sm text-[var(--text)]">
                                        <input type="checkbox" checked={canViewFinancials} onChange={(event) => setCanViewFinancials(event.target.checked)} />
                                        Project financials
                                    </label>
                                    <label className="flex items-center gap-2 text-sm text-[var(--text)]">
                                        <input type="checkbox" checked={canViewClientReceipts} onChange={(event) => setCanViewClientReceipts(event.target.checked)} />
                                        Customer receipts
                                    </label>
                                </div>
                            )}

                            <p className="text-sm text-[var(--text-secondary)]">
                                You get a link to send on WhatsApp. The {accessType} opens it, creates an account with this email, and sees only this project.
                            </p>

                            <div className="flex justify-end">
                                <AppButton type="submit" disabled={saving || !selectedProjectId || !selectedPartyId || !canManage}>
                                    {saving ? 'Saving...' : `Invite ${accessType}`}
                                </AppButton>
                            </div>
                        </form>
                    </div>
                </PremiumCard>

                <div className="space-y-6">
                    <PremiumCard className="p-5">
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <p className="text-base font-semibold text-[var(--text)]">{selectedProjectName}</p>
                                <p className="mt-1 text-sm text-[var(--text-muted)]">Current access for this project</p>
                            </div>
                            <div className="rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-xs font-semibold text-[var(--primary-fg)]">
                                {customerAccessRows.length + investorAccessRows.length} active
                            </div>
                        </div>

                        {loadError ? (
                            <div className="mt-4 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-4 text-sm text-[var(--danger-fg)]">{loadError}</div>
                        ) : loadingAccess ? (
                            <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4 text-sm text-[var(--text-muted)]">Loading access data...</div>
                        ) : (
                            <div className="mt-5 space-y-5">
                                <div>
                                    <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                                        <Users className="h-4 w-4 text-[var(--primary)]" />
                                        Customer access
                                    </div>
                                    {customerAccessRows.length === 0 ? (
                                        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] p-3 text-sm text-[var(--text-muted)]">No customer access added yet.</div>
                                    ) : (
                                        <div className="space-y-2">
                                            {customerAccessRows.map((row) => (
                                                <div key={row.id} className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-white px-3 py-2.5">
                                                    <div>
                                                        <p className="text-sm font-medium text-[var(--text)]">{row.email}</p>
                                                        <p className="text-xs text-[var(--text-muted)]">{titleCaseStatus(row.invitationStatus)}</p>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <StatusPill label={titleCaseStatus(row.invitationStatus)} tone={row.invitationStatus === 'accepted' ? 'success' : row.invitationStatus === 'pending' ? 'info' : 'warning'} />
                                                        <button aria-label="Revoke customer access" type="button" disabled={!canManage} onClick={() => setPendingRevoke({ type: 'customer', id: row.id, label: row.email })} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-fg)] hover:bg-[var(--danger-soft)]">
                                                            <Trash2 className="h-4 w-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div>
                                    <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
                                        <Users className="h-4 w-4 text-[var(--primary)]" />
                                        Investor access
                                    </div>
                                    {investorAccessRows.length === 0 ? (
                                        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] p-3 text-sm text-[var(--text-muted)]">No investor access added yet.</div>
                                    ) : (
                                        <div className="space-y-2">
                                            {investorAccessRows.map((row) => (
                                                <div key={row.id} className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-white px-3 py-2.5">
                                                    <div>
                                                        <p className="text-sm font-medium text-[var(--text)]">{row.name}</p>
                                                        <p className="text-xs text-[var(--text-muted)]">{row.email || 'No email linked'}</p>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <StatusPill label={row.isActive ? 'Active' : 'Revoked'} tone={row.isActive ? 'success' : 'warning'} />
                                                        <button aria-label="Revoke investor access" type="button" disabled={!canManage} onClick={() => setPendingRevoke({ type: 'investor', id: row.id, label: row.name })} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-fg)] hover:bg-[var(--danger-soft)]">
                                                            <Trash2 className="h-4 w-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </PremiumCard>
                </div>
            </div>

            <ConfirmDialog
                open={!!pendingRevoke}
                title="Revoke access?"
                message={`${pendingRevoke?.label} will immediately lose access to ${selectedProjectName}.`}
                danger
                confirmLabel="Revoke access"
                onConfirm={confirmRevoke}
                onCancel={() => setPendingRevoke(null)}
            />
        </div>
    );
}
