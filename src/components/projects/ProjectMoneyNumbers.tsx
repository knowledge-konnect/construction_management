import { PremiumCard } from '@/components/ui/DesignSystem';
import { fourNumbers } from '@/lib/financeDisplay';
import { formatINR } from '@/lib/utils';
import { getProjectFinancials } from '@/services/report.service';
import { useEffect, useState } from 'react';

type Money = NonNullable<Awaited<ReturnType<typeof getProjectFinancials>>>;

export default function ProjectMoneyNumbers({ projectId, refreshKey }: { projectId: string; refreshKey?: string }) {
    const [money, setMoney] = useState<Money | null>(null);
    useEffect(() => {
        let active = true;
        void getProjectFinancials(projectId).then((data) => { if (active) setMoney(data); });
        return () => { active = false; };
    }, [projectId, refreshKey]);
    if (!money) return null;

    return (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {fourNumbers(money).map((item) => (
                <PremiumCard key={item.label} className="p-4">
                    <p className="text-sm font-medium text-[var(--text-secondary)]">{item.label}</p>
                    <p className="mt-1 text-xl font-bold tabular-nums text-[var(--text)]">{formatINR(item.value)}</p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">{item.helper}</p>
                </PremiumCard>
            ))}
        </div>
    );
}
