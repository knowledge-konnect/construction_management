import ConfirmDialog from '@/components/ConfirmDialog';
import DataTable, { CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import { AppButton, EmptyState, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { type ProjectRecord } from '@/services/project.service';
import { createProjectUnit, deleteProjectUnit, listProjectUnits, updateProjectUnit, type ProjectUnitRecord, type ProjectUnitShareType, type ProjectUnitStatus, type ProjectUnitSummary } from '@/services/projectUnit.service';
import { FolderKanban, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ProjectMaterialReceiptPanel } from './ProjectMaterialReceiptPanel';
import { Field, inputClass, parseOptionalNumber } from './shared';

export function ProjectInventoryPanel({ project }: { project: ProjectRecord }) {
    if (project.businessModel === 'material_supply') {
        return <ProjectMaterialReceiptPanel projectId={project.id} />;
    }

    if (project.businessModel === 'property_development') {
        return <ProjectUnitInventoryPanel projectId={project.id} />;
    }

    return (
        <PremiumCard className="p-5">
            <p className="text-base font-semibold text-[var(--text)]">Inventory</p>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
                Detailed inventory records for this project type are not yet configured in this workspace.
            </p>
        </PremiumCard>
    );
}
function ProjectUnitInventoryPanel({ projectId }: { projectId: string }) {
    const [units, setUnits] = useState<ProjectUnitRecord[]>([]);
    const [summary, setSummary] = useState<ProjectUnitSummary | null>(null);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<ProjectUnitRecord | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState<{
        flatNo: string;
        floor: string;
        blockTower: string;
        shareType: ProjectUnitShareType;
        status: ProjectUnitStatus;
    }>({
        flatNo: '',
        floor: '',
        blockTower: '',
        shareType: 'builder',
        status: 'available',
    });
    const { push } = useToast();

    const loadUnits = async () => {
        setLoading(true);
        const result = await listProjectUnits(projectId);
        setUnits(result.units);
        setSummary(result.summary);
        setLoading(false);
    };

    useEffect(() => {
        void loadUnits();
    }, [projectId]);

    const openCreate = () => {
        setEditing(null);
        setForm({
            flatNo: '',
            floor: '',
            blockTower: '',
            shareType: 'builder',
            status: 'available',
        });
        setModalOpen(true);
    };

    const openEdit = (unit: ProjectUnitRecord) => {
        setEditing(unit);
        setForm({
            flatNo: unit.flatNo,
            floor: unit.floor == null ? '' : String(unit.floor),
            blockTower: unit.blockTower ?? '',
            shareType: unit.shareType,
            status: unit.status,
        });
        setModalOpen(true);
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();

        if (!form.flatNo.trim()) {
            push('error', 'Unit number is required.');
            return;
        }

        const parsedFloor = parseOptionalNumber(form.floor);
        if (form.floor.trim() && (parsedFloor == null || !Number.isInteger(parsedFloor))) {
            push('error', 'Floor must be a whole number.');
            return;
        }

        setSaving(true);
        const payload = {
            flatNo: form.flatNo.trim(),
            floor: form.floor.trim() ? Number(form.floor) : null,
            blockTower: form.blockTower.trim() || null,
            shareType: form.shareType,
            status: form.status,
        };

        const result = editing
            ? await updateProjectUnit(projectId, editing.id, payload)
            : await createProjectUnit(projectId, payload);
        setSaving(false);

        if (!result) {
            push('error', editing ? 'Could not update this unit right now. Please try again.' : 'Could not add this unit right now. Please try again.');
            return;
        }

        push('success', editing ? 'Unit updated successfully.' : 'Unit added successfully.');
        setModalOpen(false);
        await loadUnits();
    };

    const handleDelete = async () => {
        if (!deleteId) return;

        const ok = await deleteProjectUnit(projectId, deleteId);
        setDeleteId(null);
        if (!ok) {
            push('error', 'Could not delete this unit right now. Please try again.');
            return;
        }

        push('success', 'Unit deleted successfully.');
        await loadUnits();
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading inventory units...</div>;

    const unitColumns: Column<(typeof units)[number]>[] = [
        {
            key: 'flatNo',
            header: 'Unit no',
            cell: (unit) => <span className="font-medium text-[var(--text)]">{unit.flatNo}</span>,
        },
        { key: 'floor', header: 'Floor', cell: (unit) => <CellText>{unit.floor ?? '-'}</CellText> },
        { key: 'blockTower', header: 'Tower/Block', cell: (unit) => <CellText>{unit.blockTower || '-'}</CellText> },
        {
            key: 'shareType',
            header: 'Share',
            cell: (unit) => <StatusPill label={unit.shareType === 'landowner' ? 'Landowner' : 'Builder'} tone={unit.shareType === 'landowner' ? 'info' : 'neutral'} />,
        },
        {
            key: 'status',
            header: 'Status',
            cell: (unit) => (
                <StatusPill
                    label={unit.status === 'available' ? 'Available' : unit.status === 'allocated' ? 'Allocated' : 'Booked'}
                    tone={unit.status === 'booked' ? 'success' : unit.status === 'allocated' ? 'warning' : 'neutral'}
                />
            ),
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (unit) => (
                <RowActions>
                    <RowActionButton label="Edit" icon={<Pencil className="h-4 w-4" />} onClick={() => openEdit(unit)} />
                    <RowActionButton label="Delete" tone="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleteId(unit.id)} />
                </RowActions>
            ),
        },
    ];

    return (
        <>
            <PremiumCard className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Flat inventory</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Add and maintain project units for allocation and booking workflows.</p>
                    </div>
                    <AppButton variant="primary" onClick={openCreate}><Plus className="h-4 w-4" /> Add unit</AppButton>
                </div>

                {summary ? (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Registered</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{summary.registered} / {summary.total}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Builder share</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{summary.builder}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Landowner share</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{summary.landowner}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Available</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{summary.available}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Booked</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{summary.booked}</p>
                        </div>
                    </div>
                ) : null}

                {units.length === 0 ? (
                    <div className="mt-4">
                        <EmptyState
                            icon={<FolderKanban className="h-5 w-5" />}
                            title="No units added yet"
                            description="Add your first unit to start tracking inventory allocation and bookings."
                        />
                    </div>
                ) : (
                    <DataTable className="mt-4" caption="Project units" columns={unitColumns} rows={units} rowKey={(unit) => String(unit.id)} />
                )}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Inventory" title={editing ? 'Edit unit' : 'Add unit'} onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Unit number" required>
                                <input className={inputClass} value={form.flatNo} onChange={(event) => setForm((prev) => ({ ...prev, flatNo: event.target.value }))} />
                            </Field>
                            <Field label="Floor">
                                <input type="number" step="1" className={inputClass} value={form.floor} onChange={(event) => setForm((prev) => ({ ...prev, floor: event.target.value }))} />
                            </Field>
                            <Field label="Tower/Block">
                                <input className={inputClass} value={form.blockTower} onChange={(event) => setForm((prev) => ({ ...prev, blockTower: event.target.value }))} />
                            </Field>
                            <Field label="Share type">
                                <select className={inputClass} value={form.shareType} onChange={(event) => {
                                    const shareType = event.target.value as ProjectUnitShareType;
                                    setForm((prev) => ({
                                        ...prev,
                                        shareType,
                                        status: shareType === 'landowner' ? 'allocated' : prev.status === 'allocated' ? 'allocated' : 'available',
                                    }));
                                }}>
                                    <option value="builder">Builder</option>
                                    <option value="landowner">Landowner</option>
                                </select>
                            </Field>
                            <Field label="Status">
                                <select className={inputClass} value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value as ProjectUnitStatus }))}>
                                    {form.shareType === 'builder' && <option value="available">Available</option>}
                                    <option value="allocated">Allocated</option>
                                </select>
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : editing ? 'Update unit' : 'Add unit'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Delete inventory unit?"
                message="This will permanently remove the selected unit from project inventory."
                danger
                confirmLabel="Delete unit"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}
