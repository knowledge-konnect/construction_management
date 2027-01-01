import { AppButton, Modal } from '@/components/ui/DesignSystem';
import { formatDate } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { updateProjectProgressUpdate } from '@/services/projectCost.service';
import type { SitePhoto } from '@/services/siteUpdates.service';
import { useState } from 'react';

/** Small photos in a row. A click opens the photo with who sent it, when, and the note. */
export default function SitePhotos({ photos, limit = 4, onShared }: { photos: SitePhoto[]; limit?: number; /** Given to owners and admins, who choose what the customer sees. */ onShared?: () => void }) {
    const { push } = useToast();
    const [busy, setBusy] = useState(false);
    const [open, setOpen] = useState<SitePhoto | null>(null);
    const [all, setAll] = useState(false);
    if (photos.length === 0) return null;
    const share = async (photo: SitePhoto) => {
        setBusy(true);
        const saved = await updateProjectProgressUpdate(photo.id, { visibilityStatus: photo.shared ? 'draft' : 'published' }).catch(() => null);
        setBusy(false);
        if (!saved) return push('error', 'Could not change this photo. Please try again.');
        push('success', photo.shared ? 'The customer does not see this photo any more.' : 'The customer can see this photo now.');
        setOpen(null);
        onShared?.();
    };
    const shown = all ? photos : photos.slice(0, limit);

    return (
        <>
            <div className="mt-2 flex flex-wrap items-center gap-2">
                {shown.map((photo) => (
                    <button key={photo.id} type="button" onClick={() => setOpen(photo)} className="h-14 w-14 overflow-hidden rounded-lg border border-[var(--border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
                        <img src={photo.photoUrl} alt={photo.note || `Site photo, ${formatDate(photo.at)}`} loading="lazy" className="h-full w-full object-cover" />
                    </button>
                ))}
                {photos.length > shown.length ? (
                    <button type="button" onClick={() => setAll(true)} className="h-14 rounded-lg px-3 text-sm font-medium text-[var(--primary-fg)] hover:bg-[var(--surface-soft)]">{photos.length - shown.length} more</button>
                ) : null}
            </div>
            {open ? (
                <Modal title={open.stage ?? 'Site photo'} onClose={() => setOpen(null)} size="lg">
                    <img src={open.photoUrl} alt={open.note || 'Site photo'} className="max-h-[65vh] w-full rounded-xl bg-[var(--surface-soft)] object-contain" />
                    {open.note ? <p className="mt-3 text-sm text-[var(--text)]">{open.note}</p> : null}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-[var(--text-muted)]">{[open.by, formatDate(open.at), open.shared ? 'the customer sees this' : ''].filter(Boolean).join(', ')}</p>
                        {onShared ? <AppButton variant={open.shared ? 'secondary' : 'primary'} disabled={busy} onClick={() => void share(open)}>{open.shared ? 'Hide from customer' : 'Show to customer'}</AppButton> : null}
                    </div>
                </Modal>
            ) : null}
        </>
    );
}
