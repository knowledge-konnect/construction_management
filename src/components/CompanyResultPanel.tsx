import { PremiumCard } from '@/components/ui/DesignSystem';
import { formatINR } from '@/lib/utils';
import type { CompanyResultFigures } from '@/services/report.service';

type Line = { label: string; value: number | null | undefined; subtotal?: boolean; total?: boolean };

/**
 * Project figures and company overhead side by side, each sum spelled out. All-projects view only: overhead belongs
 * to no project. A null figure means overhead could not be read, shown as "Not available" and never as ₹0.
 */
export default function CompanyResultPanel({ figures, periodLabel }: { figures: CompanyResultFigures; periodLabel: string }) {
    const groups: Array<{ title: string; lines: Line[]; note: string }> = [
        {
            title: 'Expenses',
            lines: [
                { label: 'Project expenses', value: figures.projectSpend },
                { label: 'Office Expenses', value: figures.companyOverhead },
                { label: 'Total expenses', value: figures.totalSpend, total: true },
            ],
            note: 'Bills and expenses by date, paid or not.',
        },
        {
            title: 'Result',
            lines: [
                { label: 'Project revenue (excl. GST)', value: figures.projectRevenue },
                { label: 'Less project expenses', value: figures.projectSpend },
                ...(figures.projectGstClaimed ? [{ label: 'Add back GST you claim on bills', value: figures.projectGstClaimed }] : []),
                { label: 'Project result', value: figures.projectResult, subtotal: true },
                { label: 'Less office & general expenses', value: figures.companyOverhead },
                { label: 'Company result after office & general expenses', value: figures.profitAfterOverhead, total: true },
            ],
            note: 'Revenue is issued invoices without GST, so it is lower than Total Invoiced when GST is charged. A management figure, not statutory profit.',
        },
        {
            title: 'Cash',
            lines: [
                { label: 'Cash in – cash out', value: figures.projectNetCashFlow },
                { label: 'Less office & general expenses paid', value: figures.companyOverheadPaid },
                { label: 'Cash in – cash out after office & general expenses', value: figures.companyNetCashFlowAfterOverhead, total: true },
            ],
            note: 'Money received minus money paid. Not a bank balance.',
        },
    ];

    return (
        <PremiumCard className="overflow-hidden print:break-inside-avoid">
            <div className="border-b border-[var(--border)] px-5 py-4">
                <h2 className="text-base font-semibold text-[var(--text)]">Company result after office & general expenses</h2>
                <p className="mt-1 text-xs text-[var(--text-muted)]">{periodLabel}. Office & general expenses are never added to a project's costs.</p>
            </div>
            <div className="grid divide-y divide-[var(--border)] md:grid-cols-3 md:divide-x md:divide-y-0">
                {groups.map((group) => (
                    <section key={group.title} aria-label={group.title} className="px-5 py-4">
                        <h3 className="text-sm font-semibold text-[var(--text)]">{group.title}</h3>
                        <dl className="mt-3 space-y-2">
                            {group.lines.map((line) => (
                                <div
                                    key={line.label}
                                    className={`flex items-baseline justify-between gap-3 text-sm ${line.total || line.subtotal ? 'border-t border-[var(--border)] pt-2 font-semibold text-[var(--text)]' : 'text-[var(--text-secondary)]'}`}
                                >
                                    <dt>{line.label}</dt>
                                    <dd className={`whitespace-nowrap tabular-nums ${(line.total || line.subtotal) && (line.value ?? 0) < 0 ? 'text-[var(--danger-fg)]' : ''}`}>
                                        {line.value == null ? 'Not available' : formatINR(line.value)}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                        <p className="mt-3 text-xs text-[var(--text-muted)]">{group.note}</p>
                    </section>
                ))}
            </div>
        </PremiumCard>
    );
}
