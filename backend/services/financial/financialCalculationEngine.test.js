import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBookingFinancials,
  calculateNetGmvPaise,
  allocateMultiStagePayments,
  FinancialCalculationError,
} from './financialCalculationEngine.js';

test('calculateBookingFinancials computes Gross GMV, Quipus-funded discount, tax, commission, and Expert payable', () => {
  const result = calculateBookingFinancials({
    originalPricePaise: 1000000, // ₹10,000
    quantity: 1,
    selectedDiscount: {
      id: 'disc-admin-1',
      name: 'Platform 10%',
      createdByRole: 'admin',
      scope: 'overall',
      discountType: 'percentage',
      discountValue: 10,
      allowExpertDiscountOverride: false,
    },
    customerChargesPaise: 0,
    taxConfig: { id: 'tax-1', name: 'GST 18%', percentage: 18 },
    commissionConfig: { configId: 'comm-1', commissionType: 'default', percentage: 20 },
    commercialRules: {
      version: 'rule-v1',
      taxableBaseMode: 'net_booking_plus_charges',
      commissionBaseMode: 'net_booking_value',
      commissionGstRate: 18,
      deductCommissionGstFromExpert: false,
      discountFundingAllocation: {
        admin: { source: 'quipus', quipusShareBps: 10000, expertShareBps: 0 },
        expert: { source: 'expert', quipusShareBps: 0, expertShareBps: 10000 },
      },
    },
  });

  assert.equal(result.grossGmvPaise, 1000000);
  assert.equal(result.quipusDiscountPaise, 100000);
  assert.equal(result.expertDiscountPaise, 0);
  assert.equal(result.totalDiscountPaise, 100000);
  assert.equal(result.netBookingValuePaise, 900000);
  assert.equal(result.customerTaxPaise, 162000); // 18% of ₹9,000
  assert.equal(result.totalCustomerPayablePaise, 1062000); // ₹10,620
  assert.equal(result.platformCommissionPaise, 180000); // 20% of ₹9,000
  assert.equal(result.commissionGstPaise, 32400); // 18% of ₹1,800
  assert.equal(result.expertPayablePaise, 720000); // ₹9,000 - ₹1,800 (GST not double-deducted)
  assert.equal(result.netGmvPaise, 900000);
});

test('calculateBookingFinancials handles Expert-funded discount and zero-value fully discounted booking', () => {
  const expertFunded = calculateBookingFinancials({
    originalPricePaise: 1000000,
    selectedDiscount: {
      id: 'disc-exp-1',
      name: 'Expert 10%',
      createdByRole: 'expert',
      scope: 'overall',
      discountType: 'percentage',
      discountValue: 10,
    },
    taxConfig: { id: 'tax-1', name: 'GST 18%', percentage: 18 },
    commissionConfig: { configId: 'comm-1', commissionType: 'individual', percentage: 15 },
  });

  assert.equal(expertFunded.quipusDiscountPaise, 0);
  assert.equal(expertFunded.expertDiscountPaise, 100000);
  assert.equal(expertFunded.totalDiscountPaise, 100000);
  assert.equal(expertFunded.netBookingValuePaise, 900000);
  assert.equal(expertFunded.platformCommissionPaise, 135000); // 15% of ₹9,000
  assert.equal(expertFunded.expertPayablePaise, 765000);

  const freeBooking = calculateBookingFinancials({
    originalPricePaise: 100000,
    selectedDiscount: {
      id: 'disc-100',
      name: '100% Off',
      createdByRole: 'admin',
      scope: 'overall',
      discountType: 'percentage',
      discountValue: 100,
    },
    taxConfig: { id: 'tax-1', name: 'GST 18%', percentage: 18 },
    commissionConfig: { configId: 'comm-1', commissionType: 'default', percentage: 20 },
  });

  assert.equal(freeBooking.grossGmvPaise, 100000);
  assert.equal(freeBooking.totalDiscountPaise, 100000);
  assert.equal(freeBooking.netBookingValuePaise, 0);
  assert.equal(freeBooking.customerTaxPaise, 0);
  assert.equal(freeBooking.totalCustomerPayablePaise, 0);
  assert.equal(freeBooking.platformCommissionPaise, 0);
  assert.equal(freeBooking.expertPayablePaise, 0);
});

test('calculateNetGmvPaise excludes refunded customer tax and only deducts refunded service value', () => {
  const netGmv = calculateNetGmvPaise({
    grossGmvPaise: 1000000, // ₹10,000
    totalDiscountPaise: 100000, // ₹1,000
    refundedServiceValuePaise: 200000, // ₹2,000 (₹360 tax refund excluded)
  });
  assert.equal(netGmv, 700000);
});

test('allocateMultiStagePayments reconciles stages to exact total payable with rounding remainder on last stage', () => {
  const stages = allocateMultiStagePayments({
    totalPayablePaise: 100001, // Odd paise to test rounding
    netBookingValuePaise: 84747,
    customerTaxPaise: 15254,
    stageWeightsBps: [3333, 3333, 3334],
    stageLabels: ['Booking Deposit', 'Mid-point', 'Final'],
  });

  assert.equal(stages.length, 3);
  assert.equal(
    stages.reduce((s, st) => s + st.amountPaise, 0),
    100001,
  );
  assert.equal(
    stages.reduce((s, st) => s + st.serviceComponentPaise, 0),
    84747,
  );
  assert.equal(
    stages.reduce((s, st) => s + st.taxComponentPaise, 0),
    15254,
  );
});

test('calculateBookingFinancials rejects invalid inputs and currencies', () => {
  assert.throws(
    () => calculateBookingFinancials({ originalPricePaise: -100 }),
    (err) => err instanceof FinancialCalculationError && err.code === 'INVALID_FINANCIAL_INPUT',
  );
  assert.throws(
    () => calculateBookingFinancials({ originalPricePaise: 1000, currency: 'INVALID' }),
    (err) => err instanceof FinancialCalculationError && err.code === 'INVALID_CURRENCY',
  );
});
