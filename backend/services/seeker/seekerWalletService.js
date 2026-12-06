import { UniqueConstraintError } from 'sequelize';
import { getRazorpayClient } from '../../config/razorpay.js';
import { Seeker, SeekerCreditTransaction, seekerDb } from '../../models/index.js';
import { verifyRazorpayPaymentSignature } from '../payment/razorpayService.js';
import { sendNotification } from '../notificationService.js';

export const MIN_WALLET_TOPUP_INR = 100;
export const MAX_WALLET_TOPUP_INR = 100000;

export class SeekerWalletError extends Error {
  constructor(message, code, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function parseTopupAmountInr(rawAmount) {
  const amount = Number(rawAmount);
  if (!Number.isInteger(amount) || amount < MIN_WALLET_TOPUP_INR || amount > MAX_WALLET_TOPUP_INR) {
    throw new SeekerWalletError(
      `Top-up amount must be a whole number between ₹${MIN_WALLET_TOPUP_INR} and ₹${MAX_WALLET_TOPUP_INR}`,
      'INVALID_TOPUP_AMOUNT',
      400,
    );
  }
  return amount;
}

export async function getSeekerWallet(seekerId) {
  const seeker = await Seeker.findByPk(seekerId, { attributes: ['id', 'credits'] });
  if (!seeker) {
    throw new SeekerWalletError('Seeker not found', 'SEEKER_NOT_FOUND', 404);
  }

  const recentTransactions = await SeekerCreditTransaction.findAll({
    where: { seekerId },
    order: [['createdAt', 'DESC']],
    limit: 20,
    attributes: ['id', 'amount', 'balanceAfter', 'type', 'source', 'reference', 'description', 'createdAt'],
  });

  return {
    balance: Number(seeker.credits || 0),
    currency: 'INR',
    recentTransactions,
  };
}

export async function createWalletTopupOrder(seekerId, rawAmountInr) {
  const amountInr = parseTopupAmountInr(rawAmountInr);
  const seeker = await Seeker.findByPk(seekerId, { attributes: ['id', 'credits'] });
  if (!seeker) {
    throw new SeekerWalletError('Seeker not found', 'SEEKER_NOT_FOUND', 404);
  }

  const amountPaise = amountInr * 100;
  const receipt = `wt_${String(seekerId).replace(/-/g, '').slice(0, 12)}_${Date.now()}`;
  const order = await getRazorpayClient().orders.create({
    amount: amountPaise,
    currency: 'INR',
    receipt,
    notes: {
      type: 'wallet_topup',
      seekerId: String(seekerId),
      amountInr: String(amountInr),
    },
  });

  return {
    order: {
      id: order.id,
      amount: order.amount,
      currency: order.currency || 'INR',
      amountInr,
    },
  };
}

export async function creditWalletFromRazorpay({
  seekerId,
  paymentId,
  orderId,
  amountPaise,
  notes = {},
}) {
  if (!seekerId || !paymentId) {
    throw new SeekerWalletError('Missing seekerId or paymentId for wallet credit', 'INVALID_WALLET_CREDIT', 400);
  }

  const resolvedAmountInr = Number.isInteger(Number(notes?.amountInr)) && Number(notes.amountInr) > 0
    ? Number(notes.amountInr)
    : Math.floor(Number(amountPaise || 0) / 100);

  if (!Number.isInteger(resolvedAmountInr) || resolvedAmountInr <= 0) {
    throw new SeekerWalletError('Invalid wallet credit amount', 'INVALID_TOPUP_AMOUNT', 400);
  }

  let outcome;
  try {
    outcome = await seekerDb.transaction(async (transaction) => {
      const seeker = await Seeker.findByPk(seekerId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!seeker) {
        throw new SeekerWalletError('Seeker not found', 'SEEKER_NOT_FOUND', 404);
      }

      const existing = await SeekerCreditTransaction.findOne({
        where: {
          seekerId: seeker.id,
          source: 'wallet_topup',
          reference: paymentId,
        },
        transaction,
      });

      if (existing) {
        return {
          balance: Number(seeker.credits || 0),
          creditedAmount: 0,
          duplicate: true,
          transactionId: existing.id,
        };
      }

      const nextBalance = Number(seeker.credits || 0) + resolvedAmountInr;
      seeker.credits = nextBalance;
      await seeker.save({ transaction });

      const creditTx = await SeekerCreditTransaction.create({
        seekerId: seeker.id,
        amount: resolvedAmountInr,
        balanceAfter: nextBalance,
        type: 'credit',
        source: 'wallet_topup',
        reference: paymentId,
        description: `Wallet top-up of ₹${resolvedAmountInr}`,
        metadata: {
          orderId: orderId || null,
          paymentId,
          amountPaise: Number(amountPaise || resolvedAmountInr * 100),
        },
      }, { transaction });

      return {
        balance: nextBalance,
        creditedAmount: resolvedAmountInr,
        duplicate: false,
        transactionId: creditTx.id,
      };
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      const seeker = await Seeker.findByPk(seekerId, { attributes: ['id', 'credits'] });
      return {
        balance: Number(seeker?.credits || 0),
        creditedAmount: 0,
        duplicate: true,
        transactionId: null,
      };
    }
    throw error;
  }

  if (!outcome.duplicate) {
    void sendNotification({
      recipientType: 'seeker',
      recipientId: seekerId,
      eventType: 'wallet.topup',
      dedupeKey: `wallet.topup:${paymentId}`,
      title: 'Wallet topped up',
      body: `₹${resolvedAmountInr} added to your wallet. Current balance: ₹${outcome.balance}.`,
      href: '/seeker/dashboard/',
      data: {
        amountInr: resolvedAmountInr,
        balance: outcome.balance,
        paymentId,
      },
    }).catch((err) => console.error('[Wallet Topup Notification Error]:', err.message));
  }

  return outcome;
}

export async function verifyWalletTopupPayment(seekerId, payload = {}) {
  const {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  } = payload;

  if (!orderId || !paymentId || !signature) {
    throw new SeekerWalletError(
      'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required',
      'MISSING_PAYMENT_FIELDS',
      400,
    );
  }

  if (!verifyRazorpayPaymentSignature({ orderId, paymentId, signature })) {
    throw new SeekerWalletError('Invalid Razorpay payment signature', 'INVALID_PAYMENT_SIGNATURE', 400);
  }

  const payment = await getRazorpayClient().payments.fetch(paymentId);
  if (!payment || payment.order_id !== orderId) {
    throw new SeekerWalletError('Payment does not match this Razorpay order', 'PAYMENT_ORDER_MISMATCH', 400);
  }

  if (!['captured', 'authorized'].includes(payment.status)) {
    throw new SeekerWalletError('Payment has not been completed', 'PAYMENT_NOT_COMPLETED', 409);
  }

  const notes = payment.notes || {};
  if (notes.type && notes.type !== 'wallet_topup') {
    throw new SeekerWalletError('Payment is not a wallet top-up order', 'INVALID_ORDER_TYPE', 400);
  }
  if (notes.seekerId && String(notes.seekerId) !== String(seekerId)) {
    throw new SeekerWalletError('Payment does not belong to this seeker', 'FORBIDDEN', 403);
  }

  return creditWalletFromRazorpay({
    seekerId,
    paymentId: payment.id,
    orderId,
    amountPaise: payment.amount,
    notes,
  });
}

