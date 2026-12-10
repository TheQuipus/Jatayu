"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Typography from "@/components/ui/Typography";
import styles from "./ApplicationReview.module.css";

interface ApproveConfirmModalProps {
  name: string;
  appId: string;
  unapprovedSections: string[];
  onCancel: () => void;
  onConfirm: (notes: string) => void;
}

export default function ApproveConfirmModal({
  name,
  appId,
  unapprovedSections,
  onCancel,
  onConfirm,
}: ApproveConfirmModalProps) {
  const [checkedProceed, setCheckedProceed] = useState(unapprovedSections.length === 0);

  return (
    <ConfirmModal
      isOpen={true}
      onClose={onCancel}
      onConfirm={() => {
        if (checkedProceed) onConfirm("");
      }}
      title="Approve Expert Profile"
      confirmText="Confirm Approval"
      cancelText="Cancel"
      variant="default"
      icon={<CheckCircle2 size={32} style={{ color: "#10b981" }} />}
      message={
        <div>
          <p style={{ margin: "0 0 12px 0" }}>
            You are about to activate the expert account for <strong>{name}</strong> ({appId}).
          </p>

          {unapprovedSections.length > 0 ? (
            <div style={{ background: "transparent", padding: 0 }}>
              <div style={{ display: "flex", gap: "8px", color: "var(--ink)", fontWeight: 600, marginBottom: "6px" }}>
                <CheckCircle2 size={16} style={{ color: "#10b981" }} />
                <span>Attention: Unapproved Sections Remain</span>
              </div>
              <p className="type-helper" style={{ margin: "0 0 8px 0", color: "var(--scorpion)" }}>
                The following sections have not been marked as approved:
              </p>
              <ul className="type-helper" style={{ margin: "0 0 0 20px", padding: 0, color: "var(--scorpion)", listStyleType: "disc" }}>
                {unapprovedSections.map((sec) => (
                  <li key={sec} style={{ marginBottom: "2px" }}>{sec}</li>
                ))}
              </ul>
              <label className={styles.modalCheckItem} style={{ marginTop: "12px", display: "flex", alignItems: "center", gap: "8px" }}>
                <input
                  type="checkbox"
                  checked={checkedProceed}
                  onChange={(e) => setCheckedProceed(e.target.checked)}
                />
                <span className="type-caption" style={{ fontWeight: 600, color: "var(--scorpion)" }}>I want to approve despite these unapproved sections</span>
              </label>
            </div>
          ) : (
            <div className="type-caption" style={{ borderLeft: "3px solid #10b981", background: "rgba(16, 185, 129, 0.05)", padding: "10px", borderRadius: "6px", color: "#047857" }}>
              <div style={{ display: "flex", gap: "8px", fontWeight: 600 }}>
                <CheckCircle2 size={16} />
                <span>All 7 sections verified & approved successfully.</span>
              </div>
            </div>
          )}

          <Typography as="p" variant="caption" style={{ margin: "16px 0 0 0", color: "var(--scorpion)", display: "flex", alignItems: "center", gap: "6px" }}>
            <span style={{ color: "#E53B17" }}>ℹ</span>
            <span>Note: These details will be shared with the expert in their application detail.</span>
          </Typography>
        </div>
      }
    />
  );
}
