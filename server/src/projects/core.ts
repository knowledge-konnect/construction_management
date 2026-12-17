import { supabaseAdmin } from '../auth.js';
import { isSupportedBusinessModel, normalizeBusinessModel } from '../businessModels.js';
import { pageBounds, type PageRequest } from '../pagination.js';
import { validateProjectPayload } from '../validation.js';
import { normalizeProjectStatus } from './normalizers.js';
import { assertBusinessModelEnabled, normalizeProjectStageDrafts, resolveProjectTypeIdForCreate, validateLandownerPartyForCompany } from './shared.js';

export async function createProjectAndSeedStagesTransactional(companyId: string, payload: any, userId: string) {
    const hasCustomStagePayload = Array.isArray(payload?.stage_drafts) || Array.isArray(payload?.stages);
    const stageDrafts = normalizeProjectStageDrafts(
        Array.isArray(payload?.stage_drafts)
            ? payload.stage_drafts
            : (Array.isArray(payload?.stages) ? payload.stages : null),
    );
    const normalizedBusinessModel = payload?.business_model ?? payload?.businessModel ?? null;
    const landownerPartyId = payload?.landowner_party_id ?? payload?.landownerPartyId ?? null;
    const normalizedBusinessModelValue = isSupportedBusinessModel(normalizedBusinessModel) ? normalizedBusinessModel : null;
    const resolvedProjectTypeId = await resolveProjectTypeIdForCreate(companyId, payload);

    if (normalizedBusinessModelValue === 'property_development' && landownerPartyId) {
        await validateLandownerPartyForCompany(companyId, landownerPartyId);
    }

    const rpcPayload = {
        p_company_id: companyId,
        p_created_by: userId,
        p_customer_id: payload?.customer_id ?? null,
        p_source_document_id: payload?.source_document_id ?? null,
        p_project_type_id: resolvedProjectTypeId,
        p_project_type_snapshot: payload?.project_type_snapshot ?? null,
        p_business_model: normalizedBusinessModelValue,
        p_projected_sales_value: payload?.projected_sales_value ?? payload?.projectedSalesValue ?? null,
        p_land_cost: payload?.land_cost ?? payload?.landCost ?? null,
        p_development_arrangement: payload?.development_arrangement ?? payload?.developmentArrangement ?? null,
        p_total_project_flats: payload?.total_project_flats ?? payload?.totalProjectFlats ?? null,
        p_landowner_party_id: landownerPartyId,
        p_jda_agreement_reference: payload?.jda_agreement_reference ?? payload?.jdaAgreementReference ?? null,
        p_jda_agreement_document_url: payload?.jda_agreement_document_url ?? payload?.jdaAgreementDocumentUrl ?? null,
        p_jda_agreement_date: payload?.jda_agreement_date ?? payload?.jdaAgreementDate ?? null,
        p_builder_share_units: payload?.builder_share_units ?? payload?.builderShareUnits ?? null,
        p_landowner_share_units: payload?.landowner_share_units ?? payload?.landownerShareUnits ?? null,
        p_project_number: payload?.project_number,
        p_name: payload?.name,
        p_description: payload?.description ?? null,
        p_site_address: payload?.site_address ?? null,
        p_contract_amount: Number(payload?.contract_amount ?? 0),
        p_budget_amount: payload?.budget_amount === undefined || payload?.budget_amount === null ? null : Number(payload.budget_amount ?? 0),
        p_start_date: payload?.start_date ?? null,
        p_expected_end_date: payload?.expected_end_date ?? null,
        p_actual_end_date: payload?.actual_end_date ?? null,
        p_status: normalizeProjectStatus(payload?.status ?? 'planned'),
        p_stage_drafts: hasCustomStagePayload ? stageDrafts : null,
    };

    const { data: projectId, error: rpcError } = await supabaseAdmin.rpc('create_project_with_stages_with_business_model', rpcPayload);
    if (rpcError) throw rpcError;

    const createdProjectId = String(projectId ?? '').trim();
    if (!createdProjectId) {
        throw new Error('Project creation did not return an id.');
    }

    const project = await getProjectRowById(createdProjectId);
    if (!project) {
        throw new Error('Project was created but could not be loaded.');
    }

    return project;
}
export async function generateProjectNumber(companyId: string): Promise<string> {
    // Use MAX() so we always get the true highest number, regardless of creation order,
    // and don't miss high-numbered projects created out of order.
    const { data, error } = await supabaseAdmin
        .from('projects')
        .select('project_number')
        .eq('company_id', companyId)
        .is('deleted_at', null)
        .not('project_number', 'is', null);

    if (error) throw error;

    let highest = 0;
    for (const row of data ?? []) {
        const match = String(row?.project_number ?? '').match(/(\d+)$/);
        if (match) {
            const num = Number(match[1]);
            if (num > highest) highest = num;
        }
    }

    return `PRJ-${String(highest + 1).padStart(3, '0')}`;
}
export async function listProjectsForCompany(companyId: string, paging?: PageRequest | null) {
    let query = supabaseAdmin
        .from('projects')
        .select('*, customers(*)', paging ? { count: 'exact' } : undefined)
        .eq('company_id', companyId)
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .order('id', { ascending: true }); // stable order so pages never overlap

    if (paging) {
        const { from, to } = pageBounds(paging);
        query = query.range(from, to);
    }

    const { data, error, count } = await query;
    if (error) throw error;
    if (paging) paging.total = count ?? 0;
    return data ?? [];
}
export async function getProjectRowById(id: string) {
    const { data, error } = await supabaseAdmin
        .from('projects')
        .select('*, customers(*)')
        .eq('id', id)
        .is('deleted_at', null)
        .maybeSingle();

    if (error) throw error;
    return data;
}
export async function createProjectForCompany(companyId: string, payload: any, userId: string) {
    const businessModelValue = payload?.business_model ?? payload?.businessModel ?? null;
    if (businessModelValue === null || businessModelValue === undefined || (typeof businessModelValue === 'string' && businessModelValue.trim() === '')) {
        const error = new Error('Business model is required for new project creation. Select one of: contract_construction, property_development, civil_works_contract, material_supply.') as Error & { statusCode?: number };
        error.statusCode = 400;
        throw error;
    }

    if (!isSupportedBusinessModel(businessModelValue)) {
        const error = new Error('Business model must be one of: contract_construction, property_development, civil_works_contract, material_supply.') as Error & { statusCode?: number };
        error.statusCode = 400;
        throw error;
    }

    await assertBusinessModelEnabled(companyId, businessModelValue);

    const sourceDocumentId = payload?.source_document_id ?? payload?.sourceDocumentId ?? null;
    let sourceCustomerId: string | null = null;
    if (sourceDocumentId) {
        const { data: sourceQuotation, error: sourceQuotationError } = await supabaseAdmin
            .from('documents')
            .select('id, customer_id, document_type, status, is_deleted')
            .eq('id', sourceDocumentId)
            .eq('company_id', companyId)
            .maybeSingle();
        if (sourceQuotationError) throw sourceQuotationError;
        if (!sourceQuotation || sourceQuotation.is_deleted) {
            const error = new Error('Source quotation was not found for this company.') as Error & { statusCode?: number };
            error.statusCode = 404;
            throw error;
        }
        if (sourceQuotation.document_type !== 'Quotation') {
            const error = new Error('Source document must be a quotation.') as Error & { statusCode?: number };
            error.statusCode = 400;
            throw error;
        }
        if (sourceQuotation.status !== 'Accepted') {
            const error = new Error('Only accepted quotations can be linked to a project.') as Error & { statusCode?: number };
            error.statusCode = 409;
            throw error;
        }
        const requestedCustomerId = payload?.customer_id ?? payload?.customerId ?? null;
        if (requestedCustomerId && sourceQuotation.customer_id && requestedCustomerId !== sourceQuotation.customer_id) {
            const error = new Error('Project customer must match the source quotation customer.') as Error & { statusCode?: number };
            error.statusCode = 400;
            throw error;
        }
        sourceCustomerId = sourceQuotation.customer_id ?? null;
    }

    const normalizedBusinessModel = businessModelValue;
    const cleanPayload = {
        ...payload,
        company_id: companyId,
        created_by: userId,
        customer_id: payload?.customer_id ?? payload?.customerId ?? sourceCustomerId,
        source_document_id: sourceDocumentId,
        project_type_id: payload?.project_type_id ?? null,
        project_type_snapshot: payload?.project_type_snapshot ?? null,
        business_model: isSupportedBusinessModel(normalizedBusinessModel) ? normalizedBusinessModel : null,
        development_arrangement: payload?.development_arrangement ?? payload?.developmentArrangement ?? null,
        total_project_flats: payload?.total_project_flats ?? payload?.totalProjectFlats ?? null,
        landowner_party_id: payload?.landowner_party_id ?? payload?.landownerPartyId ?? null,
        jda_agreement_reference: payload?.jda_agreement_reference ?? payload?.jdaAgreementReference ?? null,
        jda_agreement_document_url: payload?.jda_agreement_document_url ?? payload?.jdaAgreementDocumentUrl ?? null,
        jda_agreement_date: payload?.jda_agreement_date ?? payload?.jdaAgreementDate ?? null,
        builder_share_units: payload?.builder_share_units ?? payload?.builderShareUnits ?? null,
        landowner_share_units: payload?.landowner_share_units ?? payload?.landownerShareUnits ?? null,
        projected_sales_value: payload?.projected_sales_value ?? payload?.projectedSalesValue ?? null,
        land_cost: payload?.land_cost ?? payload?.landCost ?? null,
        status: normalizeProjectStatus(payload?.status ?? 'planned'),
        contract_amount: Number(payload?.contract_amount ?? 0),
        budget_amount: payload?.budget_amount === undefined || payload?.budget_amount === null ? null : Number(payload.budget_amount ?? 0),
    };

    return createProjectAndSeedStagesTransactional(companyId, cleanPayload, userId);
}
export async function updateProjectRow(id: string, payload: any) {
    const currentProject = await getProjectRowById(id);
    const nextProjectPayload = {
        ...currentProject,
        ...payload,
        business_model: payload.business_model ?? payload.businessModel ?? currentProject?.business_model ?? null,
        development_arrangement: payload.development_arrangement ?? payload.developmentArrangement ?? currentProject?.development_arrangement ?? null,
        total_project_flats: payload.total_project_flats ?? payload.totalProjectFlats ?? currentProject?.total_project_flats ?? null,
        landowner_party_id: payload.landowner_party_id ?? payload.landownerPartyId ?? currentProject?.landowner_party_id ?? null,
        jda_agreement_reference: payload.jda_agreement_reference ?? payload.jdaAgreementReference ?? currentProject?.jda_agreement_reference ?? null,
        jda_agreement_document_url: payload.jda_agreement_document_url ?? payload.jdaAgreementDocumentUrl ?? currentProject?.jda_agreement_document_url ?? null,
        jda_agreement_date: payload.jda_agreement_date ?? payload.jdaAgreementDate ?? currentProject?.jda_agreement_date ?? null,
        builder_share_units: payload.builder_share_units ?? payload.builderShareUnits ?? currentProject?.builder_share_units ?? null,
        landowner_share_units: payload.landowner_share_units ?? payload.landownerShareUnits ?? currentProject?.landowner_share_units ?? null,
        projected_sales_value: payload.projected_sales_value ?? payload.projectedSalesValue ?? currentProject?.projected_sales_value ?? null,
        land_cost: payload.land_cost ?? payload.landCost ?? currentProject?.land_cost ?? null,
    };

    const validationError = validateProjectPayload(nextProjectPayload);
    if (validationError) {
        const error = new Error(validationError) as Error & { statusCode?: number };
        error.statusCode = 400;
        throw error;
    }

    if (currentProject?.company_id && nextProjectPayload.business_model === 'property_development' && nextProjectPayload.landowner_party_id) {
        await validateLandownerPartyForCompany(currentProject.company_id, nextProjectPayload.landowner_party_id);
    }

    if (currentProject?.id) {
        const { data: existingProjectUnits, error: existingProjectUnitsError } = await supabaseAdmin
            .from('project_units')
            .select('id, share_type, status')
            .eq('project_id', currentProject.id);

        if (existingProjectUnitsError) throw existingProjectUnitsError;

        const builderExisting = (existingProjectUnits ?? []).filter((row) => row.share_type === 'builder').length;
        const landownerExisting = (existingProjectUnits ?? []).filter((row) => row.share_type === 'landowner').length;
        const nextBuilderShareUnits = Number(nextProjectPayload.builder_share_units ?? currentProject.builder_share_units ?? 0);
        const nextLandownerShareUnits = Number(nextProjectPayload.landowner_share_units ?? currentProject.landowner_share_units ?? 0);

        if (nextProjectPayload.business_model !== 'property_development' && (existingProjectUnits ?? []).length > 0) {
            const error: any = new Error('Existing project units must be removed before switching away from property development.');
            error.statusCode = 400;
            throw error;
        }

        if (nextBuilderShareUnits < builderExisting || nextLandownerShareUnits < landownerExisting) {
            const error: any = new Error('Project share totals cannot be reduced below the number of existing registered units.');
            error.statusCode = 400;
            throw error;
        }
    }

    const updates: Record<string, unknown> = {};

    if (payload.name !== undefined) updates.name = payload.name;
    if (payload.description !== undefined) updates.description = payload.description ?? null;
    if (payload.site_address !== undefined) updates.site_address = payload.site_address ?? null;
    if (payload.contract_amount !== undefined) updates.contract_amount = Number(payload.contract_amount ?? 0);
    if (payload.budget_amount !== undefined) updates.budget_amount = payload.budget_amount === null || payload.budget_amount === undefined ? null : Number(payload.budget_amount ?? 0);
    if (payload.start_date !== undefined) updates.start_date = payload.start_date ?? null;
    if (payload.expected_end_date !== undefined) updates.expected_end_date = payload.expected_end_date ?? null;
    if (payload.actual_end_date !== undefined) updates.actual_end_date = payload.actual_end_date ?? null;
    if (payload.customer_id !== undefined) updates.customer_id = payload.customer_id ?? null;
    if (payload.source_document_id !== undefined) updates.source_document_id = payload.source_document_id ?? null;
    if (payload.project_type_id !== undefined) updates.project_type_id = payload.project_type_id ?? null;
    if (payload.project_type_snapshot !== undefined) updates.project_type_snapshot = payload.project_type_snapshot ?? null;
    if (payload.business_model !== undefined || payload.businessModel !== undefined) {
        const businessModelValue = payload.business_model ?? payload.businessModel ?? null;
        if (businessModelValue !== null && businessModelValue !== undefined) {
            const trimmedBusinessModel = typeof businessModelValue === 'string' ? businessModelValue.trim() : businessModelValue;
            if (trimmedBusinessModel === '' || !isSupportedBusinessModel(trimmedBusinessModel)) {
                const error = new Error('Business model must be one of: contract_construction, property_development, civil_works_contract, material_supply.') as Error & { statusCode?: number };
                error.statusCode = 400;
                throw error;
            }
        }

        const normalizedBusinessModel = normalizeBusinessModel(businessModelValue);
        if (currentProject?.company_id) {
            await assertBusinessModelEnabled(currentProject.company_id, businessModelValue);
        }
        updates.business_model = normalizedBusinessModel ?? null;
    }
    if (payload.development_arrangement !== undefined || payload.developmentArrangement !== undefined) {
        updates.development_arrangement = payload.development_arrangement ?? payload.developmentArrangement ?? null;
    }
    if (payload.total_project_flats !== undefined || payload.totalProjectFlats !== undefined) {
        updates.total_project_flats = payload.total_project_flats ?? payload.totalProjectFlats ?? null;
    }
    if (payload.landowner_party_id !== undefined || payload.landownerPartyId !== undefined) {
        updates.landowner_party_id = payload.landowner_party_id ?? payload.landownerPartyId ?? null;
    }
    if (payload.jda_agreement_reference !== undefined || payload.jdaAgreementReference !== undefined) {
        updates.jda_agreement_reference = payload.jda_agreement_reference ?? payload.jdaAgreementReference ?? null;
    }
    if (payload.jda_agreement_document_url !== undefined || payload.jdaAgreementDocumentUrl !== undefined) {
        updates.jda_agreement_document_url = payload.jda_agreement_document_url ?? payload.jdaAgreementDocumentUrl ?? null;
    }
    if (payload.jda_agreement_date !== undefined || payload.jdaAgreementDate !== undefined) {
        updates.jda_agreement_date = payload.jda_agreement_date ?? payload.jdaAgreementDate ?? null;
    }
    if (payload.builder_share_units !== undefined || payload.builderShareUnits !== undefined) {
        updates.builder_share_units = payload.builder_share_units ?? payload.builderShareUnits ?? null;
    }
    if (payload.landowner_share_units !== undefined || payload.landownerShareUnits !== undefined) {
        updates.landowner_share_units = payload.landowner_share_units ?? payload.landownerShareUnits ?? null;
    }
    if (payload.projected_sales_value !== undefined || payload.projectedSalesValue !== undefined) {
        updates.projected_sales_value = payload.projected_sales_value ?? payload.projectedSalesValue ?? null;
    }
    if (payload.land_cost !== undefined || payload.landCost !== undefined) {
        updates.land_cost = payload.land_cost ?? payload.landCost ?? null;
    }
    if (payload.status !== undefined) updates.status = normalizeProjectStatus(payload.status);

    const { data, error } = await supabaseAdmin
        .from('projects')
        .update(updates)
        .eq('id', id)
        .select('*, customers(*)')
        .single();

    if (error) throw error;
    return data;
}
export async function getProjectCompanyId(projectId: string): Promise<string | null> {
    const { data, error } = await supabaseAdmin
        .from('projects')
        .select('company_id')
        .eq('id', projectId)
        .maybeSingle();

    if (error) throw error;
    return data?.company_id ?? null;
}
