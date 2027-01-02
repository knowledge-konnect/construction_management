import BrandLogo from '@/components/BrandLogo';
import { AppLoader, FileUploadProgress } from '@/components/loading/Loaders';
import { AppButton } from '@/components/ui/DesignSystem';
import { Checkbox, Field, SectionCard, Select, TextArea, TextInput } from '@/components/ui/Form';
import { useAuth } from '@/context/AuthContext';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { INDIAN_STATES, VALIDITY_OPTIONS } from '@/lib/constants';
import { DEFAULT_SETTINGS } from '@/lib/defaults';
import { readableBrandBackground, readableTextColor } from '@/lib/pdfTheme';
import type { CompanySettings } from '@/lib/models';
import { changeCompanySettings } from '@/lib/companySettings';
import type { BusinessModel } from '@/lib/businessModels';
import { getSafeRedirectPath, validateCompanySetup } from '@/lib/utils';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, FileText, Info, Loader2, Save, ShieldCheck, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { readSelectedPlan, writeSelectedPlan } from '@/lib/selectedPlan';

const DEFAULT_TAX_OPTIONS = [
    { label: 'GST 5%', name: 'GST', rate: 5 },
    { label: 'GST 12%', name: 'GST', rate: 12 },
    { label: 'GST 18%', name: 'GST', rate: 18 },
    { label: 'GST 28%', name: 'GST', rate: 28 },
    { label: 'VAT 5%', name: 'VAT', rate: 5 },
    { label: 'No Tax', name: 'No Tax', rate: 0 },
] as const;

const WORK_CHOICES: { value: BusinessModel; label: string; note: string }[] = [
    { value: 'contract_construction', label: 'Build houses for customers', note: 'Houses, shops and other buildings on contract' },
    { value: 'property_development', label: 'Build and sell flats', note: 'Your own land, or with a landowner (JDA)' },
    { value: 'civil_works_contract', label: 'Civil work', note: 'Roads, drains, structures and other work' },
    { value: 'material_supply', label: 'Supply materials', note: 'Cement, steel, sand and other materials' },
];

function compressImage(file: File, maxDim: number, quality: number, outputMime: 'image/jpeg' | 'image/png'): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                let width = img.width;
                let height = img.height;
                if (width > maxDim || height > maxDim) {
                    if (width >= height) {
                        height = Math.round((height / width) * maxDim);
                        width = maxDim;
                    } else {
                        width = Math.round((width / height) * maxDim);
                        height = maxDim;
                    }
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Unable to process this image.'));
                    return;
                }
                if (outputMime === 'image/jpeg') {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, width, height);
                }
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL(outputMime, quality));
            };
            img.onerror = () => reject(new Error('Unable to read the selected image.'));
            img.src = String(reader.result);
        };
        reader.onerror = () => reject(new Error('Unable to read the selected image.'));
        reader.readAsDataURL(file);
    });
}

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    return `${Math.round((bytes / 1024) * 10) / 10} KB`;
}

function dataUrlBytes(dataUrl: string): number {
    const base64 = dataUrl.split(',')[1] ?? '';
    return Math.round((base64.length * 3) / 4);
}

function maskAccountNumber(value: string): string {
    const digits = value.replace(/\s+/g, '');
    if (!digits) return '';
    if (digits.length <= 4) return '*'.repeat(digits.length);
    return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
}

function UploadArea({
    label,
    hint,
    currentUrl,
    processing,
    onPick,
    onRemove,
    accept,
    variant,
}: {
    label: string;
    hint: string;
    currentUrl?: string;
    processing: boolean;
    onPick: (file: File) => void;
    onRemove: () => void;
    accept: string;
    variant: 'logo' | 'signature';
}) {
    const inputRef = useRef<HTMLInputElement>(null);
    const hasImage = Boolean(currentUrl);

    return (
        <div className="space-y-2">
            {hasImage ? (
                <div className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-white p-2.5">
                    {variant === 'logo' ? (
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-white">
                            <img src={currentUrl} alt={label} className="h-full w-full object-contain" />
                        </div>
                    ) : (
                        <img src={currentUrl} alt={label} className="h-14 max-w-[150px] shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface-soft)] object-contain p-1" />
                    )}
                    <div className="min-w-0 flex-1">
                        <p className="text-xs text-[var(--text-muted)]">{formatBytes(dataUrlBytes(currentUrl ?? ''))}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <button
                                type="button"
                                onClick={() => inputRef.current?.click()}
                                disabled={processing}
                                className="inline-flex items-center gap-1 rounded text-xs font-medium text-[var(--primary-fg)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:opacity-60"
                            >
                                <Upload className="h-3.5 w-3.5" /> Replace
                            </button>
                            <button
                                type="button"
                                onClick={onRemove}
                                className="inline-flex items-center gap-1 rounded text-xs font-medium text-[var(--danger-fg)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                            >
                                <X className="h-3.5 w-3.5" /> Remove
                            </button>
                        </div>
                    </div>
                </div>
            ) : (
                <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    disabled={processing}
                    className="flex min-h-[88px] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-soft)] px-3 py-3 text-xs font-medium text-[var(--primary-fg)] transition hover:border-[var(--primary)] hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-70"
                >
                    {processing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
                    <span>{processing ? 'Processing…' : 'Choose file'}</span>
                    <span className="text-[11px] font-normal text-[var(--text-muted)]">{hint}</span>
                </button>
            )}

            <input
                ref={inputRef}
                type="file"
                accept={accept}
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onPick(file);
                    if (e.target) e.target.value = '';
                }}
            />

            {processing && <div><FileUploadProgress label={`Uploading ${label.toLowerCase()}…`} /></div>}
        </div>
    );
}

// A new company chooses its own state and work, instead of keeping ours by mistake
const NEW_COMPANY: CompanySettings = { ...DEFAULT_SETTINGS, state: '', defaultState: '', enabledBusinessModels: [] };

const COMPANY_STEP_KEYS = ['companyName', 'contact', 'mobile', 'city', 'state', 'enabledBusinessModels'];
const PDF_STEP_KEYS = ['gstin', 'pan', 'email', 'website', 'pincode', 'bankName', 'accountNumber', 'ifsc', 'upiId'];
const LOOK_STEP_KEYS = ['defaultValidity', 'defaultTaxRate'];

const FIELD_LABELS: Record<string, string> = {
    companyName: 'Company Name',
    city: 'City',
    state: 'State',
    enabledBusinessModels: 'What do you do?',
    contact: 'Phone or Email',
    mobile: 'Phone',
    email: 'Email',
    website: 'Website',
    pincode: 'PIN Code',
    pan: 'PAN',
    gstin: 'GSTIN',
    bankName: 'Bank Name',
    accountNumber: 'Account Number',
    ifsc: 'IFSC',
    upiId: 'UPI ID',
    defaultValidity: 'Default Validity',
    defaultState: 'Default State',
    defaultTaxRate: 'Default Tax Rate',
};

const SETUP_STEPS = [
    { label: 'Your company', hint: 'Name, place and work', keys: COMPANY_STEP_KEYS },
    { label: 'Details on your PDFs', hint: 'GST, address and bank', keys: PDF_STEP_KEYS },
    { label: 'Logo and signature', hint: 'And how quotations start', keys: LOOK_STEP_KEYS },
];

export default function CompanySetupPage() {
    const { user, logout } = useAuth();
    const { company, loading, createCompany } = useCompany();
    const navigate = useNavigate();
    const location = useLocation();
    const [selectedPlan] = useState(() => readSelectedPlan());
    const { push } = useToast();
    const [settings, setSettings] = useState<CompanySettings>(NEW_COMPANY);
    const [saving, setSaving] = useState(false);
    const [step, setStep] = useState(0);
    // Shown only for fields the person has been in, or after Next
    const errors = useMemo(() => validateCompanySetup(settings), [settings]);
    const [touched, setTouched] = useState<Record<string, boolean>>({});
    const [logoProcessing, setLogoProcessing] = useState(false);
    const [signatureProcessing, setSignatureProcessing] = useState(false);
    const [showBankNumber, setShowBankNumber] = useState(false);
    const [bankNumberMasked, setBankNumberMasked] = useState(false);
    const initialSettingsRef = useRef<CompanySettings>(NEW_COMPANY);

    useEffect(() => {
        if (company && !loading) {
            navigate(getSafeRedirectPath(location, '/dashboard'), { replace: true });
        }
    }, [company, loading, location, navigate]);

    useEffect(() => {
        if (user && !company) {
            const nextSettings = { ...NEW_COMPANY, email: user.email ?? '' };
            setSettings(nextSettings);
            initialSettingsRef.current = nextSettings;
        }
    }, [user, company]);

    const hasUnsavedChanges = useMemo(
        () => JSON.stringify(settings) !== JSON.stringify(initialSettingsRef.current),
        [settings],
    );

    useEffect(() => {
        if (!hasUnsavedChanges) return;

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [hasUnsavedChanges]);

    const fieldError = (field: string) => (touched[field] ? errors[field] : undefined);
    const stepErrorCount = (index: number) => SETUP_STEPS[index].keys.filter((key) => touched[key] && errors[key]).length;

    // Names the fields to fix: empty required ones as "Fill in", the rest as "Check".
    const describeProblems = (keys: string[], source: Record<string, string>, onlyTouched: boolean) => {
        const failing = keys.filter((key) => source[key] && (!onlyTouched || touched[key]));
        const isEmpty = (key: string) => key === 'contact' || !String((settings as unknown as Record<string, unknown>)[key] ?? '').trim();
        const names = (list: string[]) => list.map((key) => FIELD_LABELS[key] ?? key).join(', ');
        const missing = failing.filter(isEmpty);
        const invalid = failing.filter((key) => !isEmpty(key));
        return [missing.length ? `Fill in: ${names(missing)}` : '', invalid.length ? `Check: ${names(invalid)}` : ''].filter(Boolean).join('. ');
    };

    const update = (patch: Partial<CompanySettings>) => {
        setSettings((prev) => changeCompanySettings(prev, patch));
        if ('accountNumber' in patch) {
            setBankNumberMasked(false);
            setShowBankNumber(true);
        }
    };

    const handleBlur = (field: string) => {
        // The GSTIN is cross-checked against the PAN, so surface that error once PAN is edited.
        setTouched((prev) => ({ ...prev, [field]: true, ...(field === 'pan' && settings.gstin ? { gstin: true } : {}), ...(field === 'email' ? { contact: true } : {}) }));
    };

    // The GSTIN prefix must match the state, so re-check it right away instead of waiting for a blur.
    const handleStateChange = (state: string) => {
        update({ state, ...(settings.defaultState === settings.state ? { defaultState: state } : {}) });
        if (settings.gstin) {
            setTouched((prev) => ({ ...prev, gstin: true }));
        }
    };

    const handleImageFile = async (file: File | null, key: 'logoUrl' | 'signatureImage') => {
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            push('error', 'Please upload a valid image file (PNG, JPG or WebP).');
            return;
        }
        if (file.size > 2 * 1024 * 1024) {
            push('error', 'Please keep each image under 2 MB for a faster, cleaner PDF output.');
            return;
        }

        if (key === 'logoUrl') setLogoProcessing(true);
        else setSignatureProcessing(true);

        try {
            const maxDim = key === 'logoUrl' ? 400 : 600;
            const quality = key === 'logoUrl' ? 0.82 : 0.92;
            const outputMime = key === 'logoUrl' ? 'image/jpeg' : 'image/png';
            const dataUrl = await compressImage(file, maxDim, quality, outputMime);
            update({ [key]: dataUrl } as Partial<CompanySettings>);
            push('success', `${key === 'logoUrl' ? 'Logo' : 'Signature'} uploaded successfully.`);
        } catch (error) {
            push('error', error instanceof Error ? error.message : 'Unable to process that image. Please try again.');
        } finally {
            if (key === 'logoUrl') setLogoProcessing(false);
            else setSignatureProcessing(false);
        }
    };

    const toggleWork = (model: BusinessModel) => {
        const now = settings.enabledBusinessModels ?? [];
        update({ enabledBusinessModels: now.includes(model) ? now.filter((one) => one !== model) : [...now, model] });
    };

    const goNext = () => {
        const keys = SETUP_STEPS[step].keys;
        if (keys.some((key) => errors[key])) {
            setTouched((prev) => ({ ...prev, ...Object.fromEntries(keys.map((key) => [key, true])) }));
            return;
        }
        setStep(step + 1);
        window.scrollTo({ top: 0 });
    };

    const handleSave = async () => {
        if (!user) return;

        if (Object.keys(errors).length > 0) {
            setStep(Math.max(0, SETUP_STEPS.findIndex((item) => item.keys.some((key) => errors[key]))));
            setTouched({
                companyName: true,
                city: true,
                state: true,
                enabledBusinessModels: true,
                contact: true,
                bankName: true,
                mobile: true,
                email: true,
                website: true,
                pincode: true,
                ifsc: true,
                accountNumber: true,
                upiId: true,
                pan: true,
                gstin: true,
                defaultValidity: true,
                defaultState: true,
                defaultTaxRate: true,
            });
            const summary = SETUP_STEPS.map((item) => describeProblems(item.keys, errors, false)).filter(Boolean).join('. ');
            push('error', summary || 'Please fix the highlighted fields and save again.');
            return;
        }

        setSaving(true);
        const created = await createCompany(settings);
        setSaving(false);
        if (created) {
            setBankNumberMasked(true);
            setShowBankNumber(false);
            push('success', 'Company profile saved successfully.');
            writeSelectedPlan(null);
            navigate(getSafeRedirectPath(location, '/dashboard'), { replace: true });
        } else {
            push('error', 'Unable to save company profile now. Please try again.');
        }
    };

    const handleSignOut = async () => {
        await logout();
        navigate('/', { replace: true });
    };

    const taxPresetValue = DEFAULT_TAX_OPTIONS.find(
        (option) => option.name === settings.defaultTaxName && option.rate === settings.defaultTaxRate,
    )?.label ?? 'custom';

    const bankDetailsEntered = [settings.bankName, settings.accountName, settings.accountNumber, settings.ifsc].some((value) => (value ?? '').trim());
    const gstApplies = settings.defaultTaxName === 'GST' && Number(settings.defaultTaxRate) > 0 && !settings.gstin;
    const displayAccountNumber = bankNumberMasked && !showBankNumber ? maskAccountNumber(settings.accountNumber) : settings.accountNumber;

    if (loading) {
        return <AppLoader message="Loading company details…" />;
    }

    return (
        <div className="flex min-h-screen flex-col bg-[var(--surface-soft)]">
            <header className="bg-[var(--navy)]">
                <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-2.5 sm:px-5">
                    <BrandLogo size="md" onDark />
                    <button
                        onClick={handleSignOut}
                        className="rounded-lg border border-white/25 px-3 py-1.5 text-sm font-medium text-white/85 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                    >
                        Sign out
                    </button>
                </div>
            </header>

            <main className="mx-auto w-full max-w-6xl flex-1 space-y-3 px-4 pb-4 pt-4 sm:px-5 sm:pt-4 [&_label]:mb-1 [&_label]:text-[13px] [&_label]:normal-case [&_label]:tracking-normal">
                <div>
                    <h1 className="text-xl font-bold text-[var(--text)] sm:text-2xl">Set up your company</h1>
                    <p className="mt-0.5 max-w-3xl text-sm text-[var(--text-secondary)]">
                        The first step is enough to start. The other details print on your quotations and invoices: add them now, or later in Settings.
                    </p>
                    {selectedPlan && (
                        <p className="mt-1 max-w-3xl text-xs text-[var(--text-secondary)]">
                            You chose the {selectedPlan} plan. Your account starts on the free plan; paid plans are not available yet.
                        </p>
                    )}
                </div>

                <nav aria-label="Setup steps" className="rounded-xl border border-[var(--border)] bg-white p-1.5">
                    <p className="px-2 pb-2 pt-1 text-sm font-semibold text-[var(--text)] sm:hidden">
                        Step {step + 1} of {SETUP_STEPS.length} · {SETUP_STEPS[step].label}
                    </p>
                    <ol className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        {SETUP_STEPS.map((item, index) => {
                            const current = index === step;
                            const errorCount = stepErrorCount(index);
                            const hasError = errorCount > 0;
                            const done = index < step && !hasError;
                            return (
                                <li key={item.label}>
                                    <button
                                        type="button"
                                        onClick={() => setStep(index)}
                                        aria-current={current ? 'step' : undefined}
                                        className={`flex w-full flex-col items-center gap-1.5 rounded-lg px-2 py-1.5 text-center transition-colors hover:bg-[var(--surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] sm:flex-row sm:text-left ${current ? 'bg-[var(--primary-soft)]' : ''}`}
                                    >
                                        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${hasError ? 'bg-[var(--danger)] text-white' : current ? 'bg-[var(--primary)] text-white' : done ? 'bg-[var(--success)] text-white' : 'bg-[var(--surface-muted)] text-[var(--text-secondary)]'}`}>
                                            {hasError ? '!' : done ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : index + 1}
                                        </span>
                                        <span className="min-w-0">
                                            <span className={`block text-xs font-medium leading-tight sm:truncate sm:text-sm ${current ? 'text-[var(--primary-fg)]' : 'text-[var(--text)]'}`}>
                                                {item.label}
                                                {hasError ? <span className="sr-only"> ({errorCount} to fix)</span> : null}
                                            </span>
                                            <span className="hidden truncate text-xs text-[var(--text-muted)] sm:block">
                                                {hasError ? `${errorCount} to fix` : item.hint}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ol>
                </nav>

                {stepErrorCount(step) > 0 ? (
                    <div role="alert" className="flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2.5 text-sm text-[var(--danger-fg)]">
                        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        {describeProblems(SETUP_STEPS[step].keys, errors, true)}
                    </div>
                ) : null}

                <div hidden={step !== 0}>
                <SectionCard title="Your company">
                    <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-5">
                            <Field label="Company Name" required={true} error={fieldError('companyName')} className="sm:col-span-2">
                                <TextInput
                                    value={settings.companyName}
                                    onBlur={() => handleBlur('companyName')}
                                    onChange={(e) => update({ companyName: e.target.value })}
                                    placeholder="BuilderDocs Projects Pvt. Ltd."
                                />
                            </Field>
                            <Field label="Mobile number" error={fieldError('mobile') ?? fieldError('contact')}>
                                <TextInput
                                    type="tel"
                                    inputMode="numeric"
                                    maxLength={10}
                                    value={settings.mobile}
                                    onBlur={() => handleBlur('mobile')}
                                    onChange={(e) => update({ mobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                                    placeholder="98765 43210"
                                />
                            </Field>
                            <Field label="City / Town" required={true} error={fieldError('city')}>
                                <TextInput
                                    value={settings.city}
                                    onBlur={() => handleBlur('city')}
                                    onChange={(e) => update({ city: e.target.value })}
                                    placeholder="Hyderabad"
                                />
                            </Field>
                            <Field label="State" required={true} error={fieldError('state')}>
                                <Select value={settings.state} onChange={(e) => handleStateChange(e.target.value)}>
                                    <option value="" disabled>Choose your state</option>
                                    {INDIAN_STATES.map((state) => (
                                        <option key={state} value={state}>{state}</option>
                                    ))}
                                </Select>
                            </Field>
                    </div>
                    <fieldset className="mt-5">
                        <legend className="text-[13px] font-semibold text-[var(--text)]">What do you do?<span className="ml-0.5 text-[var(--danger)]" aria-hidden="true">*</span> <span className="font-normal text-[var(--text-secondary)]">You can choose more than one.</span></legend>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            {WORK_CHOICES.map((choice) => {
                                const chosen = settings.enabledBusinessModels?.includes(choice.value) ?? false;
                                return (
                                    <label key={choice.value} className={`!mb-0 flex min-h-[60px] cursor-pointer items-center gap-3 rounded-xl border px-4 py-2.5 transition-colors ${chosen ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)] bg-white hover:bg-[var(--surface-soft)]'}`}>
                                        <input
                                            type="checkbox"
                                            checked={chosen}
                                            onChange={() => toggleWork(choice.value)}
                                            className="h-5 w-5 shrink-0 accent-[var(--primary)]"
                                        />
                                        <span>
                                            <span className="block text-sm font-semibold text-[var(--text)]">{choice.label}</span>
                                            <span className="block text-xs font-normal text-[var(--text-secondary)]">{choice.note}</span>
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                        {fieldError('enabledBusinessModels') ? <p role="alert" className="mt-1.5 text-xs font-medium text-[var(--danger)]">{errors.enabledBusinessModels}</p> : null}
                    </fieldset>
                </SectionCard>
                </div>

                <div hidden={step !== 1} className="space-y-3">
                <SectionCard title="Company details" description="All optional. Your quotations, invoices, receipts and bookings use them.">
                    <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
                            <Field label={gstApplies ? 'GSTIN (recommended for GST)' : 'GSTIN (optional)'} error={fieldError('gstin')}>
                                <TextInput
                                    maxLength={15}
                                    value={settings.gstin}
                                    onBlur={() => handleBlur('gstin')}
                                    onChange={(e) => update({ gstin: e.target.value.toUpperCase().replace(/\s+/g, '') })}
                                    placeholder="37ABCDE1234F2Z5"
                                />
                            </Field>
                            <Field label="PAN (optional)" error={fieldError('pan')}>
                                <TextInput
                                    maxLength={10}
                                    value={settings.pan ?? ''}
                                    onBlur={() => handleBlur('pan')}
                                    onChange={(e) => update({ pan: e.target.value.toUpperCase().replace(/\s+/g, '') })}
                                    placeholder="ABCDE1234F"
                                />
                            </Field>
                            <Field label="Email" error={fieldError('email')}>
                                <TextInput
                                    type="email"
                                    value={settings.email}
                                    onBlur={() => handleBlur('email')}
                                    onChange={(e) => update({ email: e.target.value })}
                                    placeholder="hello@yourcompany.com"
                                />
                            </Field>
                            <Field label="Website" error={fieldError('website')}>
                                <TextInput
                                    type="url"
                                    value={settings.website}
                                    onBlur={() => handleBlur('website')}
                                    onChange={(e) => update({ website: e.target.value })}
                                    placeholder="https://example.com"
                                />
                            </Field>
                            <Field label="Address" className="sm:col-span-2">
                                <TextArea
                                    rows={1}
                                    value={settings.address}
                                    onChange={(e) => update({ address: e.target.value })}
                                    placeholder="Plot 12, ABC Industrial Estate, ..."
                                />
                            </Field>
                            <Field label="PIN Code" error={fieldError('pincode')}>
                                <TextInput
                                    maxLength={6}
                                    value={settings.pincode}
                                    onBlur={() => handleBlur('pincode')}
                                    onChange={(e) => update({ pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                                    placeholder="500001"
                                />
                            </Field>
                            <Field label="Line under your name">
                                <TextInput value={settings.tagline} onChange={(e) => update({ tagline: e.target.value })} placeholder="Building homes since 2010" />
                            </Field>
                            <Field label="Contact person">
                                <TextInput value={settings.contactPerson} onChange={(e) => update({ contactPerson: e.target.value })} />
                            </Field>
                    </div>
                </SectionCard>
                <SectionCard
                    title="Where customers pay you"
                    description="Optional. Customers see your bank and UPI on quotations and invoices."
                    actions={(
                        <Checkbox
                            label="Show these on PDFs"
                            checked={Boolean(settings.showBankOnPdf)}
                            onChange={(checked) => update({ showBankOnPdf: checked })}
                        />
                    )}
                >
                    <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
                            <Field label="Bank Name" required={bankDetailsEntered} error={fieldError('bankName')}>
                                <TextInput value={settings.bankName} onBlur={() => handleBlur('bankName')} onChange={(e) => update({ bankName: e.target.value })} placeholder="HDFC Bank Ltd." />
                            </Field>
                            <Field label="Account Name">
                                <TextInput value={settings.accountName} onChange={(e) => update({ accountName: e.target.value })} placeholder="BuilderDocs Projects Pvt. Ltd." />
                            </Field>
                            <Field label="Account Number" required={bankDetailsEntered} error={fieldError('accountNumber')}>
                                <div className="relative">
                                    <TextInput
                                        value={displayAccountNumber}
                                        onBlur={() => handleBlur('accountNumber')}
                                        onChange={(e) => update({ accountNumber: e.target.value.replace(/\D/g, '') })}
                                        placeholder="123456789012"
                                        type={showBankNumber || !bankNumberMasked ? 'text' : 'password'}
                                    />
                                    {settings.accountNumber ? (
                                        <button
                                            type="button"
                                            onClick={() => setShowBankNumber((prev) => !prev)}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                                            aria-label="Toggle account number visibility"
                                            aria-pressed={showBankNumber}
                                        >
                                            {showBankNumber ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                        </button>
                                    ) : null}
                                </div>
                            </Field>
                            <Field label="IFSC" required={bankDetailsEntered} error={fieldError('ifsc')}>
                                <TextInput
                                    value={settings.ifsc}
                                    onBlur={() => handleBlur('ifsc')}
                                    onChange={(e) => update({ ifsc: e.target.value.toUpperCase().replace(/\s+/g, '') })}
                                    maxLength={11}
                                    placeholder="HDFC0001234"
                                />
                            </Field>
                            <Field label="Branch">
                                <TextInput value={settings.branch} onChange={(e) => update({ branch: e.target.value })} placeholder="Banjara Hills" />
                            </Field>
                            <Field label="UPI ID" error={fieldError('upiId')}>
                                <TextInput
                                    value={settings.upiId}
                                    onBlur={() => handleBlur('upiId')}
                                    onChange={(e) => update({ upiId: e.target.value })}
                                    placeholder="username@upi"
                                />
                            </Field>
                    </div>
                </SectionCard>
                </div>

                <div hidden={step !== 2} className="space-y-3">
                <SectionCard title="Logo and signature" description="Optional. They print on every PDF.">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                        <div className="order-2 space-y-3 lg:order-1">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <Field label="Company Logo">
                                    <UploadArea
                                        label="Logo"
                                        hint="PNG, JPG, or WebP"
                                        currentUrl={settings.logoUrl}
                                        processing={logoProcessing}
                                        onPick={(file) => void handleImageFile(file, 'logoUrl')}
                                        onRemove={() => update({ logoUrl: '' })}
                                        accept="image/png,image/jpeg,image/webp"
                                        variant="logo"
                                    />
                                </Field>
                                <Field label="Signature">
                                    <UploadArea
                                        label="Signature"
                                        hint="PNG transparent background preferred"
                                        currentUrl={settings.signatureImage}
                                        processing={signatureProcessing}
                                        onPick={(file) => void handleImageFile(file, 'signatureImage')}
                                        onRemove={() => update({ signatureImage: '' })}
                                        accept="image/png,image/jpeg,image/webp"
                                        variant="signature"
                                    />
                                </Field>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <Field label="Name of the person who signs">
                                    <TextInput value={settings.authorizedPersonName} onChange={(e) => update({ authorizedPersonName: e.target.value })} />
                                </Field>
                                <Field label="Position">
                                    <TextInput value={settings.designation} onChange={(e) => update({ designation: e.target.value })} />
                                </Field>
                            </div>

                            <Field label="Brand Colors">
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-3 py-2">
                                        <input
                                            type="color"
                                            aria-label="Primary color"
                                            value={settings.primaryColor}
                                            onChange={(e) => update({ primaryColor: e.target.value })}
                                            className="h-9 w-11 cursor-pointer rounded border-0 bg-transparent p-0"
                                        />
                                        <span className="min-w-0">
                                            <span className="block text-xs font-semibold text-[var(--text)]">Primary</span>
                                            <span className="block text-xs uppercase text-[var(--text-secondary)]">{settings.primaryColor}</span>
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-white px-3 py-2">
                                        <input
                                            type="color"
                                            aria-label="Accent color"
                                            value={settings.secondaryColor}
                                            onChange={(e) => update({ secondaryColor: e.target.value })}
                                            className="h-9 w-11 cursor-pointer rounded border-0 bg-transparent p-0"
                                        />
                                        <span className="min-w-0">
                                            <span className="block text-xs font-semibold text-[var(--text)]">Accent</span>
                                            <span className="block text-xs uppercase text-[var(--text-secondary)]">{settings.secondaryColor}</span>
                                        </span>
                                    </div>
                                </div>
                            </Field>
                        </div>

                        <div className="order-1 rounded-xl border border-[var(--border)] bg-white p-4 shadow-sm lg:order-2">
                            <div className="mb-3 flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <FileText className="h-4 w-4 text-[var(--primary)]" />
                                    <span className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">Document preview</span>
                                </div>
                                <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--success-fg)]">Live</span>
                            </div>

                            <div className="overflow-hidden rounded-lg border border-[var(--border)]">
                                <div className="flex items-center justify-between gap-3 px-3 py-3" style={{ background: readableBrandBackground(settings.primaryColor || DEFAULT_SETTINGS.primaryColor || '#1E2A32'), color: readableTextColor(readableBrandBackground(settings.primaryColor || DEFAULT_SETTINGS.primaryColor || '#1E2A32')) }}>
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        {settings.logoUrl ? (
                                            <img src={settings.logoUrl} alt="Preview logo" className="h-10 w-10 shrink-0 rounded-full border border-white/50 bg-white object-contain p-1" />
                                        ) : (
                                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/40 bg-white/10 text-xs font-bold">Logo</div>
                                        )}
                                        <div className="min-w-0">
                                            <div className="truncate text-sm font-bold">{settings.companyName || 'Your Company Name'}</div>
                                            <div className="truncate text-xs opacity-80">{settings.city || 'City'} • {settings.state}</div>
                                        </div>
                                    </div>
                                    <div className="shrink-0 text-right text-xs font-medium opacity-90">
                                        <div>QTN-001</div>
                                        <div>RCP-001</div>
                                    </div>
                                </div>
                                <div className="space-y-2 p-3 text-xs text-[var(--text-secondary)]">
                                    <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-2">
                                        <span className="text-[var(--text-muted)]">Email</span>
                                        <span className="truncate">{settings.email || 'hello@company.com'}</span>
                                    </div>
                                    <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-2">
                                        <span className="text-[var(--text-muted)]">Phone</span>
                                        <span>{settings.mobile || '98765 43210'}</span>
                                    </div>
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-[var(--text-muted)]">Brand accent</span>
                                        <span className="inline-flex items-center gap-1.5">
                                            <span className="h-3.5 w-3.5 rounded-full border border-[var(--border)]" style={{ background: settings.secondaryColor }} />
                                            {settings.secondaryColor || '#8C6B38'}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </SectionCard>
                <SectionCard title="How new quotations start" description="You can keep these as they are.">
                    <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
                            <Field label="Quotation Prefix">
                                <TextInput value={settings.prefix} onChange={(e) => update({ prefix: e.target.value })} placeholder="DOC/QTN" />
                            </Field>
                            <Field label="Booking Prefix">
                                <TextInput value={settings.bookingPrefix ?? ''} onChange={(e) => update({ bookingPrefix: e.target.value })} placeholder="DOC/RCP" />
                            </Field>
                            <Field label="Default Validity" required={true} error={fieldError('defaultValidity')}>
                                <Select value={settings.defaultValidity} onChange={(e) => update({ defaultValidity: e.target.value })}>
                                    {VALIDITY_OPTIONS.map((value) => (
                                        <option key={value} value={value}>{value}</option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label="Default State" required={true} error={fieldError('defaultState')}>
                                <Select value={settings.defaultState} onChange={(e) => update({ defaultState: e.target.value })}>
                                    {INDIAN_STATES.map((state) => (
                                        <option key={state} value={state}>{state}</option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label="Default Tax" error={fieldError('defaultTaxRate')}>
                                <Select
                                    value={taxPresetValue}
                                    onChange={(e) => {
                                        const selected = DEFAULT_TAX_OPTIONS.find((option) => option.label === e.target.value);
                                        if (selected) {
                                            update({ defaultTaxName: selected.name, defaultTaxRate: selected.rate });
                                            return;
                                        }
                                        update({ defaultTaxName: settings.defaultTaxName || 'GST', defaultTaxRate: Number(settings.defaultTaxRate) || 0 });
                                    }}
                                >
                                    {DEFAULT_TAX_OPTIONS.map((option) => (
                                        <option key={option.label} value={option.label}>{option.label}</option>
                                    ))}
                                    <option value="custom">Custom</option>
                                </Select>
                            </Field>
                            <Field label="Default Tax Rate (%)" error={fieldError('defaultTaxRate')}>
                                <TextInput
                                    type="number"
                                    min={0}
                                    step={0.01}
                                    value={Number(settings.defaultTaxRate) || 0}
                                    onBlur={() => handleBlur('defaultTaxRate')}
                                    onChange={(e) => {
                                        const nextRate = Number(e.target.value);
                                        update({ defaultTaxRate: Number.isFinite(nextRate) ? nextRate : 0 });
                                    }}
                                />
                            </Field>
                    </div>
                </SectionCard>
                </div>
            </main>

            <div className="sticky bottom-0 z-20 border-t border-[var(--border)] bg-white/95 shadow-[0_-8px_24px_rgba(30,42,50,0.08)] backdrop-blur-sm">
                <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <p className="hidden items-center gap-1.5 text-xs text-[var(--text-muted)] sm:flex">
                        {hasUnsavedChanges ? (
                            <>
                                <Info className="h-3.5 w-3.5 text-[var(--warning-fg)]" aria-hidden="true" /> Unsaved changes. Your company is created when you save.
                            </>
                        ) : (
                            <>
                                <ShieldCheck className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" /> Your company is created when you save.
                            </>
                        )}
                    </p>
                    <div className="flex items-center gap-2 sm:justify-end">
                        {step > 0 && (
                            <AppButton variant="secondary" onClick={() => setStep(step - 1)} className="min-w-0 flex-1 sm:min-w-[110px] sm:flex-none">
                                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
                            </AppButton>
                        )}
                        {step < SETUP_STEPS.length - 1 && (
                            <AppButton variant="ghost" onClick={handleSave} loading={saving} loadingText="Saving…" className="px-3 sm:flex-none">
                                <span className="sm:hidden">Add later</span><span className="hidden sm:inline">Start now, add the rest later</span>
                            </AppButton>
                        )}
                        {step < SETUP_STEPS.length - 1 ? (
                            <AppButton onClick={goNext} className="min-w-0 flex-1 sm:min-w-[160px] sm:flex-none">
                                Next <ArrowRight className="h-4 w-4" aria-hidden="true" />
                            </AppButton>
                        ) : (
                            <AppButton onClick={handleSave} loading={saving} loadingText="Saving company…" className="min-w-0 flex-1 sm:min-w-[160px] sm:flex-none">
                                <Save className="h-4 w-4" /> Save & Continue
                            </AppButton>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
