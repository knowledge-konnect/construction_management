import { supabaseAdmin } from '../auth.js';
import { isSupportedBusinessModel, normalizeBusinessModel } from '../businessModels.js';
import { fetchAllRows } from '../fetchAll.js';
import { pageBounds, type PageRequest } from '../pagination.js';
import { assertQuotationChainNotLinked } from '../quotationChain.js';
import { validateProjectPayload } from '../validation.js';
import { normalizeProjectStatus } from './normalizers.js';
import {
    buildNextProjectState,
    computeStageProgress,
    contractAmountForModel,
    describeCustomerChangeBlock,
    describeRemapWarning,
    isProjectNumberConflict,
    isStaleVersion,
    nextProjectNumber,
    normalizeProjectBody,
    type ProjectFinancialCounts,
} from './projectRules.js';
import { assertBusinessModelEnabled, assertCustomerBelongsToCompany, assertProjectTypeAvailableToCompany, normalizeProjectStageDrafts, resolveProjectTypeIdForCreate, validateLandownerPartyForCompany } from './shared.js';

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
export async function countProjectStages(projectId: string): Promise<number> {
    const { count, error } = await supabaseAdmin
        .from('project_stages')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', projectId);
    if (error) throw error;
    return count ?? 0;
}
export async function generateProjectNumber(companyId: string): Promise<string> {
    // Soft-deleted projects keep their number (the unique key does not ignore them), so they are counted here too.
    const { data, error } = await supabaseAdmin
        .from('projects')
        .select('project_number')
        .eq('company_id', companyId)
        .not('project_number', 'is', null);

    if (error) throw error;

    return nextProjectNumber((data ?? []).map((row) => row?.project_number));
}

/**
 * Adds `progress_percent`, `stage_count` and `completed_stage_count` (from the project's stages) to project rows.
 * One query for all rows, so a list of projects costs a single extra round trip.
 */
export async function withStageProgress<T extends { id: string }>(rows: T[]): Promise<Array<T & { progress_percent: number | null; stage_count: number; completed_stage_count: number }>> {
    if (rows.length === 0) return [];

    const stagesByProject = new Map<string, Array<{ status: string | null; completion_percentage: number | null }>>();
    const ids = rows.map((row) => row.id);
    for (let index = 0; index < ids.length; index += 200) {
        const { data, error } = await supabaseAdmin
            .from('project_stages')
            .select('project_id, status, completion_percentage')
            .in('project_id', ids.slice(index, index + 200));
        if (error) throw error;
        for (const stage of data ?? []) {
            const list = stagesByProject.get(stage.project_id) ?? [];
            list.push({ status: stage.status, completion_percentage: stage.completion_percentage });
            stagesByProject.set(stage.project_id, list);
        }
    }

    return rows.map((row) => {
        const progress = computeStageProgress(stagesByProject.get(row.id) ?? []);
        return {
            ...row,
            progress_percent: progress.percent,
            stage_count: progress.totalStages,
            completed_stage_count: progress.completedStages,
        };
    });
}

/** Active financial records on a project. Voided and cancelled records do not count. */
export async function getProjectFinancialCounts(projectId: string, companyId: string): Promise<ProjectFinancialCounts> {
    const count = async (query: PromiseLike<{ count: number | null; error: any }>) => {
        const { count: total, error } = await query;
        if (error) throw error;
        return total ?? 0;
    };

    const [clientReceipts, supplierBills, investorContributions, bookingReceipts, purchaseOrders, materialReceipts] = await Promise.all([
        count(supabaseAdmin.from('project_receipts').select('id', { count: 'exact', head: true }).eq('project_id', projectId).is('voided_at', null)),
        count(supabaseAdmin.from('project_expenses').select('id', { count: 'exact', head: true }).eq('project_id', projectId).is('voided_at', null).neq('status', 'void')),
        count(supabaseAdmin.from('project_investor_contributions').select('id', { count: 'exact', head: true }).eq('project_id', projectId).eq('company_id', companyId).is('voided_at', null)),
        count(supabaseAdmin.from('documents').select('id, booking_receipt_details!inner(booking_status)', { count: 'exact', head: true }).eq('project_id', projectId).eq('company_id', companyId).eq('document_type', 'BookingReceipt').eq('is_deleted', false).neq('booking_receipt_details.booking_status', 'Cancelled')),
        count(supabaseAdmin.from('purchase_orders').select('id', { count: 'exact', head: true }).eq('project_id', projectId).eq('company_id', companyId).in('status', ['approved', 'closed'])),
        count(supabaseAdmin.from('material_receipts').select('id', { count: 'exact', head: true }).eq('project_id', projectId).eq('company_id', companyId).eq('status', 'accepted')),
    ]);

    return { clientReceipts, supplierBills, investorContributions, bookingReceipts, purchaseOrders, materialReceipts };
}
// Invoices (not cancelled) and receipts (not voided) recorded on a project, used before its customer changes.
export async function getProjectCustomerRecordCounts(projectId: string, companyId: string): Promise<{ invoices: number; receipts: number }> {
    const [invoiceResult, receiptResult] = await Promise.all([
        supabaseAdmin.from('invoices').select('id', { count: 'exact', head: true }).eq('project_id', projectId).eq('company_id', companyId).neq('status', 'Cancelled'),
        supabaseAdmin.from('project_receipts').select('id', { count: 'exact', head: true }).eq('project_id', projectId).eq('company_id', companyId).is('voided_at', null),
    ]);
    if (invoiceResult.error) throw invoiceResult.error;
    if (receiptResult.error) throw receiptResult.error;
    return { invoices: invoiceResult.count ?? 0, receipts: receiptResult.count ?? 0 };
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

    if (!paging) {
        // No page asked for: read every project, never a silently capped first response.
        return fetchAllRows((from, to) => supabaseAdmin
            .from('projects')
            .select('*, customers(*)', { count: 'exact' })
            .eq('company_id', companyId)
            .is('deleted_at', null)
            .order('updated_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to));
    }

    const { data, error, count } = await query;
    if (error) throw error;
    paging.total = count ?? 0;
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
function statusError(message: string, statusCode: number) {
    const error = new Error(message) as Error & { statusCode?: number };
    error.statusCode = statusCode;
    return error;
}

/** Loads the quotation a project is created from, and checks it can be used as a project source. */
export async function loadSourceQuotation(companyId: string, quotationId: string, options: { requireAccepted: boolean }) {
    const { data: sourceQuotation, error: sourceQuotationError } = await supabaseAdmin
        .from('documents')
        .select('id, customer_id, document_type, status, is_deleted')
        .eq('id', quotationId)
        .eq('company_id', companyId)
        .maybeSingle();
    if (sourceQuotationError) throw sourceQuotationError;
    if (!sourceQuotation || sourceQuotation.is_deleted) {
        throw statusError('Source quotation was not found for this company.', 404);
    }
    if (sourceQuotation.document_type !== 'Quotation') {
        throw statusError('Source document must be a quotation.', 400);
    }
    if (options.requireAccepted && sourceQuotation.status !== 'Accepted') {
        throw statusError('Only accepted quotations can be linked to a project.', 409);
    }
    return sourceQuotation;
}

export function assertCustomerMatchesQuotation(projectCustomerId: string | null | undefined, quotationCustomerId: string | null | undefined) {
    if (quotationCustomerId && projectCustomerId !== quotationCustomerId) {
        throw statusError('Project customer must match the source quotation customer.', 400);
    }
}

export async function createProjectForCompany(companyId: string, payload: any, userId: string) {
    const businessModelValue = payload?.business_model ?? payload?.businessModel ?? null;
    if (businessModelValue === null || businessModelValue === undefined || (typeof businessModelValue === 'string' && businessModelValue.trim() === '')) {
        throw statusError('Business model is required for new project creation. Select one of: contract_construction, property_development, civil_works_contract, material_supply.', 400);
    }

    if (!isSupportedBusinessModel(businessModelValue)) {
        throw statusError('Business model must be one of: contract_construction, property_development, civil_works_contract, material_supply.', 400);
    }

    await assertBusinessModelEnabled(companyId, businessModelValue);

    const sourceDocumentId = payload?.source_document_id ?? payload?.sourceDocumentId ?? null;
    let sourceCustomerId: string | null = null;
    if (sourceDocumentId) {
        const sourceQuotation = await loadSourceQuotation(companyId, sourceDocumentId, { requireAccepted: true });
        const requestedCustomerId = payload?.customer_id ?? payload?.customerId ?? null;
        // A blank customer is filled from the quotation; a different customer is refused.
        if (requestedCustomerId) assertCustomerMatchesQuotation(requestedCustomerId, sourceQuotation.customer_id);
        await assertQuotationChainNotLinked(companyId, sourceDocumentId);
        sourceCustomerId = sourceQuotation.customer_id ?? null;
    }

    // The customer and the category must belong to this company. Without these checks a foreign id would only
    // fail later in a database trigger, as a generic 500.
    const requestedCustomerId = payload?.customer_id ?? payload?.customerId ?? null;
    if (requestedCustomerId) await assertCustomerBelongsToCompany(companyId, requestedCustomerId);

    const suppliedProjectTypeId = typeof payload?.project_type_id === 'string' ? payload.project_type_id.trim() : '';
    const suppliedProjectTypeName = typeof payload?.project_type_snapshot === 'string' ? payload.project_type_snapshot.trim() : '';
    if (!suppliedProjectTypeId && !suppliedProjectTypeName) {
        throw statusError('Project category is required. Select a project category.', 400);
    }
    if (suppliedProjectTypeId) await assertProjectTypeAvailableToCompany(companyId, suppliedProjectTypeId);
    const resolvedProjectTypeId = await resolveProjectTypeIdForCreate(companyId, payload);
    if (!resolvedProjectTypeId) {
        throw statusError('Selected project category was not found. Select a project category.', 400);
    }

    const normalizedBusinessModel = businessModelValue;
    const cleanPayload = {
        ...payload,
        company_id: companyId,
        created_by: userId,
        customer_id: payload?.customer_id ?? payload?.customerId ?? sourceCustomerId,
        source_document_id: sourceDocumentId,
        project_type_id: resolvedProjectTypeId,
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
        contract_amount: contractAmountForModel(normalizedBusinessModel, payload?.contract_amount),
        budget_amount: payload?.budget_amount === undefined || payload?.budget_amount === null ? null : Number(payload.budget_amount ?? 0),
    };

    // A number the caller chose is used as is. An automatic one can collide with a concurrent create (the number
    // is only reserved by the insert), so a collision picks the next number and tries again.
    const suppliedNumber = String(payload?.project_number ?? '').trim();
    if (suppliedNumber) {
        return createProjectAndSeedStagesTransactional(companyId, { ...cleanPayload, project_number: suppliedNumber }, userId);
    }
    const maxAttempts = 5;
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await createProjectAndSeedStagesTransactional(
                companyId,
                { ...cleanPayload, project_number: await generateProjectNumber(companyId) },
                userId,
            );
        } catch (err) {
            if (attempt < maxAttempts && isProjectNumberConflict(err)) continue;
            throw err;
        }
    }
}
export async function updateProjectRow(id: string, payload: any, options: { expectedUpdatedAt?: unknown; confirmRemap?: boolean } = {}) {
    const currentProject = await getProjectRowById(id);
    if (!currentProject) {
        throw statusError('Project not found.', 404);
    }
    if (isStaleVersion(options.expectedUpdatedAt, currentProject.updated_at)) {
        const error = statusError('This project was changed by someone else since you opened it. Reload the project and apply your changes again.', 409) as Error & { code?: string };
        error.code = 'STALE_PROJECT';
        throw error;
    }

    // Only the fields that were sent. An explicit null is kept so the field can be cleared.
    const changes = normalizeProjectBody(payload);
    const { next: nextProjectPayload, forcedNulls } = buildNextProjectState(currentProject, changes);

    const has = (key: string) => Object.prototype.hasOwnProperty.call(changes, key);

    // The date order is checked only when a date is being changed, so an unrelated edit (a status change) still
    // works on an older project whose dates were saved out of order.
    const datesChanged = has('start_date') || has('expected_end_date');
    const jdaLinkChanged = has('jda_agreement_document_url');
    const validationError = validateProjectPayload({
        ...nextProjectPayload,
        ...(datesChanged ? {} : { start_date: null, expected_end_date: null }),
        ...(jdaLinkChanged ? {} : { jda_agreement_document_url: null }),
    });
    if (validationError) {
        throw statusError(validationError, 400);
    }

    if (has('customer_id') && changes.customer_id) {
        if (changes.customer_id !== (currentProject.customer_id ?? null)) {
            await assertCustomerBelongsToCompany(currentProject.company_id, String(changes.customer_id));
        }
    }
    if (has('project_type_id')) {
        if (!changes.project_type_id) throw statusError('Project category is required. Select a project category.', 400);
        if (changes.project_type_id !== (currentProject.project_type_id ?? null)) {
            await assertProjectTypeAvailableToCompany(currentProject.company_id, String(changes.project_type_id));
        }
    }

    if (nextProjectPayload.business_model === 'property_development' && nextProjectPayload.landowner_party_id) {
        await validateLandownerPartyForCompany(currentProject.company_id, nextProjectPayload.landowner_party_id as string);
    }

    const { data: existingProjectUnits, error: existingProjectUnitsError } = await supabaseAdmin
        .from('project_units')
        .select('id, share_type, status')
        .eq('project_id', currentProject.id);

    if (existingProjectUnitsError) throw existingProjectUnitsError;

    const builderExisting = (existingProjectUnits ?? []).filter((row) => row.share_type === 'builder').length;
    const landownerExisting = (existingProjectUnits ?? []).filter((row) => row.share_type === 'landowner').length;
    const nextBuilderShareUnits = Number(nextProjectPayload.builder_share_units ?? 0);
    const nextLandownerShareUnits = Number(nextProjectPayload.landowner_share_units ?? 0);

    if (nextProjectPayload.business_model !== 'property_development' && (existingProjectUnits ?? []).length > 0) {
        throw statusError('Existing project units must be removed before switching away from property development.', 400);
    }

    if (nextProjectPayload.business_model === 'property_development'
        && (nextBuilderShareUnits < builderExisting || nextLandownerShareUnits < landownerExisting)) {
        throw statusError('Project share totals cannot be reduced below the number of existing registered units.', 400);
    }

    // Source quotation and customer must stay consistent, whichever of the two is being changed.
    const nextSourceId = (nextProjectPayload.source_document_id as string | null | undefined) ?? null;
    const nextCustomerId = (nextProjectPayload.customer_id as string | null | undefined) ?? null;
    const sourceChanged = nextSourceId !== (currentProject.source_document_id ?? null);
    const customerChanged = nextCustomerId !== (currentProject.customer_id ?? null);
    // Existing invoices and receipts keep their customer, so a project that has any keeps its customer too.
    if (customerChanged && nextCustomerId && nextProjectPayload.business_model !== 'property_development') {
        const block = describeCustomerChangeBlock(
            { businessModel: nextProjectPayload.business_model, currentCustomerId: currentProject.customer_id, nextCustomerId },
            await getProjectCustomerRecordCounts(currentProject.id, currentProject.company_id),
        );
        if (block) throw statusError(block, 409);
    }
    if (nextSourceId && (sourceChanged || customerChanged)) {
        const sourceQuotation = await loadSourceQuotation(currentProject.company_id, nextSourceId, { requireAccepted: sourceChanged });
        assertCustomerMatchesQuotation(nextCustomerId, sourceQuotation.customer_id);
        if (sourceChanged) {
            await assertQuotationChainNotLinked(currentProject.company_id, nextSourceId, currentProject.id);
        }
    }
    if (sourceChanged && currentProject.source_document_id && !options.confirmRemap) {
        const warning = describeRemapWarning(await getProjectFinancialCounts(currentProject.id, currentProject.company_id));
        if (warning) {
            const error = statusError(warning, 409) as Error & { code?: string };
            error.code = 'CONFIRM_REMAP';
            throw error;
        }
    }

    const updates: Record<string, unknown> = {};

    if (has('name')) updates.name = changes.name;
    if (has('description')) updates.description = changes.description ?? null;
    if (has('site_address')) updates.site_address = changes.site_address ?? null;
    // A property development project has no contract amount, so a value sent for it is ignored.
    if (has('contract_amount') && nextProjectPayload.business_model !== 'property_development') updates.contract_amount = Number(changes.contract_amount ?? 0);
    if (has('budget_amount')) updates.budget_amount = changes.budget_amount === null ? null : Number(changes.budget_amount ?? 0);
    if (has('start_date')) updates.start_date = changes.start_date ?? null;
    if (has('expected_end_date')) updates.expected_end_date = changes.expected_end_date ?? null;
    if (has('actual_end_date')) updates.actual_end_date = changes.actual_end_date ?? null;
    if (has('customer_id')) updates.customer_id = changes.customer_id ?? null;
    if (has('source_document_id')) updates.source_document_id = changes.source_document_id ?? null;
    if (has('project_type_id')) updates.project_type_id = changes.project_type_id ?? null;
    if (has('project_type_snapshot')) updates.project_type_snapshot = changes.project_type_snapshot ?? null;
    if (has('business_model')) {
        const businessModelValue = changes.business_model ?? null;
        if (businessModelValue !== null) {
            const trimmedBusinessModel = typeof businessModelValue === 'string' ? businessModelValue.trim() : businessModelValue;
            if (trimmedBusinessModel === '' || !isSupportedBusinessModel(trimmedBusinessModel)) {
                throw statusError('Business model must be one of: contract_construction, property_development, civil_works_contract, material_supply.', 400);
            }
        }

        const normalizedBusinessModel = normalizeBusinessModel(businessModelValue);
        // Only a real change needs the model to be enabled; saving other edits must still work for a model the company later turned off.
        if (normalizedBusinessModel !== (currentProject.business_model ?? null)) {
            await assertBusinessModelEnabled(currentProject.company_id, businessModelValue);
        }
        updates.business_model = normalizedBusinessModel ?? null;
    }
    const developmentFieldKeys = [
        'development_arrangement',
        'total_project_flats',
        'landowner_party_id',
        'jda_agreement_reference',
        'jda_agreement_document_url',
        'jda_agreement_date',
        'builder_share_units',
        'landowner_share_units',
    ];
    for (const key of developmentFieldKeys) {
        if (has(key)) updates[key] = changes[key] ?? null;
    }
    // Development fields that no longer apply to the resulting model or arrangement are cleared.
    for (const key of forcedNulls) updates[key] = null;
    if (has('projected_sales_value')) updates.projected_sales_value = changes.projected_sales_value ?? null;
    if (has('land_cost')) updates.land_cost = changes.land_cost ?? null;
    if (has('status')) updates.status = normalizeProjectStatus(changes.status);

    if (Object.keys(updates).length === 0) {
        return currentProject;
    }

    const { data, error } = await supabaseAdmin
        .from('projects')
        .update(updates)
        .eq('id', id)
        .eq('company_id', currentProject.company_id)
        .is('deleted_at', null)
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
