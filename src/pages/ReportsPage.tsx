import { SkeletonLoader } from '@/components/loading/Loaders';
import { AppButton, PageHeader, PremiumCard } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { datesOf, REPORTS, type PeriodKind, type Report, type ReportCell, type ReportColumn, type ReportFigure, type ReportId, type ReportLink, type ReportTable } from '@/lib/report';
import { formatDate, formatINR } from '@/lib/utils';
import { apiGet, downloadFile } from '@/services/apiClient';
import { listProjects, type ProjectRecord } from '@/services/project.service';
import { ArrowLeft, BookOpen, Building2, CalendarDays, FileSpreadsheet, FileText, HandCoins, Percent, TrendingUp, Truck, WalletCards, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

const ICONS: Partial<Record<ReportId, LucideIcon>> = { month: CalendarDays, projects: TrendingUp, daybook: BookOpen, collect: HandCoins, pay: Truck, expenses: WalletCards, gst: Percent, flats: Building2 };
const PERIODS: Array<{ value: PeriodKind; title: string }> = [
    { value: 'month', title: 'This month' },
    { value: 'lastMonth', title: 'Last month' },
    { value: 'year', title: 'This year (April to March)' },
    { value: 'all', title: 'All dates' },
    { value: 'dates', title: 'Choose dates' },
];
const field = 'input-shell min-h-11 rounded-xl px-3 text-sm';

const shown = (kind: ReportColumn['kind'], value: ReportCell) => {
    if (value === null || value === '') return '';
    if (kind === 'date') return formatDate(String(value));
    if (typeof value !== 'number') return value;
    return kind === 'money' ? formatINR(value) : kind === 'percent' ? `${value}%` : value.toLocaleString('en-IN');
};

/** Where a row leads. A customer or supplier opens their statement. */
const linkOf = (to?: ReportLink): string | null =>
    !to ? null : to.kind === 'project' ? `/projects/${to.id}` : to.kind === 'booking' ? `/flat-billing/${to.id}/edit` : to.kind === 'customer' || to.kind === 'supplier' ? `/reports?report=${to.kind}&person=${to.id}` : null;

export default function ReportsPage() {
    const [params, setParams] = useSearchParams();
    const { push } = useToast();
    const { company } = useCompany();
    const id = (params.get('report') as ReportId | null) ?? (params.get('projectId') ? 'projects' : 'month');
    const person = params.get('person') ?? '';
    const about = REPORTS.find((one) => one.id === id);
    const isStatement = id === 'customer' || id === 'supplier';
    const hasPeriod = isStatement || (about && about.period !== 'none');
    const period = (params.get('period') as PeriodKind | null) ?? (isStatement ? 'all' : about && about.period !== 'none' ? about.period : 'all');
    const projectId = about?.byProject ? params.get('projectId') ?? '' : '';
    const dates = !hasPeriod ? { from: '', to: '' } : period === 'dates' ? { from: params.get('from') ?? '', to: params.get('to') ?? '' } : datesOf(period);
    const wrongDates = Boolean(dates.from && dates.to && dates.from > dates.to);

    const [projects, setProjects] = useState<ProjectRecord[]>([]);
    const [report, setReport] = useState<Report | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [again, setAgain] = useState(0);
    const [making, setMaking] = useState<'pdf' | 'xlsx' | null>(null);

    const query = new URLSearchParams(Object.entries({ from: dates.from, to: dates.to, projectId, person: isStatement ? person : '' }).filter(([, value]) => value)).toString();
    const path = `/api/reports/view/${id}?${query}`;

    useEffect(() => { void listProjects().then(setProjects); }, []);
    useEffect(() => {
        if (wrongDates) return;
        let here = true;
        setReport(null);
        setError(null);
        void apiGet<{ report: Report }>(path).then((result) => {
            if (!here) return;
            if (result.data?.report) setReport(result.data.report);
            else setError(result.error ?? 'Could not load this report.');
        });
        return () => { here = false; };
    }, [path, again, wrongDates]);

    // Every choice is in the address, so Back and a saved link open the same report
    const set = (change: Record<string, string>) => {
        const next = new URLSearchParams(params);
        for (const [name, value] of Object.entries(change)) {
            if (value) next.set(name, value);
            else next.delete(name);
        }
        setParams(next);
    };
    const download = async (format: 'pdf' | 'xlsx') => {
        if (!report) return;
        setMaking(format);
        const name = [report.title, report.scope, report.to].filter(Boolean).join(' ').replace(/[^\p{L}\p{N}]+/gu, '-');
        const problem = await downloadFile(`${path}${query ? '&' : ''}format=${format}`, `${name}.${format}`);
        setMaking(null);
        if (problem) push('error', problem);
    };

    return (
        <div className="space-y-5">
            <PageHeader
                title="Reports"
                description="Choose a report, then download it to send or print."
                actions={
                    <div className="flex items-center gap-2">
                        <AppButton variant="secondary" disabled={!report || making !== null} loading={making === 'xlsx'} loadingText="Making Excel…" onClick={() => void download('xlsx')}>
                            <FileSpreadsheet className="h-4 w-4" /> Excel
                        </AppButton>
                        <AppButton disabled={!report || making !== null} loading={making === 'pdf'} loadingText="Making PDF…" onClick={() => void download('pdf')}>
                            <FileText className="h-4 w-4" /> PDF
                        </AppButton>
                    </div>
                }
            />

            {isStatement ? (
                <Link to={`/reports?report=${id === 'customer' ? 'collect' : 'pay'}`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--primary)]">
                    <ArrowLeft className="h-4 w-4" /> {id === 'customer' ? 'To collect' : 'To pay'}
                </Link>
            ) : (
                <nav aria-label="Reports" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
                    {REPORTS.filter((one) => !one.flats || one.id === id || company?.settings.enabledBusinessModels?.includes('property_development')).map((one) => {
                        const Icon = ICONS[one.id] ?? FileText;
                        const on = one.id === id;
                        return (
                            <button key={one.id} type="button" aria-current={on ? 'page' : undefined} onClick={() => setParams({ report: one.id, ...(one.byProject && projectId ? { projectId } : {}) })} className={`flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${on ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'}`}>
                                <Icon className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                                <span>
                                    <span className="block text-sm font-semibold text-[var(--text)]">{one.title}</span>
                                    <span className="mt-0.5 hidden text-xs leading-5 text-[var(--text-secondary)] sm:block">{one.note}</span>
                                </span>
                            </button>
                        );
                    })}
                </nav>
            )}

            {(hasPeriod || about?.byProject) && (
                <div className="flex flex-wrap items-center gap-3">
                    {hasPeriod && (
                        <select aria-label="Dates" value={period} onChange={(event) => set({ period: event.target.value, ...(event.target.value === 'dates' ? datesOf('month') : { from: '', to: '' }) })} className={`${field} !w-auto`}>
                            {PERIODS.map((one) => <option key={one.value} value={one.value}>{one.title}</option>)}
                        </select>
                    )}
                    {hasPeriod && period === 'dates' && (
                        <>
                            <input type="date" aria-label="From" value={dates.from} onChange={(event) => set({ from: event.target.value })} className={`${field} !w-auto`} />
                            <span className="text-sm text-[var(--text-secondary)]">to</span>
                            <input type="date" aria-label="To" value={dates.to} onChange={(event) => set({ to: event.target.value })} className={`${field} !w-auto`} />
                        </>
                    )}
                    {about?.byProject && (
                        <select aria-label="Project" value={projectId} onChange={(event) => set({ projectId: event.target.value })} className={`${field} !w-auto max-w-full`}>
                            <option value="">All projects</option>
                            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                        </select>
                    )}
                </div>
            )}

            {wrongDates ? (
                <p className="text-sm text-[var(--danger)]">The first date is after the last one.</p>
            ) : error ? (
                <PremiumCard className="flex flex-col items-start gap-3 p-5 text-sm text-[var(--text)]">
                    {error}
                    <AppButton variant="secondary" onClick={() => setAgain(again + 1)}>Try again</AppButton>
                </PremiumCard>
            ) : !report ? (
                <PremiumCard className="p-5"><SkeletonLoader variant="table" rows={6} /></PremiumCard>
            ) : (
                <>
                    <h2 className="text-lg font-semibold text-[var(--text)]">{report.title}: {report.scope}</h2>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{report.figures.map((one) => <Figure key={one.name} figure={one} />)}</div>
                    {report.tables.map((table) => <Table key={table.title} table={table} />)}
                    {report.notes.map((note) => <p key={note} className="text-xs leading-5 text-[var(--text-secondary)]">{note}</p>)}
                </>
            )}
        </div>
    );
}

function Figure({ figure: { name, value, kind, tone } }: { figure: ReportFigure }) {
    const color = tone === 'late' && value ? 'text-[var(--danger)]' : tone === 'good' ? 'text-[var(--success-fg)]' : 'text-[var(--text)]';
    return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="text-xs text-[var(--text-secondary)]">{name}</p>
            <p className={`mt-1 text-lg font-bold tabular-nums sm:text-xl ${color}`}>{shown(kind ?? 'money', value)}</p>
        </div>
    );
}

const pageSize = 50;

function Table({ table }: { table: ReportTable }) {
    const [many, setMany] = useState(pageSize);
    const numeric = (column: ReportColumn) => !['text', 'date'].includes(column.kind);
    return (
        <PremiumCard className="overflow-hidden">
            <h3 className="border-b border-[var(--border)] px-5 py-3.5 text-base font-semibold text-[var(--text)]">{table.title}</h3>
            {table.rows.length === 0 ? (
                <p className="px-5 py-8 text-sm text-[var(--text-secondary)]">{table.empty}</p>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-[var(--text)]">
                        <thead>
                            <tr className="border-y border-[var(--border)] text-xs text-[var(--text-secondary)]">
                                {table.columns.map((column) => <th key={column.name} scope="col" className={`whitespace-nowrap px-4 py-2.5 font-semibold first:pl-5 last:pr-5 ${numeric(column) ? 'text-right' : 'text-left'}`}>{column.name}</th>)}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                            {table.rows.slice(0, many).map((row, i) => {
                                const link = linkOf(row.to);
                                return (
                                    <tr key={i} className="hover:bg-[var(--surface-soft)]">
                                        {row.cells.map((cell, at) => {
                                            const column = table.columns[at];
                                            const value = column.kind === 'money' && cell === 0 ? '-' : shown(column.kind, cell);
                                            const isLast = at === row.cells.length - 1;
                                            return (
                                                <td key={column.name} className={`px-4 py-2.5 first:pl-5 last:pr-5 ${numeric(column) || column.kind === 'date' ? 'whitespace-nowrap tabular-nums' : ''} ${numeric(column) ? 'text-right' : ''} ${isLast ? 'font-semibold' : ''} ${row.late && (isLast || column.name === 'Days late') ? 'text-[var(--danger)]' : ''}`}>
                                                    {column.phone === 'title' && link ? <Link to={link} className="font-semibold text-[var(--primary)] hover:underline">{value}</Link> : value}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })}
                        </tbody>
                        {table.total && (
                            <tfoot>
                                <tr className="border-t border-[var(--border-strong)] bg-[var(--surface-soft)] font-semibold">
                                    {table.total.map((cell, at) => <td key={table.columns[at].name} className={`whitespace-nowrap px-4 py-3 tabular-nums first:pl-5 last:pr-5 ${numeric(table.columns[at]) ? 'text-right' : ''}`}>{shown(table.columns[at].kind, cell)}</td>)}
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            )}
            {table.rows.length > many && (
                <div className="border-t border-[var(--border)] p-3 text-center">
                    <AppButton variant="secondary" onClick={() => setMany(many + pageSize)}>Show more ({table.rows.length - many} left)</AppButton>
                </div>
            )}
        </PremiumCard>
    );
}
