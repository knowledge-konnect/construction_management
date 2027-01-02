import { MoreHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Three-dots action menu for table rows and page headers. Drawn on the page body so no table can clip or cover it; clicks never reach the row behind. */
export default function RowMenu({
    label,
    items,
}: {
    label: string;
    items: Array<{ label: string; icon: ReactNode; onSelect: () => void; danger?: boolean }>;
}) {
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState<{ top: number; right: number }>({ top: 0, right: 0 });

    const toggle = () => {
        if (!open && triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect();
            const menuHeight = items.length * 40 + 8;
            const placeAbove = rect.bottom + menuHeight + 8 > window.innerHeight;
            setPosition({
                top: placeAbove ? rect.top - menuHeight - 4 : rect.bottom + 4,
                right: Math.max(8, window.innerWidth - rect.right),
            });
        }
        setOpen((prev) => !prev);
    };

    useEffect(() => {
        if (!open) return undefined;
        const close = () => setOpen(false);
        const onPointerDown = (event: MouseEvent) => {
            const target = event.target as Node;
            if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false);
                triggerRef.current?.focus();
            }
        };
        menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        window.addEventListener('scroll', close, true);
        window.addEventListener('resize', close);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('scroll', close, true);
            window.removeEventListener('resize', close);
        };
    }, [open]);

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={(event) => {
                    event.stopPropagation();
                    toggle();
                }}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg md:h-8 md:w-8 text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
            {open ? createPortal(
                <div
                    ref={menuRef}
                    role="menu"
                    onClick={(event) => event.stopPropagation()}
                    style={{ position: 'fixed', top: position.top, right: position.right }}
                    className="z-[70] min-w-[170px] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[shadow:var(--shadow-pop)]"
                >
                    {items.map((item) => (
                        <button
                            key={item.label}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                setOpen(false);
                                item.onSelect();
                            }}
                            className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none ${item.danger
                                ? 'text-[var(--danger-fg)] hover:bg-[var(--danger-soft)] focus-visible:bg-[var(--danger-soft)]'
                                : 'text-[var(--text)] hover:bg-[var(--surface-soft)] focus-visible:bg-[var(--surface-soft)]'}`}
                        >
                            <span aria-hidden="true">{item.icon}</span>
                            {item.label}
                        </button>
                    ))}
                </div>,
                document.body,
            ) : null}
        </>
    );
}
