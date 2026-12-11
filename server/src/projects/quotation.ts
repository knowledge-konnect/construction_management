import { supabaseAdmin } from '../auth.js';
import { createProjectForCompany, generateProjectNumber } from './core.js';

export function buildProjectPayloadFromQuotation(
    quotation: any,
    companyId: string,
    customerId: string | null,
    projectNumber: string = 'PRJ-001',
) {
    const name = String(
        quotation?.project?.name ?? quotation?.project_name ?? quotation?.name ?? 'Project',
    ).trim() || 'Project';

    return {
        company_id: companyId,
        customer_id: customerId,
        source_document_id: quotation?.id ?? quotation?.source_document_id ?? null,
        project_type_id: quotation?.project_type_id ?? null,
        project_type_snapshot: quotation?.project_type ?? quotation?.project?.projectType ?? null,
        project_number: projectNumber,
        name,
        description: quotation?.notes ?? quotation?.project?.description ?? null,
        site_address: quotation?.project?.address ?? quotation?.project_location ?? null,
        contract_amount: Number(quotation?.grand_total ?? quotation?.contract_amount ?? quotation?.subtotal ?? 0),
        start_date: quotation?.quotation_date ?? quotation?.start_date ?? null,
        expected_end_date: quotation?.valid_until ?? quotation?.expected_end_date ?? null,
        actual_end_date: null,
        status: 'planned',
    };
}
export function canConvertQuotationToProject(
    existingProjectRow: any | null,
    quotationStatus?: string,
): { allowed: boolean; reason?: string } {
    const normalizedStatus = String(quotationStatus ?? '').trim();
    if (normalizedStatus && !['ACCEPTED', 'Accepted'].includes(normalizedStatus)) {
        return { allowed: false, reason: 'Only accepted quotations can be converted into projects.' };
    }

    if (!existingProjectRow) return { allowed: true };
    if (existingProjectRow.source_document_id) {
        return { allowed: false, reason: 'This quotation has already been converted to a project.' };
    }
    return { allowed: true };
}
export async function createProjectFromQuotation(companyId: string, quotationId: string, userId: string) {
    const { data: quotation, error: quotationError } = await supabaseAdmin
        .from('documents')
        .select('*')
        .eq('id', quotationId)
        .eq('company_id', companyId)
        .eq('is_deleted', false)
        .maybeSingle();

    if (quotationError) throw quotationError;
    if (!quotation) {
        const error: any = new Error('Quotation not found.');
        error.statusCode = 404;
        throw error;
    }

    if (quotation.document_type !== 'Quotation') {
        const error: any = new Error('Only quotations can be converted into projects.');
        error.statusCode = 400;
        throw error;
    }

    const { data: existingProject, error: existingProjectError } = await supabaseAdmin
        .from('projects')
        .select('id, source_document_id')
        .eq('company_id', companyId)
        .eq('source_document_id', quotationId)
        .maybeSingle();

    if (existingProjectError) throw existingProjectError;

    const conversionCheck = canConvertQuotationToProject(existingProject, quotation.status);
    if (!conversionCheck.allowed) {
        const error: any = new Error(conversionCheck.reason ?? 'Only accepted quotations can be converted into projects.');
        error.statusCode = quotation.status !== 'ACCEPTED' ? 400 : 409;
        throw error;
    }

    const projectNumber = await generateProjectNumber(companyId);
    const projectPayload = buildProjectPayloadFromQuotation(
        quotation,
        companyId,
        quotation.customer_id ?? null,
        projectNumber,
    );

    return createProjectForCompany(companyId, projectPayload, userId);
}
