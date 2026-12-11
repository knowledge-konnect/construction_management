import ConfirmDialog from '@/components/ConfirmDialog';
import DataTable, { CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import { AppButton, EmptyState, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { formatDate } from '@/lib/utils';
import { updateProject } from '@/services/project.service';
import { createProjectStage, deleteProjectStage, listProjectStages, updateProjectStage, type ProjectStageRecord, type ProjectStageStatus } from '@/services/projectCost.service';
import { FolderKanban, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, asInputDate, inputClass, parseNumber, stageStatusLabelMap, stageStatuses } from './shared';

export function ProjectStagePanel({ projectId }: { projectId: string }) {
    const [stages, setStages] = useState<ProjectStageRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<ProjectStageRecord | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        name: '',
        sequenceNumber: '1',
        status: 'pending' as ProjectStageStatus,
        completionPercentage: '0',
        plannedStartDate: '',
        plannedEndDate: '',
    });
    const { push } = useToast();

    const loadStages = async () => {
        setLoading(true);
        setStages(await listProjectStages(projectId));
        setLoading(false);
    };

    useEffect(() => {
        void loadStages();
    }, [projectId]);

    const openCreate = () => {
        setEditing(null);
        setForm({ name: '', sequenceNumber: String(stages.length + 1), status: 'pending', completionPercentage: '0', plannedStartDate: '', plannedEndDate: '' });
        setModalOpen(true);
    };

    const openEdit = (stage: ProjectStageRecord) => {
        setEditing(stage);
        setForm({
            name: stage.name,
            sequenceNumber: String(stage.sequenceNumber),
            status: stage.status,
            completionPercentage: String(stage.completionPercentage),
            plannedStartDate: asInputDate(stage.plannedStartDate),
            plannedEndDate: asInputDate(stage.plannedEndDate),
        });
        setModalOpen(true);
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!form.name.trim()) {
            push('error', 'Stage name is required.');
            return;
        }
        const sequenceNumber = parseNumber(form.sequenceNumber);
        const completionPercentage = parseNumber(form.completionPercentage);
        if (!sequenceNumber || sequenceNumber <= 0) {
            push('error', 'Sequence number must be greater than 0.');
            return;
        }
        if (completionPercentage === null || completionPercentage < 0 || completionPercentage > 100) {
            push('error', 'Completion must be between 0 and 100.');
            return;
        }

        setSaving(true);
        const payload = {
            name: form.name.trim(),
            sequenceNumber,
            status: form.status,
            completionPercentage,
            plannedStartDate: form.plannedStartDate || null,
            plannedEndDate: form.plannedEndDate || null,
        };

        const result = editing
            ? await updateProjectStage(editing.id, payload)
            : await createProjectStage({ projectId, ...payload });
        setSaving(false);

        if (!result) {
            push('error', editing ? 'Could not update this stage right now. Please try again.' : 'Could not create this stage right now. Please try again.');
            return;
        }

        push('success', editing ? 'Project stage updated successfully.' : 'Project stage created successfully.');
        setModalOpen(false);
        await loadStages();

        if (editing && result.projectStatusSuggestion === 'completed') {
            if (window.confirm('All construction stages are completed or skipped and at least one is completed. Mark the project as Completed?')) {
                await updateProject(projectId, { status: 'completed' });
                push('success', 'Project marked as completed.');
            }
        }
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        const ok = await deleteProjectStage(deleteId);
        setDeleteId(null);
        if (!ok) {
            push('error', 'Could not delete this stage right now. Please try again.');
            return;
        }
        push('success', 'Project stage deleted successfully.');
        await loadStages();
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading project stages...</div>;

    const stagesColumns: Column<(typeof stages)[number]>[] = [
        { key: 'stage', header: 'Stage', cell: (stage) => <span className="font-medium text-[var(--text)]">{stage.name}</span> },
        { key: 'startdate', header: 'Start date', cell: (stage) => <CellText>{stage.plannedStartDate ? formatDate(stage.plannedStartDate) : '-'}</CellText> },
        { key: 'expectedcompletion', header: 'Expected completion', cell: (stage) => <CellText>{stage.plannedEndDate ? formatDate(stage.plannedEndDate) : '-'}</CellText> },
        { key: 'status', header: 'Status', cell: (stage) => <StatusPill label={stageStatusLabelMap[stage.status] ?? stage.status} tone={stage.status === 'completed' ? 'success' : stage.status === 'skipped' ? 'warning' : stage.status === 'in_progress' ? 'info' : stage.status === 'on_hold' ? 'warning' : 'neutral'} /> },
        { key: 'completion', header: 'Completion', cell: (stage) => <CellText>{stage.completionPercentage}%</CellText> },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (stage) => (
                <RowActions>
                    <RowActionButton label="Edit" icon={<Pencil className="h-4 w-4" />} onClick={() => openEdit(stage)} />
                    <RowActionButton label="Delete" tone="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleteId(stage.id)} />
                </RowActions>
            ),
        },
    ];

    return (
        <>
            <PremiumCard className="p-4">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Project stages</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Track the project lifecycle across physical milestones.</p>
                    </div>
                    <AppButton variant="primary" onClick={openCreate}><Plus className="h-4 w-4" /> Add stage</AppButton>
                </div>

                {stages.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<FolderKanban className="h-5 w-5" />} title="No stages created yet" description="Add project milestones as the work sequence is defined." /></div>
                ) : (
                    <DataTable className="mt-4" caption="Stages" columns={stagesColumns} rows={stages} rowKey={(stage) => String(stage.id)} />
                )}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Stage" title={editing ? 'Edit stage' : 'Add stage'} onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Stage name" required>
                                <input className={inputClass} value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} />
                            </Field>
                            <Field label="Sequence" required>
                                <input type="number" min="1" className={inputClass} value={form.sequenceNumber} onChange={(event) => setForm((prev) => ({ ...prev, sequenceNumber: event.target.value }))} />
                            </Field>
                            <Field label="Status">
                                <select className={inputClass} value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value as ProjectStageStatus }))}>
                                    {stageStatuses.map((status) => <option key={status} value={status}>{stageStatusLabelMap[status]}</option>)}
                                </select>
                            </Field>
                            <Field label="Completion %" required>
                                <input type="number" min="0" max="100" className={inputClass} value={form.completionPercentage} onChange={(event) => setForm((prev) => ({ ...prev, completionPercentage: event.target.value }))} />
                            </Field>
                            <Field label="Planned start">
                                <input type="date" className={inputClass} value={form.plannedStartDate} onChange={(event) => setForm((prev) => ({ ...prev, plannedStartDate: event.target.value }))} />
                            </Field>
                            <Field label="Planned end">
                                <input type="date" className={inputClass} value={form.plannedEndDate} onChange={(event) => setForm((prev) => ({ ...prev, plannedEndDate: event.target.value }))} />
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Add stage'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Delete stage?"
                message="This removes the selected stage from the project timeline."
                danger
                confirmLabel="Delete stage"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}
