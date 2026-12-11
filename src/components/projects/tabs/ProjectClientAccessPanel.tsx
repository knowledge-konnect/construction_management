import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { formatDate } from '@/lib/utils';
import { listParties, type PartyRecord } from '@/services/party.service';
import { createProjectClientAccessResult, listProjectClientAccess, revokeProjectClientAccessResult, type ProjectClientAccessRecord } from '@/services/projectCost.service';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, inputClass, tableDeleteButtonClass } from './shared';

export function ProjectClientAccessPanel({ projectId }: { projectId: string }) {
    const [accessRows, setAccessRows] = useState<ProjectClientAccessRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [availableContacts, setAvailableContacts] = useState<PartyRecord[]>([]);
    const [selectedContactId, setSelectedContactId] = useState('');
    const [selectedContactEmail, setSelectedContactEmail] = useState('');
    const { push } = useToast();

    const loadAccess = async () => {
        setLoading(true);
        setAccessRows(await listProjectClientAccess(projectId));
        setLoading(false);
    };

    useEffect(() => {
        void loadAccess();
    }, [projectId]);

    useEffect(() => {
        if (!modalOpen) return;

        let active = true;
        const loadCustomerContacts = async () => {
            const contacts = await listParties(undefined, 'customer', '', { activeOnly: true });
            if (!active) return;
            setAvailableContacts(contacts.filter((party) => party.isCustomer && party.isActive));
        };

        void loadCustomerContacts();
        return () => {
            active = false;
        };
    }, [modalOpen]);

    const handleCreate = async (event: React.FormEvent) => {
        event.preventDefault();
        const email = selectedContactEmail.trim();
        if (!selectedContactId && !email) {
            push('error', 'Select an existing customer first.');
            return;
        }

        setSaving(true);
        const created = await createProjectClientAccessResult({ projectId, email });
        setSaving(false);

        if (!created.ok) {
            if (created.status === 404) {
                push('error', 'No user account exists for that client. Invite or create the account first, then grant project access.');
            } else {
                push('error', created.error || 'Could not grant customer access right now. Please try again.');
            }
            return;
        }

        push('success', 'Customer access granted successfully.');
        setSelectedContactId('');
        setSelectedContactEmail('');
        setModalOpen(false);
        await loadAccess();
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        const result = await revokeProjectClientAccessResult(deleteId);
        setDeleteId(null);
        if (!result.ok) {
            push('error', result.error || 'Could not revoke customer access right now. Please try again.');
            return;
        }
        push('success', 'Customer access revoked successfully.');
        await loadAccess();
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading client access...</div>;

    return (
        <>
            <PremiumCard className="p-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Customer access</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Who has access to project updates and shared financial visibility.</p>
                    </div>
                    <AppButton variant="primary" onClick={() => setModalOpen(true)}><Plus className="h-4 w-4" /> Grant access</AppButton>
                </div>
                {accessRows.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] p-4 text-sm text-[var(--text-muted)]">No customer access assigned yet.</div>
                ) : (
                    <div className="mt-4 space-y-2">
                        {accessRows.map((row) => (
                            <div key={row.id} className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-white px-3 py-2.5">
                                <div>
                                    <p className="text-sm font-medium text-[var(--text)]">{row.email}</p>
                                    <p className="text-xs text-[var(--text-muted)]">Invited {row.invitedAt ? formatDate(row.invitedAt) : 'recently'}</p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <StatusPill label={row.invitationStatus} tone={row.invitationStatus === 'accepted' ? 'success' : row.invitationStatus === 'pending' ? 'info' : 'warning'} />
                                    <AppButton variant="danger" className={tableDeleteButtonClass} onClick={() => setDeleteId(row.id)}><Trash2 className="h-4 w-4" /></AppButton>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Customer access" title="Grant customer access" onClose={() => setModalOpen(false)} size="md">
                    <form onSubmit={handleCreate} className="space-y-4">
                        <Field label="Customer" required>
                            <select
                                className={inputClass}
                                value={selectedContactId}
                                onChange={(event) => {
                                    const nextValue = event.target.value;
                                    setSelectedContactId(nextValue);
                                    const selectedParty = availableContacts.find((party) => party.id === nextValue);
                                    setSelectedContactEmail(selectedParty?.email ?? '');
                                }}
                            >
                                <option value="">Select an existing customer</option>
                                {availableContacts.map((party) => (
                                    <option key={party.id} value={party.id}>{party.name} {party.email ? `- ${party.email}` : ''}</option>
                                ))}
                            </select>
                        </Field>

                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text-secondary)]">
                            <span className="font-medium">Email:</span> {selectedContactEmail || 'No customer selected'}
                        </div>

                        <div className="rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-fg)]">
                            The customer must already have an application account. If not, invite or create the user account first.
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
                title="Revoke customer access?"
                message="This will revoke selected customer access to project updates."
                danger
                confirmLabel="Revoke customer access"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}
