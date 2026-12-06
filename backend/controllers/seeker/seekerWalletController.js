import {
  SeekerWalletError,
  createWalletTopupOrder,
  getSeekerWallet,
  verifyWalletTopupPayment,
} from '../../services/seeker/seekerWalletService.js';

function handleWalletError(res, error, fallbackMessage) {
  if (error instanceof SeekerWalletError) {
    return res.status(error.status).json({
      message: error.message,
      code: error.code,
    });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({ message: fallbackMessage });
}

export async function getWallet(req, res) {
  try {
    const wallet = await getSeekerWallet(req.user.id);
    return res.status(200).json(wallet);
  } catch (error) {
    return handleWalletError(res, error, 'Unable to load seeker wallet');
  }
}

export async function createTopupOrder(req, res) {
  try {
    const result = await createWalletTopupOrder(req.user.id, req.body?.amountInr ?? req.body?.amount);
    return res.status(201).json(result);
  } catch (error) {
    return handleWalletError(res, error, 'Unable to create wallet top-up order');
  }
}

export async function verifyTopupPayment(req, res) {
  try {
    const result = await verifyWalletTopupPayment(req.user.id, req.body);
    return res.status(200).json(result);
  } catch (error) {
    return handleWalletError(res, error, 'Unable to verify wallet top-up payment');
  }
}

