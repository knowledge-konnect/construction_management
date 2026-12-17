import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton, EmptyState, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { formatDate } from '@/lib/utils';
import { createProjectProgressUpdate, deleteProjectProgressUpdate, listProjectProgressUpdates, updateProjectProgressUpdate, type ProjectProgressUpdateRecord, type ProjectProgressVisibility } from '@/services/projectCost.service';
import { CalendarClock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Field, asInputDate, inputClass, parseOptionalNumber, progressVisibilityStatuses, tableDeleteButtonClass, tableEditButtonClass } from './shared';

export function ProjectProgressPanel({ projectId }: { projectId: string }) {
    const [updates, setUpdates] = useState<ProjectProgressUpdateRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<ProjectProgressUpdateRecord | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        title: '',
        description: '',
        progressPercentage: '',
        visibilityStatus: 'draft' as ProjectProgressVisibility,
        updateDate: '',
    });
    const { push } = useToast();

    const loadUpdates = async () => {
        setLoading(true);
        try {
            setUpdates(await listProjectProgressUpdates(projectId));
        } catch (error) {
            console.error('Failed to load site updates', error);
            push('error', error instanceof Error ? error.message : 'Could not load site updates. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadUpdates();
    }, [projectId]);

    const orderedUpdates = useMemo(() => {
        const asTime = (value?: string | null) => {
            if (!value) return 0;
            const parsed = new Date(value).getTime();
            return Number.isFinite(parsed) ? parsed : 0;
        };

        return [...updates].sort((a, b) => {
            const left = asTime(a.updateDate ?? a.updatedAt ?? a.createdAt ?? null);
            const right = asTime(b.updateDate ?? b.updatedAt ?? b.createdAt ?? null);
            return right - left;
        });
    }, [updates]);

    const openCreate = () => {
        setEditing(null);
        setForm({ title: '', description: '', progressPercentage: '', visibilityStatus: 'draft', updateDate: '' });
        setModalOpen(true);
    };

    const openEdit = (update: ProjectProgressUpdateRecord) => {
        setEditing(update);
        setForm({
            title: update.title,
            description: update.description || '',
            progressPercentage: update.progressPercentage !== null && update.progressPercentage !== undefined ? String(update.progressPercentage) : '',
            visibilityStatus: update.visibilityStatus,
            updateDate: asInputDate(update.updateDate),
        });
        setModalOpen(true);
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!form.title.trim()) {
            push('error', 'Title is required.');
            return;
        }
        const progressPercentage = parseOptionalNumber(form.progressPercentage);
        if (progressPercentage !== null && (progressPercentage < 0 || progressPercentage > 100)) {
            push('error', 'Progress must be between 0 and 100.');
            return;
        }

        setSaving(true);
        const payload = {
            title: form.title.trim(),
            description: form.description.trim() || null,
            progressPercentage,
            visibilityStatus: form.visibilityStatus,
            updateDate: form.updateDate || null,
        };

        try {
            const result = editing
                ? await updateProjectProgressUpdate(editing.id, payload)
                : await createProjectProgressUpdate({ projectId, ...payload });
            if (!result) throw new Error(editing ? 'Could not update this site update. Please try again.' : 'Could not create this site update. Please try again.');
            push('success', editing ? 'Site update saved successfully.' : 'Site update created successfully.');
            setModalOpen(false);
            await loadUpdates();
        } catch (error) {
            push('error', error instanceof Error ? error.message : 'Could not save this site update. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        try {
            await deleteProjectProgressUpdate(deleteId);
            setDeleteId(null);
            push('success', 'Site update deleted successfully.');
            await loadUpdates();
        } catch (error) {
            push('error', error instanceof Error ? error.message : 'Could not delete this site update. Please try again.');
        }
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading site updates...</div>;

    return (
        <>
            <PremiumCard className="p-4">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Site updates</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Recent progress reports and field observations.</p>
                    </div>
                    <AppButton variant="primary" onClick={openCreate}><Plus className="h-4 w-4" /> Add update</AppButton>
                </div>

                {orderedUpdates.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<CalendarClock className="h-5 w-5" />} title="No site updates yet" description="Capture the latest status, delays, and milestone notes for the project." /></div>
                ) : (
                    <div className="mt-4 space-y-3">
                        {orderedUpdates.map((update) => (
                            <div key={update.id} className="rounded-xl border border-[var(--border)] p-3">
                                <div className="flex items-center justify-between gap-3">
                                    <p className="font-semibold text-[var(--text)]">{update.title}</p>
                                    <div className="flex items-center gap-2">
                                        <StatusPill label={update.visibilityStatus} tone={update.visibilityStatus === 'published' ? 'success' : 'neutral'} />
                                        <AppButton variant="ghost" className={tableEditButtonClass} onClick={() => openEdit(update)}><Pencil className="h-4 w-4" /></AppButton>
                                        <AppButton variant="danger" className={tableDeleteButtonClass} onClick={() => setDeleteId(update.id)}><Trash2 className="h-4 w-4" /></AppButton>
                                    </div>
                                </div>
                                <p className="mt-2 text-sm text-[var(--text-muted)]">{update.description || 'No notes for this update.'}</p>
                                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[var(--text-muted)]">
                                    <span>{update.updateDate ? formatDate(update.updateDate) : 'Date pending'}</span>
                                    <span>{update.progressPercentage !== null && update.progressPercentage !== undefined ? `${update.progressPercentage}% progress` : 'Progress pending'}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Site update" title={editing ? 'Edit site update' : 'Add site update'} onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Title" required>
                                <input className={inputClass} value={form.title} onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))} />
                            </Field>
                            <Field label="Progress %">
                                <input type="number" min="0" max="100" className={inputClass} value={form.progressPercentage} onChange={(event) => setForm((prev) => ({ ...prev, progressPercentage: event.target.value }))} />
                            </Field>
                            <Field label="Visibility">
                                <select className={inputClass} value={form.visibilityStatus} onChange={(event) => setForm((prev) => ({ ...prev, visibilityStatus: event.target.value as ProjectProgressVisibility }))}>
                                    {progressVisibilityStatuses.map((status) => <option key={status} value={status}>{status === 'draft' ? 'Draft — internal, still being prepared' : 'Published — visible to project viewers'}</option>)}
                                </select>
                            </Field>
                            <Field label="Update date">
                                <input type="date" className={inputClass} value={form.updateDate} onChange={(event) => setForm((prev) => ({ ...prev, updateDate: event.target.value }))} />
                            </Field>
                            <Field label="Description" >
                                <textarea className={`${inputClass} min-h-[96px]`} value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
                            </Field>
                        </div>
                        <p className="-mt-2 text-xs text-[var(--text-muted)]">Draft updates stay internal. Published updates are visible to project viewers. Project status changes when stage work starts.</p>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Add update'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Delete site update?"
                message="This removes the selected site update entry from the project timeline."
                danger
                confirmLabel="Delete site update"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}
