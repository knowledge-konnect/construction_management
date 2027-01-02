/**
 * Pure project rules (no database access) so they can be unit tested.
 */

/** snake_case column name -> camelCase alias accepted from older clients. */
export const PROJECT_FIELD_ALIASES: ReadonlyArray<readonly [string, string]> = [
    ['customer_id', 'customerId'],
    ['source_document_id', 'sourceDocumentId'],
    ['project_type_id', 'projectTypeId'],
    ['project_type_snapshot', 'projectTypeSnapshot'],
    ['business_model', 'businessModel'],
    ['development_arrangement', 'developmentArrangement'],
    ['total_project_flats', 'totalProjectFlats'],
    ['landowner_party_id', 'landownerPartyId'],
    ['jda_agreement_reference', 'jdaAgreementReference'],
    ['jda_agreement_document_url', 'jdaAgreementDocumentUrl'],
    ['jda_agreement_date', 'jdaAgreementDate'],
    ['builder_share_units', 'builderShareUnits'],
    ['landowner_share_units', 'landownerShareUnits'],
    ['projected_sales_value', 'projectedSalesValue'],
    ['land_cost', 'landCost'],
    ['site_address', 'siteAddress'],
    ['contract_amount', 'contractAmount'],
    ['budget_amount', 'budgetAmount'],
    ['start_date', 'startDate'],
    ['expected_end_date', 'expectedEndDate'],
    ['actual_end_date', 'actualEndDate'],
];

/** Fields that only exist for a property development project. */
export const DEVELOPMENT_ONLY_FIELDS = [
    'development_arrangement',
    'total_project_flats',
    'landowner_party_id',
    'jda_agreement_reference',
    'jda_agreement_document_url',
    'jda_agreement_date',
    'builder_share_units',
    'landowner_share_units',
] as const;

/** Fields that only exist for a joint development (everything in the list above except the arrangement itself). */
export const JOINT_DEVELOPMENT_ONLY_FIELDS = DEVELOPMENT_ONLY_FIELDS.filter((field) => field !== 'development_arrangement');

function hasOwn(target: object, key: string) {
    return Object.prototype.hasOwnProperty.call(target, key);
}

/**
 * Reads a field from a request body that may use snake_case or camelCase.
 * Unlike `body.a ?? body.b`, an explicit `null` is returned as `null`, so a client can clear a field.
 * Returns `undefined` only when the field was not sent at all.
 */
export function pickField(body: unknown, snake: string, camel: string): unknown {
    if (!body || typeof body !== 'object') return undefined;
    const source = body as Record<string, unknown>;
    if (hasOwn(source, snake) && source[snake] !== undefined) return source[snake];
    if (hasOwn(source, camel) && source[camel] !== undefined) return source[camel];
    return undefined;
}

/** The request body as snake_case, keeping explicit nulls and dropping fields that were not sent. */
export function normalizeProjectBody(body: unknown): Record<string, unknown> {
    const normalized: Record<string, unknown> = {};
    if (!body || typeof body !== 'object') return normalized;
    const aliases = new Set(PROJECT_FIELD_ALIASES.map(([, camel]) => camel));
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
        if (value !== undefined && !aliases.has(key)) normalized[key] = value;
    }
    for (const [snake, camel] of PROJECT_FIELD_ALIASES) {
        const value = pickField(body, snake, camel);
        if (value !== undefined) normalized[snake] = value;
    }
    return normalized;
}

/**
 * Applies a partial update to the stored project and returns the full next state, which is what gets validated.
 * Fields that cannot exist for the resulting business model / development arrangement are cleared, so switching
 * from property development, or from joint to self development, never leaves orphaned landowner or JDA data.
 */
export function buildNextProjectState(current: Record<string, unknown> | null, changes: Record<string, unknown>) {
    const next: Record<string, unknown> = { ...(current ?? {}), ...changes };
    const forcedNulls: string[] = [];

    const model = typeof next.business_model === 'string' ? next.business_model.trim().toLowerCase() : next.business_model;
    if (model !== 'property_development') {
        for (const field of DEVELOPMENT_ONLY_FIELDS) {
            if (next[field] !== null && next[field] !== undefined) forcedNulls.push(field);
            next[field] = null;
        }
    } else if (next.development_arrangement === 'self') {
        for (const field of JOINT_DEVELOPMENT_ONLY_FIELDS) {
            if (next[field] !== null && next[field] !== undefined) forcedNulls.push(field);
            next[field] = null;
        }
    }

    return { next, forcedNulls };
}

/** True when a database error is the (company_id, project_number) uniqueness violation. */
export function isProjectNumberConflict(err: unknown): boolean {
    const error = err as { code?: unknown; message?: unknown; details?: unknown; constraint?: unknown } | null;
    if (!error || String(error.code ?? '') !== '23505') return false;
    const text = `${error.constraint ?? ''} ${error.message ?? ''} ${error.details ?? ''}`.toLowerCase();
    return text.includes('project_number');
}

/** Next `PRJ-nnn` after the highest number already used by any project of the company, deleted ones included. */
export function nextProjectNumber(existingNumbers: ReadonlyArray<string | null | undefined>): string {
    let highest = 0;
    for (const value of existingNumbers) {
        const match = String(value ?? '').match(/(\d+)$/);
        if (match) {
            const parsed = Number(match[1]);
            if (parsed > highest) highest = parsed;
        }
    }
    return `PRJ-${String(highest + 1).padStart(3, '0')}`;
}

export interface ProjectFinancialCounts {
    clientReceipts: number;
    supplierBills: number;
    investorContributions: number;
    bookingReceipts: number;
    purchaseOrders: number;
    materialReceipts: number;
}

const FINANCIAL_LABELS: Array<[keyof ProjectFinancialCounts, string, string]> = [
    ['clientReceipts', 'customer receipt', 'customer receipts'],
    ['supplierBills', 'supplier bill', 'supplier bills'],
    ['investorContributions', 'investor contribution', 'investor contributions'],
    ['bookingReceipts', 'flat booking', 'flat bookings'],
    ['purchaseOrders', 'purchase order', 'purchase orders'],
    ['materialReceipts', 'material receipt', 'material receipts'],
];

/** Null when a project can be deleted, otherwise the user-facing reason it cannot. */
export function describeDeleteBlockers(counts: ProjectFinancialCounts): string | null {
    const parts = FINANCIAL_LABELS
        .filter(([key]) => counts[key] > 0)
        .map(([key, one, many]) => `${counts[key]} ${counts[key] === 1 ? one : many}`);
    if (parts.length === 0) return null;
    return `This project has financial records (${parts.join(', ')}) and cannot be deleted. Cancel those records, or set the project to Cancelled to close it.`;
}

/** Null when re-mapping a project's source quotation is harmless, otherwise the warning to confirm first. */
export function describeRemapWarning(counts: Pick<ProjectFinancialCounts, 'clientReceipts' | 'bookingReceipts'>): string | null {
    const parts: string[] = [];
    if (counts.clientReceipts > 0) parts.push(`${counts.clientReceipts} customer ${counts.clientReceipts === 1 ? 'receipt' : 'receipts'}`);
    if (counts.bookingReceipts > 0) parts.push(`${counts.bookingReceipts} flat ${counts.bookingReceipts === 1 ? 'booking' : 'bookings'}`);
    if (parts.length === 0) return null;
    return `This project already has ${parts.join(' and ')} recorded against the current quotation. Changing the source quotation does not move or change them. Confirm to continue.`;
}

/**
 * Whether a project's customer may change, given its non-cancelled invoices and non-voided receipts.
 * Apartment (property development) projects are exempt: they sell flats to many buyers. Clearing the
 * customer is allowed, because it only removes the customer restriction and leaves records unchanged.
 * Returns the reason to show when the change is refused, or null when it may go ahead.
 */
export function describeCustomerChangeBlock(
    change: { businessModel: unknown; currentCustomerId: unknown; nextCustomerId: unknown },
    counts: { invoices: number; receipts: number },
): string | null {
    if (change.businessModel === 'property_development') return null;
    if (!change.nextCustomerId || change.nextCustomerId === (change.currentCustomerId ?? null)) return null;
    const parts: string[] = [];
    if (counts.invoices > 0) parts.push(`${counts.invoices} ${counts.invoices === 1 ? 'invoice' : 'invoices'}`);
    if (counts.receipts > 0) parts.push(`${counts.receipts} ${counts.receipts === 1 ? 'receipt' : 'receipts'}`);
    if (parts.length === 0) return null;
    return `The customer cannot be changed because this project already has ${parts.join(' and ')} for the current customer. Those records are not moved to a new customer. Cancel them first, or create a separate project for the new customer.`;
}

/** True when the version the user edited from is no longer the saved one. Compares moments, not text. */
export function isStaleVersion(expected: unknown, current: unknown): boolean {
    if (expected === undefined || expected === null || expected === '') return false;
    const expectedTime = Date.parse(String(expected));
    const currentTime = Date.parse(String(current ?? ''));
    if (Number.isNaN(expectedTime) || Number.isNaN(currentTime)) return false;
    return expectedTime !== currentTime;
}

export interface StageProgressInput {
    status?: string | null;
    completion_percentage?: number | string | null;
    completionPercentage?: number | string | null;
}

export interface StageProgress {
    /** 0-100, or null when the project has no countable stages. */
    percent: number | null;
    /** Stages counted towards progress (skipped stages are left out). */
    countedStages: number;
    /** Completed stages. */
    completedStages: number;
    /** All stages, including skipped. */
    totalStages: number;
}

/**
 * Project progress from its stages. Completed counts as 100%, skipped stages are left out entirely, and every
 * other stage contributes its own completion percentage. Mirrored by src/lib/stageProgress.ts for the UI.
 */
export function computeStageProgress(stages: ReadonlyArray<StageProgressInput>): StageProgress {
    let sum = 0;
    let counted = 0;
    let completed = 0;
    for (const stage of stages) {
        if (stage.status === 'skipped') continue;
        counted += 1;
        if (stage.status === 'completed') {
            completed += 1;
            sum += 100;
            continue;
        }
        const raw = Number(stage.completion_percentage ?? stage.completionPercentage ?? 0);
        sum += Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0;
    }
    return {
        percent: counted > 0 ? Math.round(sum / counted) : null,
        countedStages: counted,
        completedStages: completed,
        totalStages: stages.length,
    };
}

/** A property development project has no contract amount: its revenue is the projected sales value. */
export function contractAmountForModel(businessModel: unknown, amount: unknown): number {
    const model = typeof businessModel === 'string' ? businessModel.trim().toLowerCase() : businessModel;
    if (model === 'property_development') return 0;
    const parsed = Number(amount ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
}

/** Shown after creating a project when no stage template matched its category and business type. */
export function stageSetupNotice(stageCount: number): string | null {
    return stageCount > 0
        ? null
        : 'No stage template exists for this category and business type, so no stages were added. Add the stages you need on the Execution tab.';
}

// ─── Stages ───────────────────────────────────────────────────────────────────

const STAGE_STATUSES = ['pending', 'in_progress', 'completed', 'on_hold', 'skipped'] as const;
const STAGE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}/;

export type StageFields = {
    name?: string | null;
    status?: string | null;
    completion_percentage?: number | string | null;
    planned_start_date?: string | null;
    planned_end_date?: string | null;
    actual_start_date?: string | null;
    actual_end_date?: string | null;
};

export type StageUpdateResult = { ok: true; updates: Record<string, unknown> } | { ok: false; error: string };

/**
 * Works out the stage columns to save from a create or update payload, so status, completion and the actual dates
 * stay consistent: Completed is always 100%, a stage at 100% is Completed, Pending has no progress, work that
 * starts gets an actual start date, and finishing gets an actual end date (reopening clears it).
 * `existing` is null for a new stage. `today` is the India date (yyyy-mm-dd).
 */
/** A project as staff see it: nothing about its price, budget or profit. */
export function withoutMoney<T extends Record<string, any>>(project: T): T {
    return { ...project, contract_amount: null, budget_amount: null, projected_sales_value: null, land_cost: null };
}

/** The last day something happened on a project: a site update, a work stage started or finished, or the project added. */
export function lastActivityDate(project: { created_at?: string | null }, stages: Array<{ actual_start_date?: string | null; actual_end_date?: string | null }>, latestUpdate: string | null): string | null {
    const days = [latestUpdate, project.created_at, ...stages.flatMap((stage) => [stage.actual_start_date, stage.actual_end_date])]
        .filter((day): day is string => !!day)
        .map((day) => day.slice(0, 10));
    return days.sort().pop() ?? null;
}

export function resolveStageUpdate(existing: StageFields | null, payload: Record<string, any>, today: string): StageUpdateResult {
    const given = (key: string) => payload[key] !== undefined;
    const fail = (error: string): StageUpdateResult => ({ ok: false, error });
    const updates: Record<string, unknown> = {};

    if (!existing || given('name')) {
        const name = String(payload.name ?? '').trim();
        if (!name) return fail('Stage name is required.');
        if (name.length > 200) return fail('Stage name must be 200 characters or fewer.');
        updates.name = name;
    }

    let status = String(existing?.status ?? 'pending');
    const statusGiven = given('status');
    if (statusGiven) {
        if (!STAGE_STATUSES.includes(payload.status)) return fail(`Stage status must be one of: ${STAGE_STATUSES.join(', ')}.`);
        status = payload.status;
    }

    let percent = Number(existing?.completion_percentage ?? 0);
    const percentGiven = given('completionPercentage');
    if (percentGiven) {
        const raw = payload.completionPercentage;
        const parsed = raw === null || raw === '' ? Number.NaN : Number(raw);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return fail('Completion must be a number between 0 and 100.');
        percent = Math.round(parsed * 100) / 100;
    }

    if (statusGiven || percentGiven) {
        if (statusGiven && status === 'completed') {
            percent = 100;
        } else if (statusGiven && status === 'pending') {
            if (percentGiven && percent > 0) return fail('A pending stage cannot have progress. Set it to In progress, or set completion to 0.');
            percent = 0;
        } else if (statusGiven && status === 'in_progress' && percent >= 100) {
            return fail('A stage at 100% must be marked Completed.');
        } else if (!statusGiven) {
            // Only the percentage was sent: it decides the status, unless the stage is on hold or skipped.
            if (status !== 'skipped' && status !== 'on_hold') {
                if (percent >= 100) status = 'completed';
                else if (status === 'completed') status = 'in_progress';
                else if (percent > 0 && status === 'pending') status = 'in_progress';
            }
        }
        updates.status = status;
        updates.completion_percentage = percent;
    }

    const dateValue = (key: string): string | null | undefined => {
        if (!given(key)) return undefined;
        const raw = payload[key];
        if (raw === null || raw === '') return null;
        return typeof raw === 'string' && STAGE_DATE_PATTERN.test(raw) && !Number.isNaN(Date.parse(raw.slice(0, 10))) ? raw.slice(0, 10) : 'invalid';
    };
    const dates: Record<string, string | null | undefined> = {
        planned_start_date: dateValue('plannedStartDate'),
        planned_end_date: dateValue('plannedEndDate'),
        actual_start_date: dateValue('actualStartDate'),
        actual_end_date: dateValue('actualEndDate'),
    };
    if (Object.values(dates).includes('invalid')) return fail('Stage dates must be valid dates (yyyy-mm-dd).');

    for (const key of Object.keys(dates)) {
        if (dates[key] !== undefined) updates[key] = dates[key];
    }

    if (statusGiven || percentGiven) {
        const had = (key: keyof StageFields) => (existing?.[key] ? String(existing[key]).slice(0, 10) : null);
        let actualStart = dates.actual_start_date !== undefined ? dates.actual_start_date : had('actual_start_date');
        let actualEnd = dates.actual_end_date !== undefined ? dates.actual_end_date : had('actual_end_date');
        if ((status === 'in_progress' || status === 'completed') && !actualStart) actualStart = today;
        if (status === 'completed' && !actualEnd) actualEnd = today;
        if ((status === 'pending' || status === 'in_progress' || status === 'on_hold') && dates.actual_end_date === undefined) actualEnd = null;
        if (status === 'pending' && dates.actual_start_date === undefined) actualStart = null;
        updates.actual_start_date = actualStart ?? null;
        updates.actual_end_date = actualEnd ?? null;
    }

    const finalValue = (key: string, fallback: keyof StageFields): string | null => {
        if (key in updates) return (updates[key] as string | null) ?? null;
        return existing?.[fallback] ? String(existing[fallback]).slice(0, 10) : null;
    };
    const plannedStart = finalValue('planned_start_date', 'planned_start_date');
    const plannedEnd = finalValue('planned_end_date', 'planned_end_date');
    if (plannedStart && plannedEnd && plannedEnd < plannedStart) return fail('Planned end date cannot be earlier than the planned start date.');
    const actualStartFinal = finalValue('actual_start_date', 'actual_start_date');
    const actualEndFinal = finalValue('actual_end_date', 'actual_end_date');
    if (actualStartFinal && actualEndFinal && actualEndFinal < actualStartFinal) return fail('Actual end date cannot be earlier than the actual start date.');

    return { ok: true, updates };
}

/** Moves `id` to the 1-based `position` in an ordered list of ids (clamped to the list). Other ids keep their order. */
export function moveInOrder(ids: readonly string[], id: string, position: number): string[] {
    const without = ids.filter((value) => value !== id);
    const index = Math.min(Math.max(Math.floor(position) - 1, 0), without.length);
    return [...without.slice(0, index), id, ...without.slice(index)];
}

/** The rows whose sequence number has to change so that the given order becomes 1..n. */
export function sequenceChanges(order: readonly string[], current: ReadonlyMap<string, number>): Array<{ id: string; sequence: number }> {
    const changes: Array<{ id: string; sequence: number }> = [];
    order.forEach((id, index) => {
        if (current.get(id) !== index + 1) changes.push({ id, sequence: index + 1 });
    });
    return changes;
}

// ─── Supplier bills ───────────────────────────────────────────────────────────

const EXPENSE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}/;

/**
 * Checks the fields of a supplier bill or direct expense. Returns a user-safe message, or null when fine.
 * Only fields that are present are checked. A bill is never voided through create or edit: use the void action.
 */
/** The GST inside a bill has to be less than the bill. Both are what the bill has after the change. */
export function billGstError(gstAmount: unknown, billAmount: unknown): string | null {
    const gst = Number(gstAmount ?? 0);
    if (!Number.isFinite(gst) || gst < 0) return 'GST must be 0 or more.';
    return gst > 0 && gst >= Number(billAmount ?? 0) ? 'GST must be less than the bill amount.' : null;
}

export function expenseRuleError(
    fields: { billAmount?: unknown; status?: unknown; billDate?: unknown; dueDate?: unknown; currentBillDate?: unknown; currentDueDate?: unknown; expenseType?: unknown; currentStatus?: unknown },
    options: { creating: boolean },
): string | null {
    if (fields.billAmount !== undefined || options.creating) {
        const amount = fields.billAmount === null || fields.billAmount === '' || fields.billAmount === undefined ? Number.NaN : Number(fields.billAmount);
        if (!Number.isFinite(amount) || amount <= 0) return 'Bill amount must be greater than 0.';
    }
    if (fields.status === 'void') return 'A bill cannot be cancelled from here. Use the Cancel action instead.';
    // A direct expense is either paid or unpaid. An unchanged legacy value is not rejected, so old rows can still be edited.
    if (fields.expenseType === 'direct' && fields.status === 'partially_paid' && fields.currentStatus !== 'partially_paid') {
        return 'A direct expense is either paid or unpaid. Use a supplier bill for part payments.';
    }
    const asDate = (value: unknown): string | null | 'invalid' => {
        if (value === undefined || value === null || value === '') return null;
        return typeof value === 'string' && EXPENSE_DATE_PATTERN.test(value) && !Number.isNaN(Date.parse(value.slice(0, 10))) ? value.slice(0, 10) : 'invalid';
    };
    const billDate = asDate(fields.billDate !== undefined ? fields.billDate : fields.currentBillDate);
    const dueDate = asDate(fields.dueDate !== undefined ? fields.dueDate : fields.currentDueDate);
    if (billDate === 'invalid' || dueDate === 'invalid') return 'Bill and due dates must be valid dates (yyyy-mm-dd).';
    if (billDate && dueDate && dueDate < billDate) return 'Due date cannot be earlier than the bill date.';
    return null;
}
