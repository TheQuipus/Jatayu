import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { UniqueConstraintError } from 'sequelize';

let mockSeeker = { id: 'seek-1', credits: 200, save: async () => {} };
let mockExistingTx = null;
let createdTxs = [];
let throwUniqueOnCreate = false;
let mockRazorpayOrderArgs = null;
let mockFetchedPayment = null;

await mock.module('../../config/razorpay.js', {
  namedExports: {
    getRazorpayClient: () => ({
      orders: {
        create: async (args) => {
          mockRazorpayOrderArgs = args;
          return { id: 'order_test_1', amount: args.amount, currency: 'INR' };
        },
      },
      payments: {
        fetch: async () => mockFetchedPayment,
      },
    }),
    getRazorpayKeySecret: () => 'test_secret_key',
    getRazorpayWebhookSecret: () => 'test_webhook_secret',
  },
});

await mock.module('../../models/index.js', {
  namedExports: {
    Seeker: {
      findByPk: async () => mockSeeker,
    },
    SeekerCreditTransaction: {
      findAll: async () => createdTxs,
      findOne: async () => mockExistingTx,
      create: async (data) => {
        if (throwUniqueOnCreate) {
          throw new UniqueConstraintError({ message: 'Duplicate' });
        }
        const tx = { id: `tx-${createdTxs.length + 1}`, ...data };
        createdTxs.push(tx);
        return tx;
      },
    },
    seekerDb: {
      transaction: async (cb) => {
        const snapshotCredits = mockSeeker.credits;
        try {
          return await cb({ LOCK: { UPDATE: 'UPDATE' } });
        } catch (err) {
          mockSeeker.credits = snapshotCredits;
          throw err;
        }
      },
    },
  },
});

await mock.module('../notificationService.js', {
  namedExports: {
    sendNotification: async () => {},
  },
});

const {
  SeekerWalletError,
  createWalletTopupOrder,
  creditWalletFromRazorpay,
  verifyWalletTopupPayment,
} = await import('./seekerWalletService.js');

test('createWalletTopupOrder rejects invalid amounts and creates paise order', async () => {
  await assert.rejects(
    () => createWalletTopupOrder('seek-1', 50),
    (err) => err instanceof SeekerWalletError && err.code === 'INVALID_TOPUP_AMOUNT',
  );

  const res = await createWalletTopupOrder('seek-1', 500);
  assert.equal(res.order.amount, 50000);
  assert.equal(mockRazorpayOrderArgs.notes.type, 'wallet_topup');
  assert.equal(mockRazorpayOrderArgs.notes.amountInr, '500');
});

test('verifyWalletTopupPayment verifies signature, credits wallet, and is idempotent', async () => {
  mockSeeker = { id: 'seek-1', credits: 200, save: async () => {} };
  mockExistingTx = null;
  createdTxs = [];
  throwUniqueOnCreate = false;

  const orderId = 'order_test_1';
  const paymentId = 'pay_test_1';
  const signature = crypto
    .createHmac('sha256', 'test_secret_key')
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  mockFetchedPayment = {
    id: paymentId,
    order_id: orderId,
    amount: 50000,
    status: 'captured',
    notes: { type: 'wallet_topup', seekerId: 'seek-1', amountInr: '500' },
  };

  const first = await verifyWalletTopupPayment('seek-1', {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  });
  assert.equal(first.balance, 700);
  assert.equal(first.creditedAmount, 500);
  assert.equal(first.duplicate, false);

  // Simulate duplicate verification call
  mockExistingTx = createdTxs[0];
  const second = await verifyWalletTopupPayment('seek-1', {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  });
  assert.equal(second.balance, 700);
  assert.equal(second.creditedAmount, 0);
  assert.equal(second.duplicate, true);
});

test('creditWalletFromRazorpay handles UniqueConstraintError race without throwing', async () => {
  mockSeeker = { id: 'seek-1', credits: 700, save: async () => {} };
  mockExistingTx = null;
  throwUniqueOnCreate = true;

  const res = await creditWalletFromRazorpay({
    seekerId: 'seek-1',
    paymentId: 'pay_race_1',
    orderId: 'order_race_1',
    amountPaise: 50000,
    notes: { amountInr: '500' },
  });
  assert.equal(res.duplicate, true);
  assert.equal(res.balance, 700);
});
