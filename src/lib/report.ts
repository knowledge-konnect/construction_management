import { todayInIndia } from './quotationStatus';
// The report itself comes from the server, which also makes its PDF and Excel file.
export * from '../../server/src/shared/report';

export type PeriodKind = 'month' | 'lastMonth' | 'year' | 'all' | 'dates';

const lastDay = (month: string) => `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, '0')}`;
const monthBefore = (month: string) => {
    const [year, number] = month.split('-').map(Number);
    return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, '0')}`;
};

/** The dates of a period. The year of accounts starts on 1 April. */
export function datesOf(kind: PeriodKind, today = todayInIndia()): { from: string; to: string } {
    const month = today.slice(0, 7);
    if (kind === 'month') return { from: `${month}-01`, to: lastDay(month) };
    if (kind === 'lastMonth') return { from: `${monthBefore(month)}-01`, to: lastDay(monthBefore(month)) };
    if (kind === 'year') {
        const year = Number(today.slice(0, 4)) - (today.slice(5, 7) < '04' ? 1 : 0);
        return { from: `${year}-04-01`, to: `${year + 1}-03-31` };
    }
    return { from: '', to: '' };
}
