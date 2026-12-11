import { type ProjectExpenseStatus, type ProjectProgressVisibility, type ProjectReceiptPaymentMethod, type ProjectStageStatus } from '@/services/projectCost.service';

export const stageStatuses: ProjectStageStatus[] = ['pending', 'in_progress', 'completed', 'on_hold', 'skipped'];
export const progressVisibilityStatuses: ProjectProgressVisibility[] = ['draft', 'published'];
export const expenseStatuses: ProjectExpenseStatus[] = ['unpaid', 'partially_paid', 'paid', 'void'];
export const receiptMethods: ProjectReceiptPaymentMethod[] = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'];
export const inputClass = 'w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]';
export const labelClass = 'mb-1.5 block text-sm font-medium text-[var(--text-secondary)]';
export const tableEditButtonClass = '!px-2.5 !py-1.5 !bg-[var(--surface-muted)] hover:!bg-[var(--border)] !border !border-[var(--border)]';
export const tableDeleteButtonClass = '!px-2.5 !py-1.5 !bg-[var(--danger-soft)] hover:!bg-red-200 !border !border-[var(--danger-border)]';
export const asInputDate = (value?: string | null) => (value ? value.slice(0, 10) : '');
export const parseNumber = (value: string) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};
export const parseOptionalNumber = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    return parseNumber(trimmed);
};
export function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
    return (
        <label className="block">
            <span className={labelClass}>{label}{required ? <span className="text-[var(--danger-fg)]"> *</span> : null}</span>
            {children}
        </label>
    );
}
export const projectTabs = [
    'Overview',
    'Progress',
    'Budget',
    'Inventory',
    'Documents',
    'People',
] as const;
export type ProjectTab = (typeof projectTabs)[number];
export const stageStatusLabelMap: Record<ProjectStageStatus, string> = {
    pending: 'Not Started',
    in_progress: 'In Progress',
    completed: 'Completed',
    on_hold: 'On Hold',
    skipped: 'Skipped',
};
