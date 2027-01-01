import { supabaseAdmin } from './auth.js';

// ─── Types ─────────────────────────────────────────────────────────────────────

export interface CompanyRow {
    id: string;
    owner_id: string;
    name: string;
    address: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
    gst_number: string | null;
    pan_number: string | null;
    logo_url: string | null;
    primary_color: string | null;
    secondary_color: string | null;
}

export interface CompanySettingsRow {
    id: string;
    company_id: string;
    authorized_person: string | null;
    designation: string | null;
    signature_url: string | null;
    bank_name: string | null;
    account_name: string | null;
    account_number: string | null;
    ifsc: string | null;
    branch: string | null;
    upi_id: string | null;
    quotation_prefix: string | null;
    booking_prefix: string | null;
    default_validity_days: number | null;
    default_terms: string | null;
    default_tax_name: string | null;
    default_tax_rate: number | null;
    enabled_business_models: string[] | null;
    invoice_prefix: string | null;
}

/** What is printed on PDFs, next to the details above (migration 0059). A key that is not sent stays as it is saved. */
export type CompanyPrintSettings = { tagline?: string | null; contact_person?: string | null; city?: string | null; state?: string | null; pincode?: string | null; show_bank_on_pdf?: boolean | null; default_state?: string | null; footer_text?: string | null };

const PRINT_TEXTS = ['tagline', 'contact_person', 'city', 'state', 'pincode', 'default_state', 'footer_text'] as const;

export function companyPrintSettings(body: any): CompanyPrintSettings {
    const settings: CompanyPrintSettings = {};
    for (const key of PRINT_TEXTS) {
        if (typeof body?.[key] === 'string') settings[key] = body[key].trim().slice(0, 300);
        else if (body?.[key] === null) settings[key] = null;
    }
    if (typeof body?.show_bank_on_pdf === 'boolean' || body?.show_bank_on_pdf === null) settings.show_bank_on_pdf = body.show_bank_on_pdf;
    return settings;
}

// ─── Queries ───────────────────────────────────────────────────────────────────

export async function getCompanyById(companyId: string) {
    const { data, error } = await supabaseAdmin
        .from('companies')
        .select('*, company_settings!company_settings_company_id_fkey(*)')
        .eq('id', companyId)
        .maybeSingle();

    if (error) throw error;
    return data;
}

export async function createCompany(userId: string, payload: Omit<CompanyRow, 'id' | 'owner_id'>) {
    const { data, error } = await supabaseAdmin
        .from('companies')
        .insert({ ...payload, owner_id: userId })
        .select('id, owner_id')
        .single();

    if (error) throw error;
    return data;
}

export async function createCompanySettings(companyId: string, payload: Omit<CompanySettingsRow, 'id' | 'company_id'> & CompanyPrintSettings) {
    const { error } = await supabaseAdmin
        .from('company_settings')
        .insert({ ...payload, company_id: companyId });

    if (error) throw error;
}

export async function updateCompany(companyId: string, payload: Partial<Omit<CompanyRow, 'id' | 'owner_id'>>) {
    const { error } = await supabaseAdmin
        .from('companies')
        .update(payload)
        .eq('id', companyId);

    if (error) throw error;
}

export async function upsertCompanySettings(companyId: string, payload: Omit<CompanySettingsRow, 'id' | 'company_id'> & CompanyPrintSettings) {
    const { error } = await supabaseAdmin
        .from('company_settings')
        .upsert({ ...payload, company_id: companyId }, { onConflict: 'company_id' });

    if (error) throw error;
}
