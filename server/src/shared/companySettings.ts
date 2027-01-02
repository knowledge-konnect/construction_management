import { DEFAULT_SETTINGS } from './defaults.js';
import type { CompanySettings } from './models.js';

function parseDefaultTerms(value: unknown): CompanySettings['defaultTerms'] {
    if (!value) return DEFAULT_SETTINGS.defaultTerms;
    if (Array.isArray(value)) return value as CompanySettings['defaultTerms'];
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            if (Array.isArray(parsed)) return parsed as CompanySettings['defaultTerms'];
        } catch {
            return DEFAULT_SETTINGS.defaultTerms;
        }
    }
    return DEFAULT_SETTINGS.defaultTerms;
}

/** Settings that were kept in the browser only, before migration 0059. */
export type OlderBrowserSettings = Pick<
    CompanySettings,
    'tagline' | 'contactPerson' | 'city' | 'state' | 'pincode' | 'showBankOnPdf' | 'defaultState' | 'footerText'
>;

/** The settings of a company row from the database. older fills in what was never saved there. */
export function companySettingsOf(companyRow: any, older?: OlderBrowserSettings | null): CompanySettings {
    const settingsRow = Array.isArray(companyRow.company_settings)
        ? companyRow.company_settings[0]
        : companyRow.company_settings;

    const enabledBusinessModels = Array.isArray(settingsRow?.enabled_business_models)
        ? settingsRow.enabled_business_models.filter((value: unknown) => typeof value === 'string')
        : DEFAULT_SETTINGS.enabledBusinessModels;

    return {
        ...DEFAULT_SETTINGS,
        companyName: companyRow?.name ?? '',
        mobile: companyRow?.phone ?? DEFAULT_SETTINGS.mobile,
        email: companyRow?.email ?? DEFAULT_SETTINGS.email,
        website: companyRow?.website ?? DEFAULT_SETTINGS.website,
        address: companyRow?.address ?? DEFAULT_SETTINGS.address,
        gstin: companyRow?.gst_number ?? DEFAULT_SETTINGS.gstin,
        pan: companyRow?.pan_number ?? DEFAULT_SETTINGS.pan,
        logoUrl: companyRow?.logo_url ?? DEFAULT_SETTINGS.logoUrl,
        primaryColor: companyRow?.primary_color ?? DEFAULT_SETTINGS.primaryColor,
        secondaryColor: companyRow?.secondary_color ?? DEFAULT_SETTINGS.secondaryColor,
        defaultTaxName: settingsRow?.default_tax_name ?? DEFAULT_SETTINGS.defaultTaxName,
        defaultTaxRate: Number(settingsRow?.default_tax_rate ?? DEFAULT_SETTINGS.defaultTaxRate),
        signatureImage: settingsRow?.signature_url ?? DEFAULT_SETTINGS.signatureImage,
        authorizedPersonName: settingsRow?.authorized_person ?? DEFAULT_SETTINGS.authorizedPersonName,
        designation: settingsRow?.designation ?? DEFAULT_SETTINGS.designation,
        bankName: settingsRow?.bank_name ?? DEFAULT_SETTINGS.bankName,
        accountName: settingsRow?.account_name ?? DEFAULT_SETTINGS.accountName,
        accountNumber: settingsRow?.account_number ?? DEFAULT_SETTINGS.accountNumber,
        ifsc: settingsRow?.ifsc ?? DEFAULT_SETTINGS.ifsc,
        branch: settingsRow?.branch ?? DEFAULT_SETTINGS.branch,
        upiId: settingsRow?.upi_id ?? DEFAULT_SETTINGS.upiId,
        prefix: settingsRow?.quotation_prefix ?? DEFAULT_SETTINGS.prefix,
        bookingPrefix: settingsRow?.booking_prefix ?? DEFAULT_SETTINGS.bookingPrefix,
        defaultValidity: `${(settingsRow?.default_validity_days ?? 30)} Days`,
        defaultTerms: parseDefaultTerms(settingsRow?.default_terms),
        tagline: settingsRow?.tagline ?? older?.tagline ?? DEFAULT_SETTINGS.tagline,
        contactPerson: settingsRow?.contact_person ?? older?.contactPerson ?? DEFAULT_SETTINGS.contactPerson,
        city: settingsRow?.city ?? older?.city ?? DEFAULT_SETTINGS.city,
        state: settingsRow?.state ?? older?.state ?? DEFAULT_SETTINGS.state,
        pincode: settingsRow?.pincode ?? older?.pincode ?? DEFAULT_SETTINGS.pincode,
        showBankOnPdf: settingsRow?.show_bank_on_pdf ?? older?.showBankOnPdf ?? DEFAULT_SETTINGS.showBankOnPdf,
        defaultState: settingsRow?.default_state ?? older?.defaultState ?? DEFAULT_SETTINGS.defaultState,
        footerText: settingsRow?.footer_text ?? older?.footerText ?? DEFAULT_SETTINGS.footerText,
        enabledBusinessModels: enabledBusinessModels.length > 0 ? enabledBusinessModels as CompanySettings['enabledBusinessModels'] : DEFAULT_SETTINGS.enabledBusinessModels,
    };
}

const PAYMENT_KEYS = ['bankName', 'accountName', 'accountNumber', 'ifsc', 'branch', 'upiId'] as const;

/** A change in the company's details. The first bank or UPI detail switches on printing them, because that is what they are for. */
export function changeCompanySettings(before: CompanySettings, patch: Partial<CompanySettings>): CompanySettings {
    const now = { ...before, ...patch };
    const filled = (settings: CompanySettings) => PAYMENT_KEYS.some((key) => (settings[key] ?? '').trim());
    return !('showBankOnPdf' in patch) && !filled(before) && filled(now) ? { ...now, showBankOnPdf: true } : now;
}

export type PdfDetail = 'logo' | 'gstin' | 'address' | 'payment' | 'showPayment' | 'signature';

/** What quotation and invoice PDFs still miss of the company. */
export function missingPdfDetails(settings: CompanySettings): PdfDetail[] {
    const missing: PdfDetail[] = [];
    if (!settings.logoUrl) missing.push('logo');
    if (!settings.gstin) missing.push('gstin');
    if (!settings.address) missing.push('address');
    if (!settings.upiId && !settings.accountNumber) missing.push('payment');
    else if (!settings.showBankOnPdf) missing.push('showPayment');
    if (!settings.signatureImage) missing.push('signature');
    return missing;
}
