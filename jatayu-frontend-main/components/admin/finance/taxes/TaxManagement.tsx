"use client";

import { useCallback, useEffect, useState } from "react";
import { Edit2, History, Plus, Search, Trash2 } from "lucide-react";
import Typography from "@/components/ui/Typography";
import FinancePageHeader from "@/components/admin/finance/shared/FinancePageHeader";
import { FinanceModal } from "@/components/admin/finance/shared/FinanceModal";
import FinancePagination from "@/components/admin/finance/shared/FinancePagination";
import FinanceStatusBadge from "@/components/admin/finance/shared/FinanceStatusBadge";
import sharedStyles from "@/components/admin/finance/shared/FinanceShared.module.css";
import catStyles from "@/components/admin/categories/CategoryManagement.module.css";
import commStyles from "@/components/admin/finance/commissions/CommissionManagement.module.css";
import { ADMIN_FINANCE_HREF } from "@/lib/adminDashboard";
import { ApiError } from "@/lib/api";
import {
  createAdminTax,
  deleteAdminTax,
  getAdminTaxCategories,
  getAdminTaxes,
  getTaxAuditLogs,
  toggleAdminTaxStatus,
  updateAdminTax,
  type TaxAuditLogEntry,
  type TaxCategoryOption,
  type TaxRecord,
  type TaxStatus,
} from "@/lib/taxesApi";

const PAGE_LIMIT = 10;

function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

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
  if (val === null || val === undefined) return "—";
  const num = Number(val);
  if (!Number.isFinite(num)) return "—";
  return `${Number.isInteger(num) ? num : num.toFixed(2).replace(/\.?0+$/, "")}%`;
}

export default function TaxManagement() {
  const [taxes, setTaxes] = useState<TaxRecord[]>([]);
  const [categories, setCategories] = useState<TaxCategoryOption[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TaxStatus>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingTax, setEditingTax] = useState<TaxRecord | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [percentageInput, setPercentageInput] = useState("");
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [statusInput, setStatusInput] = useState<TaxStatus>("active");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Enable / Disable confirmation modal
  const [togglingTax, setTogglingTax] = useState<TaxRecord | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  // Delete confirmation modal
  const [deletingTax, setDeletingTax] = useState<TaxRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Audit history modal
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<TaxAuditLogEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const loadTaxes = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [taxesRes, catsRes] = await Promise.all([
        getAdminTaxes({
          search: appliedSearch,
          status: statusFilter,
          categoryId: categoryFilter,
          page,
          limit: PAGE_LIMIT,
        }),
        getAdminTaxCategories(),
      ]);
      setTaxes(taxesRes.taxes);
      setTotal(taxesRes.total);
      setTotalPages(taxesRes.totalPages);
      setCategories(catsRes.categories);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load tax configurations.");
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, statusFilter, categoryFilter, page]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTaxes();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadTaxes]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const openCreateModal = () => {
    setEditingTax(null);
    setNameInput("");
    setPercentageInput("");
    setSelectedCategoryIds([]);
    setStatusInput("active");
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (tax: TaxRecord) => {
    setEditingTax(tax);
    setNameInput(tax.name);
    setPercentageInput(String(tax.percentage));
    setSelectedCategoryIds(tax.applicableSessionTypeIds);
    setStatusInput(tax.status);
    setFormError(null);
    setFormOpen(true);
  };

  const toggleCategorySelection = (id: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSaveTax = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      setFormError("Tax name is required.");
      return;
    }
    const pct = Number(percentageInput.trim());
    if (!percentageInput.trim() || !Number.isFinite(pct) || pct <= 0 || pct > 100) {
      setFormError("Tax percentage must be greater than 0 and at most 100.");
      return;
    }
    if (selectedCategoryIds.length === 0) {
      setFormError("Select at least one applicable session type category.");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const roundedPct = Math.round(pct * 100) / 100;
      if (editingTax) {
        const res = await updateAdminTax(editingTax.id, {
          name: trimmedName,
          percentage: roundedPct,
          applicableSessionTypeIds: selectedCategoryIds,
        });
        setFeedback(res.message);
      } else {
        const res = await createAdminTax({
          name: trimmedName,
          percentage: roundedPct,
          applicableSessionTypeIds: selectedCategoryIds,
          status: statusInput,
        });
        setFeedback(res.message);
      }
      setFormOpen(false);
      await loadTaxes();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Unable to save tax configuration.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmToggle = async () => {
    if (!togglingTax) return;
    const nextStatus: TaxStatus = togglingTax.status === "active" ? "inactive" : "active";
    setToggling(true);
    setToggleError(null);
    try {
      const res = await toggleAdminTaxStatus(togglingTax.id, nextStatus);
      setFeedback(res.message);
      setTogglingTax(null);
      await loadTaxes();
    } catch (err) {
      setToggleError(err instanceof ApiError ? err.message : "Unable to update tax status.");
    } finally {
      setToggling(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTax) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await deleteAdminTax(deletingTax.id);
      setFeedback(res.message);
      setDeletingTax(null);
      await loadTaxes();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Unable to delete tax configuration.");
    } finally {
      setDeleting(false);
    }
  };

  const openAuditHistory = async (taxId?: string) => {
    setAuditOpen(true);
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await getTaxAuditLogs({ taxConfigId: taxId, limit: 50 });
      setAuditLogs(res.logs);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : "Failed to load tax audit logs.");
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
            { label: "Tax Management" },
          ]}
          title="Tax"
          titleAccent="Management"
          accentPosition="end"
          subtitle="Configure session-type tax rates applied dynamically at booking and checkout."
          actions={
            <>
              <button
                type="button"
                className={`${sharedStyles.btnSecondary} type-button`}
                onClick={() => void openAuditHistory()}
              >
                <History size={16} aria-hidden="true" />
                Audit History
              </button>
              <button
                type="button"
                className={`${sharedStyles.btnPrimary} type-button`}
                onClick={openCreateModal}
              >
                <Plus size={16} aria-hidden="true" />
                Create Tax
              </button>
            </>
          }
        />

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

        <div className={catStyles.controlsBar} role="search" aria-label="Filter taxes">
          <div className={catStyles.searchWrap}>
            <Search size={16} className={catStyles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by tax name..."
              className={`${catStyles.searchInput} type-body`}
              aria-label="Search taxes"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className={`${commStyles.filterSelect} type-body-sm`}
            aria-label="Filter by applicable category"
          >
            <option value="all">All Session Types</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "all" | TaxStatus);
              setPage(1);
            }}
            className={`${commStyles.filterSelect} type-body-sm`}
            aria-label="Filter by status"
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
                  <th>Tax Name</th>
                  <th>Tax Percentage</th>
                  <th>Applicable Category</th>
                  <th>Status</th>
                  <th>Created Date</th>
                  <th>Last Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className={catStyles.emptyStateCell}>
                      <Typography as="p" variant="body">
                        Loading tax configurations…
                      </Typography>
                    </td>
                  </tr>
                ) : taxes.length === 0 ? (
                  <tr>
                    <td colSpan={7} className={catStyles.emptyStateCell}>
                      <Typography as="p" variant="body">
                        No tax configurations found.
                      </Typography>
                    </td>
                  </tr>
                ) : (
                  taxes.map((tax) => {
                    const visibleCats = tax.applicableCategories.slice(0, 3);
                    const overflowCount = Math.max(0, tax.applicableCategories.length - 3);
                    return (
                      <tr key={tax.id}>
                        <td>
                          <Typography as="span" variant="body" className={catStyles.nameText}>
                            {tax.name}
                          </Typography>
                        </td>
                        <td>
                          <strong className="type-numeric">{formatPct(tax.percentage)}</strong>
                        </td>
                        <td>
                          <div className={commStyles.categoryChips}>
                            {visibleCats.map((cat) => (
                              <span key={cat.id} className={`${commStyles.categoryChip} type-caption`}>
                                {cat.name}
                              </span>
                            ))}
                            {overflowCount > 0 && (
                              <span className={`${commStyles.categoryChip} type-caption`}>
                                +{overflowCount} more
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <FinanceStatusBadge
                            tone={tax.status === "active" ? "success" : "neutral"}
                            label={tax.status === "active" ? "Active" : "Inactive"}
                            showDot
                          />
                        </td>
                        <td>{formatDate(tax.createdAt)}</td>
                        <td>{formatDate(tax.updatedAt)}</td>
                        <td>
                          <div className={catStyles.actionsCell}>
                            <button
                              type="button"
                              className={`${sharedStyles.btnSecondary} ${catStyles.actionBtn} type-body-sm`}
                              onClick={() => openEditModal(tax)}
                            >
                              <Edit2 size={14} aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              className={`${sharedStyles.btnSecondary} ${catStyles.actionBtn} type-body-sm`}
                              onClick={() => {
                                setToggleError(null);
                                setTogglingTax(tax);
                              }}
                            >
                              {tax.status === "active" ? "Disable" : "Enable"}
                            </button>
                            <button
                              type="button"
                              className={`${sharedStyles.btnDanger} ${catStyles.actionBtn} type-body-sm`}
                              onClick={() => {
                                setDeleteError(null);
                                setDeletingTax(tax);
                              }}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <FinancePagination
            page={page}
            totalPages={totalPages}
            totalItems={total}
            shownCount={taxes.length}
            itemLabel="taxes"
            onPageChange={setPage}
          />
        </div>
      </div>

      {/* Create / Edit Tax Modal */}
      <FinanceModal
        isOpen={formOpen}
        onClose={() => !submitting && setFormOpen(false)}
        title={editingTax ? "Edit Tax Configuration" : "Create Tax Configuration"}
        subtitle="At most one active tax configuration may apply to a given session type."
        footer={
          <>
            <button
              type="button"
              className={`${sharedStyles.btnSecondary} type-button`}
              onClick={() => setFormOpen(false)}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="tax-config-form"
              className={`${sharedStyles.btnPrimary} type-button`}
              disabled={submitting}
            >
              {submitting ? "Saving…" : editingTax ? "Save Changes" : "Create Tax"}
            </button>
          </>
        }
      >
        <form id="tax-config-form" onSubmit={handleSaveTax} className={sharedStyles.formStack}>
          <div className={sharedStyles.formGroup}>
            <label htmlFor="tax-name-input" className={`${sharedStyles.formLabel} type-label`}>
              Tax Name
            </label>
            <input
              id="tax-name-input"
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. GST"
              className={`${sharedStyles.formInput} type-input`}
              required
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="tax-pct-input" className={`${sharedStyles.formLabel} type-label`}>
              Tax Percentage (&gt; 0% and &le; 100%)
            </label>
            <input
              id="tax-pct-input"
              type="number"
              step="0.01"
              min="0.01"
              max="100"
              value={percentageInput}
              onChange={(e) => setPercentageInput(e.target.value)}
              placeholder="e.g. 18"
              className={`${sharedStyles.formInput} type-input`}
              required
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <span className={`${sharedStyles.formLabel} type-label`}>Applicable Session Type Categories</span>
            {categories.length === 0 ? (
              <Typography as="p" variant="bodySm">
                No session types available. Create a session type first.
              </Typography>
            ) : (
              <div className={commStyles.multiSelectGrid}>
                {categories.map((cat) => {
                  const selected = selectedCategoryIds.includes(cat.id);
                  return (
                    <label
                      key={cat.id}
                      className={`${commStyles.multiSelectOption} ${selected ? commStyles.multiSelectOptionSelected : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleCategorySelection(cat.id)}
                      />
                      <span className="type-body-sm">{cat.name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {!editingTax && (
            <div className={sharedStyles.formGroup}>
              <label htmlFor="tax-status-input" className={`${sharedStyles.formLabel} type-label`}>
                Initial Status
              </label>
              <select
                id="tax-status-input"
                value={statusInput}
                onChange={(e) => setStatusInput(e.target.value as TaxStatus)}
                className={`${sharedStyles.formSelect} type-input`}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          )}

          {formError && (
            <Typography as="p" variant="error" role="alert">
              {formError}
            </Typography>
          )}
        </form>
      </FinanceModal>

      {/* Enable / Disable Confirmation Modal */}
      <FinanceModal
        isOpen={Boolean(togglingTax)}
        onClose={() => !toggling && setTogglingTax(null)}
        title={togglingTax?.status === "active" ? "Disable Tax Configuration" : "Enable Tax Configuration"}
        subtitle={
          togglingTax?.status === "active"
            ? "Disabling this tax stops it from applying to future bookings. Historical booking snapshots remain unchanged."
            : "Enabling this tax makes it active for future bookings in its mapped session types."
        }
        footer={
          <>
            <button
              type="button"
              className={`${sharedStyles.btnSecondary} type-button`}
              onClick={() => setTogglingTax(null)}
              disabled={toggling}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${togglingTax?.status === "active" ? sharedStyles.btnDanger : sharedStyles.btnPrimary} type-button`}
              onClick={() => void handleConfirmToggle()}
              disabled={toggling}
            >
              {toggling
                ? "Updating…"
                : togglingTax?.status === "active"
                  ? "Confirm Disable"
                  : "Confirm Enable"}
            </button>
          </>
        }
      >
        {togglingTax && (
          <div className={sharedStyles.formStack}>
            <Typography as="p" variant="body">
              Are you sure you want to {togglingTax.status === "active" ? "disable" : "enable"}{" "}
              <strong>{togglingTax.name}</strong> ({formatPct(togglingTax.percentage)})?
            </Typography>
            {toggleError && (
              <Typography as="p" variant="error" role="alert">
                {toggleError}
              </Typography>
            )}
          </div>
        )}
      </FinanceModal>

      {/* Delete Confirmation Modal */}
      <FinanceModal
        isOpen={Boolean(deletingTax)}
        onClose={() => !deleting && setDeletingTax(null)}
        title="Delete Tax Configuration"
        subtitle="Unused tax configurations can be soft-deleted. Taxes referenced by historical bookings cannot be deleted."
        footer={
          <>
            <button
              type="button"
              className={`${sharedStyles.btnSecondary} type-button`}
              onClick={() => setDeletingTax(null)}
              disabled={deleting}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${sharedStyles.btnDanger} type-button`}
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Confirm Delete"}
            </button>
          </>
        }
      >
        {deletingTax && (
          <div className={sharedStyles.formStack}>
            <Typography as="p" variant="body">
              Delete <strong>{deletingTax.name}</strong> ({formatPct(deletingTax.percentage)})?
            </Typography>
            {deleteError && (
              <Typography as="p" variant="error" role="alert">
                {deleteError}
              </Typography>
            )}
          </div>
        )}
      </FinanceModal>

      {/* Tax Audit History Modal */}
      <FinanceModal
        isOpen={auditOpen}
        onClose={() => setAuditOpen(false)}
        title="Tax Audit History"
        subtitle="Immutable audit trail of all tax configuration and status changes."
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
            No tax audit entries recorded yet.
          </Typography>
        ) : (
          <div className={commStyles.auditList}>
            {auditLogs.map((log) => (
              <div key={log.id} className={commStyles.auditItem}>
                <div className={commStyles.auditItemTop}>
                  <div className={commStyles.defaultBannerMeta}>
                    <Typography as="span" variant="body" className={catStyles.nameText}>
                      {log.taxName}
                    </Typography>
                    <FinanceStatusBadge
                      tone={log.action === "deleted" || log.action === "disabled" ? "warning" : "success"}
                      label={log.action.toUpperCase()}
                    />
                  </div>
                  <Typography as="span" variant="caption">
                    {formatDateTime(log.createdAt)} · {log.actorName}
                  </Typography>
                </div>
                <Typography as="p" variant="bodySm">
                  Rate: {log.previousPercentage !== null ? formatPct(log.previousPercentage) : "—"} →{" "}
                  <strong>{log.updatedPercentage !== null ? formatPct(log.updatedPercentage) : "Deleted"}</strong>
                  {log.updatedStatus ? ` · Status: ${log.updatedStatus}` : ""}
                </Typography>
              </div>
            ))}
          </div>
        )}
      </FinanceModal>
    </section>
  );
}
