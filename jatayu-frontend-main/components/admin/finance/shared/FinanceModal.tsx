"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import Typography from "@/components/ui/Typography";
import styles from "./FinanceShared.module.css";

const emptySubscribe = () => () => {};

interface FinanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: "default" | "sm" | "lg";
  children: ReactNode;
  footer?: ReactNode;
}

export function FinanceModal({
  isOpen,
  onClose,
  title,
  subtitle,
  size = "default",
  children,
  footer,
}: FinanceModalProps) {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!mounted || !isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mounted, isOpen]);

  if (!mounted || !isOpen) return null;

  return createPortal(
    <div
      className={styles.modalBackdrop}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="finance-modal-title"
        className={`${styles.modalDialog} ${
          size === "sm"
            ? styles.modalDialogSm
            : size === "lg"
              ? styles.modalDialogLg
              : ""
        }`.trim()}
      >
        <div className={styles.modalHeader}>
          <div>
            <Typography as="h2" variant="modalTitle" id="finance-modal-title">
              {title}
            </Typography>
            {subtitle && (
              <Typography as="p" variant="bodySm" className={styles.mutedText}>
                {subtitle}
              </Typography>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className={styles.btnIconOnly}
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.modalBody}>{children}</div>

        {footer && <div className={styles.modalFooter}>{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

interface FinanceConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel: string;
  confirmTone?: "primary" | "danger" | "dark";
}

export function FinanceConfirmationModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  confirmTone = "dark",
}: FinanceConfirmationModalProps) {
  const confirmClass =
    confirmTone === "danger"
      ? styles.btnDanger
      : confirmTone === "primary"
        ? styles.btnPrimary
        : styles.btnDark;

  return (
    <FinanceModal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      subtitle="Please review and confirm this action before proceeding."
      size="sm"
      footer={
        <>
          <button type="button" className={`${styles.btnSecondary} type-button`} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`${confirmClass} type-button`}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <Typography as="p" variant="body">
        {message}
      </Typography>
    </FinanceModal>
  );
}
