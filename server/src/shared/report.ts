// A report as the server gives it. The website and the app only draw it, and the PDF and the Excel file are made from
// the same object, so a number is the same everywhere.

export type ReportId = 'month' | 'projects' | 'daybook' | 'collect' | 'pay' | 'expenses' | 'gst' | 'flats' | 'supplier' | 'customer';
export type ReportCell = string | number | null;
/** phone: where the value goes in a row on a small screen. Left out, it is not shown there. */
export type ReportColumn = { name: string; kind: 'text' | 'date' | 'money' | 'number' | 'percent'; phone?: 'title' | 'note' | 'main' };
export type ReportLink = { kind: 'project' | 'invoice' | 'expense' | 'receipt' | 'customer' | 'supplier' | 'office' | 'booking'; id: string };
export type ReportRow = { cells: ReportCell[]; to?: ReportLink; late?: boolean };
export type ReportTable = { title: string; columns: ReportColumn[]; rows: ReportRow[]; total?: ReportCell[]; empty: string };
export type ReportFigure = { name: string; value: number; kind?: 'money' | 'percent'; tone?: 'good' | 'late' };
export type Report = {
  id: ReportId;
  title: string;
  /** What it covers: a project, a person, or the whole company */
  scope: string;
  from: string | null;
  to: string | null;
  figures: ReportFigure[];
  tables: ReportTable[];
  notes: string[];
};

/** period: the one a report opens with. none: it is about today. flats: only for a company that sells flats. */
export const REPORTS: Array<{ id: ReportId; title: string; note: string; period: 'month' | 'lastMonth' | 'all' | 'none'; byProject: boolean; flats?: boolean }> = [
  { id: 'month', title: 'Month summary', note: 'Money in, money out and the result of each project', period: 'month', byProject: false },
  { id: 'projects', title: 'Project profit', note: 'Billed, received, cost and profit so far', period: 'all', byProject: true },
  { id: 'daybook', title: 'Day book', note: 'Every rupee in and out, by cash, UPI or bank', period: 'month', byProject: true },
  { id: 'collect', title: 'To collect', note: 'Who has to pay you, and how late', period: 'none', byProject: true },
  { id: 'pay', title: 'To pay', note: 'Which suppliers you have to pay, and how late', period: 'none', byProject: true },
  { id: 'expenses', title: 'Expenses', note: 'What you spent, by type, supplier and project', period: 'month', byProject: true },
  { id: 'gst', title: 'GST for your CA', note: 'GST on your invoices and on your bills', period: 'lastMonth', byProject: false },
  { id: 'flats', title: 'Flat sales', note: 'Flats sold, paid, and still to collect', period: 'none', byProject: true, flats: true },
];
