import { AppButton } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { flatNumbersOf } from '@/lib/contactMatch';
import { createProjectUnitResult, type ProjectUnitShareType } from '@/services/projectUnit.service';
import { useState } from 'react';

/** Adds the flats of one floor in one go: 101, 102, 103. */
export default function AddFlats({ projectId, joint, onAdded }: { projectId: string; joint: boolean; onAdded: () => void }) {
    const { push } = useToast();
    const [numbers, setNumbers] = useState('');
    const [floor, setFloor] = useState('');
    const [share, setShare] = useState<ProjectUnitShareType>('builder');
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);
    const list = flatNumbersOf(numbers);

    const save = async () => {
        if (busy) return;
        if (!list.length) return setProblem('Enter the flat numbers.');
        if (floor.trim() && !Number.isInteger(Number(floor))) return setProblem('Floor must be a whole number. 0 is the ground floor.');
        setBusy(true);
        setProblem('');
        let left = list;
        let error = '';
        for (const flatNo of list) {
            const result = await createProjectUnitResult(projectId, { flatNo, floor: floor.trim() || null, shareType: share, status: share === 'landowner' ? 'allocated' : 'available' });
            if (!result.ok) {
                error = `Flat ${flatNo}: ${result.error}`;
                break;
            }
            left = left.slice(1);
        }
        setBusy(false);
        setProblem(error);
        // What is saved leaves the box, so a second try does not add it again
        setNumbers(left.join(', '));
        // This box closes when the project has flats, so a flat that was refused is told outside it
        if (error) push('error', error);
        else push('success', list.length > 1 ? `${list.length} flats added.` : 'Flat added.');
        if (left.length < list.length) onAdded();
    };

    return (
        <div
            className="space-y-3"
            onKeyDown={(event) => {
                if (event.key !== 'Enter' || (event.target as HTMLElement).tagName !== 'INPUT') return;
                event.preventDefault(); // it would save the form around this
                void save();
            }}
        >
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                <label className="block text-sm text-[var(--text)]">
                    <span className="mb-1 block font-medium">Flat numbers on one floor</span>
                    <input className="input-shell" placeholder="101, 102, 103" value={numbers} onChange={(event) => setNumbers(event.target.value)} />
                </label>
                <label className="block text-sm text-[var(--text)]">
                    <span className="mb-1 block font-medium">Floor</span>
                    <input className="input-shell" placeholder="1" value={floor} onChange={(event) => setFloor(event.target.value)} />
                </label>
            </div>
            {joint ? (
                <label className="block text-sm text-[var(--text)]">
                    <span className="mb-1 block font-medium">Whose flats are they?</span>
                    <select className="input-shell" value={share} onChange={(event) => setShare(event.target.value as ProjectUnitShareType)}>
                        <option value="builder">Builder</option>
                        <option value="landowner">Landowner</option>
                    </select>
                </label>
            ) : null}
            {problem ? <p role="alert" className="text-sm font-medium text-[var(--danger-fg)]">{problem}</p> : null}
            <AppButton onClick={() => void save()} loading={busy} loadingText="Adding…">{list.length > 1 ? `Add ${list.length} flats` : 'Add flat'}</AppButton>
        </div>
    );
}
