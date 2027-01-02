import AddFlats from '@/components/projects/AddFlats';
import { PremiumCard } from '@/components/ui/DesignSystem';
import NamePicker from '@/components/ui/NamePicker';
import { useToast } from '@/context/ToastContext';
import { billingCustomerOf } from '@/services/billingCustomer.service';
import { listParties, type PartyRecord } from '@/services/party.service';
import { updateProjectResult, type ProjectRecord } from '@/services/project.service';
import { listProjectUnits } from '@/services/projectUnit.service';
import { useCallback, useEffect, useState } from 'react';

/** What a new project still needs before money can come in: its customer, or for flats the flats themselves. */
export default function ProjectSetup({ project, onChanged }: { project: ProjectRecord; onChanged: () => Promise<void> | void }) {
    const { push } = useToast();
    const sellsFlats = project.businessModel === 'property_development';
    const needsCustomer = !sellsFlats && !project.customerId && project.status !== 'cancelled';
    const [people, setPeople] = useState<PartyRecord[]>([]);
    const [flats, setFlats] = useState<number | null>(null);
    const [saving, setSaving] = useState(false);

    const countFlats = useCallback(async () => setFlats((await listProjectUnits(project.id)).units.length), [project.id]);
    useEffect(() => {
        if (needsCustomer) void listParties(undefined, 'customer', '', { activeOnly: true }).then(setPeople);
        else if (sellsFlats) void countFlats();
    }, [needsCustomer, sellsFlats, countFlats]);

    const setCustomer = async (party: PartyRecord | undefined) => {
        if (!party || saving) return;
        setSaving(true);
        try {
            const customer = await billingCustomerOf(party);
            if (!customer.ok) return push('error', customer.error);
            const result = await updateProjectResult(project.id, { customerId: customer.data.id }, { expectedUpdatedAt: project.updatedAt });
            if (!result.ok) return push('error', result.error || 'Could not save the customer. Please try again.');
            push('success', `${party.name} is the customer of this project.`);
            await onChanged();
        } finally {
            setSaving(false);
        }
    };

    if (needsCustomer) {
        return (
            <PremiumCard className="p-5">
                <h2 className="text-base font-semibold text-[var(--text)]">Add the customer</h2>
                <p className="mb-3 mt-1 text-sm text-[var(--text-secondary)]">Then you can take payments, send extra work, and share the progress.</p>
                <div className="max-w-xl">
                    <NamePicker kind="customer" label="Customer" disabled={saving} options={people} value="" onChange={(id) => void setCustomer(people.find((one) => one.id === id))} onAdded={(party) => void setCustomer(party)} />
                </div>
            </PremiumCard>
        );
    }
    if (sellsFlats && flats === 0 && project.status !== 'cancelled') {
        return (
            <PremiumCard className="p-5">
                <h2 className="text-base font-semibold text-[var(--text)]">Add the flats</h2>
                <p className="mb-3 mt-1 text-sm text-[var(--text-secondary)]">Then you can book them for buyers.</p>
                <div className="max-w-xl">
                    <AddFlats
                        projectId={project.id}
                        joint={project.developmentArrangement === 'joint_development'}
                        onAdded={() => void countFlats()}
                    />
                </div>
            </PremiumCard>
        );
    }
    return null;
}
