"use client";

import { useCallback, useEffect, useState } from "react";
import { Edit2, History, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import Typography from "@/components/ui/Typography";
import FinancePageHeader from "@/components/admin/finance/shared/FinancePageHeader";
import { FinanceModal } from "@/components/admin/finance/shared/FinanceModal";
import FinancePagination from "@/components/admin/finance/shared/FinancePagination";
import FinanceStatusBadge from "@/components/admin/finance/shared/FinanceStatusBadge";
import sharedStyles from "@/components/admin/finance/shared/FinanceShared.module.css";
import catStyles from "@/components/admin/categories/CategoryManagement.module.css";
import { ADMIN_FINANCE_HREF } from "@/lib/adminDashboard";
import { ApiError } from "@/lib/api";
import {
  getAdminExpertCommissions,
  getCommissionAuditLogs,
  resetIndividualCommission,
  upsertDefaultCommission,
  upsertIndividualCommission,
  type CommissionAuditLogEntry,
  type DefaultCommissionConfig,
  type ExpertCommissionRow,
} from "@/lib/commissionsApi";
import styles from "./CommissionManagement.module.css";

const PAGE_LIMIT = 10;

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined) return "Not Configured";
  const num = Number(val);
  if (!Number.isFinite(num)) return "Not Configured";
  return `${Number.isInteger(num) ? num : num.toFixed(2).replace(/\.?0+$/, "")}%`;
}

function validatePctInput(raw: string): { valid: boolean; value?: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, error: "Commission percentage is required." };
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return { valid: false, error: "Enter a valid numeric percentage." };
  if (num < 0) return { valid: false, error: "Commission percentage cannot be negative." };
  if (num > 100) return { valid: false, error: "Commission percentage cannot exceed 100%." };
  return { valid: true, value: Math.round(num * 100) / 100 };
}

export default function CommissionManagement() {
  const [defaultCommission, setDefaultCommission] = useState<DefaultCommissionConfig | null>(null);
  const [experts, setExperts] = useState<ExpertCommissionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Default commission modal
  const [defaultModalOpen, setDefaultModalOpen] = useState(false);
  const [defaultPctInput, setDefaultPctInput] = useState("");
  const [defaultFormError, setDefaultFormError] = useState<string | null>(null);
  const [savingDefault, setSavingDefault] = useState(false);

  // Individual commission modal
  const [editingExpert, setEditingExpert] = useState<ExpertCommissionRow | null>(null);
  const [individualPctInput, setIndividualPctInput] = useState("");
  const [individualFormError, setIndividualFormError] = useState<string | null>(null);
  const [savingIndividual, setSavingIndividual] = useState(false);

  // Reset confirmation modal
  const [resettingExpert, setResettingExpert] = useState<ExpertCommissionRow | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  // Audit history modal
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditTargetExpert, setAuditTargetExpert] = useState<ExpertCommissionRow | null>(null);
  const [auditLogs, setAuditLogs] = useState<CommissionAuditLogEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getAdminExpertCommissions({
        search: appliedSearch,
        commissionType: typeFilter,
        status: statusFilter,
        page,
        limit: PAGE_LIMIT,
      });
      setDefaultCommission(res.defaultCommission);
      setExperts(res.experts);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load commission data.");
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, typeFilter, statusFilter, page]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const openDefaultModal = () => {
    setDefaultPctInput(defaultCommission ? String(defaultCommission.percentage) : "");
    setDefaultFormError(null);
    setDefaultModalOpen(true);
  };

  const handleSaveDefault = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validatePctInput(defaultPctInput);
    if (!check.valid || check.value === undefined) {
      setDefaultFormError(check.error || "Invalid percentage.");
      return;
    }
    setSavingDefault(true);
    setDefaultFormError(null);
    try {
      const res = await upsertDefaultCommission(check.value);
      setFeedback(res.message);
      setDefaultModalOpen(false);
      await loadData();
    } catch (err) {
      setDefaultFormError(err instanceof ApiError ? err.message : "Unable to save default commission.");
    } finally {
      setSavingDefault(false);
    }
  };

  const openIndividualModal = (expert: ExpertCommissionRow) => {
    setEditingExpert(expert);
    setIndividualPctInput(
      expert.individualCommission !== null ? String(expert.individualCommission) : "",
    );
    setIndividualFormError(null);
  };

  const handleSaveIndividual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExpert) return;
    const check = validatePctInput(individualPctInput);
    if (!check.valid || check.value === undefined) {
      setIndividualFormError(check.error || "Invalid percentage.");
      return;
    }
    setSavingIndividual(true);
    setIndividualFormError(null);
    try {
      const res = await upsertIndividualCommission(editingExpert.expertId, check.value);
      setFeedback(res.message);
      setEditingExpert(null);
      await loadData();
    } catch (err) {
      setIndividualFormError(err instanceof ApiError ? err.message : "Unable to save individual commission.");
    } finally {
      setSavingIndividual(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!resettingExpert) return;
    setResetting(true);
    setResetError(null);
    try {
      const res = await resetIndividualCommission(resettingExpert.expertId);
      setFeedback(res.message);
      setResettingExpert(null);
      await loadData();
    } catch (err) {
      setResetError(err instanceof ApiError ? err.message : "Unable to reset individual commission.");
    } finally {
      setResetting(false);
    }
  };

  const openAuditHistory = async (expert: ExpertCommissionRow | null = null) => {
    setAuditTargetExpert(expert);
    setAuditOpen(true);
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await getCommissionAuditLogs({
        expertId: expert?.expertId,
        limit: 50,
      });
      setAuditLogs(res.logs);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : "Failed to load commission audit logs.");
    } finally {
      setAuditLoading(false);
    }
  };

  return (
    <section className={catStyles.dashboard}>
      <div className={`container ${catStyles.dashboardInner}`}>
        <FinancePageHeader
          breadcrumbs={[
            { label: "Finance & Payouts", href: ADMIN_FINANCE_HREF },
            { label: "Commission Management" },
          ]}
          title="Commission"
          titleAccent="Management"
          accentPosition="end"
          subtitle="Configure platform-wide default commission and expert-specific commission overrides."
          actions={
            <>
              <button
                type="button"
                className={`${sharedStyles.btnSecondary} type-button`}
                onClick={() => void openAuditHistory(null)}
              >
                <History size={16} aria-hidden="true" />
                Audit History
              </button>
              <button
                type="button"
                className={`${sharedStyles.btnPrimary} type-button`}
                onClick={openDefaultModal}
              >
                <SlidersHorizontal size={16} aria-hidden="true" />
                {defaultCommission ? "Update Default Commission" : "Create Default Commission"}
              </button>
            </>
          }
        />

        <div className={styles.defaultBanner}>
          <div className={styles.defaultBannerMeta}>
            <Typography as="span" variant="label">
              Platform Default Commission
            </Typography>
            {defaultCommission ? (
              <>
                <Typography as="span" variant="h3" className={styles.defaultValue}>
                  {formatPct(defaultCommission.percentage)}
                </Typography>
                <FinanceStatusBadge tone="success" label="Configured" showDot />
                <Typography as="span" variant="caption">
                  Updated {formatDateTime(defaultCommission.updatedAt)}
                </Typography>
              </>
            ) : (
              <>
                <FinanceStatusBadge tone="warning" label="Not Configured" showDot />
                <Typography as="span" variant="bodySm">
                  Set a platform-wide default commission so approved experts and bookings have a valid rate.
                </Typography>
              </>
            )}
          </div>
        </div>

        {feedback && (
          <div className={sharedStyles.feedbackOk} role="status">
            <Typography variant="bodySm" as="span">
              {feedback}
            </Typography>
          </div>
        )}

        {loadError && (
          <div className={sharedStyles.feedbackErr} role="alert">
            <Typography variant="bodySm" as="span">
              {loadError}
            </Typography>
          </div>
        )}

        <div className={catStyles.controlsBar} role="search" aria-label="Filter expert commissions">
          <div className={catStyles.searchWrap}>
            <Search size={16} className={catStyles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by expert name, ID, or email..."
              className={`${catStyles.searchInput} type-body`}
              aria-label="Search expert commissions"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className={`${styles.filterSelect} type-body-sm`}
            aria-label="Filter by commission type"
          >
            <option value="all">All Types</option>
            <option value="default">Default</option>
            <option value="individual">Individual</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className={`${styles.filterSelect} type-body-sm`}
            aria-label="Filter by expert status"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <div className={catStyles.tableCard}>
          <div className={catStyles.tableWrapper}>
            <table className={catStyles.table}>
              <thead>
                <tr>
                  <th>Expert Name</th>
                  <th>Expert ID</th>
                  <th>Email</th>
                  <th>Default Commission</th>
                  <th>Individual Commission</th>
                  <th>Applicable Commission</th>
                  <th>Commission Type</th>
                  <th>Status</th>
                  <th>Last Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={10} className={catStyles.emptyStateCell}>
                      <Typography as="p" variant="body">
                        Loading approved experts…
                      </Typography>
                    </td>
                  </tr>
                ) : experts.length === 0 ? (
                  <tr>
                    <td colSpan={10} className={catStyles.emptyStateCell}>
                      <Typography as="p" variant="body">
                        No approved experts matched your current filters.
                      </Typography>
                    </td>
                  </tr>
                ) : (
                  experts.map((expert) => (
                    <tr key={expert.expertId}>
                      <td>
                        <Typography as="span" variant="body" className={catStyles.nameText}>
                          {expert.expertName}
                        </Typography>
                      </td>
                      <td>
                        <Typography as="span" variant="mono">
                          {expert.expertId.slice(0, 8)}…
                        </Typography>
                      </td>
                      <td>{expert.email}</td>
                      <td>
                        {expert.defaultCommission !== null ? (
                          <span className="type-numeric">{formatPct(expert.defaultCommission)}</span>
                        ) : (
                          <FinanceStatusBadge tone="warning" label="Not Configured" />
                        )}
                      </td>
                      <td>
                        {expert.individualCommission !== null ? (
                          <span className="type-numeric">{formatPct(expert.individualCommission)}</span>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                      <td>
                        {expert.applicableCommission !== null ? (
                          <strong className="type-numeric">{formatPct(expert.applicableCommission)}</strong>
                        ) : (
                          <FinanceStatusBadge tone="warning" label="Not Configured" />
                        )}
                      </td>
                      <td>
                        <FinanceStatusBadge
                          tone={expert.commissionType === "individual" ? "purple" : "info"}
                          label={expert.commissionType === "individual" ? "Individual" : "Default"}
                        />
                      </td>
                      <td>
                        <FinanceStatusBadge
                          tone={expert.status === "active" ? "success" : "neutral"}
                          label={expert.status === "active" ? "Active" : "Inactive"}
                          showDot
                        />
                      </td>
                      <td>{formatDateTime(expert.lastUpdated)}</td>
                      <td>
                        <div className={catStyles.actionsCell}>
                          <button
                            type="button"
                            className={`${sharedStyles.btnSecondary} ${catStyles.actionBtn} type-body-sm`}
                            onClick={() => openIndividualModal(expert)}
                          >
                            <Edit2 size={14} aria-hidden="true" />
                            Edit Commission
                          </button>
                          {expert.commissionType === "individual" && (
                            <button
                              type="button"
                              className={`${sharedStyles.btnSecondary} ${catStyles.actionBtn} type-body-sm`}
                              onClick={() => {
                                setResetError(null);
                                setResettingExpert(expert);
                              }}
                            >
                              <RotateCcw size={14} aria-hidden="true" />
                              Reset to Default
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <FinancePagination
            page={page}
            totalPages={totalPages}
            totalItems={total}
            shownCount={experts.length}
            itemLabel="experts"
            onPageChange={setPage}
          />
        </div>
      </div>

      {/* Default Commission Modal */}
      <FinanceModal
        isOpen={defaultModalOpen}
        onClose={() => !savingDefault && setDefaultModalOpen(false)}
        title={defaultCommission ? "Update Default Commission" : "Create Default Commission"}
        subtitle="Applies automatically to all approved experts without an individual override. Existing individual overrides remain unchanged."
        footer={
          <>
            <button
              type="button"
              className={`${sharedStyles.btnSecondary} type-button`}
              onClick={() => setDefaultModalOpen(false)}
              disabled={savingDefault}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="default-commission-form"
              className={`${sharedStyles.btnPrimary} type-button`}
              disabled={savingDefault}
            >
              {savingDefault ? "Saving…" : "Save Default Commission"}
            </button>
          </>
        }
      >
        <form id="default-commission-form" onSubmit={handleSaveDefault} className={sharedStyles.formStack}>
          {defaultCommission && (
            <div className={styles.modalSummaryGrid}>
              <div className={styles.modalSummaryItem}>
                <Typography as="span" variant="label">
                  Current Default
                </Typography>
                <Typography as="span" variant="numeric">
                  {formatPct(defaultCommission.percentage)}
                </Typography>
              </div>
              <div className={styles.modalSummaryItem}>
                <Typography as="span" variant="label">
                  Last Updated
                </Typography>
                <Typography as="span" variant="bodySm">
                  {formatDateTime(defaultCommission.updatedAt)}
                </Typography>
              </div>
            </div>
          )}

          <div className={sharedStyles.formGroup}>
            <label htmlFor="default-commission-pct" className={`${sharedStyles.formLabel} type-label`}>
              Default Commission Percentage (0% – 100%)
            </label>
            <input
              id="default-commission-pct"
              type="number"
              step="0.01"
              min="0"
              max="100"
              value={defaultPctInput}
              onChange={(e) => setDefaultPctInput(e.target.value)}
              placeholder="e.g. 15"
              className={`${sharedStyles.formInput} type-input`}
              required
            />
          </div>

          {defaultFormError && (
            <Typography as="p" variant="error" role="alert">
              {defaultFormError}
            </Typography>
          )}
        </form>
      </FinanceModal>

      {/* Individual Commission Modal */}
      <FinanceModal
        isOpen={Boolean(editingExpert)}
        onClose={() => !savingIndividual && setEditingExpert(null)}
        title="Edit Individual Commission"
        subtitle="Set a custom commission override for this expert. Future default updates will not affect this override."
        footer={
          <>
            <button
              type="button"
              className={`${sharedStyles.btnSecondary} type-button`}
              onClick={() => setEditingExpert(null)}
              disabled={savingIndividual}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="individual-commission-form"
              className={`${sharedStyles.btnPrimary} type-button`}
              disabled={savingIndividual}
            >
              {savingIndividual ? "Saving…" : "Save Individual Commission"}
            </button>
          </>
        }
      >
        {editingExpert && (
          <form id="individual-commission-form" onSubmit={handleSaveIndividual} className={sharedStyles.formStack}>
            <div className={styles.modalSummaryGrid}>
              <div className={styles.modalSummaryItem}>
                <Typography as="span" variant="label">
                  Expert Name
                </Typography>
                <Typography as="span" variant="body">
                  {editingExpert.expertName}
                </Typography>
              </div>
              <div className={styles.modalSummaryItem}>
                <Typography as="span" variant="label">
                  Expert ID
                </Typography>
                <Typography as="span" variant="mono">
                  {editingExpert.expertId}
                </Typography>
              </div>
              <div className={styles.modalSummaryItem}>
                <Typography as="span" variant="label">
                  Current Applicable
                </Typography>
                <Typography as="span" variant="numeric">
                  {formatPct(editingExpert.applicableCommission)} ({editingExpert.commissionType === "individual" ? "Individual" : "Default"})
                </Typography>
              </div>
              <div className={styles.modalSummaryItem}>
                <Typography as="span" variant="label">
                  Platform Default
                </Typography>
                <Typography as="span" variant="numeric">
                  {formatPct(editingExpert.defaultCommission)}
                </Typography>
              </div>
            </div>

            <div className={sharedStyles.formGroup}>
              <label htmlFor="individual-commission-pct" className={`${sharedStyles.formLabel} type-label`}>
                New Individual Commission Percentage (0% – 100%)
              </label>
              <input
                id="individual-commission-pct"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={individualPctInput}
                onChange={(e) => setIndividualPctInput(e.target.value)}
                placeholder="e.g. 10"
                className={`${sharedStyles.formInput} type-input`}
                required
              />
            </div>

            {individualFormError && (
              <Typography as="p" variant="error" role="alert">
                {individualFormError}
              </Typography>
            )}
          </form>
        )}
      </FinanceModal>

      {/* Reset to Default Confirmation Modal */}
      <FinanceModal
        isOpen={Boolean(resettingExpert)}
        onClose={() => !resetting && setResettingExpert(null)}
        title="Reset Commission to Default"
        subtitle="Remove this expert's individual override so they inherit the current platform-wide default commission."
        footer={
          <>
            <button
              type="button"
              className={`${sharedStyles.btnSecondary} type-button`}
              onClick={() => setResettingExpert(null)}
              disabled={resetting}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${sharedStyles.btnDanger} type-button`}
              onClick={() => void handleConfirmReset()}
              disabled={resetting || resettingExpert?.defaultCommission === null}
            >
              {resetting ? "Resetting…" : "Confirm Reset"}
            </button>
          </>
        }
      >
        {resettingExpert && (
          <div className={sharedStyles.formStack}>
            <div className={styles.modalSummaryGrid}>
              <div className={styles.modalSummaryItem}>
                <Typography as="span" variant="label">
                  Current Individual
                </Typography>
                <Typography as="span" variant="numeric">
                  {formatPct(resettingExpert.individualCommission)}
                </Typography>
              </div>
              <div className={styles.modalSummaryItem}>
                <Typography as="span" variant="label">
                  Platform Default
                </Typography>
                <Typography as="span" variant="numeric">
                  {formatPct(resettingExpert.defaultCommission)}
                </Typography>
              </div>
              <div className={styles.modalSummaryItem}>
                <Typography as="span" variant="label">
                  Applicable After Reset
                </Typography>
                <Typography as="span" variant="numeric">
                  {formatPct(resettingExpert.defaultCommission)}
                </Typography>
              </div>
            </div>

            {resettingExpert.defaultCommission === null && (
              <Typography as="p" variant="error" role="alert">
                Cannot reset because no platform-wide default commission is currently configured.
              </Typography>
            )}

            {resetError && (
              <Typography as="p" variant="error" role="alert">
                {resetError}
              </Typography>
            )}
          </div>
        )}
      </FinanceModal>

      {/* Commission Audit History Modal */}
      <FinanceModal
        isOpen={auditOpen}
        onClose={() => setAuditOpen(false)}
        title="Commission Audit History"
        subtitle={
          auditTargetExpert
            ? `Effective commission history for ${auditTargetExpert.expertName} (includes global default changes).`
            : "Immutable audit trail of all default and individual commission changes."
        }
        size="lg"
        footer={
          <button
            type="button"
            className={`${sharedStyles.btnSecondary} type-button`}
            onClick={() => setAuditOpen(false)}
          >
            Close
          </button>
        }
      >
        {auditLoading ? (
          <Typography as="p" variant="body">
            Loading audit history…
          </Typography>
        ) : auditError ? (
          <Typography as="p" variant="error" role="alert">
            {auditError}
          </Typography>
        ) : auditLogs.length === 0 ? (
          <Typography as="p" variant="body">
            No commission audit entries recorded yet.
          </Typography>
        ) : (
          <div className={styles.auditList}>
            {auditLogs.map((log) => (
              <div key={log.id} className={styles.auditItem}>
                <div className={styles.auditItemTop}>
                  <div className={styles.defaultBannerMeta}>
                    <FinanceStatusBadge
                      tone={log.scope === "default" ? "info" : "purple"}
                      label={log.scope === "default" ? "Global Default" : log.expertName || "Individual"}
                    />
                    <FinanceStatusBadge
                      tone={log.action === "reset" ? "warning" : "success"}
                      label={log.action.toUpperCase()}
                    />
                  </div>
                  <Typography as="span" variant="caption">
                    {formatDateTime(log.createdAt)} · {log.actorName}
                  </Typography>
                </div>
                <Typography as="p" variant="bodySm">
                  {log.previousPercentage !== null ? formatPct(log.previousPercentage) : "None"} →{" "}
                  <strong>{formatPct(log.updatedPercentage)}</strong>
                  {log.notes ? ` · ${log.notes}` : ""}
                </Typography>
              </div>
            ))}
          </div>
        )}
      </FinanceModal>
    </section>
  );
}
