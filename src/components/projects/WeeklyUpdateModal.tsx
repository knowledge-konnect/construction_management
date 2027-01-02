import { AppButton, Modal } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { whatsAppUrl } from '@/lib/whatsApp';
import { downloadFile } from '@/services/apiClient';
import { getWeeklyUpdate, sharePhotos, type WeeklyUpdate } from '@/services/siteUpdates.service';
import { Check, FileText } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

/** The week's news for the customer. The builder reads and changes it, chooses photos, and sends it on WhatsApp. */
export default function WeeklyUpdateModal({ projectId, onClose, onShared }: { projectId: string; onClose: () => void; onShared: () => void }) {
    const { push } = useToast();
    const [update, setUpdate] = useState<WeeklyUpdate | null>(null);
    const [message, setMessage] = useState('');
    const [chosen, setChosen] = useState<string[]>([]);
    const [files, setFiles] = useState<Record<string, File>>({});
    const [busy, setBusy] = useState(false);
    const [making, setMaking] = useState(false);

    useEffect(() => {
        let active = true;
        void getWeeklyUpdate(projectId).then(({ data, error }) => {
            if (!active) return;
            if (!data) {
                push('error', error || 'Could not prepare the update. Please try again.');
                onClose();
                return;
            }
            setUpdate(data);
            setMessage(data.message);
            setChosen(data.photos.slice(0, 4).map((photo) => photo.id));
            // Phones can put the photos into WhatsApp. They must be ready before the tap on the button.
            if (typeof navigator.canShare === 'function') {
                for (const photo of data.photos.slice(0, 10)) {
                    void fetch(photo.photoUrl).then((res) => (res.ok ? res.blob() : Promise.reject(new Error('photo')))).then((blob) => {
                        if (active) setFiles((current) => ({ ...current, [photo.id]: new File([blob], `site-${photo.id.slice(0, 8)}.jpg`, { type: 'image/jpeg' }) }));
                    }).catch(() => undefined);
                }
            }
        });
        return () => { active = false; };
        // Only once: the builder may be changing the message already
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [projectId]);

    const shareFiles = useMemo(() => chosen.map((id) => files[id]).filter(Boolean), [chosen, files]);
    const canSendPhotos = shareFiles.length > 0 && shareFiles.length === chosen.length && typeof navigator.canShare === 'function' && navigator.canShare({ files: shareFiles });

    const send = async (withPhotos: boolean) => {
        setBusy(true);
        // Open WhatsApp first: a browser blocks a window that opens after waiting for the server
        const sent = withPhotos
            ? navigator.share({ text: message, files: shareFiles }).then(() => true, () => false)
            : Promise.resolve(Boolean(window.open(whatsAppUrl(update?.customer?.mobile, message), '_blank', 'noopener,noreferrer')) || true);
        const ok = await sent;
        if (ok && chosen.length > 0) {
            const { error } = await sharePhotos(projectId, chosen);
            if (error) push('error', 'The message is ready, but the photos could not be put on the customer page.');
            else onShared();
        }
        setBusy(false);
        if (ok) onClose();
    };

    const makePdf = async () => {
        setMaking(true);
        const problem = await downloadFile(`/api/projects/${projectId}/progress-pdf?photos=${chosen.join(',')}`, 'Progress-report.pdf');
        setMaking(false);
        if (problem) push('error', problem);
    };

    return (
        <Modal title="Send weekly update" onClose={onClose} size="lg">
            {!update ? <p className="text-sm text-[var(--text-muted)]">Preparing…</p> : (
                <div className="space-y-4">
                    <label className="block text-sm font-medium text-[var(--text)]">
                        <span>Message{update.customer ? ` to ${update.customer.name}` : ''}</span>
                        <textarea className="input-shell mt-1.5 min-h-[190px] py-2.5" value={message} onChange={(event) => setMessage(event.target.value)} />
                    </label>
                    {update.photos.length > 0 ? (
                        <fieldset>
                            <legend className="text-sm font-medium text-[var(--text)]">Photos of this week</legend>
                            <div className="mt-2 flex flex-wrap gap-2">
                                {update.photos.map((photo) => {
                                    const on = chosen.includes(photo.id);
                                    return (
                                        <button key={photo.id} type="button" aria-pressed={on} aria-label={photo.note || photo.stage || 'Site photo'} onClick={() => setChosen(on ? chosen.filter((id) => id !== photo.id) : [...chosen, photo.id])} className={`relative h-20 w-20 overflow-hidden rounded-lg border-2 ${on ? 'border-[var(--primary)]' : 'border-[var(--border)] opacity-60'}`}>
                                            <img src={photo.photoUrl} alt="" className="h-full w-full object-cover" />
                                            {on ? <span className="absolute right-1 top-1 rounded-full bg-[var(--primary)] p-0.5 text-white"><Check className="h-3 w-3" /></span> : null}
                                        </button>
                                    );
                                })}
                            </div>
                            <p className="mt-2 text-sm text-[var(--text-secondary)]">{update.canOpen ? 'The chosen photos also show on the customer page.' : 'Invite the customer from the Overview, and they can also see the photos on their own page.'}</p>
                        </fieldset>
                    ) : <p className="text-sm text-[var(--text-secondary)]">No site photos in the last 7 days.</p>}
                    <div className="flex flex-wrap justify-end gap-2">
                        <AppButton variant="secondary" className="sm:mr-auto" disabled={busy || making} loading={making} loadingText="Making PDF…" onClick={() => void makePdf()}><FileText className="h-4 w-4" /> Progress PDF</AppButton>
                        <AppButton variant={canSendPhotos ? 'secondary' : 'primary'} disabled={busy || !message.trim()} onClick={() => void send(false)}>{canSendPhotos ? 'Send words only' : 'Send on WhatsApp'}</AppButton>
                        {canSendPhotos ? <AppButton disabled={busy || !message.trim()} onClick={() => void send(true)}>Send with photos</AppButton> : null}
                    </div>
                </div>
            )}
        </Modal>
    );
}
