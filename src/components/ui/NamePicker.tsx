import { AppButton } from '@/components/ui/DesignSystem';
import { findSavedContact, mobileDigits, searchPeople } from '@/lib/contactMatch';
import { isValidMobile } from '@/lib/utils';
import { createPartyResult, listParties, updatePartyResult, type PartyRecord } from '@/services/party.service';
import { Check, Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

export type NameKind = 'customer' | 'supplier' | 'investor' | 'landowner';
type Option = { id: string; name: string; mobile?: string | null };

const roleOf = (kind: NameKind) => ({ isCustomer: kind === 'customer', isSupplier: kind === 'supplier', isInvestor: kind === 'investor' });
const hasRole = (party: PartyRecord, kind: NameKind) => kind === 'landowner' || (kind === 'customer' ? party.isCustomer : kind === 'supplier' ? party.isSupplier : party.isInvestor);

/**
 * Choose a person by typing the name. A name that is not saved yet is added here, so nobody has to leave the form.
 * onAdded gets the new contact: put it in your list and choose it.
 */
export default function NamePicker({ kind, options, value, onChange, onAdded, placeholder, label, clearable = false, disabled = false }: {
    kind: NameKind;
    options: Option[];
    value: string;
    onChange: (id: string) => void;
    onAdded: (party: PartyRecord) => void;
    placeholder?: string;
    /** For screen readers, when the label on the page is not tied to this box. */
    label: string;
    clearable?: boolean;
    disabled?: boolean;
}) {
    const chosen = options.find((one) => one.id === value) ?? null;
    const [typed, setTyped] = useState('');
    const [open, setOpen] = useState(false);
    const [at, setAt] = useState(0);
    const [adding, setAdding] = useState<{ name: string; mobile: string; id?: string } | null>(null);
    const [saved, setSaved] = useState<{ by: 'name' | 'mobile'; person: PartyRecord } | null>(null);
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    const mobileInput = useRef<HTMLInputElement | null>(null);
    const listId = useId();

    const found = searchPeople(options, typed);
    const query = typed.trim();
    const needsMobile = kind === 'customer';
    // The last line of the list adds a new name
    const last = found.length;

    useEffect(() => setAt(0), [typed, open]);
    useEffect(() => {
        if (!open) return;
        const close = (event: PointerEvent) => {
            if (!box.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('pointerdown', close);
        return () => document.removeEventListener('pointerdown', close);
    }, [open]);

    const choose = (id: string) => {
        setTyped('');
        setOpen(false);
        const one = options.find((option) => option.id === id);
        // A contact can be saved without a mobile number, but a bill and a payment need it: ask for it here
        if (one && needsMobile && !mobileDigits(one.mobile)) {
            setAdding({ id, name: one.name, mobile: '' });
            setSaved(null);
            setProblem('');
            return;
        }
        onChange(id);
    };
    const startAdding = () => {
        const isNumber = /^[\d\s+]{5,}$/.test(query);
        setAdding({ name: isNumber ? '' : query, mobile: isNumber ? mobileDigits(query) : '' });
        setSaved(null);
        setProblem('');
        setOpen(false);
        setTimeout(() => mobileInput.current?.focus(), 0);
    };
    const done = (party: PartyRecord) => {
        onAdded(party);
        setAdding(null);
        setSaved(null);
        setTyped('');
    };

    const save = async (anyway = false) => {
        if (!adding || busy) return;
        const name = adding.name.trim();
        const mobile = adding.mobile.trim();
        if (!name) return setProblem('Enter the name.');
        if (needsMobile && !mobile) return setProblem('Enter the mobile number. Invoices and payments need it.');
        if (mobile && !isValidMobile(mobile)) return setProblem('Enter a 10-digit mobile number.');
        setBusy(true);
        setProblem('');
        try {
            if (adding.id) {
                const result = await updatePartyResult(adding.id, { mobile });
                return result.ok ? done(result.data) : setProblem(result.error);
            }
            const match = anyway ? null : findSavedContact(await listParties(undefined, 'all'), name, mobile);
            if (match) return setSaved(match);
            const result = await createPartyResult({ name, mobile: mobile || null, ...roleOf(kind) });
            if (!result.ok) return setProblem(result.error);
            done(result.data);
        } finally {
            setBusy(false);
        }
    };

    // The same person, for example a supplier who is now a customer too
    const chooseSaved = async () => {
        if (!saved || !adding || busy) return;
        const { person } = saved;
        const mobile = person.mobile || adding.mobile.trim();
        setBusy(true);
        try {
            if (hasRole(person, kind) && person.isActive && mobile === person.mobile) return done(person);
            const role = roleOf(kind);
            const result = await updatePartyResult(person.id, {
                isCustomer: person.isCustomer || role.isCustomer,
                isSupplier: person.isSupplier || role.isSupplier,
                isInvestor: person.isInvestor || role.isInvestor,
                isActive: true,
                ...(mobile !== person.mobile ? { mobile } : {}),
            });
            if (!result.ok) {
                setSaved(null);
                return setProblem(result.error);
            }
            done(result.data);
        } finally {
            setBusy(false);
        }
    };

    if (adding) {
        return (
            <div className="space-y-3 rounded-[var(--radius-card)] border border-[var(--primary)] bg-[var(--primary-soft)] p-3">
                <p className="text-sm font-semibold text-[var(--text)]">{adding.id ? `Mobile number of ${adding.name}` : `New ${kind}`}</p>
                {saved ? (
                    <>
                        <input tabIndex={-1} aria-hidden="true" className="sr-only" value="" onChange={() => undefined} ref={(input) => input?.setCustomValidity('Choose one of these first.')} />
                        <p className="text-sm text-[var(--text)]">
                            {saved.by === 'name' ? `${saved.person.name} is saved already${saved.person.mobile ? `, ${saved.person.mobile}` : ''}.` : `This mobile number is saved for ${saved.person.name}.`}
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <AppButton onClick={() => void chooseSaved()} loading={busy} loadingText="Saving…">Use {saved.person.name}</AppButton>
                            {saved.by === 'mobile' ? <AppButton variant="secondary" disabled={busy} onClick={() => void save(true)}>Add {adding.name.trim()} too</AppButton> : null}
                            <AppButton variant="secondary" disabled={busy} onClick={() => setSaved(null)}>Back</AppButton>
                        </div>
                    </>
                ) : (
                    <>
                        <div
                            className="grid gap-2 sm:grid-cols-2"
                            onKeyDown={(event) => {
                                if (event.key !== 'Enter') return;
                                event.preventDefault(); // it would save the form around this box
                                void save();
                            }}
                        >
                            {adding.id ? null : <input aria-label={`Name of the ${kind}`} placeholder="Name" value={adding.name} onChange={(event) => setAdding({ ...adding, name: event.target.value })} className="input-shell" />}
                            <input
                                ref={(input) => {
                                    mobileInput.current = input;
                                    // The form around this box waits, so the typed name is not lost
                                    input?.setCustomValidity('Save this name first, or cancel it.');
                                }}
                                aria-label={`Mobile number of the ${kind}`}
                                placeholder={needsMobile ? 'Mobile number' : 'Mobile number (optional)'}
                                inputMode="numeric"
                                value={adding.mobile}
                                onChange={(event) => setAdding({ ...adding, mobile: mobileDigits(event.target.value) })}
                                className="input-shell"
                            />
                        </div>
                        {problem ? <p role="alert" className="text-sm font-medium text-[var(--danger-fg)]">{problem}</p> : <p className="text-xs text-[var(--text-secondary)]">You can add the address and GST number later.</p>}
                        <div className="flex flex-wrap gap-2">
                            <AppButton onClick={() => void save()} loading={busy} loadingText="Saving…">{adding.id ? 'Save number' : `Save ${kind}`}</AppButton>
                            <AppButton variant="secondary" disabled={busy} onClick={() => setAdding(null)}>Cancel</AppButton>
                        </div>
                    </>
                )}
            </div>
        );
    }

    const line = (selected: boolean) => `flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm ${selected ? 'bg-[var(--surface-soft)]' : ''} hover:bg-[var(--surface-soft)]`;
    return (
        <div ref={box}>
            <div className="relative">
                <input
                    ref={(input) => input?.setCustomValidity(typed.trim() && !chosen ? 'Choose the name from the list, or add it.' : '')}
                    role="combobox"
                    aria-label={label}
                    aria-expanded={open}
                    aria-controls={listId}
                    aria-activedescendant={open ? `${listId}-${at}` : undefined}
                    aria-autocomplete="list"
                    autoComplete="off"
                    disabled={disabled}
                    placeholder={placeholder ?? `Type a name, or add a new ${kind}`}
                    value={open ? typed : (chosen ? `${chosen.name}${chosen.mobile ? ` · ${chosen.mobile}` : ''}` : typed)}
                    onFocus={() => {
                        if (chosen) setTyped('');
                        setOpen(true);
                    }}
                    onChange={(event) => {
                        setTyped(event.target.value);
                        setOpen(true);
                    }}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape' && open) {
                            event.stopPropagation();
                            setOpen(false);
                        } else if (event.key === 'Tab') setOpen(false);
                        else if (event.key === 'ArrowDown') {
                            event.preventDefault();
                            setOpen(true);
                            setAt(Math.min(last, at + 1));
                        } else if (event.key === 'ArrowUp') {
                            event.preventDefault();
                            setAt(Math.max(0, at - 1));
                        } else if (event.key === 'Enter') {
                            event.preventDefault();
                            if (!open) setOpen(true);
                            else if (at < last) choose(found[at].id);
                            else startAdding();
                        }
                    }}
                    className={`input-shell ${clearable && chosen ? 'pr-10' : ''}`}
                />
                {clearable && chosen && !disabled ? (
                    <button type="button" aria-label={`Clear the ${kind}`} onClick={() => choose('')} className="absolute inset-y-0 right-1 my-auto inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-soft)]">
                        <X className="h-4 w-4" />
                    </button>
                ) : null}
            </div>
            {open ? (
                // In the page and not above it, so a pop-up form does not cut it off
                <div id={listId} role="listbox" aria-label={label} className="mt-1 overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)] bg-white shadow-sm">
                    <div className="max-h-56 overflow-y-auto">
                        {found.map((one, i) => (
                            <button key={one.id} id={`${listId}-${i}`} type="button" role="option" aria-selected={one.id === value} tabIndex={-1} onClick={() => choose(one.id)} className={line(i === at)}>
                                <span className="min-w-0 flex-1 truncate">
                                    <span className="font-medium text-[var(--text)]">{one.name}</span>
                                    {one.mobile ? <span className="text-[var(--text-muted)]"> · {one.mobile}</span> : null}
                                </span>
                                {one.id === value ? <Check className="h-4 w-4 text-[var(--primary-fg)]" aria-hidden="true" /> : null}
                            </button>
                        ))}
                        {found.length === 0 ? <p className="px-3 py-2.5 text-sm text-[var(--text-muted)]">{query ? `No saved ${kind} with this name.` : `No ${kind} saved yet.`}</p> : null}
                    </div>
                    <button id={`${listId}-${last}`} type="button" role="option" aria-selected={false} tabIndex={-1} onClick={startAdding} className={`${line(at === last)} border-t border-[var(--border)] font-semibold text-[var(--primary-fg)]`}>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span className="truncate">{query ? `Add “${query}”` : `Add a new ${kind}`}</span>
                    </button>
                </div>
            ) : null}
        </div>
    );
}
