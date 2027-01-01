import { companySettingsOf, type OlderBrowserSettings } from '@/lib/companySettings';
import type { CompanySettings } from '@/lib/models';
import { apiRequest } from '@/services/apiClient';

export interface CompanyRecord {
    companyId: string;
    ownerId: string;
    settings: CompanySettings;
    /** The authenticated user's role within this company (owner/admin/staff). */
    callerRole: 'owner' | 'admin' | 'staff' | null;
}

type FrontendOnlySettings = OlderBrowserSettings;

const FRONTEND_ONLY_SETTINGS_KEY = 'builderdocs.company.frontendOnlySettingsByCompany';

// ─── API helper ────────────────────────────────────────────────────────────────

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T | null> {
    const { data, error, status } = await apiRequest<T>(path, init);
    if (error) {
        console.warn(`API ${path} failed (${status ?? 'network error'}):`, error);
        return null;
    }
    return data ?? null;
}

// ─── Mapping helpers ───────────────────────────────────────────────────────────

function readFrontendOnlySettingsByCompany(): Record<string, FrontendOnlySettings> {
    try {
        const raw = localStorage.getItem(FRONTEND_ONLY_SETTINGS_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return {};
        return parsed as Record<string, FrontendOnlySettings>;
    } catch {
        return {};
    }
}

function writeFrontendOnlySettingsByCompany(value: Record<string, FrontendOnlySettings>) {
    localStorage.setItem(FRONTEND_ONLY_SETTINGS_KEY, JSON.stringify(value));
}

function getFrontendOnlySettings(companyId: string): FrontendOnlySettings | null {
    const all = readFrontendOnlySettingsByCompany();
    return all[companyId] ?? null;
}

function persistFrontendOnlySettings(companyId: string, settings: CompanySettings) {
    const all = readFrontendOnlySettingsByCompany();
    all[companyId] = {
        tagline: settings.tagline,
        contactPerson: settings.contactPerson,
        city: settings.city,
        state: settings.state,
        pincode: settings.pincode,
        showBankOnPdf: settings.showBankOnPdf,
        defaultState: settings.defaultState,
        footerText: settings.footerText,
    };
    writeFrontendOnlySettingsByCompany(all);
}

function mapRowToRecord(companyRow: any): CompanyRecord {
    const settings = companySettingsOf(companyRow, getFrontendOnlySettings(companyRow.id));

    return {
        companyId: companyRow.id,
        ownerId: companyRow.owner_id,
        settings,
        callerRole: companyRow.callerRole ?? null,
    };
}

function settingsToPayload(settings: CompanySettings, companyId?: string) {
    return {
        name: settings.companyName,
        address: settings.address,
        phone: settings.mobile,
        email: settings.email,
        website: settings.website,
        gst_number: settings.gstin,
        pan_number: settings.pan,
        logo_url: settings.logoUrl,
        primary_color: settings.primaryColor,
        secondary_color: settings.secondaryColor,
        authorized_person: settings.authorizedPersonName,
        designation: settings.designation,
        signature_url: settings.signatureImage,
        bank_name: settings.bankName,
        account_name: settings.accountName,
        account_number: settings.accountNumber,
        ifsc: settings.ifsc,
        branch: settings.branch,
        upi_id: settings.upiId,
        quotation_prefix: settings.prefix,
        booking_prefix: settings.bookingPrefix,
        default_validity_days: Number(settings.defaultValidity.replace(/\D/g, '')) || 30,
        default_terms: JSON.stringify(settings.defaultTerms),
        tagline: settings.tagline,
        contact_person: settings.contactPerson,
        city: settings.city,
        state: settings.state,
        pincode: settings.pincode,
        show_bank_on_pdf: settings.showBankOnPdf,
        default_state: settings.defaultState,
        footer_text: settings.footerText,
        default_tax_name: settings.defaultTaxName,
        default_tax_rate: Number.isFinite(settings.defaultTaxRate) ? settings.defaultTaxRate : 0,
        enabled_business_models: Array.isArray(settings.enabledBusinessModels) && settings.enabledBusinessModels.length > 0
            ? settings.enabledBusinessModels
            : ['contract_construction', 'property_development', 'civil_works_contract', 'material_supply'],
        ...(companyId ? { company_id: companyId } : {}),
    };
}

// ─── Public API ────────────────────────────────────────────────────────────────

export async function getCompanyByUserId(_userId: string): Promise<CompanyRecord | null> {
    const data = await apiFetch<{ company: any }>('/api/company');
    if (!data?.company) return null;
    return mapRowToRecord(data.company);
}

export async function createCompany(_userId: string, settings: CompanySettings): Promise<CompanyRecord | null> {
    const data = await apiFetch<{ company: any }>('/api/company', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settingsToPayload(settings)),
    });
    if (!data?.company) return null;
    persistFrontendOnlySettings(data.company.id, settings);
    return mapRowToRecord(data.company);
}

export async function updateCompanySettings(companyId: string, settings: CompanySettings): Promise<CompanyRecord | null> {
    const data = await apiFetch<{ company: any }>(`/api/company/${companyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settingsToPayload(settings, companyId)),
    });
    if (!data?.company) return null;
    persistFrontendOnlySettings(companyId, settings);
    return mapRowToRecord(data.company);
}

export async function getCompanyById(companyId: string): Promise<CompanyRecord | null> {
    const data = await apiFetch<{ company: any }>(`/api/company/${companyId}`);
    if (!data?.company) return null;
    return mapRowToRecord(data.company);
}
