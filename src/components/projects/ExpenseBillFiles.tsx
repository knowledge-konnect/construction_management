import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { readBase64 } from '@/lib/readFile';
import { safeHttpUrl } from '@/lib/safeUrl';
import { createProjectAttachmentResult, deleteProjectAttachment, listProjectAttachmentsResult, type ProjectAttachmentRecord, type ProjectExpenseRecord } from '@/services/projectCost.service';
import { FileText, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_MB = 7;

/** Photos or a PDF of the paper bill. Added here or with the phone; only the owner and admins see them. */
export default function ExpenseBillFiles({ expense, locked }: { expense: ProjectExpenseRecord; locked: boolean }) {
    const { push } = useToast();
    const input = useRef<HTMLInputElement>(null);
    const [files, setFiles] = useState<ProjectAttachmentRecord[]>();
    const [failed, setFailed] = useState(false);
    const [saving, setSaving] = useState(false);
    const [deleteId, setDeleteId] = useState<string | null>(null);

    const load = useCallback(async () => {
        const result = await listProjectAttachmentsResult(expense.projectId);
        setFailed(!result.ok);
        if (result.ok) setFiles(result.data.filter((one) => one.expenseId === expense.id));
    }, [expense.id, expense.projectId]);
    useEffect(() => void load(), [load]);

    const add = async (file: File | undefined) => {
        if (!file) return;
        if (file.size > MAX_MB * 1024 * 1024) return push('error', `This file is too large. The limit is ${MAX_MB} MB.`);
        setSaving(true);
        try {
            const result = await createProjectAttachmentResult({ projectId: expense.projectId, expenseId: expense.id, fileContent: await readBase64(file), originalFilename: file.name, visibilityStatus: 'internal' });
            if (!result.ok) return push('error', result.error);
            push('success', 'Bill added.');
            await load();
        } catch {
            push('error', 'This file could not be read. Please try again.');
        } finally {
            setSaving(false);
            if (input.current) input.current.value = '';
        }
    };

    const remove = async () => {
        if (!deleteId) return;
        const ok = await deleteProjectAttachment(deleteId);
        setDeleteId(null);
        push(ok ? 'success' : 'error', ok ? 'Bill removed.' : 'Could not remove this right now. Please try again.');
        if (ok) await load();
    };

    if (locked && !failed && !files?.length) return null;
    return (
        <section>
            <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-[var(--text)]">Bill photo</h3>
                {!locked && (
                    <>
                        <input ref={input} type="file" accept=".jpg,.jpeg,.png,.pdf" className="hidden" aria-label="Bill photo or PDF" onChange={(event) => void add(event.target.files?.[0])} />
                        <AppButton variant="outline" className="!min-h-[32px] !px-2.5 !py-1 text-xs" loading={saving} onClick={() => input.current?.click()}>
                            <Plus className="h-3.5 w-3.5" />
                            Add photo or PDF
                        </AppButton>
                    </>
                )}
            </div>
            {failed ? (
                <p className="text-sm text-[var(--text-muted)]">The bill photos could not be loaded. <button type="button" className="font-medium text-[var(--primary-fg)] underline" onClick={() => void load()}>Try again</button></p>
            ) : !files ? (
                <p className="text-sm text-[var(--text-muted)]">Loading…</p>
            ) : files.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">No photo of this bill yet.</p>
            ) : (
                <ul className="flex flex-wrap gap-3">
                    {files.map((file) => {
                        const url = safeHttpUrl(file.openUrl);
                        const picture = /\.(jpe?g|png)$/i.test(file.originalFilename);
                        return (
                            <li key={file.id} className="relative">
                                <a href={url ?? undefined} target="_blank" rel="noreferrer noopener" title={file.originalFilename} className="flex h-28 w-36 flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] text-xs text-[var(--text-secondary)]">
                                    {picture && url ? <img src={url} alt={`Bill: ${file.originalFilename}`} className="h-full w-full object-cover" /> : <><FileText className="h-6 w-6 text-[var(--primary)]" aria-hidden="true" /><span className="line-clamp-2 break-all px-2 text-center">{file.originalFilename}</span></>}
                                </a>
                                {!locked && (
                                    <button type="button" aria-label={`Remove ${file.originalFilename}`} onClick={() => setDeleteId(file.id)} className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-[rgba(30,42,50,0.7)] text-white hover:bg-[var(--navy)]">
                                        <X className="h-4 w-4" />
                                    </button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            <ConfirmDialog open={!!deleteId} title="Remove this bill photo?" message="It is deleted here and in the app. The expense stays." danger confirmLabel="Remove" onConfirm={() => void remove()} onCancel={() => setDeleteId(null)} />
        </section>
    );
}
