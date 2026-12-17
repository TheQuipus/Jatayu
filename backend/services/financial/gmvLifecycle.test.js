import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Booking,
  BookingFinancialSnapshot,
  BookingPayment,
  BookingRefund,
  Expert,
  ExpertPayout,
  FinancialAuditLog,
  Seeker,
  seekerDb,
} from '../../models/index.js';
import {
  createImmutableBookingSnapshot,
  recogniseBookingGmv,
  applyRefundToSnapshot,
} from './financialSnapshotService.js';
import { calculateBookingFinancials } from './financialCalculationEngine.js';
import { exportGmvTransactions, getGmvSummary } from './gmvReportingService.js';

test('Immutable snapshot preserves historical rates and prevents duplicate GMV recognition across stages', async (t) => {
  const snapshots = new Map();
  const auditLogs = [];

  t.mock.method(seekerDb, 'transaction', async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }));
  t.mock.method(BookingFinancialSnapshot, 'findOne', async ({ where }) => snapshots.get(where.bookingId) || null);
  t.mock.method(BookingFinancialSnapshot, 'create', async (payload) => {
    const row = {
      id: 'snap-multi-1',
      ...payload,
      async update(updates) {
        Object.assign(this, updates);
        return this;
      },
    };
    snapshots.set(payload.bookingId, row);
    return row;
  });
  t.mock.method(FinancialAuditLog, 'create', async (payload) => {
    auditLogs.push(payload);
    return payload;
  });

  // 1. Finalize snapshot for ₹30,000 multi-stage booking with 18% GST and 20% commission
  const financials = calculateBookingFinancials({
    originalPricePaise: 3000000,
    quantity: 1,
    taxConfig: { id: 'tax-18', name: 'GST 18%', percentage: 18 },
    commissionConfig: { configId: 'comm-20', commissionType: 'default', percentage: 20 },
    paymentModel: 'multi_stage',
  });

  const created = await createImmutableBookingSnapshot({
    bookingId: 'bk-multi-1',
    seekerId: 'seeker-1',
    expertId: 'exp-1',
    consultationType: 'video',
    financials,
  });
  assert.equal(created.grossGmvPaise, 3000000);
  assert.equal(created.customerTaxRate, 18);
  assert.equal(created.gmvStatus, 'not_recognised');

  // Calling createImmutableBookingSnapshot again returns the original snapshot untouched
  const duplicateCall = await createImmutableBookingSnapshot({
    bookingId: 'bk-multi-1',
    seekerId: 'seeker-1',
    expertId: 'exp-1',
    consultationType: 'video',
    financials: { ...financials, customerTaxRate: 12 },
  });
  assert.equal(duplicateCall.customerTaxRate, 18);

  // 2. Stage 1 payment (₹10,000 + tax) recognises Gross GMV once
  const afterStage1 = await recogniseBookingGmv({
    bookingId: 'bk-multi-1',
    collectedAmountPaise: 1180000,
    transactionReference: 'pay_stage_1',
  });
  assert.equal(afterStage1.gmvStatus, 'recognised');
  assert.equal(afterStage1.grossGmvPaise, 3000000);
  assert.equal(afterStage1.totalCollectedPaise, 1180000);

  // 3. Stage 2 payment increases collection without duplicating Gross GMV
  const afterStage2 = await recogniseBookingGmv({
    bookingId: 'bk-multi-1',
    collectedAmountPaise: 1180000,
    transactionReference: 'pay_stage_2',
  });
  assert.equal(afterStage2.grossGmvPaise, 3000000);
  assert.equal(afterStage2.totalCollectedPaise, 2360000);

  // 4. Successful partial refund of ₹2,000 service + ₹360 tax adjusts Net GMV by ₹2,000 only
  const afterRefund = await applyRefundToSnapshot({
    bookingId: 'bk-multi-1',
    refundedServiceValuePaise: 200000,
    refundedCustomerTaxPaise: 36000,
    transactionReference: 'rfnd_1',
  });
  assert.equal(afterRefund.netGmvPaise, 2800000);
  assert.equal(afterRefund.totalRefundedPaise, 236000);
  assert.equal(afterRefund.netCollectedPaise, 2124000);
  assert.equal(afterRefund.gmvStatus, 'partially_adjusted');
  assert.ok(auditLogs.length >= 4);
});

test('Reporting summary and CSV/Excel exports reconcile and sanitize formula injection', async (t) => {
  const mockSnap = {
    id: 'snap-rep-1',
    bookingId: 'bk-rep-1',
    seekerId: 'seeker-1',
    expertId: 'exp-1',
    categoryId: 'cat-1',
    categoryName: 'Finance',
    sessionTypeId: 'video',
    sessionTypeName: '1:1 Video Call',
    consultationType: 'video',
    originalPricePaise: 1000000,
    quantity: 1,
    grossGmvPaise: 1000000,
    selectedDiscountId: 'disc-1',
    selectedDiscountName: '=CMD("calc")',
    selectedDiscountCode: null,
    discountCreatorRole: 'expert',
    discountFundingSource: 'expert',
    quipusDiscountPaise: 0,
    expertDiscountPaise: 100000,
    totalDiscountPaise: 100000,
    netBookingValuePaise: 900000,
    taxableAmountPaise: 900000,
    customerTaxRate: 18,
    customerTaxPaise: 162000,
    customerChargesPaise: 0,
    totalCustomerPayablePaise: 1062000,
    totalCollectedPaise: 1062000,
    netCollectedPaise: 826000,
    platformCommissionPaise: 180000,
    commissionRate: 20,
    commissionGstRate: 18,
    commissionGstPaise: 32400,
    expertPayablePaise: 720000,
    refundedServiceValuePaise: 200000,
    refundedCustomerTaxPaise: 36000,
    totalRefundedPaise: 236000,
    netGmvPaise: 700000,
    currency: 'INR',
    paymentModel: 'single',
    gmvStatus: 'partially_adjusted',
    gmvRecognisedAt: new Date(),
    finalizedAt: new Date(),
    calculationVersion: 'gmv-v1',
    commercialRuleVersion: 'rule-v1',
  };

  t.mock.method(BookingFinancialSnapshot, 'findAll', async () => [mockSnap]);
  t.mock.method(Booking, 'findAll', async () => [{ id: 'bk-rep-1', status: 'confirmed', paymentStatus: 'partially_refunded' }]);
  t.mock.method(Seeker, 'findAll', async () => [{ id: 'seeker-1', fullName: '+Seeker', email: 's@test.com' }]);
  t.mock.method(Expert, 'findAll', async () => [{ id: 'exp-1', fullName: 'Dr. Expert', email: 'e@test.com', category: 'Finance' }]);
  t.mock.method(ExpertPayout, 'findAll', async () => [{ id: 'pay-1', bookingId: 'bk-rep-1', status: 'queued', netAmountPaise: 720000 }]);
  t.mock.method(BookingRefund, 'findAll', async () => [{ id: 'rf-1', bookingId: 'bk-rep-1', status: 'success', totalRefundPaise: 236000 }]);

  const summary = await getGmvSummary({});
  assert.equal(summary.grossGmvPaise, 1000000);
  assert.equal(summary.netGmvPaise, 700000);
  assert.equal(summary.expertDiscountsPaise, 100000);
  assert.equal(summary.quipusDiscountsPaise, 0);
  assert.equal(summary.pendingPayoutsPaise, 720000);

  const csv = await exportGmvTransactions({}, 'csv');
  assert.equal(csv.recordCount, 1);
  assert.ok(csv.body.includes("'=CMD"), 'CSV export must neutralize formula injection');
  assert.ok(csv.body.includes("'+Seeker"), 'CSV export must neutralize leading + injection');

  const excel = await exportGmvTransactions({}, 'excel');
  assert.equal(excel.recordCount, 1);
  assert.ok(excel.body.includes('&apos;=CMD'), 'Excel export must neutralize formula injection');
});
