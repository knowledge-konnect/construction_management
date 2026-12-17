import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton, EmptyState, Modal, PremiumCard } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { type FlatBilling } from '@/lib/flatBilling';
import { type Quotation } from '@/lib/models';
import { formatDate } from '@/lib/utils';
import { listDocuments } from '@/services/document.service';
import { listFlatBillings } from '@/services/flatBilling.service';
import { type ProjectRecord } from '@/services/project.service';
import { createProjectAttachment, deleteProjectAttachment, listProjectAttachments, type ProjectAttachmentRecord } from '@/services/projectCost.service';
import { FileText, Link2, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, inputClass, tableDeleteButtonClass } from './shared';

export function ProjectAttachmentsPanel({ projectId, canManage, project }: { projectId: string; canManage: boolean; project: ProjectRecord }) {
    const [items, setItems] = useState<ProjectAttachmentRecord[]>([]);
    const [quotations, setQuotations] = useState<Quotation[]>([]);
    const [bookingReceipts, setBookingReceipts] = useState<FlatBilling[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({ storagePath: '', originalFilename: '', mimeType: '' });
    const { company } = useCompany();
    const { push } = useToast();

    const loadAttachments = async () => {
        setLoading(true);
        const [attachments, quotationRows, bookingRows] = await Promise.all([
            listProjectAttachments(projectId),
            company?.companyId ? listDocuments(company.companyId) : Promise.resolve([]),
            company?.companyId ? listFlatBillings(company.companyId) : Promise.resolve([]),
        ]);
        setItems(attachments);
        setQuotations(quotationRows);
        setBookingReceipts(bookingRows);
        setLoading(false);
    };

    useEffect(() => {
        void loadAttachments();
    }, [projectId]);

    const handleCreate = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!form.storagePath.trim()) {
            push('error', 'Document path is required.');
            return;
        }

        setSaving(true);
        const created = await createProjectAttachment({
            projectId,
            storagePath: form.storagePath.trim(),
            originalFilename: form.originalFilename.trim() || 'Document',
            mimeType: form.mimeType.trim() || null,
            visibilityStatus: 'internal',
        });
        setSaving(false);

        if (!created) {
            push('error', 'Could not add this document right now. Please try again.');
            return;
        }

        push('success', 'Document added successfully.');
        setModalOpen(false);
        setForm({ storagePath: '', originalFilename: '', mimeType: '' });
        await loadAttachments();
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        const ok = await deleteProjectAttachment(deleteId);
        setDeleteId(null);
        if (!ok) {
            push('error', 'Could not delete this document right now. Please try again.');
            return;
        }
        push('success', 'Document deleted successfully.');
        await loadAttachments();
    };

    const normalizedProjectName = project.name.trim().toLowerCase();
    const linkedQuotations = quotations
        .filter((row) => row.project?.name?.trim().toLowerCase() === normalizedProjectName)
        .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime());

    const isAttachmentInCategory = (item: ProjectAttachmentRecord, category: 'quotation' | 'booking' | 'agreement' | 'other') => {
        const text = `${item.originalFilename || ''} ${item.storagePath || ''}`.toLowerCase();
        const isQuotation = text.includes('quotation') || text.includes('quote');
        const isBooking = text.includes('booking') || text.includes('receipt');
        const isAgreement = text.includes('agreement') || text.includes('jda');
        if (category === 'quotation') return isQuotation;
        if (category === 'booking') return isBooking;
        if (category === 'agreement') return isAgreement;
        return !isQuotation && !isBooking && !isAgreement;
    };

    const quotationAttachments = items.filter((item) => isAttachmentInCategory(item, 'quotation'));
    const bookingAttachments = items.filter((item) => isAttachmentInCategory(item, 'booking'));
    const agreementAttachments = items.filter((item) => isAttachmentInCategory(item, 'agreement'));
    const otherAttachments = items.filter((item) => isAttachmentInCategory(item, 'other'));
    const recentBookingReceipts = [...bookingReceipts]
        .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime())
        .slice(0, 5);
    const quotationCount = linkedQuotations.length + quotationAttachments.length;
    const bookingCount = recentBookingReceipts.length + bookingAttachments.length;
    const agreementCount = agreementAttachments.length;
    const otherCount = otherAttachments.length;

    const renderAttachmentRows = (rows: ProjectAttachmentRecord[], emptyMessage: string) => {
        if (rows.length === 0) {
            return <div className="mt-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] p-3 text-sm text-[var(--text-muted)]">{emptyMessage}</div>;
        }

        return (
            <div className="mt-3 space-y-2">
                {rows.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-4 rounded-xl border border-[var(--border)] p-3">
                        <div>
                            <p className="font-medium text-[var(--text)]">{item.originalFilename || 'Document'}</p>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">{item.mimeType || 'file'} - {item.createdAt ? formatDate(item.createdAt) : 'Recent'}</p>
                        </div>
                        <div className="flex items-center gap-2">
                            <a href={item.storagePath} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]">
                                <Link2 className="h-4 w-4" /> Open
                            </a>
                            {canManage ? <AppButton variant="danger" className={tableDeleteButtonClass} onClick={() => setDeleteId(item.id)}><Trash2 className="h-4 w-4" /></AppButton> : null}
                        </div>
                    </div>
                ))}
            </div>
        );
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading documents...</div>;

    return (
        <>
            <PremiumCard className="p-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Documents</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">Project-linked files and references.</p>
                    </div>
                    {canManage ? <AppButton variant="primary" onClick={() => setModalOpen(true)}><Plus className="h-4 w-4" /> Add document</AppButton> : null}
                </div>

                <div className="mt-4 grid gap-3 md:grid-cols-2">
                    <a href="/quotations" className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-soft)]">
                        Open quotations
                    </a>
                    <a href="/client-receipts" className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--primary-soft)]">
                        Open booking receipts
                    </a>
                </div>

                <div className="mt-5 rounded-xl border border-[var(--border)] p-4">
                    <p className="text-sm font-semibold text-[var(--text)]">Quotations ({quotationCount})</p>
                    {linkedQuotations.length === 0 ? (
                        <div className="mt-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] p-3 text-sm text-[var(--text-muted)]">No linked quotations yet.</div>
                    ) : (
                        <div className="mt-3 space-y-2">
                            {linkedQuotations.slice(0, 5).map((quote) => (
                                <a key={quote.id} href={`/quotations/${quote.id}/edit`} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-3 hover:bg-[var(--surface-soft)]">
                                    <div>
                                        <p className="text-sm font-medium text-[var(--text)]">{quote.quotationNumber || 'Quotation'}</p>
                                        <p className="text-xs text-[var(--text-muted)]">{quote.updatedAt ? formatDate(quote.updatedAt) : 'Recent'}</p>
                                    </div>
                                    <span className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">{quote.status}</span>
                                </a>
                            ))}
                        </div>
                    )}
                    {renderAttachmentRows(quotationAttachments, 'No quotation attachments yet.')}
                </div>

                <div className="mt-5 rounded-xl border border-[var(--border)] p-4">
                    <p className="text-sm font-semibold text-[var(--text)]">Booking receipts ({bookingCount})</p>
                    {recentBookingReceipts.length === 0 ? (
                        <div className="mt-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] p-3 text-sm text-[var(--text-muted)]">No booking receipts yet.</div>
                    ) : (
                        <div className="mt-3 space-y-2">
                            {recentBookingReceipts.map((receipt) => (
                                <a key={receipt.id} href={`/client-receipts/${receipt.id}/edit`} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] p-3 hover:bg-[var(--surface-soft)]">
                                    <div>
                                        <p className="text-sm font-medium text-[var(--text)]">{receipt.receiptNumber || 'Receipt'}</p>
                                        <p className="text-xs text-[var(--text-muted)]">{receipt.updatedAt ? formatDate(receipt.updatedAt) : 'Recent'}</p>
                                    </div>
                                    <span className="text-xs text-[var(--text-muted)]">{receipt.buyerName || 'Buyer pending'}</span>
                                </a>
                            ))}
                        </div>
                    )}
                    {renderAttachmentRows(bookingAttachments, 'No booking receipt attachments yet.')}
                </div>

                <div className="mt-5 rounded-xl border border-[var(--border)] p-4">
                    <p className="text-sm font-semibold text-[var(--text)]">Agreements ({agreementCount})</p>
                    {project.businessModel === 'property_development' && project.developmentArrangement === 'joint_development' ? (
                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">JDA reference</p>
                                <p className="mt-1 text-sm text-[var(--text)]">{project.jdaAgreementReference || 'N/A'}</p>
                            </div>
                            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5">
                                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">JDA date</p>
                                <p className="mt-1 text-sm text-[var(--text)]">{project.jdaAgreementDate ? formatDate(project.jdaAgreementDate) : 'N/A'}</p>
                            </div>
                            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 md:col-span-2">
                                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">JDA document</p>
                                {project.jdaAgreementDocumentUrl ? (
                                    <a href={project.jdaAgreementDocumentUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-[var(--primary)] hover:underline">
                                        Open JDA document
                                        <Link2 className="h-3.5 w-3.5" />
                                    </a>
                                ) : (
                                    <p className="mt-1 text-sm text-[var(--text)]">N/A</p>
                                )}
                            </div>
                        </div>
                    ) : (
                        <div className="mt-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] p-3 text-sm text-[var(--text-muted)]">No JDA agreement details for this project type.</div>
                    )}
                    {renderAttachmentRows(agreementAttachments, 'No agreement attachments yet.')}
                </div>

                <div className="mt-5 rounded-xl border border-[var(--border)] p-4">
                    <p className="text-sm font-semibold text-[var(--text)]">Other attachments ({otherCount})</p>
                    {renderAttachmentRows(otherAttachments, 'No other attachments yet.')}
                </div>

                {items.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<FileText className="h-5 w-5" />} title="No project attachments yet" description="Add drawings, permits, or supporting files." /></div>
                ) : null}
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Document" title="Add document" onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleCreate} className="space-y-4">
                        <div className="grid gap-3">
                            <Field label="Document URL or storage path" required>
                                <input className={inputClass} value={form.storagePath} onChange={(event) => setForm((prev) => ({ ...prev, storagePath: event.target.value }))} />
                            </Field>
                            <Field label="File name">
                                <input className={inputClass} value={form.originalFilename} onChange={(event) => setForm((prev) => ({ ...prev, originalFilename: event.target.value }))} />
                            </Field>
                            <Field label="Mime type">
                                <input className={inputClass} value={form.mimeType} onChange={(event) => setForm((prev) => ({ ...prev, mimeType: event.target.value }))} />
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : 'Add document'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Delete document?"
                message="This will remove the selected document from the project."
                danger
                confirmLabel="Delete document"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}
