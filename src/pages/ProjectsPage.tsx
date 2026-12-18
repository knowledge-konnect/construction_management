import ConfirmDialog from '@/components/ConfirmDialog';
import { SkeletonLoader } from '@/components/loading/Loaders';
import {
    ProjectAttachmentsPanel,
    ProjectExecutionPanel,
    ProjectFinancePanel,
    ProjectInventoryPanel,
    ProjectOverviewPanel,
} from '@/components/projects/ProjectDetailTabs';
import DataTable, { CellStack, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import { AppButton, PageHeader, PremiumCard, StatusPill, TabList } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { BUSINESS_MODEL_OPTIONS, calculateProjectedMargin, getBusinessModelFormConfig, type BusinessModel } from '@/lib/businessModels';
import type { Quotation } from '@/lib/models';
import { safeHttpUrl } from '@/lib/safeUrl';
import { buildProjectPrefillFromQuotation, getAvailableSourceQuotations, hasPrefillEdits } from '@/lib/projectQuotationLinking';
import { formatDate, formatINR } from '@/lib/utils';
import { listCustomers, type CustomerRecord } from '@/services/customer.service';
import { listDocumentsWithSource } from '@/services/document.service';
import { listMasterData, type MasterItem } from '@/services/masterData.service';
import { listParties, type PartyRecord } from '@/services/party.service';
import { listProjectStages } from '@/services/projectCost.service';
import { createProjectResult, deleteProjectResult, getProject, listProjects, updateProjectResult, type ProjectRecord } from '@/services/project.service';
import { Activity, CalendarClock, CheckCircle2, ChevronDown, Eye, FolderKanban, Info, MapPin, MoreHorizontal, Pencil, Plus, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

const statusLabelMap: Record<string, string> = {
    planned: 'Planned',
    in_progress: 'In progress',
    on_hold: 'On hold',
    completed: 'Completed',
    cancelled: 'Cancelled',
};

const statusToneMap: Record<string, 'neutral' | 'success' | 'warning' | 'danger' | 'info'> = {
    planned: 'neutral',
    in_progress: 'info',
    on_hold: 'warning',
    completed: 'success',
    cancelled: 'danger',
};

const ACTIVE_PROJECT_STATUSES: ProjectRecord['status'][] = ['planned', 'in_progress', 'on_hold'];

const formatCurrency = (value: number) => formatINR(Number(value ?? 0));

type ProjectFormState = {
    name: string;
    description: string;
    siteAddress: string;
    contractAmount: string;
    budgetAmount: string;
    projectedSalesValue: string;
    landCost: string;
    developmentArrangement: 'self' | 'joint_development';
    totalProjectFlats: string;
    landownerPartyId: string;
    jdaAgreementReference: string;
    jdaAgreementDocumentUrl: string;
    jdaAgreementDate: string;
    builderShareUnits: string;
    landownerShareUnits: string;
    startDate: string;
    expectedEndDate: string;
    projectTypeId: string;
    projectTypeSnapshot: string;
    /** Empty until chosen. A project made from a quotation must pick one explicitly (a quotation has no business type). */
    businessModel: BusinessModel | '';
    customerId: string;
    sourceQuotationId: string;
};

const getDefaultProjectFormState = (enabledModels: BusinessModel[] = []): ProjectFormState => ({
    name: '',
    description: '',
    siteAddress: '',
    contractAmount: '',
    budgetAmount: '',
    projectedSalesValue: '',
    landCost: '',
    developmentArrangement: 'self',
    totalProjectFlats: '',
    landownerPartyId: '',
    jdaAgreementReference: '',
    jdaAgreementDocumentUrl: '',
    jdaAgreementDate: '',
    builderShareUnits: '',
    landownerShareUnits: '',
    startDate: '',
    expectedEndDate: '',
    projectTypeId: '',
    projectTypeSnapshot: '',
    businessModel: enabledModels[0] ?? BUSINESS_MODEL_OPTIONS[0]?.value ?? 'contract_construction',
    customerId: '',
    sourceQuotationId: '',
});

const mapProjectToForm = (project: ProjectRecord): ProjectFormState => ({
    name: project.name,
    description: project.description ?? '',
    siteAddress: project.siteAddress ?? '',
    contractAmount: String(project.contractAmount ?? 0),
    budgetAmount: project.budgetAmount == null ? '' : String(project.budgetAmount),
    projectedSalesValue: String(project.projectedSalesValue ?? 0),
    landCost: String(project.landCost ?? 0),
    developmentArrangement: project.developmentArrangement ?? 'self',
    totalProjectFlats: project.totalProjectFlats == null ? '' : String(project.totalProjectFlats),
    landownerPartyId: project.landownerPartyId ?? '',
    jdaAgreementReference: project.jdaAgreementReference ?? '',
    jdaAgreementDocumentUrl: project.jdaAgreementDocumentUrl ?? '',
    jdaAgreementDate: project.jdaAgreementDate ?? '',
    builderShareUnits: project.builderShareUnits == null ? '' : String(project.builderShareUnits),
    landownerShareUnits: project.landownerShareUnits == null ? '' : String(project.landownerShareUnits),
    startDate: project.startDate ?? '',
    expectedEndDate: project.expectedEndDate ?? '',
    projectTypeId: project.projectTypeId ?? '',
    projectTypeSnapshot: project.projectTypeSnapshot ?? '',
    businessModel: project.businessModel ?? (BUSINESS_MODEL_OPTIONS[0]?.value ?? 'contract_construction'),
    customerId: project.customerId ?? '',
    sourceQuotationId: project.sourceDocumentId ?? '',
});

const getProjectFormErrorMessage = (form: ProjectFormState): string | null => {
    if (!form.name.trim()) {
        return 'Project name is required.';
    }

    if (!form.projectTypeId.trim()) {
        return 'Project category is required. Select a project type.';
    }

    if (!form.businessModel) {
        return 'Select a business type for this project.';
    }

    if (form.jdaAgreementDocumentUrl.trim() && !safeHttpUrl(form.jdaAgreementDocumentUrl)) {
        return 'JDA document link must start with http:// or https://.';
    }

    if (form.startDate && form.expectedEndDate && form.expectedEndDate < form.startDate) {
        return 'Expected end date cannot be before the start date.';
    }

    const contractValue = form.contractAmount.trim() ? Number(form.contractAmount) : 0;
    const projectBudget = form.budgetAmount.trim() ? Number(form.budgetAmount) : null;
    const projectedSalesValue = form.projectedSalesValue.trim() ? Number(form.projectedSalesValue) : 0;
    const landCostValue = form.landCost.trim() ? Number(form.landCost) : 0;
    const isPropertyDevelopment = form.businessModel === 'property_development';
    const isJointDevelopment = isPropertyDevelopment && form.developmentArrangement === 'joint_development';

    if (!isPropertyDevelopment && (!Number.isFinite(contractValue) || contractValue < 0)) {
        return 'Contract amount must be 0 or greater.';
    }
    if (projectBudget !== null && (!Number.isFinite(projectBudget) || projectBudget < 0)) {
        return 'Estimated construction cost must be 0 or greater.';
    }
    if (!Number.isFinite(projectedSalesValue) || projectedSalesValue < 0) {
        return isJointDevelopment
            ? 'Builder share expected sales value must be 0 or greater.'
            : 'Expected flat sales value must be 0 or greater.';
    }
    if (!Number.isFinite(landCostValue) || landCostValue < 0) {
        return 'Land purchase cost must be 0 or greater.';
    }

    if (form.businessModel === 'property_development') {
        if (!form.developmentArrangement || (form.developmentArrangement !== 'self' && form.developmentArrangement !== 'joint_development')) {
            return 'Property development projects require a development type.';
        }

        if (form.developmentArrangement === 'joint_development') {
            const totalProjectFlatsValue = form.totalProjectFlats.trim() ? Number(form.totalProjectFlats) : null;
            const builderShareUnitsValue = form.builderShareUnits.trim() ? Number(form.builderShareUnits) : null;
            const landownerShareUnitsValue = form.landownerShareUnits.trim() ? Number(form.landownerShareUnits) : null;

            if (!form.landownerPartyId.trim()) {
                return 'Joint development requires a landowner.';
            }
            if (totalProjectFlatsValue === null) {
                return 'Joint development requires total flats.';
            }
            if (builderShareUnitsValue === null || landownerShareUnitsValue === null) {
                return 'Joint development requires builder flats and landowner flats.';
            }
            if (!Number.isInteger(totalProjectFlatsValue) || totalProjectFlatsValue <= 0) {
                return 'Total flats must be a whole number greater than zero.';
            }
            if (!Number.isInteger(builderShareUnitsValue) || builderShareUnitsValue < 0) {
                return "Builder's flats must be a non-negative whole number.";
            }
            if (!Number.isInteger(landownerShareUnitsValue) || landownerShareUnitsValue < 0) {
                return "Landowner's flats must be a non-negative whole number.";
            }
            if (builderShareUnitsValue + landownerShareUnitsValue !== totalProjectFlatsValue) {
                return 'Builder and landowner flats must add up to the total flats.';
            }
        }
    }

    const hasDevelopmentSpecificFields = [
        form.landownerPartyId,
        form.jdaAgreementReference,
        form.jdaAgreementDocumentUrl,
        form.jdaAgreementDate,
        form.totalProjectFlats,
        form.builderShareUnits,
        form.landownerShareUnits,
    ].some((value) => value !== undefined && value !== null && value.trim() !== '');

    if (hasDevelopmentSpecificFields && form.businessModel !== 'property_development') {
        return 'Development-specific fields are only used for property development projects.';
    }

    return null;
};

const clearJointDevelopmentFields = (form: ProjectFormState): ProjectFormState => ({
    ...form,
    totalProjectFlats: '',
    landownerPartyId: '',
    jdaAgreementReference: '',
    jdaAgreementDocumentUrl: '',
    jdaAgreementDate: '',
    builderShareUnits: '',
    landownerShareUnits: '',
});

function getProjectSummary(project: ProjectRecord) {
    return {
        location: project.siteAddress || project.customer?.address || 'Location pending',
        startDate: project.startDate ? formatDate(project.startDate) : 'Start date pending',
        expectedCompletionDate: project.expectedEndDate ? formatDate(project.expectedEndDate) : 'Completion date pending',
    };
}

function getProjectFinancialSummary(project: ProjectRecord) {
    const businessTypeLabel = BUSINESS_MODEL_OPTIONS.find((option) => option.value === project.businessModel)?.label ?? 'Business model pending';
    const expectedMargin = calculateProjectedMargin({
        businessModel: project.businessModel ?? 'contract_construction',
        developmentArrangement: project.developmentArrangement ?? 'self',
        contractAmount: project.contractAmount,
        budgetAmount: project.budgetAmount ?? 0,
        projectedSalesValue: project.projectedSalesValue ?? 0,
        landCost: project.landCost ?? 0,
    });

    if (project.businessModel === 'property_development') {
        return {
            title: businessTypeLabel,
            primary: `Projected sales: ${formatCurrency(project.projectedSalesValue ?? 0)}`,
            secondary: `Expected project profit: ${expectedMargin === null ? 'N/A' : formatCurrency(expectedMargin)}`,
        };
    }

    return {
        title: businessTypeLabel,
        primary: `Contract value: ${formatCurrency(project.contractAmount ?? 0)}`,
        secondary: `Expected project profit: ${expectedMargin === null ? 'N/A' : formatCurrency(expectedMargin)}`,
    };
}

const formFieldClass = 'w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] shadow-sm outline-none transition-colors placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)] focus:ring-1 focus:ring-[rgba(140,107,56,0.22)]';

function LandownerPartySelector({
    parties,
    selectedPartyId,
    onSelect,
    onClear,
}: {
    parties: PartyRecord[];
    selectedPartyId: string;
    onSelect: (partyId: string) => void;
    onClear: () => void;
}) {
    const [query, setQuery] = useState('');
    const [isOpen, setIsOpen] = useState(false);

    const selectedParty = useMemo(
        () => parties.find((party) => party.id === selectedPartyId) ?? null,
        [parties, selectedPartyId],
    );

    useEffect(() => {
        if (!selectedParty) {
            setQuery('');
            return;
        }
        setQuery(selectedParty.name);
    }, [selectedParty]);

    const filteredParties = useMemo(() => {
        const normalizedQuery = query.trim().toLowerCase();
        if (!normalizedQuery) return parties;
        return parties.filter((party) => {
            const haystack = `${party.name} ${party.email} ${party.mobile}`.toLowerCase();
            return haystack.includes(normalizedQuery);
        });
    }, [parties, query]);

    return (
        <div className="relative">
            {selectedParty ? (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--text)]">
                    <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">Selected landowner</div>
                        <div className="truncate text-[var(--text-secondary)]">{selectedParty.name}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                        <button
                            type="button"
                            className="rounded-lg border border-[var(--border)] bg-white px-2 py-1 text-xs font-medium text-[var(--text)] transition hover:border-[var(--primary)] hover:text-[var(--primary)]"
                            onClick={() => {
                                setIsOpen(true);
                                setQuery(selectedParty.name);
                            }}
                        >
                            Change
                        </button>
                        <button
                            type="button"
                            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2 py-1 text-xs font-medium text-[var(--danger-fg)] transition hover:bg-[var(--danger-soft)]"
                            onClick={() => {
                                onClear();
                                setIsOpen(true);
                                setQuery('');
                            }}
                        >
                            Clear
                        </button>
                    </div>
                </div>
            ) : null}

            <div className="relative">
                <input
                    type="text"
                    value={query}
                    placeholder={selectedParty ? 'Search another landowner by name' : 'Search landowner by name'}
                    onFocus={() => setIsOpen(true)}
                    onChange={(event) => {
                        const nextQuery = event.target.value;
                        setQuery(nextQuery);
                        setIsOpen(true);
                    }}
                    className={formFieldClass}
                />
                <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-slate-400">
                    <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                        <path fillRule="evenodd" d="M9 3a6 6 0 104.725 10.275l3.436 3.436a1 1 0 101.414-1.414l-3.436-3.436A6 6 0 009 3zm0 2a4 4 0 110 8 4 4 0 010-8z" clipRule="evenodd" />
                    </svg>
                </div>
            </div>

            {isOpen ? (
                <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-lg">
                    {filteredParties.length > 0 ? (
                        <div className="max-h-64 overflow-y-auto">
                            {filteredParties.map((party) => (
                                <button
                                    key={party.id}
                                    type="button"
                                    className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition ${selectedPartyId === party.id ? 'bg-[var(--primary-soft)] text-[var(--text)]' : 'hover:bg-[var(--surface-soft)]'}`}
                                    onClick={() => {
                                        onSelect(party.id);
                                        setQuery(party.name);
                                        setIsOpen(false);
                                    }}
                                >
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate font-medium">{party.name}</span>
                                        {party.email || party.mobile ? (
                                            <span className="mt-0.5 block truncate text-xs text-[var(--text-muted)]">
                                                {party.email || party.mobile}
                                            </span>
                                        ) : null}
                                    </span>
                                    {selectedPartyId === party.id ? (
                                        <span className="rounded-full bg-[var(--primary)] px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-white">Selected</span>
                                    ) : null}
                                </button>
                            ))}
                        </div>
                    ) : (
                        <div className="px-3 py-3 text-sm text-[var(--text-muted)]">
                            No matching landowners found for this company. Try a different name.
                        </div>
                    )}
                </div>
            ) : null}
        </div>
    );
}

function parseDateOnly(value: string | null | undefined): Date | null {
    if (!value) return null;
    const [yearText, monthText, dayText] = value.split('T')[0].split('-');
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return new Date(Date.UTC(year, month - 1, day));
}

function isWithinUpcomingDeadlineWindow(value: string | null | undefined, todayUtc: Date, windowEndUtc: Date): boolean {
    const parsed = parseDateOnly(value);
    if (!parsed) return false;
    return parsed >= todayUtc && parsed <= windowEndUtc;
}

function FieldInfoTooltip({
    text,
    label,
}: {
    text: string;
    label: string;
}) {
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const tooltipRef = useRef<HTMLDivElement | null>(null);
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
    const tooltipId = useMemo(() => `field-info-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, [label]);

    useEffect(() => {
        if (!open) return;

        const updatePosition = () => {
            const trigger = triggerRef.current;
            const tooltip = tooltipRef.current;
            if (!trigger || !tooltip) return;

            const viewportPadding = 8;
            const gap = 10;
            const triggerRect = trigger.getBoundingClientRect();
            const tooltipRect = tooltip.getBoundingClientRect();

            let left = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2;
            left = Math.max(viewportPadding, Math.min(left, window.innerWidth - tooltipRect.width - viewportPadding));

            const placeAbove = triggerRect.top >= tooltipRect.height + gap + viewportPadding;
            const top = placeAbove
                ? triggerRect.top - tooltipRect.height - gap
                : Math.min(triggerRect.bottom + gap, window.innerHeight - tooltipRect.height - viewportPadding);

            setPosition({ top, left });
        };

        updatePosition();
        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);

        const handlePointerDown = (event: MouseEvent | TouchEvent) => {
            const target = event.target as Node;
            if (triggerRef.current?.contains(target) || tooltipRef.current?.contains(target)) return;
            setOpen(false);
        };

        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false);
                triggerRef.current?.focus();
            }
        };

        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('touchstart', handlePointerDown);
        document.addEventListener('keydown', handleEscape);

        return () => {
            window.removeEventListener('resize', updatePosition);
            window.removeEventListener('scroll', updatePosition, true);
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('touchstart', handlePointerDown);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [open]);

    return (
        <span className="relative inline-flex" onMouseLeave={() => setOpen(false)}>
            <button
                ref={triggerRef}
                type="button"
                onMouseEnter={() => setOpen(true)}
                onFocus={() => setOpen(true)}
                onBlur={() => setOpen(false)}
                onClick={(event) => {
                    event.preventDefault();
                    setOpen((prev) => !prev);
                }}
                aria-label={`More information about ${label}`}
                aria-expanded={open}
                aria-controls={tooltipId}
                className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--primary)] transition-colors hover:text-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
                <Info className="h-3.5 w-3.5" />
            </button>

            {open ? (
                <div
                    id={tooltipId}
                    ref={tooltipRef}
                    role="tooltip"
                    style={{ top: position.top, left: position.left, position: 'fixed' }}
                    className="z-[70] max-w-[280px] rounded-xl border border-[var(--primary)] bg-[var(--navy)] px-3 py-2 text-xs leading-5 text-[var(--surface-soft)] shadow-[0_14px_30px_rgba(16,28,47,0.35)]"
                >
                    {text}
                </div>
            ) : null}
        </span>
    );
}

function InputField({
    label,
    required,
    helper,
    children,
}: {
    label: string;
    required?: boolean;
    helper?: string;
    children: ReactNode;
}) {
    return (
        <label className="block space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                <span>
                    {label}
                    {required ? <span className="text-[var(--danger-fg)]"> *</span> : null}
                </span>
                {helper ? <FieldInfoTooltip text={helper} label={label} /> : null}
            </span>
            {children}
        </label>
    );
}

function SectionCard({
    title,
    description,
    children,
}: {
    title: string;
    description?: string;
    children: ReactNode;
}) {
    return (
        <PremiumCard className="p-5">
            <p className="text-base font-semibold text-[var(--text)]">{title}</p>
            {description ? <p className="mt-1 text-sm text-[var(--text-muted)]">{description}</p> : null}
            <div className="mt-4">{children}</div>
        </PremiumCard>
    );
}

function ProjectFormLayout({
    mode,
    project,
}: {
    mode: 'create' | 'edit';
    project?: ProjectRecord | null;
}) {
    const navigate = useNavigate();
    const { push } = useToast();
    const { company } = useCompany();
    const [projectTypeOptions, setProjectTypeOptions] = useState<MasterItem[]>([]);
    const [partyOptions, setPartyOptions] = useState<PartyRecord[]>([]);
    const [customerOptions, setCustomerOptions] = useState<CustomerRecord[]>([]);
    const [acceptedQuotations, setAcceptedQuotations] = useState<Quotation[]>([]);
    const [linkedQuotationIds, setLinkedQuotationIds] = useState<Set<string>>(new Set());
    const [searchParams] = useSearchParams();
    const requestedQuotationId = mode === 'create' ? searchParams.get('quotationId') : null;
    const enabledModels = useMemo<BusinessModel[]>(() => {
        const configured = company?.settings?.enabledBusinessModels;
        return configured && configured.length > 0 ? configured : BUSINESS_MODEL_OPTIONS.map((option) => option.value);
    }, [company?.settings?.enabledBusinessModels]);
    const [form, setForm] = useState<ProjectFormState>(mode === 'edit' && project ? mapProjectToForm(project) : getDefaultProjectFormState(enabledModels));
    const [initialSnapshot, setInitialSnapshot] = useState<string>(JSON.stringify(mode === 'edit' && project ? mapProjectToForm(project) : getDefaultProjectFormState(enabledModels)));
    const [quotationsLoaded, setQuotationsLoaded] = useState(false);
    const [appliedPrefill, setAppliedPrefill] = useState<Partial<ProjectFormState> | null>(null);
    const [pendingQuotationId, setPendingQuotationId] = useState<string | null>(null);
    const [businessModelChosen, setBusinessModelChosen] = useState(mode === 'edit');
    const requestedQuotationHandled = useRef(false);
    const [saving, setSaving] = useState(false);
    const [showCancelConfirm, setShowCancelConfirm] = useState(false);
    const [validationError, setValidationError] = useState<string | null>(null);
    const [remapPrompt, setRemapPrompt] = useState<string | null>(null);
    const pendingUpdateRef = useRef<{ target: ProjectRecord; payload: Partial<ProjectRecord> } | null>(null);
    const [existingStageCount, setExistingStageCount] = useState(0);

    useEffect(() => {
        if (mode !== 'edit' || !project?.id) return;
        let active = true;
        void listProjectStages(project.id).then((rows) => { if (active) setExistingStageCount(rows.length); });
        return () => { active = false; };
    }, [mode, project?.id]);

    useEffect(() => {
        if (mode === 'edit' && project) {
            const mapped = mapProjectToForm(project);
            setForm(mapped);
            setInitialSnapshot(JSON.stringify(mapped));
        }
    }, [mode, project]);

    useEffect(() => {
        let active = true;
        void (async () => {
            const [projectTypes, parties] = await Promise.all([
                listMasterData('projectTypes'),
                listParties(undefined, 'all', '', { activeOnly: true }),
            ]);
            if (!active) return;
            setProjectTypeOptions(projectTypes);
            setPartyOptions(parties);

            if (!company?.companyId) return;
            const [customers, documents, projects] = await Promise.all([
                listCustomers(company.companyId),
                listDocumentsWithSource(company.companyId),
                listProjects(),
            ]);
            if (!active) return;
            setQuotationsLoaded(true);
            setCustomerOptions(customers);
            setAcceptedQuotations(documents.source === 'server' ? documents.quotations : []);
            const currentSourceQuotationId = mode === 'edit' ? project?.sourceDocumentId ?? null : null;
            setLinkedQuotationIds(new Set(
                projects
                    .map((row) => row.sourceDocumentId)
                    .filter((id): id is string => Boolean(id) && id !== currentSourceQuotationId),
            ));
        })();
        return () => {
            active = false;
        };
    }, [company?.companyId, mode, project?.sourceDocumentId]);

    const hasUnsavedChanges = useMemo(() => JSON.stringify(form) !== initialSnapshot, [form, initialSnapshot]);

    useEffect(() => {
        if (!hasUnsavedChanges) return;
        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [hasUnsavedChanges]);

    const businessModelConfig = getBusinessModelFormConfig(form.businessModel || null);
    const submitLabel = mode === 'create' ? 'Create Project' : 'Save Project';
    const submitLoadingText = mode === 'create' ? 'Creating project…' : 'Saving project…';
    const projectedMargin = useMemo(
        () => !form.businessModel ? null : calculateProjectedMargin({
            businessModel: form.businessModel,
            developmentArrangement: form.developmentArrangement,
            contractAmount: form.contractAmount,
            budgetAmount: form.budgetAmount,
            projectedSalesValue: form.projectedSalesValue,
            landCost: form.landCost,
        }),
        [form.budgetAmount, form.businessModel, form.contractAmount, form.developmentArrangement, form.landCost, form.projectedSalesValue],
    );

    const selectedProjectType = useMemo(
        () => projectTypeOptions.find((item) => item.id === form.projectTypeId) ?? null,
        [form.projectTypeId, projectTypeOptions],
    );
    const availableSourceQuotations = useMemo(
        () => getAvailableSourceQuotations(acceptedQuotations, linkedQuotationIds, form.customerId),
        [acceptedQuotations, form.customerId, linkedQuotationIds],
    );

    const applySourceQuotation = (quotationId: string) => {
        const quotation = acceptedQuotations.find((item) => item.id === quotationId);
        if (!quotation) {
            setForm((prev) => ({ ...prev, sourceQuotationId: '' }));
            return;
        }
        // Customer, name, site address and contract amount (the quotation grand total) come from the quotation;
        // the quotation itself is not changed. A quotation has no business type, so it is chosen explicitly
        // (unless the company only has one enabled).
        const prefill = buildProjectPrefillFromQuotation(quotation);
        // A property development project has no contract amount, so the quotation total is not carried over to it.
        const isPropertyDevelopment = form.businessModel === 'property_development';
        const contractAmount = isPropertyDevelopment ? form.contractAmount : prefill.contractAmount;
        setForm((prev) => ({
            ...prev,
            ...prefill,
            contractAmount,
            businessModel: businessModelChosen || enabledModels.length === 1 ? prev.businessModel : '',
        }));
        setAppliedPrefill({
            name: prefill.name,
            siteAddress: prefill.siteAddress,
            contractAmount,
            projectTypeId: prefill.projectTypeId,
            projectTypeSnapshot: prefill.projectTypeSnapshot,
        });
    };

    const requestSourceQuotation = (quotationId: string) => {
        if (!quotationId) {
            setForm((prev) => ({ ...prev, sourceQuotationId: '' }));
            return;
        }
        // Picking a quotation replaces name, address, amount and category: confirm first if the user changed them.
        if (hasPrefillEdits(form, appliedPrefill)) {
            setPendingQuotationId(quotationId);
            return;
        }
        applySourceQuotation(quotationId);
    };

    useEffect(() => {
        if (mode !== 'create' || !requestedQuotationId || requestedQuotationHandled.current || !quotationsLoaded) return;
        requestedQuotationHandled.current = true;
        const quotation = acceptedQuotations.find((item) => item.id === requestedQuotationId);
        if (!quotation || quotation.status !== 'ACCEPTED') {
            push('error', 'That quotation could not be loaded or is not accepted, so it cannot start a project.');
            return;
        }
        if (!quotation.customerId) {
            push('error', 'Add a customer to this quotation before creating a project from it.');
            return;
        }
        const stillAvailable = getAvailableSourceQuotations(acceptedQuotations, linkedQuotationIds, '').some((item) => item.id === quotation.id);
        if (!stillAvailable) {
            push('error', 'This quotation, or another version of it, already has a project.');
            return;
        }
        applySourceQuotation(quotation.id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [acceptedQuotations, linkedQuotationIds, mode, quotationsLoaded, requestedQuotationId]);

    const showLandCostField = form.businessModel === 'property_development' ? form.developmentArrangement === 'self' : businessModelConfig.showLandCost;
    const showProjectedSalesField = form.businessModel === 'property_development' && form.developmentArrangement === 'joint_development'
        ? true
        : businessModelConfig.showProjectedSalesValue;
    const salesFieldLabel = form.businessModel === 'property_development' && form.developmentArrangement === 'joint_development'
        ? 'Builder share expected sales value'
        : businessModelConfig.projectedSalesLabel ?? 'Projected sales value';
    const landFieldLabel = form.businessModel === 'property_development' && form.developmentArrangement === 'self'
        ? 'Land purchase cost'
        : businessModelConfig.landCostLabel ?? 'Land cost';
    const isPropertyDevelopment = form.businessModel === 'property_development';
    const isJointDevelopment = isPropertyDevelopment && form.developmentArrangement === 'joint_development';
    const showContractAmountField = !isPropertyDevelopment;
    const financialSectionDescription = isPropertyDevelopment && !isJointDevelopment
        ? 'Capture land investment, construction cost and expected property sales.'
        : 'Capture commercial assumptions used in margin and performance reporting.';
    const showProjectedMarginCard = businessModelConfig.showProjectedMargin;
    const propertyDevelopmentInventoryNote = 'Flat inventory can be configured after project creation under Project Details → Project Inventory. You can add individual flat numbers, floors, towers and share allocations there.';

    const cancelPath = mode === 'create' ? '/projects' : `/projects/${project?.id ?? ''}`;

    const goCancel = () => {
        if (hasUnsavedChanges) {
            setShowCancelConfirm(true);
            return;
        }
        navigate(cancelPath);
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (saving) return;

        const formError = getProjectFormErrorMessage(form);
        if (formError) {
            setValidationError(formError);
            push('error', formError);
            return;
        }

        setValidationError(null);

        const contractValue = form.contractAmount.trim() ? Number(form.contractAmount) : 0;
        const projectBudget = form.budgetAmount.trim() ? Number(form.budgetAmount) : null;
        const projectedSalesValue = form.projectedSalesValue.trim() ? Number(form.projectedSalesValue) : 0;
        const landCostValue = form.landCost.trim() ? Number(form.landCost) : 0;
        const totalProjectFlats = form.businessModel === 'property_development' && form.developmentArrangement === 'joint_development' && form.totalProjectFlats.trim()
            ? Number(form.totalProjectFlats)
            : null;
        const builderShareUnits = form.businessModel === 'property_development' && form.developmentArrangement === 'joint_development' && form.builderShareUnits.trim()
            ? Number(form.builderShareUnits)
            : null;
        const landownerShareUnits = totalProjectFlats !== null && builderShareUnits !== null ? totalProjectFlats - builderShareUnits : null;

        setSaving(true);

        if (mode === 'create') {
            const createResult = await createProjectResult({
                name: form.name.trim(),
                description: form.description.trim() || null,
                siteAddress: form.siteAddress.trim() || null,
                contractAmount: form.businessModel === 'property_development' ? 0 : contractValue,
                budgetAmount: projectBudget,
                projectedSalesValue,
                landCost: landCostValue,
                businessModel: form.businessModel as BusinessModel,
                developmentArrangement: form.businessModel === 'property_development' ? form.developmentArrangement : null,
                totalProjectFlats,
                landownerPartyId: form.landownerPartyId || null,
                jdaAgreementReference: form.jdaAgreementReference || null,
                jdaAgreementDocumentUrl: form.jdaAgreementDocumentUrl || null,
                jdaAgreementDate: form.jdaAgreementDate || null,
                builderShareUnits,
                landownerShareUnits,
                startDate: form.startDate || null,
                expectedEndDate: form.expectedEndDate || null,
                status: 'planned',
                projectTypeId: selectedProjectType?.id ?? null,
                projectTypeSnapshot: form.projectTypeSnapshot || selectedProjectType?.name || null,
                customerId: form.customerId || null,
                sourceDocumentId: form.sourceQuotationId || null,
            });
            setSaving(false);

            if (!createResult.ok) {
                push('error', createResult.status === 409
                    ? createResult.error || 'This quotation has already been linked to a project.'
                    : createResult.error || 'Could not create the project right now. Please review the details and try again.');
                return;
            }

            const created = createResult.data;
            push('success', 'Project created successfully.');
            if (created.stageNotice) push('warning', created.stageNotice);
            navigate(`/projects/${created.id}`);
            return;
        }

        if (!project) {
            setSaving(false);
            push('error', 'Project details are missing.');
            return;
        }

        const updatePayload: Partial<ProjectRecord> = {
            name: form.name.trim(),
            description: form.description.trim() || null,
            siteAddress: form.siteAddress.trim() || null,
            contractAmount: form.businessModel === 'property_development' ? undefined : contractValue,
            budgetAmount: projectBudget,
            projectedSalesValue,
            landCost: landCostValue,
            customerId: form.customerId || null,
            sourceDocumentId: form.sourceQuotationId || null,
            businessModel: form.businessModel as BusinessModel,
            developmentArrangement: form.businessModel === 'property_development' ? form.developmentArrangement : null,
            totalProjectFlats,
            landownerPartyId: form.landownerPartyId || null,
            jdaAgreementReference: form.jdaAgreementReference || null,
            jdaAgreementDocumentUrl: form.jdaAgreementDocumentUrl || null,
            jdaAgreementDate: form.jdaAgreementDate || null,
            builderShareUnits,
            landownerShareUnits,
            startDate: form.startDate || null,
            expectedEndDate: form.expectedEndDate || null,
            projectTypeId: selectedProjectType?.id ?? null,
            projectTypeSnapshot: selectedProjectType?.name || form.projectTypeSnapshot || null,
        };
        await runProjectUpdate(project, updatePayload, false);
    };

    const runProjectUpdate = async (target: ProjectRecord, updatePayload: Partial<ProjectRecord>, confirmRemap: boolean) => {
        setSaving(true);
        const updateResult = await updateProjectResult(target.id, updatePayload, { expectedUpdatedAt: target.updatedAt, confirmRemap });
        setSaving(false);

        if (!updateResult.ok) {
            if (updateResult.status === 409 && updateResult.code === 'CONFIRM_REMAP') {
                pendingUpdateRef.current = { target, payload: updatePayload };
                setRemapPrompt(updateResult.error);
                return;
            }
            push('error', updateResult.error || 'Could not update the project right now.');
            return;
        }

        push('success', 'Project updated successfully.');
        navigate(`/projects/${updateResult.data.id}`);
    };

    return (
        <div className="space-y-6">
            <PageHeader
                title={mode === 'create' ? 'Create Project' : 'Edit Project'}
                description={mode === 'create'
                    ? 'Set up project scope, financials and timeline in one place. You can refine details later from the project details page.'
                    : 'Update project information while keeping the existing business model and financial behavior intact.'}
                actions={
                    <div className="flex flex-wrap items-center gap-2">
                        <AppButton variant="secondary" onClick={goCancel}>Cancel</AppButton>
                        <AppButton type="submit" form="project-editor-form" loading={saving} loadingText={submitLoadingText}>
                            {submitLabel}
                        </AppButton>
                    </div>
                }
            />

            {validationError ? (
                <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-fg)]">{validationError}</div>
            ) : null}

            <form id="project-editor-form" onSubmit={handleSubmit} className="space-y-5">
                <SectionCard title="Project Basics" description="Define the project identity, category and business type.">
                    <div className="grid gap-4 md:grid-cols-2">
                        <InputField label="Project name" required>
                            <input
                                className={formFieldClass}
                                value={form.name}
                                placeholder="e.g. Green Heights Phase 2"
                                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                            />
                        </InputField>

                        <InputField
                            label="Project category"
                            helper={selectedProjectType?.description ?? 'Choose the category that best describes the project.'}
                        >
                            <select
                                value={form.projectTypeId}
                                onChange={(event) => {
                                    const nextValue = event.target.value;
                                    const selectedType = projectTypeOptions.find((item) => item.id === nextValue) ?? null;
                                    setForm((prev) => ({
                                        ...prev,
                                        projectTypeId: nextValue,
                                        projectTypeSnapshot: selectedType?.name ?? prev.projectTypeSnapshot,
                                    }));
                                }}
                                className={formFieldClass}
                            >
                                <option value="">Select project category (e.g. Residential Tower)</option>
                                {projectTypeOptions.map((type) => (
                                    <option key={type.id} value={type.id}>{type.name}</option>
                                ))}
                            </select>
                        </InputField>

                        <InputField label="Project category label" helper="Taken from the project category above.">
                            <input
                                value={selectedProjectType?.name ?? form.projectTypeSnapshot}
                                readOnly
                                className={formFieldClass}
                            />
                        </InputField>

                        <InputField label="Business type" required helper={BUSINESS_MODEL_OPTIONS.find((option) => option.value === form.businessModel)?.description ?? 'Choose the project business type.'}>
                            <select
                                value={form.businessModel}
                                onChange={(event) => {
                                    const nextModel = event.target.value as BusinessModel;
                                    setBusinessModelChosen(true);
                                    setForm((prev) => {
                                        const nextState = {
                                            ...prev,
                                            businessModel: nextModel,
                                            developmentArrangement: nextModel === 'property_development' ? prev.developmentArrangement : 'self',
                                        };
                                        return nextModel !== 'property_development' ? clearJointDevelopmentFields(nextState) : nextState;
                                    });
                                }}
                                className={formFieldClass}
                            >
                                {!form.businessModel ? <option value="">Select business type</option> : null}
                                {BUSINESS_MODEL_OPTIONS
                                    .filter((option) => enabledModels.includes(option.value) || option.value === form.businessModel)
                                    .map((option) => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                    ))}
                            </select>
                            {mode === 'edit' && project && form.businessModel !== (project.businessModel ?? '') && existingStageCount > 0 ? (
                                <p className="mt-2 text-xs text-[var(--warning-text,#92400e)]">
                                    This project already has {existingStageCount} {existingStageCount === 1 ? 'stage' : 'stages'}. Changing the business type does not change or regenerate them; update the stages yourself if they no longer fit.
                                </p>
                            ) : null}
                        </InputField>

                        {form.businessModel === 'property_development' ? (
                            <InputField label="Development type" helper="Self-development hides JDA and landowner allocation. Joint development requires them.">
                                <select
                                    value={form.developmentArrangement}
                                    onChange={(event) => {
                                        const nextArrangement = event.target.value as 'self' | 'joint_development';
                                        setForm((prev) => {
                                            const nextState = { ...prev, developmentArrangement: nextArrangement };
                                            return nextArrangement === 'self' ? clearJointDevelopmentFields(nextState) : nextState;
                                        });
                                    }}
                                    className={formFieldClass}
                                >
                                    <option value="self">Self</option>
                                    <option value="joint_development">Joint development</option>
                                </select>
                            </InputField>
                        ) : null}

                        <InputField label="Project address">
                            <input
                                className={formFieldClass}
                                value={form.siteAddress}
                                placeholder="e.g. 45 MG Road, Bengaluru"
                                onChange={(event) => setForm((prev) => ({ ...prev, siteAddress: event.target.value }))}
                            />
                        </InputField>
                    </div>
                </SectionCard>

                <SectionCard
                    title="Customer & Source Quotation"
                    description={mode === 'create'
                        ? 'Both fields are optional. Choosing an accepted quotation fills in the customer, project name, address and contract amount, and you can review and edit them before creating the project. The quotation is not changed.'
                        : 'Optionally map this existing project to an accepted quotation. Changing the mapping does not modify the quotation or the project amounts.'}
                >
                    <div className="grid gap-4 md:grid-cols-2">
                        <InputField label="Customer">
                            <select
                                value={form.customerId}
                                onChange={(event) => {
                                    const nextCustomerId = event.target.value;
                                    setForm((prev) => {
                                        // The linked quotation stays only if it belongs to the newly selected customer.
                                        const selectedQuotation = acceptedQuotations.find((item) => item.id === prev.sourceQuotationId);
                                        const keepQuotation = Boolean(selectedQuotation) && selectedQuotation?.customerId === nextCustomerId;
                                        return { ...prev, customerId: nextCustomerId, sourceQuotationId: keepQuotation ? prev.sourceQuotationId : '' };
                                    });
                                }}
                                className={formFieldClass}
                            >
                                <option value="">No customer selected</option>
                                {customerOptions.map((customer) => (
                                    <option key={customer.id} value={customer.id}>{customer.name}{customer.mobile ? ` · ${customer.mobile}` : ''}</option>
                                ))}
                            </select>
                        </InputField>

                        <InputField label="Source Quotation">
                            <select
                                value={form.sourceQuotationId}
                                onChange={(event) => {
                                    if (mode === 'create') {
                                        requestSourceQuotation(event.target.value);
                                        return;
                                    }
                                    const chosen = acceptedQuotations.find((item) => item.id === event.target.value);
                                    setForm((prev) => ({
                                        ...prev,
                                        sourceQuotationId: event.target.value,
                                        customerId: chosen?.customerId ?? prev.customerId,
                                    }));
                                }}
                                className={formFieldClass}
                            >
                                <option value="">No source quotation</option>
                                {form.sourceQuotationId && !availableSourceQuotations.some((item) => item.id === form.sourceQuotationId) ? (
                                    <option value={form.sourceQuotationId}>
                                        {(() => {
                                            const current = acceptedQuotations.find((item) => item.id === form.sourceQuotationId);
                                            return current
                                                ? `${current.quotationNumber} · ${current.project.name || 'Unnamed project'} · ${formatINR(current.grandTotal)}`
                                                : 'Linked quotation (no longer available)';
                                        })()}
                                    </option>
                                ) : null}
                                {availableSourceQuotations.map((quotation) => (
                                    <option key={quotation.id} value={quotation.id}>
                                        {quotation.quotationNumber} · {quotation.customer.name} · {quotation.project.name || 'Unnamed project'} · {formatINR(quotation.grandTotal)}
                                    </option>
                                ))}
                            </select>
                            {availableSourceQuotations.length === 0 && !form.sourceQuotationId ? (
                                <span className="mt-1 block text-xs text-[var(--text-muted)]">
                                    {form.customerId ? 'No unlinked accepted quotations are available for this customer.' : 'No unlinked accepted quotations are available.'}
                                </span>
                            ) : null}
                        </InputField>
                    </div>
                </SectionCard>

                <SectionCard title="Commercial & Financial Details" description={financialSectionDescription}>
                    <div className="grid gap-4 md:grid-cols-2">
                        {showContractAmountField ? (
                            <InputField label={businessModelConfig.contractValueLabel} helper={form.sourceQuotationId ? 'Taken from the quotation grand total, which includes tax where the quotation charges tax. You can adjust it.' : 'Agreed amount payable by the customer for construction work.'}>
                                <input type="number" min="0" step="0.01" className={formFieldClass} placeholder="e.g. 75000000" value={form.contractAmount} onChange={(event) => setForm((prev) => ({ ...prev, contractAmount: event.target.value }))} />
                            </InputField>
                        ) : null}

                        <InputField
                            label={businessModelConfig.budgetLabel}
                            helper={isJointDevelopment
                                ? 'Required with builder share expected sales value to calculate builder profit.'
                                : 'Expected total cost to complete construction.'}
                        >
                            <input type="number" min="0" step="0.01" className={formFieldClass} placeholder="e.g. 52000000" value={form.budgetAmount} onChange={(event) => setForm((prev) => ({ ...prev, budgetAmount: event.target.value }))} />
                        </InputField>

                        {showLandCostField ? (
                            <InputField label={landFieldLabel} helper="Cost of purchasing land where applicable.">
                                <input type="number" min="0" step="0.01" className={formFieldClass} placeholder="e.g. 18000000" value={form.landCost} onChange={(event) => setForm((prev) => ({ ...prev, landCost: event.target.value }))} />
                            </InputField>
                        ) : null}

                        {showProjectedSalesField ? (
                            <InputField
                                label={salesFieldLabel}
                                helper={isJointDevelopment
                                    ? "Builder's expected sales value only. Landowner share and land value are excluded from builder profit."
                                    : 'Expected sale value where project revenue is unit-based.'}
                            >
                                <input type="number" min="0" step="0.01" className={formFieldClass} placeholder="e.g. 96000000" value={form.projectedSalesValue} onChange={(event) => setForm((prev) => ({ ...prev, projectedSalesValue: event.target.value }))} />
                            </InputField>
                        ) : null}

                        {showProjectedMarginCard ? (
                            <div className="md:col-span-2">
                                <div className="rounded-xl border border-[var(--info-border)] bg-[var(--surface-soft)] px-4 py-3">
                                    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                                        <span className="text-sm font-medium text-[var(--text)]">Expected Project Profit</span>
                                        <span className="text-lg font-semibold text-[var(--text)]" title={isJointDevelopment ? 'Builder share expected sales value minus estimated construction cost.' : 'Automatically calculated based on the selected business type'}>
                                            {projectedMargin === null ? 'N/A' : formatCurrency(projectedMargin)}
                                        </span>
                                    </div>
                                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                                        {isJointDevelopment
                                            ? 'Read-only estimate: Builder share expected sales value - estimated construction cost. Shows N/A when either value is missing.'
                                            : 'Read-only estimate based on selected business model, budget and projected revenue inputs.'}
                                    </p>
                                </div>
                            </div>
                        ) : null}
                    </div>
                </SectionCard>

                {form.businessModel === 'property_development' && form.developmentArrangement === 'joint_development' ? (
                    <SectionCard title="Property Development Allocation" description="These are project-level allocation figures used for JDA planning and reporting. Individual flat inventory records are added later under Project Details → Project Inventory.">
                        <div className="grid gap-4 md:grid-cols-2">
                            <InputField label="Total project flats" required helper="Project-level allocation total for the development.">
                                <input type="number" min="1" step="1" className={formFieldClass} placeholder="e.g. 120" value={form.totalProjectFlats} onChange={(event) => setForm((prev) => ({ ...prev, totalProjectFlats: event.target.value }))} />
                            </InputField>

                            <InputField label="Builder share units" required helper="Project-level builder allocation count.">
                                <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    className={formFieldClass}
                                    placeholder="e.g. 70"
                                    value={form.builderShareUnits}
                                    onChange={(event) => {
                                        const nextBuilderShare = event.target.value;
                                        const totalFlats = Number(form.totalProjectFlats || 0);
                                        const nextLandownerShare = totalFlats > 0 && nextBuilderShare !== '' ? String(Math.max(totalFlats - Number(nextBuilderShare), 0)) : '';
                                        setForm((prev) => ({ ...prev, builderShareUnits: nextBuilderShare, landownerShareUnits: nextLandownerShare }));
                                    }}
                                />
                            </InputField>

                            <InputField label="Landowner share units" required helper="Project-level landowner allocation count, derived from the total and builder share.">
                                <input type="number" min="0" step="1" readOnly className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2.5 text-sm text-[var(--text)] shadow-sm outline-none" placeholder="Auto-calculated" value={form.landownerShareUnits} />
                            </InputField>
                        </div>
                        <div className="mt-4 rounded-xl border border-[var(--info-border)] bg-[var(--primary-soft)] px-3 py-2.5 text-sm text-[var(--text)]">
                            {propertyDevelopmentInventoryNote}
                        </div>
                    </SectionCard>
                ) : null}

                {form.businessModel === 'property_development' && form.developmentArrangement === 'joint_development' ? (
                    <SectionCard title="JDA Details" description="Capture landowner and agreement references for compliance and audits.">
                        <div className="grid gap-4 md:grid-cols-2">
                            <InputField label="Landowner" required helper="Search and select the landowner party linked to this development agreement.">
                                <LandownerPartySelector
                                    parties={partyOptions}
                                    selectedPartyId={form.landownerPartyId}
                                    onSelect={(partyId) => setForm((prev) => ({ ...prev, landownerPartyId: partyId }))}
                                    onClear={() => setForm((prev) => ({ ...prev, landownerPartyId: '' }))}
                                />
                            </InputField>

                            <InputField label="JDA agreement number" helper="Agreement reference number from legal document.">
                                <input className={formFieldClass} placeholder="e.g. JDA-2026-014" value={form.jdaAgreementReference} onChange={(event) => setForm((prev) => ({ ...prev, jdaAgreementReference: event.target.value }))} />
                            </InputField>

                            <InputField label="JDA document link" helper="URL for signed agreement, if stored externally.">
                                <input className={formFieldClass} placeholder="e.g. https://docs.company.com/jda/phase2" value={form.jdaAgreementDocumentUrl} onChange={(event) => setForm((prev) => ({ ...prev, jdaAgreementDocumentUrl: event.target.value }))} />
                            </InputField>

                            <InputField label="JDA date" helper="Date on which agreement was executed (YYYY-MM-DD).">
                                <input type="date" className={formFieldClass} placeholder="YYYY-MM-DD" value={form.jdaAgreementDate} onChange={(event) => setForm((prev) => ({ ...prev, jdaAgreementDate: event.target.value }))} />
                            </InputField>
                        </div>
                    </SectionCard>
                ) : null}

                <SectionCard title="Project Timeline" description="Capture expected delivery dates and implementation notes.">
                    <div className="grid gap-4 md:grid-cols-2">
                        <InputField label="Start date">
                            <input type="date" className={formFieldClass} placeholder="YYYY-MM-DD" value={form.startDate} onChange={(event) => setForm((prev) => ({ ...prev, startDate: event.target.value }))} />
                        </InputField>

                        <InputField label="Expected end date">
                            <input type="date" className={formFieldClass} placeholder="YYYY-MM-DD" value={form.expectedEndDate} onChange={(event) => setForm((prev) => ({ ...prev, expectedEndDate: event.target.value }))} />
                        </InputField>

                        <div className="md:col-span-2">
                            <InputField label="Project notes">
                                <textarea className="min-h-[96px] w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm text-[var(--text)] shadow-sm outline-none transition-colors placeholder:text-[var(--text-subtle)] focus:border-[var(--primary)] focus:ring-1 focus:ring-[rgba(140,107,56,0.22)]" placeholder="e.g. Basement raft completion expected before monsoon window" value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
                            </InputField>
                        </div>
                    </div>
                </SectionCard>

                <div className="sticky bottom-0 rounded-2xl border border-[var(--border)] bg-white/95 p-4 shadow-[0_-4px_14px_rgba(15,23,42,0.08)] backdrop-blur">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-xs text-[var(--text-muted)]">
                            {hasUnsavedChanges ? 'You have unsaved changes.' : mode === 'create' ? 'Ready to create project. Fill details and submit when ready.' : 'All changes saved.'}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                            <AppButton variant="secondary" onClick={goCancel}>Cancel</AppButton>
                            <AppButton type="submit" loading={saving} loadingText={submitLoadingText}>
                                {submitLabel}
                            </AppButton>
                        </div>
                    </div>
                </div>
            </form>

            <ConfirmDialog
                open={Boolean(pendingQuotationId)}
                title="Replace the project details?"
                message="You have already entered or edited the project name, address, amount or category. Choosing this quotation replaces them with the quotation's details."
                confirmLabel="Use quotation details"
                onConfirm={() => {
                    const id = pendingQuotationId;
                    setPendingQuotationId(null);
                    if (id) applySourceQuotation(id);
                }}
                onCancel={() => setPendingQuotationId(null)}
            />

            <ConfirmDialog
                open={remapPrompt !== null}
                title="Change the source quotation?"
                message={remapPrompt ?? ''}
                confirmLabel="Change quotation"
                onConfirm={() => {
                    const pending = pendingUpdateRef.current;
                    setRemapPrompt(null);
                    pendingUpdateRef.current = null;
                    if (pending) void runProjectUpdate(pending.target, pending.payload, true);
                }}
                onCancel={() => { setRemapPrompt(null); pendingUpdateRef.current = null; }}
            />

            <ConfirmDialog
                open={showCancelConfirm}
                title="Discard unsaved changes?"
                message="You have unsaved edits on this form. Leaving now will discard those changes."
                confirmLabel="Discard changes"
                onConfirm={() => navigate(cancelPath)}
                onCancel={() => setShowCancelConfirm(false)}
                danger
            />
        </div>
    );
}

/** "⋯" menu for less common row actions (keeps Delete one deliberate click away). */
function RowMenu({
    label,
    items,
}: {
    label: string;
    items: Array<{ label: string; icon: ReactNode; onSelect: () => void; danger?: boolean }>;
}) {
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState<{ top: number; right: number }>({ top: 0, right: 0 });

    const toggle = () => {
        if (!open && triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect();
            const menuHeight = items.length * 40 + 8;
            const placeAbove = rect.bottom + menuHeight + 8 > window.innerHeight;
            setPosition({
                top: placeAbove ? rect.top - menuHeight - 4 : rect.bottom + 4,
                right: Math.max(8, window.innerWidth - rect.right),
            });
        }
        setOpen((prev) => !prev);
    };

    useEffect(() => {
        if (!open) return undefined;
        const close = () => setOpen(false);
        const onPointerDown = (event: MouseEvent) => {
            const target = event.target as Node;
            if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false);
                triggerRef.current?.focus();
            }
        };
        menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        window.addEventListener('scroll', close, true);
        window.addEventListener('resize', close);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('scroll', close, true);
            window.removeEventListener('resize', close);
        };
    }, [open]);

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={toggle}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
            {open ? (
                <div
                    ref={menuRef}
                    role="menu"
                    style={{ position: 'fixed', top: position.top, right: position.right }}
                    className="z-[70] min-w-[170px] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[var(--shadow-pop)]"
                >
                    {items.map((item) => (
                        <button
                            key={item.label}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                setOpen(false);
                                item.onSelect();
                            }}
                            className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none ${item.danger
                                ? 'text-[var(--danger-fg)] hover:bg-[var(--danger-soft)] focus-visible:bg-[var(--danger-soft)]'
                                : 'text-[var(--text)] hover:bg-[var(--surface-soft)] focus-visible:bg-[var(--surface-soft)]'}`}
                        >
                            <span aria-hidden="true">{item.icon}</span>
                            {item.label}
                        </button>
                    ))}
                </div>
            ) : null}
        </>
    );
}

/** Select that matches the search field (input-shell) with a custom chevron instead of the browser's. */
function FilterSelect({
    label,
    value,
    onChange,
    className = '',
    children,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    className?: string;
    children: ReactNode;
}) {
    return (
        <label className={`block ${className}`}>
            <span className="mb-1 block text-xs font-medium text-[var(--text-muted)]">{label}</span>
            <span className="relative block">
                <select value={value} onChange={(event) => onChange(event.target.value)} className="input-shell appearance-none pr-9">
                    {children}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            </span>
        </label>
    );
}

/** Splits "Projected sales: ₹6,50,00,000" into its label and value so the amount can be emphasised. */
function splitLabeledValue(text: string): { label: string; value: string } {
    const index = text.indexOf(': ');
    if (index === -1) return { label: '', value: text };
    return { label: text.slice(0, index), value: text.slice(index + 2) };
}

export default function ProjectsPage() {
    const navigate = useNavigate();
    const { push } = useToast();
    const { company } = useCompany();
    const canManage = company?.callerRole === 'owner' || company?.callerRole === 'admin';
    const [projects, setProjects] = useState<ProjectRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [page, setPage] = useState(1);
    const [projectToDelete, setProjectToDelete] = useState<ProjectRecord | null>(null);
    const [deletingProject, setDeletingProject] = useState(false);
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | ProjectRecord['status']>('all');
    const [statusScopeFilter, setStatusScopeFilter] = useState<'all' | 'active'>('all');
    const [businessFilter, setBusinessFilter] = useState<'all' | BusinessModel>('all');
    const [categoryFilter, setCategoryFilter] = useState<string>('all');
    const [deadlineFilter, setDeadlineFilter] = useState<'all' | 'upcoming_30_days'>('all');
    const [loadError, setLoadError] = useState<string | null>(null);

    const pageSize = 10;

    const loadProjects = async () => {
        try {
            setLoading(true);
            setLoadError(null);
            const rows = await listProjects();
            setProjects(rows);
        } catch (error) {
            console.error(error);
            setLoadError('Could not load projects right now. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadProjects();
    }, []);

    const nonDeletedProjects = useMemo(
        () => projects.filter((project) => !project.deletedAt && project.isDeleted !== true),
        [projects],
    );

    const todayUtc = useMemo(() => {
        const now = new Date();
        return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    }, []);

    const upcomingWindowEndUtc = useMemo(() => {
        const value = new Date(todayUtc.getTime());
        value.setUTCDate(value.getUTCDate() + 30);
        return value;
    }, [todayUtc]);

    const filteredProjects = useMemo(() => {
        const term = search.trim().toLowerCase();
        return nonDeletedProjects.filter((project) => {
            if (statusScopeFilter === 'active' && !ACTIVE_PROJECT_STATUSES.includes(project.status)) return false;
            if (statusFilter !== 'all' && project.status !== statusFilter) return false;
            if (businessFilter !== 'all' && project.businessModel !== businessFilter) return false;
            if (categoryFilter !== 'all' && (project.projectTypeSnapshot ?? 'Unspecified') !== categoryFilter) return false;
            if (deadlineFilter === 'upcoming_30_days' && !isWithinUpcomingDeadlineWindow(project.expectedEndDate, todayUtc, upcomingWindowEndUtc)) {
                return false;
            }
            if (!term) return true;

            const haystack = [
                project.name,
                project.projectNumber,
                project.customer?.name,
                project.siteAddress,
                project.customer?.address,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();

            return haystack.includes(term);
        });
    }, [businessFilter, categoryFilter, deadlineFilter, nonDeletedProjects, search, statusFilter, statusScopeFilter, todayUtc, upcomingWindowEndUtc]);

    const categoryOptions = useMemo(() => {
        const uniqueCategories = new Set<string>();
        nonDeletedProjects.forEach((project) => uniqueCategories.add(project.projectTypeSnapshot || 'Unspecified'));
        return Array.from(uniqueCategories).sort((a, b) => a.localeCompare(b));
    }, [nonDeletedProjects]);

    useEffect(() => {
        const totalPages = Math.max(1, Math.ceil(filteredProjects.length / pageSize));
        if (page > totalPages) setPage(totalPages);
    }, [filteredProjects.length, page]);


    const handleDeleteProject = async () => {
        if (!projectToDelete || deletingProject) return;

        setDeletingProject(true);
        const result = await deleteProjectResult(projectToDelete.id);
        setDeletingProject(false);

        if (!result.ok) {
            // e.g. the project has financial records: the server says exactly what blocks the delete.
            setProjectToDelete(null);
            push('error', result.error || 'Could not delete this project right now. Please try again.');
            return;
        }

        setProjectToDelete(null);
        push('success', 'Project deleted successfully.');
        await loadProjects();
    };

    const clearFilters = () => {
        setSearch('');
        setStatusScopeFilter('all');
        setStatusFilter('all');
        setBusinessFilter('all');
        setCategoryFilter('all');
        setDeadlineFilter('all');
        setPage(1);
    };

    const totalProjectsCount = nonDeletedProjects.length;
    const activeProjectsCount = nonDeletedProjects.filter((project) => ACTIVE_PROJECT_STATUSES.includes(project.status)).length;
    const completedProjectsCount = nonDeletedProjects.filter((project) => project.status === 'completed').length;
    const upcomingDeadlinesCount = nonDeletedProjects.filter((project) => isWithinUpcomingDeadlineWindow(project.expectedEndDate, todayUtc, upcomingWindowEndUtc)).length;

    const applyKpiFilter = (kind: 'total' | 'active' | 'completed' | 'upcoming') => {
        setPage(1);
        if (kind === 'total') {
            clearFilters();
            return;
        }

        setDeadlineFilter('all');
        if (kind === 'active') {
            setStatusScopeFilter('active');
            setStatusFilter('all');
            setDeadlineFilter('all');
            setSearch('');
            return;
        }
        setStatusScopeFilter('all');
        if (kind === 'completed') {
            setStatusFilter('completed');
            setSearch('');
            return;
        }

        setStatusFilter('all');
        setDeadlineFilter('upcoming_30_days');
        setSearch('');
    };

    const isActiveKpiFilter = statusScopeFilter === 'all' && statusFilter === 'all' && deadlineFilter === 'all' && search.trim().length === 0;
    const summaryCards = [
        {
            id: 'total' as const,
            label: 'Total projects',
            icon: FolderKanban,
            value: totalProjectsCount,
            note: 'All non-deleted projects',
            active: isActiveKpiFilter,
        },
        {
            id: 'active' as const,
            label: 'Active projects',
            icon: Activity,
            value: activeProjectsCount,
            note: 'Planned, in-progress, and on-hold',
            active: statusScopeFilter === 'active' && statusFilter === 'all' && deadlineFilter === 'all',
        },
        {
            id: 'completed' as const,
            label: 'Completed projects',
            icon: CheckCircle2,
            value: completedProjectsCount,
            note: 'Projects with status completed',
            active: statusFilter === 'completed' && deadlineFilter === 'all',
        },
        {
            id: 'upcoming' as const,
            label: 'Upcoming deadlines',
            icon: CalendarClock,
            value: upcomingDeadlinesCount,
            note: 'Due from today through next 30 days',
            active: deadlineFilter === 'upcoming_30_days',
        },
    ];

    const hasFiltersApplied = statusScopeFilter !== 'all' || statusFilter !== 'all' || businessFilter !== 'all' || categoryFilter !== 'all' || deadlineFilter !== 'all' || search.trim().length > 0;
    // Names the quick filter that is currently on, so it is clear why the list is shorter.
    const activeQuickFilterLabel = summaryCards.find((card) => card.active && card.id !== 'total')?.label ?? null;

    /** "12 days left" / "Overdue by 3 days" under the end date. Hidden once a project is finished. */
    const getTimelineNote = (project: ProjectRecord): { text: string; overdue: boolean } | null => {
        if (project.status === 'completed' || project.status === 'cancelled') return null;
        const end = parseDateOnly(project.expectedEndDate);
        if (!end) return null;
        const days = Math.round((end.getTime() - todayUtc.getTime()) / 86_400_000);
        if (days < 0) return { text: `Overdue by ${-days} day${-days === 1 ? '' : 's'}`, overdue: true };
        if (days === 0) return { text: 'Due today', overdue: false };
        return { text: `${days} day${days === 1 ? '' : 's'} left`, overdue: false };
    };

    const projectColumns: Column<ProjectRecord>[] = [
        {
            key: 'project',
            header: 'Project',
            sortValue: (p) => p.name,
            cell: (p) => {
                const place = p.siteAddress || p.customer?.address || '';
                return (
                    <CellStack
                        title={
                            <Link
                                to={`/projects/${p.id}`}
                                onClick={(event) => event.stopPropagation()}
                                className="hover:underline focus-visible:underline focus-visible:outline-none"
                            >
                                {p.name}
                            </Link>
                        }
                        subtitle={[p.projectNumber, p.customer?.name, place].filter(Boolean).join(' • ') || 'Project number pending'}
                    />
                );
            },
        },
        {
            // Category and business type now share one column (they described the same thing twice).
            key: 'category',
            header: 'Category',
            sortValue: (p) => p.projectTypeSnapshot || null,
            cell: (p) => {
                const category = p.projectTypeSnapshot || 'Unspecified';
                return (
                    <div className="min-w-0 max-w-[220px]">
                        <p className="truncate text-sm font-medium text-[var(--text)]" title={category}>{category}</p>
                        <p className="truncate text-xs text-[var(--text-muted)]">{getProjectFinancialSummary(p).title}</p>
                    </div>
                );
            },
        },
        {
            key: 'timeline',
            header: 'Timeline',
            sortValue: (p) => (p.startDate ? Date.parse(p.startDate) || null : null),
            cell: (p) => {
                const note = getTimelineNote(p);
                return (
                    <div className="min-w-0 whitespace-nowrap">
                        <p className="text-sm text-[var(--text)]">Start: {p.startDate ? formatDate(p.startDate) : 'Pending'}</p>
                        <p className="text-xs text-[var(--text-muted)]">End: {p.expectedEndDate ? formatDate(p.expectedEndDate) : 'Pending'}</p>
                        {note ? (
                            <p className={`mt-0.5 text-xs font-medium ${note.overdue ? 'text-[var(--danger-fg)]' : 'text-[var(--text-secondary)]'}`}>{note.text}</p>
                        ) : null}
                    </div>
                );
            },
        },
        {
            key: 'financial',
            header: 'Financial summary',
            sortValue: (p) => Number((p.businessModel === 'property_development' ? p.projectedSalesValue : p.contractAmount) ?? 0),
            cell: (p) => {
                const summary = getProjectFinancialSummary(p);
                const primary = splitLabeledValue(summary.primary);
                const secondary = splitLabeledValue(summary.secondary);
                return (
                    <dl className="min-w-[230px] space-y-0.5">
                        <div className="flex items-baseline justify-between gap-4">
                            <dt className="text-xs text-[var(--text-muted)]">{primary.label}</dt>
                            <dd className="text-sm font-semibold tabular-nums text-[var(--text)]">{primary.value}</dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-4">
                            <dt className="text-xs text-[var(--text-muted)]">{secondary.label.replace('Expected project profit', 'Expected profit')}</dt>
                            <dd className="text-sm tabular-nums text-[var(--text-secondary)]">{secondary.value}</dd>
                        </div>
                    </dl>
                );
            },
        },
        {
            key: 'status',
            header: 'Status',
            sortValue: (p) => statusLabelMap[p.status] ?? p.status,
            cell: (p) => {
                const overdue = getTimelineNote(p)?.overdue ?? false;
                return (
                    <div className="min-w-[120px] space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill label={statusLabelMap[p.status] ?? p.status} tone={statusToneMap[p.status] ?? 'neutral'} />
                            {overdue ? <StatusPill label="Overdue" tone="danger" /> : null}
                        </div>
                        {p.progressPercent != null ? (
                            <div title={`${p.completedStageCount ?? 0} of ${p.stageCount ?? 0} stages completed`}>
                                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                                    <div className="h-full rounded-full bg-[var(--primary)]" style={{ width: `${p.progressPercent}%` }} />
                                </div>
                                <p className="mt-0.5 text-xs tabular-nums text-[var(--text-muted)]">{p.progressPercent}% complete</p>
                            </div>
                        ) : null}
                    </div>
                );
            },
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (p) => (
                // Rows are clickable, so action clicks must not also open the project.
                <div onClick={(event) => event.stopPropagation()}>
                    <RowActions>
                        <RowActionButton label={`Edit ${p.name}`} icon={<Pencil className="h-4 w-4" />} onClick={() => navigate(`/projects/${p.id}/edit`)} />
                        <RowMenu
                            label={`More actions for ${p.name}`}
                            items={[
                                { label: 'Open project', icon: <Eye className="h-4 w-4" />, onSelect: () => navigate(`/projects/${p.id}`) },
                                ...(canManage ? [{ label: 'Delete project', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setProjectToDelete(p) }] : []),
                            ]}
                        />
                    </RowActions>
                </div>
            ),
        },
    ];

    return (
        <div className="space-y-4">
            <PageHeader
                title="Projects"
                description="Track scope, timelines, budgets and delivery for every project."
                actions={
                    <AppButton onClick={() => navigate('/projects/new')}>
                        <Plus className="h-4 w-4" />
                        New project
                    </AppButton>
                }
            />

            {/* Quick filters: one compact row instead of four tall cards */}
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {summaryCards.map((card) => (
                    <button
                        key={card.id}
                        type="button"
                        disabled={loading || Boolean(loadError)}
                        onClick={() => applyKpiFilter(card.id)}
                        title={loadError ? 'Unavailable while projects could not be loaded.' : card.note}
                        aria-pressed={card.active}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-70 ${card.active
                            ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                            : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--primary)]'}`}
                    >
                        <span className="flex min-w-0 items-center gap-3">
                            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${card.active ? 'bg-[var(--surface)] text-[var(--primary)]' : 'bg-[var(--surface-soft)] text-[var(--text-secondary)]'}`}>
                                <card.icon className="h-[18px] w-[18px]" aria-hidden="true" />
                            </span>
                            <span className="truncate text-sm font-medium text-[var(--text-secondary)]">{card.label}</span>
                        </span>
                        <span className="text-xl font-bold tabular-nums tracking-[-0.02em] text-[var(--text)]">
                            {loading ? '…' : loadError ? '—' : String(card.value)}
                        </span>
                        <span className="sr-only">{loadError ? 'Unavailable while projects could not be loaded.' : card.note}</span>
                    </button>
                ))}
            </div>

            <PremiumCard className="p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                    <label className="block lg:flex-1">
                        <span className="sr-only">Search projects</span>
                        <span className="relative block">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
                            <input
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="Search by project name, number or customer"
                                className="input-shell pl-9"
                            />
                        </span>
                    </label>

                    <FilterSelect
                        label="Status"
                        className="lg:w-52"
                        value={statusFilter}
                        onChange={(value) => {
                            setStatusScopeFilter('all');
                            setStatusFilter(value as 'all' | ProjectRecord['status']);
                        }}
                    >
                        <option value="all">All statuses</option>
                        {Object.keys(statusLabelMap).map((status) => (
                            <option key={status} value={status}>{statusLabelMap[status]}</option>
                        ))}
                    </FilterSelect>

                    <FilterSelect
                        label="Business type"
                        className="lg:w-52"
                        value={businessFilter}
                        onChange={(value) => setBusinessFilter(value as 'all' | BusinessModel)}
                    >
                        <option value="all">All business types</option>
                        {BUSINESS_MODEL_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                    </FilterSelect>

                    <FilterSelect
                        label="Project category"
                        className="lg:w-52"
                        value={categoryFilter}
                        onChange={setCategoryFilter}
                    >
                        <option value="all">All categories</option>
                        {categoryOptions.map((category) => (
                            <option key={category} value={category}>{category}</option>
                        ))}
                    </FilterSelect>
                </div>
                {hasFiltersApplied ? (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] px-3 py-2 text-xs text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1">
                            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                            Showing {filteredProjects.length} matching project{filteredProjects.length === 1 ? '' : 's'}
                            {activeQuickFilterLabel ? <span className="font-medium text-[var(--text-secondary)]"> · {activeQuickFilterLabel}</span> : null}
                        </span>
                        <button type="button" onClick={clearFilters} className="font-medium text-[var(--primary)] hover:underline">
                            Clear filters
                        </button>
                    </div>
                ) : null}
            </PremiumCard>

            {loadError ? (
                <div role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-fg)]">
                    {loadError}
                </div>
            ) : null}

            <DataTable
                caption="Projects"
                columns={projectColumns}
                rows={filteredProjects}
                rowKey={(project) => project.id}
                onRowClick={(project) => navigate(`/projects/${project.id}`)}
                loading={loading}
                pagination={{ page, pageSize, onPageChange: setPage }}
                empty={
                    nonDeletedProjects.length === 0
                        ? {
                            icon: <FolderKanban className="h-5 w-5" />,
                            title: 'No projects yet',
                            description: 'Create your first project to start tracking scope, budget and delivery milestones.',
                            action: <AppButton onClick={() => navigate('/projects/new')}>Create your first project</AppButton>,
                        }
                        : {
                            icon: <FolderKanban className="h-5 w-5" />,
                            title: 'No matching projects',
                            description: 'No projects match your current search and filter combination.',
                            action: <AppButton variant="secondary" onClick={clearFilters}>Clear filters</AppButton>,
                        }
                }
            />

            {projectToDelete ? (
                <ConfirmDialog
                    open={Boolean(projectToDelete)}
                    title="Delete project?"
                    message={`This removes "${projectToDelete.name}" from your projects, and its source quotation can be used for a new project. Projects with financial records cannot be deleted; set them to Cancelled instead.`}
                    confirmLabel={deletingProject ? 'Deleting…' : 'Delete project'}
                    onConfirm={handleDeleteProject}
                    onCancel={() => setProjectToDelete(null)}
                    danger
                />
            ) : null}
        </div>
    );
}

export function ProjectCreatePage() {
    return <ProjectFormLayout mode="create" />;
}

export function ProjectEditPage() {
    const { id } = useParams();
    const [project, setProject] = useState<ProjectRecord | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    useEffect(() => {
        if (!id) {
            setLoading(false);
            setLoadError('Project ID is missing.');
            return;
        }

        let active = true;
        void (async () => {
            setLoading(true);
            setLoadError(null);
            try {
                const result = await getProject(id);
                if (!active) return;
                if (!result) {
                    setLoadError('Project not found.');
                    setProject(null);
                } else {
                    setProject(result);
                }
            } catch (error) {
                console.error(error);
                if (!active) return;
                setLoadError('Could not load this project right now.');
            } finally {
                if (active) setLoading(false);
            }
        })();

        return () => {
            active = false;
        };
    }, [id]);

    if (loading) {
        return <SkeletonLoader variant="page" />;
    }

    if (loadError || !project) {
        return (
            <PremiumCard className="p-6">
                <p className="text-base font-semibold text-[var(--text)]">Unable to open project editor</p>
                <p className="mt-2 text-sm text-[var(--text-muted)]">{loadError || 'Project not found.'}</p>
                <div className="mt-4">
                    <Link to="/projects" className="text-sm font-medium text-[var(--primary)] hover:underline">Back to projects</Link>
                </div>
            </PremiumCard>
        );
    }

    return <ProjectFormLayout mode="edit" project={project} />;
}

export function ProjectDetailPage() {
    const navigate = useNavigate();
    const { push } = useToast();
    const { id } = useParams();
    const { company } = useCompany();
    const [searchParams, setSearchParams] = useSearchParams();
    const [project, setProject] = useState<ProjectRecord | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [projectToDelete, setProjectToDelete] = useState<ProjectRecord | null>(null);
    const [deletingProject, setDeletingProject] = useState(false);
    const [savingProjectStatus, setSavingProjectStatus] = useState(false);

    useEffect(() => {
        if (!id) {
            setProject(null);
            setLoadError('Project ID is missing.');
            setLoading(false);
            return;
        }

        let active = true;
        void (async () => {
            setLoading(true);
            setLoadError(null);
            try {
                const result = await getProject(id);
                if (!active) return;
                if (!result) {
                    setProject(null);
                    setLoadError('Project not found.');
                } else {
                    setProject(result);
                }
            } catch (error) {
                console.error(error);
                if (!active) return;
                setLoadError('Could not load project details right now.');
            } finally {
                if (active) setLoading(false);
            }
        })();

        return () => {
            active = false;
        };
    }, [id]);

    const activeTab = searchParams.get('tab') || 'Overview';

    if (loading) {
        return <SkeletonLoader variant="page" />;
    }

    if (loadError || !project) {
        return (
            <PremiumCard className="p-6">
                <p className="text-base font-semibold text-[var(--text)]">Unable to load project</p>
                <p className="mt-2 text-sm text-[var(--text-muted)]">{loadError || 'Project not found.'}</p>
                <div className="mt-4 flex items-center gap-2">
                    <AppButton variant="secondary" onClick={() => navigate('/projects')}>Back to projects</AppButton>
                    {id ? <AppButton onClick={() => navigate(`/projects/${id}`)}>Retry</AppButton> : null}
                </div>
            </PremiumCard>
        );
    }

    const summary = getProjectSummary(project);
    const customerMobile = project.customer?.mobile ?? null;
    const canManage = company?.callerRole === 'owner' || company?.callerRole === 'admin';
    const businessTypeLabel = BUSINESS_MODEL_OPTIONS.find((option) => option.value === project.businessModel)?.label ?? 'Not selected';
    const hasInventoryTab = project.businessModel === 'property_development' || project.businessModel === 'material_supply';
    const detailTabs = [
        { id: 'Overview', label: 'Overview' },
        { id: 'Execution', label: 'Execution' },
        { id: 'Finance', label: 'Finance' },
        ...(hasInventoryTab ? [{ id: 'Inventory', label: 'Inventory' }] : []),
        { id: 'Documents', label: 'Documents' },
    ];

    const availableTabs = new Set(detailTabs.map((tab) => tab.id));
    const resolvedActiveTab = availableTabs.has(activeTab) ? activeTab : 'Overview';
    const projectStatusTransitions: ProjectRecord['status'][] = project.status === 'planned'
        ? ['planned', 'in_progress', 'on_hold', 'cancelled']
        : project.status === 'in_progress'
            ? ['in_progress', 'on_hold', 'cancelled']
            : project.status === 'on_hold'
                ? ['on_hold', 'in_progress', 'cancelled']
                : [];

    const changeTab = (tab: string) => {
        const next = new URLSearchParams(searchParams);
        next.set('tab', tab);
        setSearchParams(next, { replace: true });
    };

    const handleDeleteProject = async () => {
        if (!project || deletingProject) return;

        setDeletingProject(true);
        const result = await deleteProjectResult(project.id);
        setDeletingProject(false);

        if (!result.ok) {
            setProjectToDelete(null);
            push('error', result.error || 'Could not delete this project right now. Please try again.');
            return;
        }

        setProjectToDelete(null);
        push('success', 'Project deleted successfully.');
        navigate('/projects');
    };

    const handleProjectStatusChange = async (status: ProjectRecord['status']) => {
        if (!project || status === project.status || savingProjectStatus || status === 'completed') return;
        setSavingProjectStatus(true);
        const result = await updateProjectResult(project.id, { status });
        setSavingProjectStatus(false);
        if (!result.ok) {
            push('error', result.error || 'Could not update the project status. Please try again.');
            return;
        }
        const updated = result.data;
        setProject(updated);
        push('success', `Project status changed to ${statusLabelMap[status]}.`);
    };

    const openExpensesForProject = () => navigate(`/expenses?projectId=${encodeURIComponent(project.id)}&workflow=supplier`);
    const openInvoicesForProject = () => navigate(`/invoices?projectId=${encodeURIComponent(project.id)}`);
    const openReceiptsForProject = () => navigate(`/receipts?projectId=${encodeURIComponent(project.id)}`);

    return (
        <div className="space-y-6">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm sm:p-6">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Project Details</p>
                        <div className="mt-2 flex flex-wrap items-center gap-3">
                            <h1 className="text-[28px] font-bold tracking-[-0.04em] text-[var(--text)] sm:text-[2rem]">{project.name}</h1>
                            <StatusPill label={statusLabelMap[project.status] ?? project.status} tone={statusToneMap[project.status] ?? 'neutral'} />
                            {canManage && projectStatusTransitions.length > 1 && (
                                <label className="sr-only" htmlFor="project-status">Change project status</label>
                            )}
                            {canManage && projectStatusTransitions.length > 1 && (
                                <select
                                    id="project-status"
                                    aria-label="Change project status"
                                    className="min-h-[36px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]"
                                    value={project.status}
                                    disabled={savingProjectStatus}
                                    onChange={(event) => void handleProjectStatusChange(event.target.value as ProjectRecord['status'])}
                                >
                                    {projectStatusTransitions.map((status) => (
                                        <option key={status} value={status}>{statusLabelMap[status]}</option>
                                    ))}
                                </select>
                            )}
                        </div>
                        <div className="mt-4 grid gap-x-6 gap-y-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2 lg:grid-cols-4">
                            <div className="min-w-0">
                                <p className="text-xs font-medium text-[var(--text-muted)]">Project number</p>
                                <p className="mt-1 text-sm font-semibold text-[var(--text)]">{project.projectNumber || 'Pending'}</p>
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs font-medium text-[var(--text-muted)]">Business type</p>
                                <p className="mt-1 text-sm font-semibold text-[var(--text)]">{businessTypeLabel}</p>
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs font-medium text-[var(--text-muted)]">Location</p>
                                <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]"><MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" /> {summary.location}</p>
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs font-medium text-[var(--text-muted)]">Expected completion</p>
                                <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]"><CalendarClock className="h-3.5 w-3.5 text-[var(--text-muted)]" /> {summary.expectedCompletionDate}</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 self-start">
                        <AppButton
                            variant="primary"
                            className="w-[136px] shrink-0 justify-center"
                            onClick={() => navigate(`/projects/${project.id}/edit`)}
                        >
                            <Pencil className="h-4 w-4" />
                            Edit
                        </AppButton>
                        {canManage ? (
                            <AppButton
                                variant="danger"
                                className="w-[136px] shrink-0 justify-center"
                                onClick={() => setProjectToDelete(project)}
                            >
                                <Trash2 className="h-4 w-4" />
                                Delete
                            </AppButton>
                        ) : null}
                    </div>
                </div>

                <div className="mt-5">
                    <TabList tabs={detailTabs} active={resolvedActiveTab} onChange={changeTab} />
                </div>
            </div>

            {resolvedActiveTab === 'Overview' ? <ProjectOverviewPanel project={project} /> : null}

            {resolvedActiveTab === 'Execution' ? (
                <ProjectExecutionPanel
                    projectId={project.id}
                    onProjectUpdated={async () => {
                        const refreshed = await getProject(project.id);
                        if (refreshed) setProject(refreshed);
                    }}
                />
            ) : null}

            {resolvedActiveTab === 'Finance' ? (
                <ProjectFinancePanel
                    projectId={project.id}
                    customerMobile={customerMobile}
                    projectName={project.name}
                    contractValue={Number(project.contractAmount ?? 0)}
                    projectBudget={Number(project.budgetAmount ?? 0)}
                    onManageExpenses={openExpensesForProject}
                    onManageInvoices={openInvoicesForProject}
                    onManageReceipts={openReceiptsForProject}
                />
            ) : null}

            {resolvedActiveTab === 'Inventory' && hasInventoryTab ? (
                <ProjectInventoryPanel project={project} />
            ) : null}

            {resolvedActiveTab === 'Documents' ? <ProjectAttachmentsPanel projectId={project.id} canManage={canManage} project={project} /> : null}

            {projectToDelete ? (
                <ConfirmDialog
                    open={Boolean(projectToDelete)}
                    title="Delete project?"
                    message={`This removes "${projectToDelete.name}" from your projects, and its source quotation can be used for a new project. Projects with financial records cannot be deleted; set them to Cancelled instead.`}
                    confirmLabel={deletingProject ? 'Deleting…' : 'Delete project'}
                    onConfirm={handleDeleteProject}
                    onCancel={() => setProjectToDelete(null)}
                    danger
                />
            ) : null}
        </div>
    );
}
