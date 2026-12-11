"use client";

import { AlertTriangle, Ban } from "lucide-react";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Typography from "@/components/ui/Typography";
import styles from "@/components/admin/review/ApplicationReview.module.css";

interface SuspendConfirmModalProps {
  name: string;
  appId?: string;
  userType?: "expert" | "seeker";
  onCancel: () => void;
  onConfirm: () => void;
}

export default function SuspendConfirmModal({
  name,
  appId,
  userType = "expert",
  onCancel,
  onConfirm,
}: SuspendConfirmModalProps) {
  const isSeeker = userType === "seeker";

  return (
    <ConfirmModal
      isOpen={true}
      onClose={onCancel}
      onConfirm={onConfirm}
      title={isSeeker ? "SUSPEND SEEKER ACCOUNT" : "SUSPEND EXPERT ACCOUNT"}
      confirmText="YES, SUSPEND"
      cancelText="CANCEL"
      variant="danger"
      icon={<AlertTriangle size={36} style={{ color: "#ef4444" }} />}
      message={
        <div>
          <Typography as="p" variant="body" style={{ margin: "0 0 14px 0", color: "var(--foreground, #1e293b)" }}>
            You are suspending the {isSeeker ? "seeker" : "expert"} profile for <strong>{name}</strong>
            {appId ? ` (${appId})` : ""}.
          </Typography>

          <div className={styles.modalBlacklistOption} style={{ cursor: "default" }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
              <Ban size={18} style={{ color: "#ef4444", marginTop: "2px", flexShrink: 0 }} />
              <div className={styles.modalBlacklistContent}>
                <span className={styles.modalBlacklistTitle}>Immediate Access Revocation</span>
                <span className={styles.modalBlacklistSubtext}>
                  {isSeeker
                    ? "Immediately terminates all active sessions, revokes authentication tokens, and blocks this seeker from logging in until reactivated."
                    : "Immediately terminates all active sessions, revokes authentication tokens, and blocks this expert from logging in or registering with these credentials until reactivated."}
                </span>
              </div>
            </div>
          </div>

          <Typography
            as="p"
            variant="caption"
            style={{
              margin: "16px 0 0 0",
              color: "var(--scorpion, #64748b)",
              display: "flex",
              alignItems: "center",
              gap: "6px",
            }}
          >
            <span style={{ color: "#E53B17" }}></span>
            <span>Note: You can reactivate this profile at any time from User Management.</span>
          </Typography>
        </div>
      }
    />
  );
}

