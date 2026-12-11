import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton, EmptyState, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { listParties, type PartyRecord } from '@/services/party.service';
import { createProjectInvestorResult, deleteProjectInvestorResult, listProjectInvestors, type ProjectInvestorRecord } from '@/services/projectCost.service';
import { Plus, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, inputClass, tableDeleteButtonClass } from './shared';

export function ProjectInvestorAccessPanel({ projectId }: { projectId: string }) {
    const [rows, setRows] = useState<ProjectInvestorRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [availableContacts, setAvailableContacts] = useState<PartyRecord[]>([]);
    const [selectedContactId, setSelectedContactId] = useState('');
    const [selectedContactEmail, setSelectedContactEmail] = useState('');
    const [selectedContactName, setSelectedContactName] = useState('');
    const { push } = useToast();

    const loadRows = async () => {
        setLoading(true);
        setRows(await listProjectInvestors(projectId));
        setLoading(false);
    };

    useEffect(() => {
        void loadRows();
    }, [projectId]);

    useEffect(() => {
        if (!modalOpen) return;

        let active = true;
        const loadInvestorContacts = async () => {
            const contacts = await listParties(undefined, 'investor', '', { activeOnly: true });
            if (!active) return;
            setAvailableContacts(contacts.filter((party) => party.isInvestor && party.isActive));
        };

        void loadInvestorContacts();
        return () => {
            active = false;
        };
    }, [modalOpen]);

    const handleCreate = async (event: React.FormEvent) => {
        event.preventDefault();
        const name = selectedContactName.trim();
        const email = selectedContactEmail.trim();
        if (!selectedContactId || !name) {
            push('error', 'Select an existing investor first.');
            return;
        }

        setSaving(true);
        const created = await createProjectInvestorResult({
            projectId,
            userId: null,
            partyId: selectedContactId,
            name,
            email: email || null,
            phone: null,
            investmentPercentage: null,
            canViewFinancials: true,
            canApprovePayments: false,
            canViewClientReceipts: true,
            isActive: true,
        });
        setSaving(false);

        if (!created.ok) {
            if (created.status === 404) {
                push('error', 'No user account exists for that investor. Invite or create the account first, then grant project access.');
            } else {
                push('error', created.error || 'Could not grant investor access right now. Please try again.');
            }
            return;
        }

        push('success', 'Investor access granted successfully.');
        setSelectedContactId('');
        setSelectedContactEmail('');
        setSelectedContactName('');
        setModalOpen(false);
        await loadRows();
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        const result = await deleteProjectInvestorResult(deleteId);
        setDeleteId(null);
        if (!result.ok) {
            push('error', result.error || 'Could not revoke investor access right now. Please try again.');
            return;
        }
        push('success', 'Investor access revoked successfully.');
        await loadRows();
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading investor access...</div>;

    return (
        <>
            <PremiumCard className="p-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Investor access</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Who can view project progress, milestones, and assigned funding information.</p>
                    </div>
                    <AppButton variant="primary" onClick={() => setModalOpen(true)}><Plus className="h-4 w-4" /> Grant access</AppButton>
                </div>
                {rows.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<Users className="h-5 w-5" />} title="No investor access entries" description="Grant project visibility to relevant investor contacts once their account exists." /></div>
                ) : (
                    <div className="mt-4 space-y-2">
                        {rows.filter((row) => row.isActive).map((row) => (
                            <div key={row.id} className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-white px-3 py-2.5">
                                <div>
                                    <p className="text-sm font-medium text-[var(--text)]">{row.name}</p>
                                    <p className="text-xs text-[var(--text-muted)]">{row.email || 'No email linked'}</p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <StatusPill label="Active" tone="success" />
                                    <AppButton variant="danger" className={tableDeleteButtonClass} onClick={() => setDeleteId(row.id)}><Trash2 className="h-4 w-4" /></AppButton>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Investor access" title="Grant investor access" onClose={() => setModalOpen(false)} size="md">
                    <form onSubmit={handleCreate} className="space-y-4">
                        <Field label="Investor" required>
                            <select
                                className={inputClass}
                                value={selectedContactId}
                                onChange={(event) => {
                                    const nextValue = event.target.value;
                                    setSelectedContactId(nextValue);
                                    const selectedParty = availableContacts.find((party) => party.id === nextValue);
                                    setSelectedContactName(selectedParty?.name ?? '');
                                    setSelectedContactEmail(selectedParty?.email ?? '');
                                }}
                            >
                                <option value="">Select an existing investor</option>
                                {availableContacts.map((party) => (
                                    <option key={party.id} value={party.id}>{party.name} {party.email ? `- ${party.email}` : ''}</option>
                                ))}
                            </select>
                        </Field>

                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text-secondary)]">
                            <span className="font-medium">Name:</span> {selectedContactName || 'No investor selected'}
                        </div>
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text-secondary)]">
                            <span className="font-medium">Email:</span> {selectedContactEmail || 'No investor selected'}
                        </div>

                        <div className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-fg)]">
                            The investor must already have an application account. If not, invite or create the user account first.
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving || !selectedContactId}>{saving ? 'Saving...' : 'Grant access'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Revoke investor access?"
                message="This removes project access while preserving the investor record and funding history."
                danger
                confirmLabel="Revoke investor access"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}
