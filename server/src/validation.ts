import {
    BUSINESS_MODEL_VALUES,
    isSupportedBusinessModel,
    normalizeBusinessModel,
    normalizeBusinessModels,
} from './businessModels.js';

export function isNonEmptyString(v: unknown): v is string {
    return typeof v === 'string' && v.trim().length > 0;
}

export function isValidEmail(v: unknown): boolean {
    if (v === null || v === undefined || v === '') return true; // optional field
    return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

export function isValidMobile(v: unknown): boolean {
    if (v === null || v === undefined || v === '') return true;
    if (typeof v !== 'string') return false;
    const digits = v.replace(/\D/g, '');
    return /^\d{10}$/.test(digits);
}

export function isValidGSTIN(v: unknown): boolean {
    if (v === null || v === undefined || v === '') return true;
    if (typeof v !== 'string') return false;
    return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v.replace(/\s+/g, '').toUpperCase());
}

function isFiniteNumber(v: unknown): boolean {
    return typeof v === 'number' && Number.isFinite(v);
}

function isValidPercentage(v: unknown): boolean {
    return isFiniteNumber(v) && (v as number) >= 0 && (v as number) <= 100;
}

function normalizeDevelopmentArrangement(v: unknown): 'self' | 'joint_development' | null {
    if (typeof v !== 'string') return null;
    const normalized = v.trim().toLowerCase();
    if (normalized === 'joint-development') return 'joint_development';
    if (normalized === 'self' || normalized === 'joint_development') return normalized as 'self' | 'joint_development';
    return null;
}

function isValidDateString(v: unknown): boolean {
    if (v === null || v === undefined || v === '') return true;
    if (typeof v !== 'string') return false;
    return !Number.isNaN(new Date(v).getTime());
}

function isValidCalendarDate(v: unknown): v is string {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const parsed = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
}

function isValidQuotationMobile(v: unknown): boolean {
    return typeof v === 'string' && /^[6-9]\d{9}$/.test(v.replace(/\s+/g, ''));
}

/** Returns an error message, or null if the payload is valid. */
export function validateCustomerPayload(body: any): string | null {
    if (!isNonEmptyString(body?.name)) return 'Customer name is required.';
    if (!isNonEmptyString(body?.mobile)) return 'Mobile number is required.';
    if (!isValidEmail(body?.email)) return 'Invalid email address.';
    if (!isValidMobile(body?.mobile)) return 'Mobile number must be 10 digits.';
    if (!isValidGSTIN(body?.gstin)) return 'Invalid GSTIN format.';
    return null;
}

export function validateSupplierPayload(body: any): string | null {
    if (!isNonEmptyString(body?.name)) return 'Supplier name is required.';
    if (!isNonEmptyString(body?.mobile)) return 'Mobile number is required.';
    if (!isValidMobile(body?.mobile)) return 'Mobile number must be 10 digits.';
    if (!isValidGSTIN(body?.gstin)) return 'Invalid GSTIN format.';
    return null;
}

export function validatePartyPayload(body: any): string | null {
    if (!isNonEmptyString(body?.name)) return 'Party name is required.';
    if (body?.email !== undefined && body?.email !== null && body?.email !== '' && !isValidEmail(body.email)) return 'Invalid email address.';
    if (body?.mobile !== undefined && body?.mobile !== null && body?.mobile !== '' && !isValidMobile(body.mobile)) return 'Mobile number must be 10 digits.';
    if (body?.gstin !== undefined && body?.gstin !== null && body?.gstin !== '' && !isValidGSTIN(body.gstin)) return 'Invalid GSTIN format.';

    // A contact may hold several roles at once (is_customer / is_supplier / is_investor); party_type is only a legacy single-role hint.
    const normalizedRole = String(body?.party_type ?? body?.partyType ?? '').trim().toLowerCase();
    const validRoles = new Set(['customer', 'supplier', 'investor', 'general']);
    if (normalizedRole && !validRoles.has(normalizedRole)) {
        return 'Select a valid party role.';
    }
    return null;
}

/** Returns an error message, or null if the payload is valid. */
export function validateCompanyPayload(body: any): string | null {
    if (!isNonEmptyString(body?.name)) return 'Company name is required.';
    if (!isValidEmail(body?.email)) return 'Invalid email address.';

    const requestedEnabledModels = Array.isArray(body?.enabled_business_models)
        ? body.enabled_business_models
        : Array.isArray(body?.enabledBusinessModels)
            ? body.enabledBusinessModels
            : null;
    if (requestedEnabledModels) {
        const invalidEnabledModels = requestedEnabledModels.filter((value: unknown) => normalizeBusinessModel(value) === null);
        if (invalidEnabledModels.length > 0) {
            return `Enabled business models must be a subset of: ${BUSINESS_MODEL_VALUES.join(', ')}.`;
        }
        if (normalizeBusinessModels(requestedEnabledModels).length === 0) {
            return 'At least one enabled business model is required.';
        }
    }

    return null;
}

/** Returns an error message, or null if the payload is valid. */
export function validateAddTeamMemberPayload(body: any): string | null {
    if (!isValidEmail(body?.email) || !isNonEmptyString(body?.email)) return 'A valid email address is required.';
    if (body?.role !== 'admin' && body?.role !== 'staff') return 'Role must be admin or staff.';
    if (body?.password !== undefined && (!isNonEmptyString(body.password) || body.password.length < 8)) {
        return 'Password must be at least 8 characters.';
    }
    return null;
}

/** Returns an error message, or null if the payload is valid. */
export function validateFlatBillingPayload(billing: any): string | null {
    if (!billing || typeof billing !== 'object') return 'Receipt payload is required.';
    if (!isNonEmptyString(billing.id)) return 'Receipt id is required.';
    if (!isNonEmptyString(billing.projectId)) return 'Linked project is required.';
    if (!isNonEmptyString(billing.projectName)) return 'Project name is required.';
    if (!isNonEmptyString(billing.buyerName)) return 'Buyer name is required.';
    if (!isNonEmptyString(billing.buyerPhone)) return 'Buyer phone is required.';
    if (!isValidMobile(billing.buyerPhone)) return 'Buyer phone must be a valid 10-digit number.';
    if (!isNonEmptyString(billing.flatNo)) return 'Flat number is required.';
    if (billing.bookingStatus !== undefined && billing.bookingStatus !== null && billing.bookingStatus !== '' && !['Draft', 'Confirmed', 'Cancelled', 'Completed'].includes(String(billing.bookingStatus))) {
        return 'Invalid booking status.';
    }
    if (billing.projectUnitId !== undefined && billing.projectUnitId !== null && billing.projectUnitId !== '' && typeof billing.projectUnitId !== 'string') {
        return 'Invalid selected project unit.';
    }
    if (billing.projectId !== undefined && billing.projectId !== null && billing.projectId !== '' && typeof billing.projectId !== 'string') {
        return 'Invalid project selection.';
    }
    if (billing.projectName !== undefined && billing.projectName !== null && billing.projectName !== '' && typeof billing.projectName !== 'string') {
        return 'Invalid project name.';
    }
    if (billing.buyerAddress !== undefined && billing.buyerAddress !== null && billing.buyerAddress !== '' && typeof billing.buyerAddress !== 'string') {
        return 'Buyer address must be text.';
    }
    if (billing.buyerPanAadhar !== undefined && billing.buyerPanAadhar !== null && billing.buyerPanAadhar !== '' && typeof billing.buyerPanAadhar !== 'string') {
        return 'Buyer PAN / Aadhar must be text.';
    }
    if (billing.blockTower !== undefined && billing.blockTower !== null && billing.blockTower !== '' && typeof billing.blockTower !== 'string') {
        return 'Block / tower must be text.';
    }
    if (billing.floor !== undefined && billing.floor !== null && billing.floor !== '' && typeof billing.floor !== 'string') {
        return 'Floor must be text.';
    }

    if (billing.areaSqft === undefined || billing.areaSqft === null || billing.areaSqft === '') return 'Area (sq ft) is required.';
    if (!isFiniteNumber(Number(billing.areaSqft)) || Number(billing.areaSqft) <= 0) return 'Invalid area (sq ft).';
    if (billing.ratePerSqft === undefined || billing.ratePerSqft === null || billing.ratePerSqft === '') return 'Rate per sq ft is required.';
    if (!isFiniteNumber(Number(billing.ratePerSqft)) || Number(billing.ratePerSqft) <= 0) return 'Invalid rate per sq ft.';
    if (billing.date === undefined || billing.date === null || billing.date === '') return 'Receipt date is required.';
    if (!isValidDateString(billing.date)) return 'Invalid receipt date.';

    if (!Array.isArray(billing.payments)) return 'Payment schedule must be an array.';
    if (billing.payments.length === 0) return 'Add at least one payment stage.';

    for (const stage of billing.payments) {
        if (!stage || typeof stage !== 'object') return 'Each payment row must be a valid object.';
        const stageName = typeof stage.stage === 'string' ? stage.stage.trim() : '';
        const amountValue = stage.amount;
        if (stageName && (amountValue === undefined || amountValue === '' || !isFiniteNumber(Number(amountValue)) || Number(amountValue) < 0)) {
            return `Invalid amount for payment stage "${stageName}".`;
        }
        if (!stageName && (amountValue !== undefined && amountValue !== null && amountValue !== '' && Number(amountValue) > 0)) {
            return 'Payment stages with amounts must have a valid stage name.';
        }
        if (stage.dueDate !== undefined && stage.dueDate !== null && stage.dueDate !== '' && !isValidDateString(stage.dueDate)) {
            return `Invalid due date for payment stage "${stageName || 'unnamed'}".`;
        }
    }

    return validateBookingFinancialRules(billing);
}

/**
 * Rules a booking must meet whatever its history: a unit for an active booking, a positive agreement value,
 * a balance within it, and a payment schedule that does not exceed it.
 */
export function validateBookingFinancialRules(billing: any): string | null {
    const isActive = billing.bookingStatus === 'Confirmed' || billing.bookingStatus === 'Completed';
    if (isActive && !isNonEmptyString(billing.projectUnitId)) {
        return 'Select the flat / unit from the flats and units of this project before confirming or completing a booking.';
    }

    const hasValue = (v: unknown) => v !== undefined && v !== null && v !== '';
    const area = Number(billing.areaSqft);
    const rate = Number(billing.ratePerSqft);
    let agreementValue = Math.round(area * rate * 100) / 100;
    if (hasValue(billing.agreementValue)) {
        const explicit = Number(billing.agreementValue);
        if (!isFiniteNumber(explicit) || explicit <= 0) return 'Agreement value must be greater than zero.';
        agreementValue = Math.round(explicit * 100) / 100;
    }

    if (hasValue(billing.balanceDue)) {
        const balance = Number(billing.balanceDue);
        if (!isFiniteNumber(balance) || balance < 0) return 'Balance due cannot be negative.';
        if (Math.round(balance * 100) / 100 > agreementValue + 0.005) return 'Balance due cannot be more than the agreement value.';
    }

    const scheduled = (billing.payments as any[])
        .filter((stage) => typeof stage?.stage === 'string' && stage.stage.trim())
        .reduce((sum, stage) => sum + Number(stage.amount ?? 0), 0);
    if (Math.round(scheduled * 100) / 100 > agreementValue + 0.005) {
        return 'The payment schedule total cannot be more than the agreement value.';
    }
    return null;
}

/**
 * Backend safety net behind the existing frontend BOQ/commercial validation —
 * does not change the calculation logic itself, only rejects payloads with
 * clearly invalid figures before they're persisted.
 * Returns an error message, or null if the payload is valid.
 */
export function validateQuotationPayload(quotation: any): string | null {
    if (!quotation || typeof quotation !== 'object') return 'Quotation payload is required.';
    if (!isNonEmptyString(quotation.id)) return 'Quotation id is required.';

    const sections = Array.isArray(quotation.boqSections) ? quotation.boqSections : [];
    for (const section of sections) {
        const items = Array.isArray(section?.items) ? section.items : [];
        for (const item of items) {
            if (item?.quantity !== undefined && item.quantity !== '' && (!isFiniteNumber(Number(item.quantity)) || Number(item.quantity) < 0)) {
                return `Invalid quantity for item "${item?.description ?? ''}".`;
            }
            if (item?.rate !== undefined && item.rate !== '' && (!isFiniteNumber(Number(item.rate)) || Number(item.rate) < 0)) {
                return `Invalid rate for item "${item?.description ?? ''}".`;
            }
        }
    }

    if (quotation.discount?.value !== undefined && quotation.discount.value !== '' && (!isFiniteNumber(Number(quotation.discount.value)) || Number(quotation.discount.value) < 0)) {
        return 'Invalid discount value.';
    }
    if (quotation.tax?.rate !== undefined && quotation.tax.rate !== '' && !isValidPercentage(Number(quotation.tax.rate))) {
        return 'Tax rate must be between 0 and 100.';
    }
    for (const stage of quotation.paymentSchedule ?? []) {
        if (stage?.percentage !== undefined && stage.percentage !== '' && !isValidPercentage(Number(stage.percentage))) {
            return `Invalid payment percentage for stage "${stage?.name ?? ''}".`;
        }
    }
    if (!isValidDateString(quotation.quotationDate)) return 'Invalid quotation date.';
    if (!isValidDateString(quotation.validUntil)) return 'Invalid valid-until date.';

    // Drafts may be saved incrementally, but any customer-facing status must meet
    // the same minimum completeness rules enforced by the quotation editor.
    if (String(quotation.status ?? 'DRAFT').trim().toUpperCase() !== 'DRAFT') {
        if (!isValidCalendarDate(quotation.quotationDate)) return 'A valid quotation date is required before generating the PDF.';
        if (!isValidCalendarDate(quotation.validUntil)) return 'A valid-until date is required before generating the PDF.';
        if (quotation.validUntil < quotation.quotationDate) {
            return 'The valid-until date must be on or after the quotation date.';
        }
        if (!isNonEmptyString(quotation.customer?.name)) return 'Customer name is required before generating the PDF.';
        if (!isNonEmptyString(quotation.customer?.mobile) || !isValidQuotationMobile(quotation.customer.mobile)) {
            return 'A valid Indian mobile number (10 digits starting with 6–9) is required before generating the PDF.';
        }
        if (!isValidEmail(quotation.customer?.email)) return 'Enter a valid customer email address or leave it blank.';
        const pincode = quotation.customer?.pincode;
        if (pincode !== undefined && pincode !== null && pincode !== '' && (typeof pincode !== 'string' || !/^\d{6}$/.test(pincode))) {
            return 'PIN code must be exactly 6 digits.';
        }
        if (!isNonEmptyString(quotation.project?.name)) return 'Project name is required before generating the PDF.';

        let validBoqItems = 0;
        let boqSubtotal = 0;
        for (const section of sections) {
            for (const item of Array.isArray(section?.items) ? section.items : []) {
                if (item?.rowType === 'note') continue;
                const description = String(item?.description ?? '').trim();
                const quantity = Number(item?.quantity ?? 0);
                const rate = Number(item?.rate ?? 0);
                if (!description && quantity === 0 && rate === 0) continue;
                if (!description) return 'Every BOQ row with a quantity or rate needs a description.';
                if (!Number.isFinite(quantity) || quantity <= 0) return `Quantity must be greater than zero for "${description}".`;
                if (!Number.isFinite(rate) || rate < 0) return `Rate must be a valid non-negative number for "${description}".`;
                validBoqItems += 1;
                boqSubtotal += quantity * rate;
            }
        }
        if (validBoqItems === 0) return 'Add at least one complete BOQ item before generating the PDF.';

        let additionalCharges = 0;
        for (const charge of Array.isArray(quotation.additionalCharges) ? quotation.additionalCharges : []) {
            const amount = Number(charge?.amount ?? 0);
            if (!Number.isFinite(amount) || amount < 0) return 'Additional charge amounts must be valid non-negative numbers.';
            if (amount > 0 && !isNonEmptyString(charge?.description)) return 'Every additional charge with an amount needs a description.';
            additionalCharges += amount;
        }

        const discountType = quotation.discount?.type ?? 'None';
        const discountValue = Number(quotation.discount?.value ?? 0);
        const discountBase = boqSubtotal + additionalCharges;
        if (!['None', 'Percentage', 'Fixed Amount'].includes(discountType)) return 'Select a valid discount type.';
        if (!Number.isFinite(discountValue) || discountValue < 0) return 'Discount must be a valid non-negative number.';
        if (discountType === 'Percentage' && discountValue > 100) return 'Percentage discount cannot exceed 100%.';
        if (discountType === 'Fixed Amount' && discountValue > discountBase) return 'Fixed discount cannot exceed the BOQ and additional-charge total.';
        if (quotation.tax?.applicable && quotation.tax.rate > 0 && !isNonEmptyString(quotation.tax.name)) return 'Tax name is required when tax is applicable.';

        const paymentSchedule = Array.isArray(quotation.paymentSchedule) ? quotation.paymentSchedule : [];
        const paymentPercentTotal = paymentSchedule.reduce((sum: number, stage: any) => sum + Number(stage?.percentage ?? 0), 0);
        if (paymentPercentTotal > 100.0001) return 'Payment schedule percentages cannot total more than 100%.';
        // Generated, Sent and Accepted quotations are customer-facing, so their schedule must be complete.
        if (['GENERATED', 'SENT', 'ACCEPTED'].includes(String(quotation.status).trim().toUpperCase()) && Math.abs(paymentPercentTotal - 100) > 0.01) {
            return 'The payment schedule must total 100% before the quotation is generated, sent or accepted.';
        }
        for (const stage of paymentSchedule) {
            if (Number(stage?.percentage ?? 0) > 0 && !isNonEmptyString(stage?.name)) return 'Every payment stage with a percentage needs a name.';
        }
    }

    return null;
}

/** True only for an absolute http or https URL. Other schemes (javascript:, data:, file:) are refused. */
export function isHttpUrl(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    try {
        const parsed = new URL(value.trim());
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

const PROJECT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}/;

/** The expected completion date may not be earlier than the start date. Blank dates are fine. */
export function validateProjectDates(startDate: unknown, expectedEndDate: unknown): string | null {
    const start = startDate === undefined || startDate === null || startDate === '' ? null : String(startDate);
    const end = expectedEndDate === undefined || expectedEndDate === null || expectedEndDate === '' ? null : String(expectedEndDate);
    if (start !== null && (!PROJECT_DATE_PATTERN.test(start) || Number.isNaN(Date.parse(start.slice(0, 10))))) return 'Start date must be a valid date.';
    if (end !== null && (!PROJECT_DATE_PATTERN.test(end) || Number.isNaN(Date.parse(end.slice(0, 10))))) return 'Expected completion date must be a valid date.';
    if (start !== null && end !== null && end.slice(0, 10) < start.slice(0, 10)) return 'Expected completion date cannot be earlier than the start date.';
    return null;
}

export function validateProjectPayload(body: any): string | null {
    if (!body || typeof body !== 'object') return 'Project payload is required.';
    if (!isNonEmptyString(body.name)) return 'Project name is required.';

    const businessModelValue = body.business_model ?? body.businessModel ?? null;
    const normalizedBusinessModel = typeof businessModelValue === 'string' ? businessModelValue.trim().toLowerCase() : businessModelValue;
    if (businessModelValue !== null && businessModelValue !== undefined && businessModelValue !== '' && !isSupportedBusinessModel(businessModelValue)) {
        return `Business model must be one of: ${BUSINESS_MODEL_VALUES.join(', ')}.`;
    }

    const hasDevelopmentSpecificFields = [
        body.development_arrangement ?? body.developmentArrangement,
        body.landowner_party_id ?? body.landownerPartyId,
        body.jda_agreement_reference ?? body.jdaAgreementReference,
        body.jda_agreement_document_url ?? body.jdaAgreementDocumentUrl,
        body.jda_agreement_date ?? body.jdaAgreementDate,
        body.total_project_flats ?? body.totalProjectFlats,
        body.builder_share_units ?? body.builderShareUnits,
        body.landowner_share_units ?? body.landownerShareUnits,
    ].some((value) => value !== undefined && value !== null && value !== '');

    if (hasDevelopmentSpecificFields && normalizedBusinessModel !== 'property_development') {
        return 'Development arrangement and JDA fields are permitted only when business_model = property_development.';
    }

    const developmentArrangementValue = body.development_arrangement ?? body.developmentArrangement ?? null;
    const normalizedDevelopmentArrangement = normalizeDevelopmentArrangement(developmentArrangementValue);
    if (developmentArrangementValue !== null && developmentArrangementValue !== undefined && developmentArrangementValue !== '' && normalizedDevelopmentArrangement === null) {
        return 'Development arrangement must be self or joint_development.';
    }

    if (normalizedBusinessModel === 'property_development' && normalizedDevelopmentArrangement === null) {
        return 'Property development projects require an explicit development arrangement: self or joint_development.';
    }

    const dateError = validateProjectDates(body.start_date ?? body.startDate, body.expected_end_date ?? body.expectedEndDate);
    if (dateError) return dateError;

    const contractValue = body.contract_amount ?? body.contractAmount;
    if (contractValue !== undefined && contractValue !== null && contractValue !== '' && (!isFiniteNumber(Number(contractValue)) || Number(contractValue) < 0)) {
        return 'Contract amount must be a valid non-negative number.';
    }
    const budgetValue = body.budget_amount ?? body.budgetAmount;
    if (budgetValue !== undefined && budgetValue !== null && budgetValue !== '' && (!isFiniteNumber(Number(budgetValue)) || Number(budgetValue) < 0)) {
        return 'Project budget must be a valid non-negative number.';
    }
    const projectedSalesValue = body.projected_sales_value ?? body.projectedSalesValue;
    if (projectedSalesValue !== undefined && projectedSalesValue !== null && projectedSalesValue !== '' && (!isFiniteNumber(Number(projectedSalesValue)) || Number(projectedSalesValue) < 0)) {
        return 'Expected sales value must be a valid non-negative number.';
    }
    const landCostValue = body.land_cost ?? body.landCost;
    if (landCostValue !== undefined && landCostValue !== null && landCostValue !== '' && (!isFiniteNumber(Number(landCostValue)) || Number(landCostValue) < 0)) {
        return 'Land cost must be a valid non-negative number.';
    }

    const totalProjectFlats = body.total_project_flats ?? body.totalProjectFlats;
    if (totalProjectFlats !== undefined && totalProjectFlats !== null && totalProjectFlats !== '' && (!Number.isInteger(Number(totalProjectFlats)) || Number(totalProjectFlats) <= 0)) {
        return 'Total project flats must be a whole number greater than zero.';
    }

    const builderShareUnits = body.builder_share_units ?? body.builderShareUnits;
    if (builderShareUnits !== undefined && builderShareUnits !== null && builderShareUnits !== '' && (!Number.isInteger(Number(builderShareUnits)) || Number(builderShareUnits) < 0)) {
        return 'Builder share flats must be a non-negative whole number.';
    }
    const landownerShareUnits = body.landowner_share_units ?? body.landownerShareUnits;
    if (landownerShareUnits !== undefined && landownerShareUnits !== null && landownerShareUnits !== '' && (!Number.isInteger(Number(landownerShareUnits)) || Number(landownerShareUnits) < 0)) {
        return 'Landowner share flats must be a non-negative whole number.';
    }

    if (normalizedDevelopmentArrangement === 'self') {
        const selfDevelopmentRejectedFields = [
            body.landowner_party_id ?? body.landownerPartyId,
            body.jda_agreement_reference ?? body.jdaAgreementReference,
            body.jda_agreement_document_url ?? body.jdaAgreementDocumentUrl,
            body.jda_agreement_date ?? body.jdaAgreementDate,
            body.total_project_flats ?? body.totalProjectFlats,
            body.builder_share_units ?? body.builderShareUnits,
            body.landowner_share_units ?? body.landownerShareUnits,
        ];

        if (selfDevelopmentRejectedFields.some((value) => value !== undefined && value !== null && value !== '')) {
            return 'Self development must not include landowner, JDA or flat-sharing fields.';
        }
    }

    if (normalizedDevelopmentArrangement === 'joint_development') {
        const numericTotal = totalProjectFlats === undefined || totalProjectFlats === null || totalProjectFlats === '' ? null : Number(totalProjectFlats);
        const numericBuilder = builderShareUnits === undefined || builderShareUnits === null || builderShareUnits === '' ? null : Number(builderShareUnits);
        const numericLandowner = landownerShareUnits === undefined || landownerShareUnits === null || landownerShareUnits === ''
            ? null
            : Number(landownerShareUnits);

        if (body.landowner_party_id === undefined || body.landowner_party_id === null || body.landowner_party_id === '') {
            return 'Joint development requires landowner_party_id.';
        }
        if (numericTotal === null) {
            return 'Joint development requires total project flats.';
        }
        if (numericBuilder === null || numericLandowner === null) {
            return 'Joint development requires builder_share_units and landowner_share_units.';
        }
        if (numericTotal <= 0 || !Number.isInteger(numericTotal)) {
            return 'Total project flats must be a whole number greater than zero.';
        }
        if (!Number.isInteger(numericBuilder) || numericBuilder < 0) {
            return 'Builder share flats must be a non-negative whole number.';
        }
        if (!Number.isInteger(numericLandowner) || numericLandowner < 0) {
            return 'Landowner share flats must be a non-negative whole number.';
        }
        if (numericBuilder + numericLandowner !== numericTotal) {
            return 'Builder and landowner share flats must add up to the total project flats.';
        }
    }

    if (body.landowner_party_id !== undefined && body.landowner_party_id !== null && body.landowner_party_id !== '' && typeof body.landowner_party_id !== 'string') {
        return 'Landowner party id must be a valid UUID string.';
    }
    if (body.jda_agreement_reference !== undefined && body.jda_agreement_reference !== null && typeof body.jda_agreement_reference !== 'string') {
        return 'Joint development agreement reference must be a text value.';
    }
    const jdaDocumentUrl = body.jda_agreement_document_url ?? body.jdaAgreementDocumentUrl;
    if (typeof jdaDocumentUrl === 'string' && jdaDocumentUrl.trim() !== '' && !isHttpUrl(jdaDocumentUrl)) {
        return 'JDA document link must start with http:// or https://.';
    }
    if (body.jda_agreement_document_url !== undefined && body.jda_agreement_document_url !== null && typeof body.jda_agreement_document_url !== 'string') {
        return 'Joint development agreement document URL must be a text value.';
    }
    if (body.jda_agreement_date !== undefined && body.jda_agreement_date !== null && !isValidDateString(body.jda_agreement_date)) {
        return 'Invalid joint development agreement date.';
    }
    if (body.status !== undefined && body.status !== null && !['planned', 'in_progress', 'on_hold', 'completed', 'cancelled'].includes(body.status)) {
        return 'Project status is invalid.';
    }
    if (body.start_date !== undefined && body.start_date !== null && !isValidDateString(body.start_date)) {
        return 'Invalid start date.';
    }
    if (body.expected_end_date !== undefined && body.expected_end_date !== null && !isValidDateString(body.expected_end_date)) {
        return 'Invalid expected end date.';
    }
    if (body.actual_end_date !== undefined && body.actual_end_date !== null && !isValidDateString(body.actual_end_date)) {
        return 'Invalid actual end date.';
    }
    return null;
}
