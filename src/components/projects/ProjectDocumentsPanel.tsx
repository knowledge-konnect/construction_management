import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton, EmptyState, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { Field, TextInput } from '@/components/ui/Form';
import RowMenu from '@/components/ui/RowMenu';
import { useToast } from '@/context/ToastContext';
import { safeHttpUrl } from '@/lib/safeUrl';
import { formatDate } from '@/lib/utils';
import type { ProjectRecord } from '@/services/project.service';
import { createProjectAttachmentResult, deleteProjectAttachment, listProjectAttachments, shareProjectAttachment, type ProjectAttachmentRecord } from '@/services/projectCost.service';
import { Eye, EyeOff, FileText, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

const MAX_MB = 7;
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.docx,.xlsx';
const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
});

/** The papers of a project. Each one is for the team only, or shown to the customer too. */
export default function ProjectDocumentsPanel({ project, canManage }: { project: ProjectRecord; canManage: boolean }) {
    const { push } = useToast();
    const [items, setItems] = useState<ProjectAttachmentRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [adding, setAdding] = useState(false);
    const [asLink, setAsLink] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [link, setLink] = useState('');
    const [name, setName] = useState('');
    const [shared, setShared] = useState(false);
    const [saving, setSaving] = useState(false);
    const [deleteId, setDeleteId] = useState<string | null>(null);

    const load = useCallback(async () => {
        setItems(await listProjectAttachments(project.id));
        setLoading(false);
    }, [project.id]);
    useEffect(() => void load(), [load]);

    const open = () => {
        setAsLink(false);
        setFile(null);
        setLink('');
        setName('');
        setShared(false);
        setAdding(true);
    };

    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        if (saving) return;
        if (asLink && !safeHttpUrl(link)) return push('error', 'Paste a link that starts with https://');
        if (!asLink && !file) return push('error', 'Choose a file first.');
        if (!asLink && file && file.size > MAX_MB * 1024 * 1024) return push('error', `This file is too large. The limit is ${MAX_MB} MB.`);
        setSaving(true);
        try {
            const result = await createProjectAttachmentResult({
                projectId: project.id,
                ...(asLink ? { storagePath: link.trim(), originalFilename: name.trim() || 'Document' } : { fileContent: await readBase64(file!), originalFilename: file!.name }),
                visibilityStatus: shared ? 'published' : 'internal',
            });
            if (!result.ok) return push('error', result.error);
            push('success', 'Document added.');
            setAdding(false);
            await load();
        } catch {
            push('error', 'This file could not be read. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const share = async (item: ProjectAttachmentRecord) => {
        const next = item.visibilityStatus === 'published' ? 'internal' : 'published';
        const result = await shareProjectAttachment(item.id, next);
        if (!result.ok) return push('error', result.error);
        push('success', next === 'published' ? 'The customer can see this document now.' : 'Only your team sees this document now.');
        await load();
    };

    const remove = async () => {
        if (!deleteId) return;
        const ok = await deleteProjectAttachment(deleteId);
        setDeleteId(null);
        push(ok ? 'success' : 'error', ok ? 'Document deleted.' : 'Could not delete this document right now. Please try again.');
        if (ok) await load();
    };

    const jda = project.developmentArrangement === 'joint_development' && (project.jdaAgreementReference || project.jdaAgreementDate || project.jdaAgreementDocumentUrl);
    const jdaUrl = safeHttpUrl(project.jdaAgreementDocumentUrl);

    return (
        <PremiumCard className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-base font-semibold text-[var(--text)]">Documents</h2>
                    <p className="mt-1 text-sm text-[var(--text-secondary)]">Drawings, permits, agreements and bills.</p>
                </div>
                {canManage ? <AppButton onClick={open}><Plus className="h-4 w-4" /> Add document</AppButton> : null}
            </div>

            {loading ? <p className="mt-4 text-sm text-[var(--text-muted)]">Loading documents…</p> : items.length === 0 && !jda ? (
                <div className="mt-4"><EmptyState icon={<FileText className="h-5 w-5" />} title="No documents yet" description={canManage ? 'Add a file, and choose if the customer may see it.' : 'The owner has not added any documents.'} /></div>
            ) : (
                <ul className="mt-3 divide-y divide-[var(--border)]">
                    {jda ? (
                        <li className="flex items-center gap-3 py-3">
                            <FileText className="h-5 w-5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                                {jdaUrl ? <a href={jdaUrl} target="_blank" rel="noreferrer noopener" className="text-sm font-medium text-[var(--text)] underline">Joint development agreement</a> : <p className="text-sm font-medium text-[var(--text)]">Joint development agreement</p>}
                                <p className="text-xs text-[var(--text-muted)]">{[project.jdaAgreementReference, project.jdaAgreementDate ? formatDate(project.jdaAgreementDate) : null].filter(Boolean).join(', ')}</p>
                            </div>
                        </li>
                    ) : null}
                    {items.map((item) => {
                        const url = safeHttpUrl(item.openUrl);
                        const isShared = item.visibilityStatus === 'published';
                        return (
                            <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                                <FileText className="h-5 w-5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                                <div className="min-w-[140px] flex-1">
                                    {url ? <a href={url} target="_blank" rel="noreferrer noopener" className="break-words text-sm font-medium text-[var(--text)] underline">{item.originalFilename || 'Document'}</a> : <p className="break-words text-sm font-medium text-[var(--text)]">{item.originalFilename || 'Document'} <span className="font-normal text-[var(--text-muted)]">(cannot be opened)</span></p>}
                                    {item.createdAt ? <p className="text-xs text-[var(--text-muted)]">{formatDate(item.createdAt)}</p> : null}
                                </div>
                                <StatusPill label={isShared ? 'Customer sees this' : 'Only your team'} tone={isShared ? 'success' : 'neutral'} />
                                {canManage ? (
                                    <RowMenu
                                        label={`More actions for ${item.originalFilename || 'document'}`}
                                        items={[
                                            { label: isShared ? 'Hide from customer' : 'Show to customer', icon: isShared ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />, onSelect: () => void share(item) },
                                            { label: 'Delete', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setDeleteId(item.id) },
                                        ]}
                                    />
                                ) : null}
                            </li>
                        );
                    })}
                </ul>
            )}

            {adding ? (
                <Modal title="Add document" onClose={() => setAdding(false)} size="md">
                    <form onSubmit={(event) => void save(event)} className="space-y-4">
                        {asLink ? (
                            <>
                                <Field label="Link" required><TextInput value={link} placeholder="https://" onChange={(event) => setLink(event.target.value)} /></Field>
                                <Field label="Name"><TextInput value={name} placeholder="Ground floor plan" onChange={(event) => setName(event.target.value)} /></Field>
                            </>
                        ) : (
                            <Field label="File" required description={`PDF, photo, Word or Excel, up to ${MAX_MB} MB.`}>
                                <input type="file" accept={ACCEPT} className="input-shell py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--surface-muted)] file:px-3 file:py-1.5 file:text-sm" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                            </Field>
                        )}
                        <label className="flex items-start gap-3 text-sm text-[var(--text)]">
                            <input type="checkbox" className="mt-0.5 h-5 w-5" checked={shared} onChange={(event) => setShared(event.target.checked)} />
                            <span>The customer can see this<span className="block text-[var(--text-secondary)]">Investors of this project see it too.</span></span>
                        </label>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <button type="button" className="text-sm font-medium text-[var(--primary-fg)] underline" onClick={() => setAsLink(!asLink)}>{asLink ? 'Choose a file instead' : 'Add a link instead'}</button>
                            <div className="flex gap-2">
                                <AppButton variant="secondary" onClick={() => setAdding(false)}>Cancel</AppButton>
                                <AppButton type="submit" loading={saving} loadingText="Saving…">Save</AppButton>
                            </div>
                        </div>
                    </form>
                </Modal>
            ) : null}
            <ConfirmDialog open={!!deleteId} title="Delete document?" message="The file is removed for your team and for the customer." danger confirmLabel="Delete document" onConfirm={() => void remove()} onCancel={() => setDeleteId(null)} />
        </PremiumCard>
    );
}
