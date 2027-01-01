import type { Quotation } from './models';
import { isValidEmail, isValidMobile, isValidPincode } from './utils';

export type QuotationValidationStep = 'project' | 'boq' | 'commercial' | 'payment';

export interface QuotationValidationIssue {
    step: QuotationValidationStep;
    message: string;
}

const isFiniteNumber = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value);

const isValidDate = (value: string): boolean => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

/** Checks the fields needed to generate a customer-facing quotation PDF. */
export function validateQuotationForGeneration(quotation: Quotation): QuotationValidationIssue[] {
    const issues: QuotationValidationIssue[] = [];
    const add = (step: QuotationValidationStep, message: string) => issues.push({ step, message });

    if (!isValidDate(quotation.quotationDate)) add('project', 'Enter a valid quotation date.');
    if (!isValidDate(quotation.validUntil)) {
        add('project', 'Enter a valid “Valid Until” date.');
    } else if (isValidDate(quotation.quotationDate) && new Date(`${quotation.validUntil}T00:00:00Z`) < new Date(`${quotation.quotationDate}T00:00:00Z`)) {
        add('project', 'The valid-until date must be on or after the quotation date.');
    }
    if (!quotation.customer.name.trim()) add('project', 'Customer name is required.');
    if (!isValidMobile(quotation.customer.mobile)) add('project', 'Enter a valid Indian mobile number (10 digits starting with 6–9).');
    if (!isValidEmail(quotation.customer.email)) add('project', 'Enter a valid customer email address or leave it blank.');
    if (quotation.customer.pincode && !isValidPincode(quotation.customer.pincode)) add('project', 'PIN code must be exactly 6 digits.');
    if (!quotation.project.name.trim()) add('project', 'Project name is required.');

    let validBoqItems = 0;
    let boqSubtotal = 0;
    for (const section of quotation.boqSections) {
        for (const item of section.items) {
            if (item.rowType === 'note') continue;

            const description = item.description.trim();
            const quantity = item.quantity;
            const rate = item.rate;
            const blankRow = !description && quantity === 0 && rate === 0;
            if (blankRow) continue;

            let valid = true;
            if (!description) {
                add('boq', `Add a description to every BOQ row with a quantity or rate (section “${section.title || 'Untitled'}”).`);
                valid = false;
            }
            if (!isFiniteNumber(quantity) || quantity <= 0) {
                add('boq', `Enter a quantity greater than zero for “${description || 'unnamed BOQ item'}”.`);
                valid = false;
            }
            if (!isFiniteNumber(rate) || rate < 0) {
                add('boq', `Enter a valid non-negative rate for “${description || 'unnamed BOQ item'}”.`);
                valid = false;
            }
            if (valid) {
                validBoqItems += 1;
                boqSubtotal += quantity * rate;
            }
        }
    }
    if (validBoqItems === 0) add('boq', 'Add at least one complete BOQ item before generating the PDF.');

    let additionalCharges = 0;
    for (const charge of quotation.additionalCharges) {
        if (!isFiniteNumber(charge.amount) || charge.amount < 0) {
            add('commercial', `Enter a valid non-negative amount for additional charge “${charge.description || 'unnamed charge'}”.`);
            continue;
        }
        if (charge.amount > 0 && !charge.description.trim()) {
            add('commercial', 'Add a description for every additional charge with an amount.');
        }
        additionalCharges += charge.amount;
    }

    const discountType = quotation.discount.type || 'None'; // not chosen means no discount
    const discountValue = quotation.discount.value;
    const discountBase = boqSubtotal + additionalCharges;
    if (!['None', 'Percentage', 'Fixed Amount'].includes(discountType)) {
        add('commercial', 'Choose a valid discount type.');
    } else if (!isFiniteNumber(discountValue) || discountValue < 0) {
        add('commercial', 'Discount must be a valid non-negative number.');
    } else if (discountType === 'Percentage' && discountValue > 100) {
        add('commercial', 'Percentage discount cannot exceed 100%.');
    } else if (discountType === 'Fixed Amount' && discountValue > discountBase) {
        add('commercial', 'Fixed discount cannot exceed the BOQ and additional-charge total.');
    }

    if (quotation.tax.applicable) {
        if (!isFiniteNumber(quotation.tax.rate) || quotation.tax.rate < 0 || quotation.tax.rate > 100) {
            add('commercial', 'Tax rate must be between 0 and 100%.');
        }
        if (quotation.tax.rate > 0 && !quotation.tax.name.trim()) {
            add('commercial', 'Enter a tax name when tax is applicable.');
        }
    }

    let paymentPercentTotal = 0;
    for (const stage of quotation.paymentSchedule) {
        if (!isFiniteNumber(stage.percentage) || stage.percentage < 0 || stage.percentage > 100) {
            add('payment', `Enter a payment percentage from 0 to 100 for “${stage.name || 'unnamed stage'}”.`);
            continue;
        }
        paymentPercentTotal += stage.percentage;
        if (stage.percentage > 0 && !stage.name.trim()) {
            add('payment', 'Add a name for every payment stage with a percentage.');
        }
    }
    if (paymentPercentTotal > 100.0001) {
        add('payment', 'Payment schedule percentages cannot total more than 100%.');
    } else if (Math.abs(paymentPercentTotal - 100) > 0.01) {
        add('payment', 'The payment schedule must total 100%. Use “Fill remaining in last stage” on the Payment step.');
    }

    return issues;
}
