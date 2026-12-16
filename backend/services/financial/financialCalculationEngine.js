export const CALCULATION_VERSION = 'gmv-v1';
export const DEFAULT_COMMERCIAL_RULE_VERSION = 'rule-v1';

export class FinancialCalculationError extends Error {
  constructor(message, statusCode = 400, code = 'FINANCIAL_CALCULATION_ERROR') {
    super(message);
    this.name = 'FinancialCalculationError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const DEFAULT_COMMERCIAL_RULES = Object.freeze({
  version: DEFAULT_COMMERCIAL_RULE_VERSION,
  taxableBaseMode: 'net_booking_plus_charges', // 'net_booking_plus_charges' | 'net_booking_only'
  commissionBaseMode: 'net_booking_value', // 'net_booking_value' | 'gross_gmv'
  commissionGstRate: 0, // Configurable; not hardcoded to an unapproved production rate
  deductCommissionGstFromExpert: false,
  discountFundingAllocation: {
    admin: { source: 'quipus', quipusShareBps: 10000, expertShareBps: 0 },
    expert: { source: 'expert', quipusShareBps: 0, expertShareBps: 10000 },
  },
  gmvRecognitionPoint: 'payment_success', // 'payment_success' | 'booking_confirmed'
});

function toNonNegativeInt(value, fieldName) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num < 0) {
    throw new FinancialCalculationError(`${fieldName} must be a non-negative number.`, 400, 'INVALID_FINANCIAL_INPUT');
  }
  return Math.round(num);
}

function toPositiveInt(value, fieldName, fallback = 1) {
  if (value === undefined || value === null) return fallback;
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    throw new FinancialCalculationError(`${fieldName} must be a positive integer.`, 400, 'INVALID_FINANCIAL_INPUT');
  }
  return num;
}

function toRate(value, fieldName, max = 100) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num < 0 || num > max) {
    throw new FinancialCalculationError(`${fieldName} must be between 0 and ${max}.`, 400, 'INVALID_RATE');
  }
  return Number(num.toFixed(2));
}

export function validateCurrency(currency = 'INR') {
  const normalized = String(currency || 'INR').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new FinancialCalculationError('Currency must be a valid 3-letter ISO code.', 400, 'INVALID_CURRENCY');
  }
  return normalized;
}

export function resolveDiscountFundingSplit({
  discountAmountPaise,
  discountCreatorRole = null,
  fundingOverride = null,
  commercialRules = DEFAULT_COMMERCIAL_RULES,
}) {
  const total = toNonNegativeInt(discountAmountPaise, 'discountAmountPaise');
  if (total === 0 || !discountCreatorRole) {
    return {
      discountFundingSource: 'none',
      quipusDiscountPaise: 0,
      expertDiscountPaise: 0,
      totalDiscountPaise: 0,
    };
  }

  const ruleMap = commercialRules?.discountFundingAllocation || DEFAULT_COMMERCIAL_RULES.discountFundingAllocation;
  const policy = fundingOverride || ruleMap[discountCreatorRole] || ruleMap.admin;

  const quipusShareBps = Math.max(0, Math.min(10000, Math.round(Number(policy?.quipusShareBps ?? 0))));
  const quipusDiscountPaise = Math.round((total * quipusShareBps) / 10000);
  const expertDiscountPaise = Math.max(0, total - quipusDiscountPaise);

  let discountFundingSource = policy?.source;
  if (!discountFundingSource) {
    if (quipusDiscountPaise > 0 && expertDiscountPaise > 0) discountFundingSource = 'shared';
    else if (quipusDiscountPaise > 0) discountFundingSource = 'quipus';
    else if (expertDiscountPaise > 0) discountFundingSource = 'expert';
    else discountFundingSource = 'none';
  }

  return {
    discountFundingSource,
    quipusDiscountPaise,
    expertDiscountPaise,
    totalDiscountPaise: quipusDiscountPaise + expertDiscountPaise,
  };
}

/**
 * Centralized, deterministic booking financial calculation engine.
 * All monetary inputs and outputs are in integer minor units (paise).
 */
export function calculateBookingFinancials({
  originalPricePaise,
  quantity = 1,
  selectedDiscount = null,
  discountAmountPaise = null,
  customerChargesPaise = 0,
  taxConfig = null,
  commissionConfig = null,
  creditsAppliedPaise = 0,
  paymentModel = 'single',
  currency = 'INR',
  commercialRules = DEFAULT_COMMERCIAL_RULES,
} = {}) {
  const unitPrice = toNonNegativeInt(originalPricePaise, 'originalPricePaise');
  const qty = toPositiveInt(quantity, 'quantity', 1);
  const normalizedCurrency = validateCurrency(currency);
  const charges = toNonNegativeInt(customerChargesPaise, 'customerChargesPaise');
  const requestedCredits = toNonNegativeInt(creditsAppliedPaise, 'creditsAppliedPaise');

  const grossGmvPaise = unitPrice * qty;

  // Discount calculation (single selected discount only, clamped to grossGmvPaise)
  let rawDiscountPaise = 0;
  if (discountAmountPaise !== null && discountAmountPaise !== undefined) {
    rawDiscountPaise = toNonNegativeInt(discountAmountPaise, 'discountAmountPaise');
  } else if (selectedDiscount) {
    const val = Number(selectedDiscount.discountValue ?? 0);
    if (selectedDiscount.discountType === 'percentage') {
      rawDiscountPaise = Math.round((grossGmvPaise * val) / 100);
    } else if (selectedDiscount.discountType === 'fixed') {
      rawDiscountPaise = Math.round(val * 100);
    }
  }
  const appliedDiscountPaise = Math.min(grossGmvPaise, Math.max(0, rawDiscountPaise));

  const funding = resolveDiscountFundingSplit({
    discountAmountPaise: appliedDiscountPaise,
    discountCreatorRole: selectedDiscount?.createdByRole || null,
    fundingOverride: selectedDiscount?.fundingPolicy || null,
    commercialRules,
  });

  const netBookingValuePaise = Math.max(0, grossGmvPaise - funding.totalDiscountPaise);

  // Customer Tax
  const taxableBaseMode = commercialRules?.taxableBaseMode || 'net_booking_plus_charges';
  const taxableAmountPaise = taxableBaseMode === 'net_booking_only'
    ? netBookingValuePaise
    : netBookingValuePaise + charges;

  const customerTaxRate = taxConfig ? toRate(taxConfig.percentage, 'customerTaxRate') : 0;
  const customerTaxPaise = customerTaxRate > 0
    ? Math.round((taxableAmountPaise * customerTaxRate) / 100)
    : 0;

  const totalCustomerPayablePaise = taxableBaseMode === 'net_booking_only'
    ? taxableAmountPaise + customerTaxPaise + charges
    : taxableAmountPaise + customerTaxPaise;

  const creditsAppliedClampedPaise = Math.min(requestedCredits, totalCustomerPayablePaise);
  const cashPayablePaise = Math.max(0, totalCustomerPayablePaise - creditsAppliedClampedPaise);

  // Commission & Commission GST
  const commissionBaseMode = commercialRules?.commissionBaseMode || 'net_booking_value';
  const commissionBasePaise = commissionBaseMode === 'gross_gmv'
    ? grossGmvPaise
    : netBookingValuePaise;

  const commissionRate = commissionConfig ? toRate(commissionConfig.percentage, 'commissionRate') : 0;
  const commissionBps = Math.round(commissionRate * 100);
  const platformCommissionPaise = commissionBps > 0
    ? Math.round((commissionBasePaise * commissionBps) / 10000)
    : 0;

  const commissionGstRate = toRate(commercialRules?.commissionGstRate ?? 0, 'commissionGstRate');
  const commissionGstBps = Math.round(commissionGstRate * 100);
  const commissionGstPaise = commissionGstBps > 0
    ? Math.round((platformCommissionPaise * commissionGstBps) / 10000)
    : 0;

  const deductGst = Boolean(commercialRules?.deductCommissionGstFromExpert);
  const expertDeductionForExpertDiscount = commissionBaseMode === 'gross_gmv' ? funding.expertDiscountPaise : 0;
  const expertPayablePaise = Math.max(
    0,
    commissionBasePaise
      - expertDeductionForExpertDiscount
      - platformCommissionPaise
      - (deductGst ? commissionGstPaise : 0),
  );

  return {
    originalPricePaise: unitPrice,
    quantity: qty,
    grossGmvPaise,
    selectedDiscountId: selectedDiscount?.id || null,
    selectedDiscountName: selectedDiscount?.name || null,
    selectedDiscountCode: selectedDiscount?.code || null,
    discountCreatorRole: selectedDiscount?.createdByRole || null,
    discountCreatorId: selectedDiscount?.createdById || null,
    discountScope: selectedDiscount?.scope || null,
    discountType: selectedDiscount?.discountType || null,
    discountValue: selectedDiscount ? Number(selectedDiscount.discountValue) : null,
    appliedDiscountPaise: funding.totalDiscountPaise,
    allowExpertDiscountOverrideSnapshot: selectedDiscount?.createdByRole === 'admin'
      ? Boolean(selectedDiscount.allowExpertDiscountOverride)
      : null,
    discountFundingSource: funding.discountFundingSource,
    quipusDiscountPaise: funding.quipusDiscountPaise,
    expertDiscountPaise: funding.expertDiscountPaise,
    totalDiscountPaise: funding.totalDiscountPaise,
    netBookingValuePaise,
    taxableAmountPaise,
    taxConfigId: taxConfig?.id || null,
    taxName: taxConfig?.name || null,
    customerTaxRate,
    customerTaxPaise,
    customerChargesPaise: charges,
    totalCustomerPayablePaise,
    creditsAppliedPaise: creditsAppliedClampedPaise,
    cashPayablePaise,
    commissionConfigId: commissionConfig?.configId || commissionConfig?.id || null,
    commissionType: commissionConfig?.commissionType || null,
    commissionRate,
    commissionBaseType: commissionBaseMode,
    commissionBasePaise,
    platformCommissionPaise,
    commissionGstRate,
    commissionGstPaise,
    expertPayablePaise,
    refundedServiceValuePaise: 0,
    refundedCustomerTaxPaise: 0,
    refundedChargesPaise: 0,
    totalRefundedPaise: 0,
    netGmvPaise: netBookingValuePaise,
    currency: normalizedCurrency,
    paymentModel: paymentModel === 'multi_stage' ? 'multi_stage' : 'single',
    calculationVersion: CALCULATION_VERSION,
    commercialRuleVersion: commercialRules?.version || DEFAULT_COMMERCIAL_RULE_VERSION,
  };
}

export function calculateNetGmvPaise({
  grossGmvPaise,
  totalDiscountPaise = 0,
  refundedServiceValuePaise = 0,
}) {
  const gross = toNonNegativeInt(grossGmvPaise, 'grossGmvPaise');
  const discount = toNonNegativeInt(totalDiscountPaise, 'totalDiscountPaise');
  const refundedService = toNonNegativeInt(refundedServiceValuePaise, 'refundedServiceValuePaise');
  return Math.max(0, gross - discount - refundedService);
}

/**
 * Splits booking-level payable amount across multi-stage milestones without duplicating
 * discounts or losing paise due to rounding. Remainder is assigned to the final stage.
 */
export function allocateMultiStagePayments({
  totalPayablePaise,
  netBookingValuePaise = 0,
  customerTaxPaise = 0,
  stageWeightsBps = [],
  stageLabels = [],
  currency = 'INR',
}) {
  const total = toNonNegativeInt(totalPayablePaise, 'totalPayablePaise');
  const serviceTotal = toNonNegativeInt(netBookingValuePaise, 'netBookingValuePaise');
  const taxTotal = toNonNegativeInt(customerTaxPaise, 'customerTaxPaise');
  const normalizedCurrency = validateCurrency(currency);

  if (!Array.isArray(stageWeightsBps) || stageWeightsBps.length === 0) {
    throw new FinancialCalculationError('At least one payment stage weight is required.', 400, 'INVALID_STAGE_SCHEDULE');
  }

  const weightSum = stageWeightsBps.reduce((sum, w) => sum + Number(w || 0), 0);
  if (weightSum !== 10000) {
    throw new FinancialCalculationError('Stage weights in basis points must sum to 10000 (100%).', 400, 'INVALID_STAGE_WEIGHTS');
  }

  let allocatedPayable = 0;
  let allocatedService = 0;
  let allocatedTax = 0;

  return stageWeightsBps.map((bps, idx) => {
    const isLast = idx === stageWeightsBps.length - 1;
    const amountPaise = isLast
      ? Math.max(0, total - allocatedPayable)
      : Math.round((total * bps) / 10000);
    const serviceComponentPaise = isLast
      ? Math.max(0, serviceTotal - allocatedService)
      : Math.round((serviceTotal * bps) / 10000);
    const taxComponentPaise = isLast
      ? Math.max(0, taxTotal - allocatedTax)
      : Math.round((taxTotal * bps) / 10000);

    allocatedPayable += amountPaise;
    allocatedService += serviceComponentPaise;
    allocatedTax += taxComponentPaise;

    return {
      stageNumber: idx + 1,
      stageLabel: stageLabels[idx] || `Stage ${idx + 1}`,
      amountPaise,
      serviceComponentPaise,
      taxComponentPaise,
      currency: normalizedCurrency,
    };
  });
}

export default {
  CALCULATION_VERSION,
  DEFAULT_COMMERCIAL_RULE_VERSION,
  DEFAULT_COMMERCIAL_RULES,
  FinancialCalculationError,
  validateCurrency,
  resolveDiscountFundingSplit,
  calculateBookingFinancials,
  calculateNetGmvPaise,
  allocateMultiStagePayments,
};
