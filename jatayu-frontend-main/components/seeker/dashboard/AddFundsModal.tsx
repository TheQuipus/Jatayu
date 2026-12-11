"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import PrimaryButton from "@/components/ui/PrimaryButton";
import Typography from "@/components/ui/Typography";
import { openRazorpayCheckout } from "@/lib/razorpay";
import {
  createWalletTopupOrder,
  verifyWalletTopupPayment,
} from "@/lib/seekerDashboardApi";
import styles from "./AddFundsModal.module.css";

const PRESET_AMOUNTS = [500, 1000, 2500, 5000];
const MIN_AMOUNT = 100;
const MAX_AMOUNT = 100000;

type AddFundsModalProps = {
  isOpen: boolean;
  currentBalance: number;
  userName: string;
  userEmail: string;
  userPhone: string;
  onClose: () => void;
  onSuccess: (newBalance: number) => void;
};

export default function AddFundsModal({
  isOpen,
  currentBalance,
  userName,
  userEmail,
  userPhone,
  onClose,
  onSuccess,
}: AddFundsModalProps) {
  const [amountInput, setAmountInput] = useState("1000");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submittingRef.current) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const parsedAmount = Number(amountInput);
  const isValidAmount =
    Number.isInteger(parsedAmount) && parsedAmount >= MIN_AMOUNT && parsedAmount <= MAX_AMOUNT;

  async function handleAddFunds() {
    if (submittingRef.current) return;
    if (!isValidAmount) {
      setError(`Please enter a whole number between ₹${MIN_AMOUNT} and ₹${MAX_AMOUNT.toLocaleString("en-IN")}.`);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setError(null);

    try {
      const { order } = await createWalletTopupOrder(parsedAmount);
      const paymentResult = await openRazorpayCheckout({
        order: {
          id: order.id,
          amount: order.amount,
          currency: order.currency,
        },
        expertName: "Jatayu Wallet Top-Up",
        userName: userName || "Jatayu Seeker",
        userEmail: userEmail || "",
        userPhone: userPhone || "",
      });

      const verified = await verifyWalletTopupPayment(paymentResult);
      onSuccess(verified.balance);
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to add funds right now.";
      setError(message);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-funds-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <Typography as="h2" id="add-funds-title" variant="modalTitle" className={styles.title}>
            Add Funds to Wallet
          </Typography>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        <Typography as="p" variant="body" className={styles.subtitle}>
          Current balance: <strong>₹{currentBalance.toLocaleString("en-IN")}</strong>. Credits apply
          automatically at checkout.
        </Typography>

        <div className={styles.presets}>
          {PRESET_AMOUNTS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setAmountInput(String(preset));
                setError(null);
              }}
              className={`${styles.presetBtn} ${
                parsedAmount === preset ? styles.presetBtnActive : ""
              }`}
            >
              ₹{preset.toLocaleString("en-IN")}
            </button>
          ))}
        </div>

        <label htmlFor="wallet-topup-amount" className={styles.fieldLabel}>
          Custom Amount (INR)
        </label>
        <div className={styles.inputWrap}>
          <span className={styles.currencyPrefix}>₹</span>
          <input
            id="wallet-topup-amount"
            type="number"
            min={MIN_AMOUNT}
            max={MAX_AMOUNT}
            step={1}
            value={amountInput}
            disabled={isSubmitting}
            onChange={(e) => {
              setAmountInput(e.target.value);
              setError(null);
            }}
            className={styles.input}
          />
        </div>
        <p className={styles.hint}>Minimum ₹100 · Maximum ₹1,00,000</p>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.cancelBtn}
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </button>
          <PrimaryButton
            type="button"
            label={isSubmitting ? "Processing..." : `Pay ₹${Number.isFinite(parsedAmount) ? parsedAmount.toLocaleString("en-IN") : "0"}`}
            variant="orange"
            onClick={handleAddFunds}
            disabled={isSubmitting || !isValidAmount}
          />
        </div>
      </div>
    </div>
  );
}

