import { Modal } from '@/components/ui/DesignSystem';
import { formatDate } from '@/lib/utils';
import type { SitePhoto } from '@/services/siteUpdates.service';
import { useState } from 'react';

/** Small photos in a row. A click opens the photo with who sent it, when, and the note. */
export default function SitePhotos({ photos, limit = 4 }: { photos: SitePhoto[]; limit?: number }) {
    const [open, setOpen] = useState<SitePhoto | null>(null);
    const [all, setAll] = useState(false);
    if (photos.length === 0) return null;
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
                    <p className="mt-1 text-sm text-[var(--text-muted)]">{[open.by, formatDate(open.at)].filter(Boolean).join(', ')}</p>
                </Modal>
            ) : null}
        </>
    );
}
