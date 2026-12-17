"use client";

import { useCallback, useEffect, useState } from "react";
import { Edit2, Eye, Plus, Search, Trash2, Wand2 } from "lucide-react";
import Typography from "@/components/ui/Typography";
import FinancePageHeader from "@/components/admin/finance/shared/FinancePageHeader";
import { FinanceModal } from "@/components/admin/finance/shared/FinanceModal";
import FinancePagination from "@/components/admin/finance/shared/FinancePagination";
import FinanceStatusBadge, { type FinanceBadgeTone } from "@/components/admin/finance/shared/FinanceStatusBadge";
import sharedStyles from "@/components/admin/finance/shared/FinanceShared.module.css";
import { ApiError } from "@/lib/api";
import {
  createAdminDiscount,
  deleteAdminDiscount,
  getAdminDiscountDetail,
  getAdminDiscountFormOptions,
  getAdminDiscounts,
  toggleAdminDiscountStatus,
  updateAdminDiscount,
  type ApplicableServiceItem,
  type DiscountAuditLogEntry,
  type DiscountCalculationType,
  type DiscountFormOptions,
  type DiscountRecord,
  type DiscountScope,
  type DiscountStatus,
} from "@/lib/discountsApi";
import styles from "./DiscountManagement.module.css";

const PAGE_LIMIT = 10;

const SCOPE_LABELS: Record<DiscountScope, string> = {
  overall: "Overall Platform",
  category: "Category",
  session: "Session",
  expert: "Expert",
  product: "Product / Service",
};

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

function toDatetimeLocalValue(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultStartLocal(): string {
  return toDatetimeLocalValue(new Date().toISOString());
}

function defaultEndLocal(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return toDatetimeLocalValue(d.toISOString());
}

function getStatusTone(effectiveStatus: string): FinanceBadgeTone {
  if (effectiveStatus === "active") return "success";
  if (effectiveStatus === "expired") return "danger";
  return "neutral";
}

function getStatusLabel(effectiveStatus: string): string {
  if (effectiveStatus === "active") return "Active";
  if (effectiveStatus === "expired") return "Expired";
  return "Inactive";
}

function generateRandomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "JAT";
  for (let i = 0; i < 6; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export default function DiscountManagement() {
  const [discounts, setDiscounts] = useState<DiscountRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [creatorFilter, setCreatorFilter] = useState("all");
  const [validityFilter, setValidityFilter] = useState("all");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [options, setOptions] = useState<DiscountFormOptions>({
    categories: [],
    experts: [],
    sessionTypes: [],
  });

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState<DiscountRecord | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [descriptionInput, setDescriptionInput] = useState("");
  const [discountTypeInput, setDiscountTypeInput] = useState<DiscountCalculationType>("percentage");
  const [discountValueInput, setDiscountValueInput] = useState("");
  const [scopeInput, setScopeInput] = useState<DiscountScope>("overall");
  const [categoryIdsInput, setCategoryIdsInput] = useState<string[]>([]);
  const [sessionTypesInput, setSessionTypesInput] = useState<string[]>([]);
  const [expertIdsInput, setExpertIdsInput] = useState<string[]>([]);
  const [servicesInput, setServicesInput] = useState<ApplicableServiceItem[]>([]);
  const [startDateInput, setStartDateInput] = useState(defaultStartLocal);
  const [endDateInput, setEndDateInput] = useState(defaultEndLocal);
  const [usageLimitInput, setUsageLimitInput] = useState("");
  const [perUserLimitInput, setPerUserLimitInput] = useState("");
  const [statusInput, setStatusInput] = useState<DiscountStatus>("active");
  const [allowExpertOverrideInput, setAllowExpertOverrideInput] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // View details modal state
  const [viewingDiscount, setViewingDiscount] = useState<DiscountRecord | null>(null);
  const [viewingAuditLogs, setViewingAuditLogs] = useState<DiscountAuditLogEntry[]>([]);
  const [viewingLoading, setViewingLoading] = useState(false);

  // Delete modal state
  const [deletingDiscount, setDeletingDiscount] = useState<DiscountRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadDiscounts = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getAdminDiscounts({
        search: appliedSearch,
        scope: scopeFilter,
        status: statusFilter,
        createdByRole: creatorFilter,
        validity: validityFilter,
        page,
        limit: PAGE_LIMIT,
      });
      setDiscounts(res.discounts);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load discounts.");
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, scopeFilter, statusFilter, creatorFilter, validityFilter, page]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadDiscounts();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadDiscounts]);

  useEffect(() => {
    getAdminDiscountFormOptions()
      .then((res) => setOptions(res))
      .catch(() => null);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const formatApplicableTo = (discount: DiscountRecord): string => {
    if (discount.scope === "overall") {
      return discount.createdByRole === "expert"
        ? `All ${discount.createdByName} Services`
        : "All Platform";
    }
    if (discount.scope === "category") {
      const names =
        discount.applicableCategories?.map((c) => c.name) || discount.applicableCategoryIds;
      if (!names.length) return "Selected Categories";
      return names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
    }
    if (discount.scope === "session") {
      const labels = discount.applicableSessionTypes.map(
        (id) => options.sessionTypes.find((st) => st.id === id)?.label || id,
      );
      return labels.length ? labels.join(", ") : "Selected Sessions";
    }
    if (discount.scope === "expert") {
      const names = discount.applicableExperts?.map((e) => e.fullName) || discount.applicableExpertIds;
      if (!names.length) return "Selected Experts";
      return names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
    }
    if (discount.scope === "product") {
      const count = discount.applicableServices.length;
      if (count === 1) {
        const svc = discount.applicableServices[0];
        const stLabel = options.sessionTypes.find((st) => st.id === svc.consultationType)?.label || svc.consultationType;
        return stLabel;
      }
      return `${count} Services`;
    }
    return "—";
  };

  const openCreateModal = () => {
    setEditingDiscount(null);
    setNameInput("");
    setCodeInput("");
    setDescriptionInput("");
    setDiscountTypeInput("percentage");
    setDiscountValueInput("");
    setScopeInput("overall");
    setCategoryIdsInput([]);
    setSessionTypesInput([]);
    setExpertIdsInput([]);
    setServicesInput([]);
    setStartDateInput(defaultStartLocal());
    setEndDateInput(defaultEndLocal());
    setUsageLimitInput("");
    setPerUserLimitInput("");
    setStatusInput("active");
    setAllowExpertOverrideInput(false);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (discount: DiscountRecord) => {
    setEditingDiscount(discount);
    setNameInput(discount.name);
    setCodeInput(discount.code || "");
    setDescriptionInput(discount.description || "");
    setDiscountTypeInput(discount.discountType);
    setDiscountValueInput(String(discount.discountValue));
    setScopeInput(discount.scope);
    setCategoryIdsInput(discount.applicableCategoryIds || []);
    setSessionTypesInput(discount.applicableSessionTypes || []);
    setExpertIdsInput(discount.applicableExpertIds || []);
    setServicesInput(discount.applicableServices || []);
    setStartDateInput(toDatetimeLocalValue(discount.startDate));
    setEndDateInput(toDatetimeLocalValue(discount.endDate));
    setUsageLimitInput(discount.usageLimit !== null ? String(discount.usageLimit) : "");
    setPerUserLimitInput(discount.perUserLimit !== null ? String(discount.perUserLimit) : "");
    setStatusInput(discount.status);
    setAllowExpertOverrideInput(
      discount.createdByRole === "admin" ? Boolean(discount.allowExpertDiscountOverride) : false,
    );
    setFormError(null);
    setFormOpen(true);
  };

  const handleScopeChange = (nextScope: DiscountScope) => {
    setScopeInput(nextScope);
    if (nextScope !== "category") setCategoryIdsInput([]);
    if (nextScope !== "session") setSessionTypesInput([]);
    if (nextScope !== "expert") setExpertIdsInput([]);
    if (nextScope !== "product") setServicesInput([]);
  };

  const handleOpenView = async (discount: DiscountRecord) => {
    setViewingDiscount(discount);
    setViewingAuditLogs([]);
    setViewingLoading(true);
    try {
      const res = await getAdminDiscountDetail(discount.id);
      setViewingDiscount(res.discount);
      setViewingAuditLogs(res.auditLogs || []);
    } catch {
      // Keep list record visible if detail fails
    } finally {
      setViewingLoading(false);
    }
  };

  const toggleIdInList = (list: string[], id: string): string[] =>
    list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

  const toggleServiceItem = (expertId: string, consultationType: string) => {
    setServicesInput((prev) => {
      const exists = prev.some((s) => s.expertId === expertId && s.consultationType === consultationType);
      return exists
        ? prev.filter((s) => !(s.expertId === expertId && s.consultationType === consultationType))
        : [...prev, { expertId, consultationType }];
    });
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!nameInput.trim()) {
      setFormError("Discount name is required.");
      return;
    }
    const numericVal = Number(discountValueInput);
    if (!Number.isFinite(numericVal) || numericVal <= 0) {
      setFormError("Discount value must be greater than 0.");
      return;
    }
    if (discountTypeInput === "percentage" && numericVal > 100) {
      setFormError("Percentage discount cannot exceed 100%.");
      return;
    }
    if (!startDateInput || !endDateInput || new Date(endDateInput) <= new Date(startDateInput)) {
      setFormError("End date & time must be after start date & time.");
      return;
    }

    const payload = {
      name: nameInput.trim(),
      code: codeInput.trim() || null,
      description: descriptionInput.trim() || null,
      discountType: discountTypeInput,
      discountValue: numericVal,
      scope: scopeInput,
      applicableCategoryIds: scopeInput === "category" ? categoryIdsInput : [],
      applicableSessionTypes: scopeInput === "session" ? sessionTypesInput : [],
      applicableExpertIds: scopeInput === "expert" ? expertIdsInput : [],
      applicableServices: scopeInput === "product" ? servicesInput : [],
      startDate: new Date(startDateInput).toISOString(),
      endDate: new Date(endDateInput).toISOString(),
      usageLimit: usageLimitInput.trim() ? Number(usageLimitInput) : null,
      perUserLimit: perUserLimitInput.trim() ? Number(perUserLimitInput) : null,
      status: statusInput,
      ...(editingDiscount?.createdByRole === "expert"
        ? {}
        : { allowExpertDiscountOverride: allowExpertOverrideInput }),
    };

    setSubmitting(true);
    try {
      if (editingDiscount) {
        const res = await updateAdminDiscount(editingDiscount.id, payload);
        setFeedback(res.message);
      } else {
        const res = await createAdminDiscount(payload);
        setFeedback(res.message);
      }
      setFormOpen(false);
      await loadDiscounts();
    } catch (err) {
      setFormError(err instanceof ApiError || err instanceof Error ? err.message : "Unable to save discount.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (discount: DiscountRecord) => {
    const nextStatus: DiscountStatus = discount.status === "active" ? "inactive" : "active";
    setTogglingId(discount.id);
    setLoadError(null);
    try {
      const res = await toggleAdminDiscountStatus(discount.id, nextStatus);
      setFeedback(res.message);
      await loadDiscounts();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unable to update status.");
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingDiscount) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await deleteAdminDiscount(deletingDiscount.id);
      setFeedback(res.message);
      setDeletingDiscount(null);
      await loadDiscounts();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Unable to delete discount.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className={styles.dashboard}>
      <div className={`container ${styles.dashboardInner}`}>
        <FinancePageHeader
          titleAccent="Management"
          title="Discount"
          accentPosition="end"
          subtitle="Create, monitor, and govern platform-wide and expert-created promotional discounts."
          actions={
            <button
              type="button"
              className={`${sharedStyles.btnPrimary} type-button`}
              onClick={openCreateModal}
            >
              <Plus size={16} aria-hidden="true" />
              Create Discount
            </button>
          }
        />

        {feedback && (
          <div className={sharedStyles.feedbackOk} role="status">
            <Typography variant="bodySm" as="span">{feedback}</Typography>
          </div>
        )}

        {loadError && (
          <div className={sharedStyles.feedbackErr} role="alert">
            <Typography variant="bodySm" as="span">{loadError}</Typography>
          </div>
        )}

        <div className={styles.controlsBar} role="search" aria-label="Filter discounts">
          <div className={styles.searchWrap}>
            <Search size={16} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              className={`${styles.searchInput} type-body`}
              placeholder="Search by discount name, code, or creator..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search discounts"
            />
          </div>

          <select
            className={`${styles.filterSelect} type-body-sm`}
            value={scopeFilter}
            onChange={(e) => { setScopeFilter(e.target.value); setPage(1); }}
            aria-label="Filter by discount scope"
          >
            <option value="all">All Scopes</option>
            <option value="overall">Overall</option>
            <option value="category">Category</option>
            <option value="session">Session</option>
            <option value="expert">Expert</option>
            <option value="product">Product / Service</option>
          </select>

          <select
            className={`${styles.filterSelect} type-body-sm`}
            value={creatorFilter}
            onChange={(e) => { setCreatorFilter(e.target.value); setPage(1); }}
            aria-label="Filter by creator"
          >
            <option value="all">All Creators</option>
            <option value="admin">Admin</option>
            <option value="expert">Expert</option>
          </select>

          <select
            className={`${styles.filterSelect} type-body-sm`}
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            aria-label="Filter by status"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="expired">Expired</option>
          </select>

          <select
            className={`${styles.filterSelect} type-body-sm`}
            value={validityFilter}
            onChange={(e) => { setValidityFilter(e.target.value); setPage(1); }}
            aria-label="Filter by validity"
          >
            <option value="all">All Validity</option>
            <option value="running">Currently Running</option>
            <option value="scheduled">Scheduled (Future)</option>
            <option value="expired">Expired</option>
          </select>
        </div>

        <div className={styles.tableCard}>
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th><Typography variant="label" as="span">Discount Name</Typography></th>
                  <th><Typography variant="label" as="span">Discount Code</Typography></th>
                  <th><Typography variant="label" as="span">Discount Scope</Typography></th>
                  <th><Typography variant="label" as="span">Discount Value</Typography></th>
                  <th><Typography variant="label" as="span">Applicable To</Typography></th>
                  <th><Typography variant="label" as="span">Created By</Typography></th>
                  <th><Typography variant="label" as="span">Start Date</Typography></th>
                  <th><Typography variant="label" as="span">End Date</Typography></th>
                  <th><Typography variant="label" as="span">Status</Typography></th>
                  <th><Typography variant="label" as="span">Actions</Typography></th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={10}>
                      <div className={styles.emptyState}>
                        <Typography variant="bodySm" as="p">Loading discounts...</Typography>
                      </div>
                    </td>
                  </tr>
                ) : discounts.length === 0 ? (
                  <tr>
                    <td colSpan={10}>
                      <div className={styles.emptyState}>
                        <Typography variant="sectionTitle" as="p">No discounts found</Typography>
                        <Typography variant="bodySm" as="p" className={styles.subMeta}>
                          Create a new discount or adjust your search and filters.
                        </Typography>
                      </div>
                    </td>
                  </tr>
                ) : (
                  discounts.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <div className={styles.nameCell}>
                          <Typography variant="bodySm" as="span" className={styles.nameText}>
                            <strong>{d.name}</strong>
                          </Typography>
                          <Typography variant="caption" as="span" className={styles.subMeta}>
                            Used: {d.usageCount}{d.usageLimit ? ` / ${d.usageLimit}` : " (Unlimited)"}
                          </Typography>
                        </div>
                      </td>
                      <td>
                        {d.code ? (
                          <span className={styles.codePill}>
                            <Typography variant="mono" as="span">{d.code}</Typography>
                          </span>
                        ) : (
                          <Typography variant="caption" as="span" className={styles.subMeta}>Automatic</Typography>
                        )}
                      </td>
                      <td>
                        <Typography variant="bodySm" as="span">{SCOPE_LABELS[d.scope] || d.scope}</Typography>
                      </td>
                      <td>
                        <Typography variant="numeric" as="span">
                          {d.discountType === "percentage" ? `${d.discountValue}%` : `₹${d.discountValue}`}
                        </Typography>
                      </td>
                      <td>
                        <Typography variant="bodySm" as="span">{formatApplicableTo(d)}</Typography>
                      </td>
                      <td>
                        <div className={styles.creatorCell}>
                          <Typography variant="bodySm" as="span">{d.createdByName}</Typography>
                          <Typography variant="caption" as="span" className={styles.subMeta}>
                            {d.createdByRole === "admin" ? "Admin" : "Expert"}
                          </Typography>
                        </div>
                      </td>
                      <td>
                        <Typography variant="caption" as="span">{formatDateTime(d.startDate)}</Typography>
                      </td>
                      <td>
                        <Typography variant="caption" as="span">{formatDateTime(d.endDate)}</Typography>
                      </td>
                      <td>
                        <FinanceStatusBadge
                          label={getStatusLabel(d.effectiveStatus)}
                          tone={getStatusTone(d.effectiveStatus)}
                        />
                      </td>
                      <td>
                        <div className={styles.actionsCell}>
                          <button
                            type="button"
                            className={styles.iconActionBtn}
                            title="View details"
                            aria-label={`View ${d.name}`}
                            onClick={() => void handleOpenView(d)}
                          >
                            <Eye size={14} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className={styles.iconActionBtn}
                            title="Edit discount"
                            aria-label={`Edit ${d.name}`}
                            onClick={() => openEditModal(d)}
                          >
                            <Edit2 size={14} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className={styles.toggleBtn}
                            disabled={togglingId === d.id || d.effectiveStatus === "expired"}
                            onClick={() => void handleToggleStatus(d)}
                          >
                            <Typography variant="caption" as="span">
                              {d.status === "active" ? "Disable" : "Enable"}
                            </Typography>
                          </button>
                          <button
                            type="button"
                            className={`${styles.iconActionBtn} ${styles.iconActionBtnDanger}`}
                            title="Delete discount"
                            aria-label={`Delete ${d.name}`}
                            onClick={() => { setDeleteError(null); setDeletingDiscount(d); }}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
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
            shownCount={discounts.length}
            itemLabel="discounts"
            onPageChange={setPage}
          />
        </div>
      </div>

      {/* Create / Edit Modal */}
      <FinanceModal
        isOpen={formOpen}
        onClose={() => !submitting && setFormOpen(false)}
        title={editingDiscount ? "Edit Discount" : "Create Discount"}
        subtitle={
          editingDiscount?.createdByRole === "expert"
            ? `Created by Expert: ${editingDiscount.createdByName} (creator attribution preserved)`
            : "Configure discount calculation, applicability scope, and validity limits."
        }
        size="lg"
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
              form="admin-discount-form"
              className={`${sharedStyles.btnPrimary} type-button`}
              disabled={submitting}
            >
              {submitting ? "Saving..." : editingDiscount ? "Save Changes" : "Create Discount"}
            </button>
          </>
        }
      >
        <form id="admin-discount-form" onSubmit={(e) => void handleFormSubmit(e)} className={styles.formGrid}>
          {formError && (
            <div className={`${sharedStyles.feedbackErr} ${styles.formGroupFull}`} role="alert">
              <Typography variant="bodySm" as="span">{formError}</Typography>
            </div>
          )}

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-name" className={`${sharedStyles.formLabel} type-label`}>
              Discount Name *
            </label>
            <input
              id="disc-name"
              type="text"
              className={`${sharedStyles.formInput} type-input`}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. Festive Platform Offer"
              required
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-code" className={`${sharedStyles.formLabel} type-label`}>
              Discount Code (Optional)
            </label>
            <div className={styles.inputWithButton}>
              <input
                id="disc-code"
                type="text"
                className={`${sharedStyles.formInput} type-input`}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="Leave blank for automatic"
              />
              <button
                type="button"
                className={sharedStyles.btnSecondary}
                onClick={() => setCodeInput(generateRandomCode())}
                title="Generate code"
                aria-label="Generate discount code"
              >
                <Wand2 size={14} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
            <label htmlFor="disc-desc" className={`${sharedStyles.formLabel} type-label`}>
              Discount Description
            </label>
            <textarea
              id="disc-desc"
              className={`${sharedStyles.formTextarea} type-input`}
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              placeholder="Describe the offer terms..."
              rows={2}
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-calc-type" className={`${sharedStyles.formLabel} type-label`}>
              Discount Type *
            </label>
            <select
              id="disc-calc-type"
              className={`${sharedStyles.formSelect} type-input`}
              value={discountTypeInput}
              onChange={(e) => setDiscountTypeInput(e.target.value as DiscountCalculationType)}
            >
              <option value="percentage">Percentage (%)</option>
              <option value="fixed">Fixed Amount (₹)</option>
            </select>
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-val" className={`${sharedStyles.formLabel} type-label`}>
              Discount Value ({discountTypeInput === "percentage" ? "%" : "₹"}) *
            </label>
            <input
              id="disc-val"
              type="number"
              min="0.01"
              max={discountTypeInput === "percentage" ? "100" : undefined}
              step="0.01"
              className={`${sharedStyles.formInput} type-input`}
              value={discountValueInput}
              onChange={(e) => setDiscountValueInput(e.target.value)}
              required
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-scope" className={`${sharedStyles.formLabel} type-label`}>
              Applicable Scope *
            </label>
            <select
              id="disc-scope"
              className={`${sharedStyles.formSelect} type-input`}
              value={scopeInput}
              onChange={(e) => handleScopeChange(e.target.value as DiscountScope)}
            >
              <option value="overall">Overall Platform</option>
              <option value="category">Professional Category</option>
              <option value="session">Session Type</option>
              <option value="expert">Expert</option>
              <option value="product">Product / Service</option>
            </select>
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-status" className={`${sharedStyles.formLabel} type-label`}>
              Status *
            </label>
            <select
              id="disc-status"
              className={`${sharedStyles.formSelect} type-input`}
              value={statusInput}
              onChange={(e) => setStatusInput(e.target.value as DiscountStatus)}
            >
              <option value="active">Enable (Active)</option>
              <option value="inactive">Disable (Inactive)</option>
            </select>
          </div>

          {(!editingDiscount || editingDiscount.createdByRole === "admin") && (
            <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
              <label className={styles.checkboxRow} htmlFor="disc-allow-expert-override">
                <input
                  id="disc-allow-expert-override"
                  type="checkbox"
                  checked={allowExpertOverrideInput}
                  onChange={(e) => setAllowExpertOverrideInput(e.target.checked)}
                />
                <span>
                  <Typography variant="bodySm" as="span" style={{ fontWeight: 600 }}>
                    Allow Expert Discount Override
                  </Typography>
                  <Typography variant="helper" as="span" style={{ display: "block", marginTop: 2 }}>
                    When enabled, an eligible Expert-created discount will override this Admin discount, regardless of the discount amount.
                  </Typography>
                </span>
              </label>
            </div>
          )}

          {scopeInput === "category" && (
            <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
              <span className={`${sharedStyles.formLabel} type-label`}>
                Applicable Categories *
              </span>
              <div className={styles.selectorBox}>
                {options.categories.length === 0 ? (
                  <Typography variant="bodySm" as="p">No active categories available.</Typography>
                ) : (
                  options.categories.map((cat) => (
                    <label key={cat.id} className={styles.checkboxRow}>
                      <input
                        type="checkbox"
                        checked={categoryIdsInput.includes(cat.id)}
                        onChange={() => setCategoryIdsInput((prev) => toggleIdInList(prev, cat.id))}
                      />
                      <Typography variant="bodySm" as="span">{cat.name}</Typography>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}

          {scopeInput === "session" && (
            <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
              <span className={`${sharedStyles.formLabel} type-label`}>
                Applicable Session Types *
              </span>
              <div className={styles.selectorBox}>
                {options.sessionTypes.length === 0 ? (
                  <Typography variant="bodySm" as="p">No active supported session types available.</Typography>
                ) : (
                  options.sessionTypes.map((st) => (
                    <label key={st.id} className={styles.checkboxRow}>
                      <input
                        type="checkbox"
                        checked={sessionTypesInput.includes(st.id)}
                        onChange={() => setSessionTypesInput((prev) => toggleIdInList(prev, st.id))}
                      />
                      <Typography variant="bodySm" as="span">{st.label}</Typography>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}

          {scopeInput === "expert" && (
            <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
              <span className={`${sharedStyles.formLabel} type-label`}>
                Applicable Experts *
              </span>
              <div className={styles.selectorBox}>
                {options.experts.length === 0 ? (
                  <Typography variant="bodySm" as="p">No approved experts available.</Typography>
                ) : (
                  options.experts.map((exp) => (
                    <label key={exp.id} className={styles.checkboxRow}>
                      <input
                        type="checkbox"
                        checked={expertIdsInput.includes(exp.id)}
                        onChange={() => setExpertIdsInput((prev) => toggleIdInList(prev, exp.id))}
                      />
                      <Typography variant="bodySm" as="span">
                        {exp.fullName} {exp.category ? `(${exp.category})` : ""}
                      </Typography>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}

          {scopeInput === "product" && (
            <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
              <span className={`${sharedStyles.formLabel} type-label`}>
                Applicable Expert Services / Offerings *
              </span>
              <div className={styles.selectorBox}>
                {options.experts.length === 0 ? (
                  <Typography variant="bodySm" as="p">No approved expert services available.</Typography>
                ) : (
                  options.experts.map((exp) => (
                    <div key={exp.id} className={styles.serviceExpertGroup}>
                      <Typography variant="bodySm" as="span"><strong>{exp.fullName}</strong></Typography>
                      <div className={styles.serviceChips}>
                        {exp.services.length === 0 ? (
                          <Typography variant="caption" as="span" className={styles.subMeta}>
                            No active supported services configured
                          </Typography>
                        ) : (
                          exp.services.map((svc) => {
                            const checked = servicesInput.some(
                              (item) =>
                                item.expertId === exp.id &&
                                item.consultationType === svc.consultationType,
                            );
                            return (
                              <label key={`${exp.id}:${svc.consultationType}`} className={styles.checkboxRow}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleServiceItem(exp.id, svc.consultationType)}
                                />
                                <Typography variant="caption" as="span">
                                  {svc.label}
                                  {svc.pricePerMinute ? ` (₹${svc.pricePerMinute}/m)` : ""}
                                </Typography>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-start" className={`${sharedStyles.formLabel} type-label`}>
              Start Date &amp; Time *
            </label>
            <input
              id="disc-start"
              type="datetime-local"
              className={`${sharedStyles.formInput} type-input`}
              value={startDateInput}
              onChange={(e) => setStartDateInput(e.target.value)}
              required
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-end" className={`${sharedStyles.formLabel} type-label`}>
              End Date &amp; Time *
            </label>
            <input
              id="disc-end"
              type="datetime-local"
              className={`${sharedStyles.formInput} type-input`}
              value={endDateInput}
              onChange={(e) => setEndDateInput(e.target.value)}
              required
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-usage-limit" className={`${sharedStyles.formLabel} type-label`}>
              Total Usage Limit (Optional)
            </label>
            <input
              id="disc-usage-limit"
              type="number"
              min="1"
              step="1"
              className={`${sharedStyles.formInput} type-input`}
              value={usageLimitInput}
              onChange={(e) => setUsageLimitInput(e.target.value)}
              placeholder="Unlimited"
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="disc-user-limit" className={`${sharedStyles.formLabel} type-label`}>
              Per User Limit (Optional)
            </label>
            <input
              id="disc-user-limit"
              type="number"
              min="1"
              step="1"
              className={`${sharedStyles.formInput} type-input`}
              value={perUserLimitInput}
              onChange={(e) => setPerUserLimitInput(e.target.value)}
              placeholder="Unlimited"
            />
          </div>
        </form>
      </FinanceModal>

      {/* View Details Modal */}
      <FinanceModal
        isOpen={Boolean(viewingDiscount)}
        onClose={() => setViewingDiscount(null)}
        title={viewingDiscount?.name || "Discount Details"}
        subtitle={viewingDiscount ? `${SCOPE_LABELS[viewingDiscount.scope]} • ${viewingDiscount.label}` : undefined}
        size="lg"
        footer={
          <button
            type="button"
            className={`${sharedStyles.btnSecondary} type-button`}
            onClick={() => setViewingDiscount(null)}
          >
            Close
          </button>
        }
      >
        {viewingDiscount && (
          <div>
            <div className={styles.detailGrid}>
              <div className={styles.detailItem}>
                <Typography variant="caption" as="span" className={styles.subMeta}>Created By</Typography>
                <Typography variant="bodySm" as="span">
                  {viewingDiscount.createdByName} ({viewingDiscount.createdByRole === "admin" ? "Admin" : "Expert"})
                </Typography>
              </div>
              <div className={styles.detailItem}>
                <Typography variant="caption" as="span" className={styles.subMeta}>Status</Typography>
                <FinanceStatusBadge
                  label={getStatusLabel(viewingDiscount.effectiveStatus)}
                  tone={getStatusTone(viewingDiscount.effectiveStatus)}
                />
              </div>
              <div className={styles.detailItem}>
                <Typography variant="caption" as="span" className={styles.subMeta}>Code</Typography>
                <Typography variant="mono" as="span">{viewingDiscount.code || "Automatic"}</Typography>
              </div>
              <div className={styles.detailItem}>
                <Typography variant="caption" as="span" className={styles.subMeta}>Usage</Typography>
                <Typography variant="bodySm" as="span">
                  {viewingDiscount.usageCount} / {viewingDiscount.usageLimit ?? "Unlimited"}
                  {viewingDiscount.perUserLimit ? ` (${viewingDiscount.perUserLimit} per user)` : ""}
                </Typography>
              </div>
              <div className={styles.detailItem}>
                <Typography variant="caption" as="span" className={styles.subMeta}>Valid From</Typography>
                <Typography variant="bodySm" as="span">{formatDateTime(viewingDiscount.startDate)}</Typography>
              </div>
              <div className={styles.detailItem}>
                <Typography variant="caption" as="span" className={styles.subMeta}>Valid Until</Typography>
                <Typography variant="bodySm" as="span">{formatDateTime(viewingDiscount.endDate)}</Typography>
              </div>
              {viewingDiscount.createdByRole === "admin" && (
                <div className={styles.detailItem}>
                  <Typography variant="caption" as="span" className={styles.subMeta}>
                    Expert Discount Override
                  </Typography>
                  <Typography variant="bodySm" as="span">
                    {viewingDiscount.allowExpertDiscountOverride ? "Enabled" : "Disabled"}
                  </Typography>
                </div>
              )}
            </div>

            {viewingDiscount.description && (
              <div className={styles.detailItem} style={{ marginBottom: 16 }}>
                <Typography variant="caption" as="span" className={styles.subMeta}>Description</Typography>
                <Typography variant="bodySm" as="p">{viewingDiscount.description}</Typography>
              </div>
            )}

            <Typography variant="label" as="h4" style={{ marginBottom: 8 }}>Audit Timeline</Typography>
            {viewingLoading ? (
              <Typography variant="bodySm" as="p">Loading audit history...</Typography>
            ) : viewingAuditLogs.length === 0 ? (
              <Typography variant="bodySm" as="p" className={styles.subMeta}>No audit entries recorded.</Typography>
            ) : (
              <div className={styles.auditList}>
                {viewingAuditLogs.map((log) => (
                  <div key={log.id} className={styles.auditItem}>
                    <Typography variant="bodySm" as="span">
                      <strong>{log.action}</strong> — {log.actorName || "System"} ({log.actorRole || "system"})
                    </Typography>
                    {log.details && <Typography variant="caption" as="span">{log.details}</Typography>}
                    <Typography variant="caption" as="span" className={styles.subMeta}>
                      {formatDateTime(log.occurredAt)}
                    </Typography>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </FinanceModal>

      {/* Delete Confirmation Modal */}
      <FinanceModal
        isOpen={Boolean(deletingDiscount)}
        onClose={() => !deleting && setDeletingDiscount(null)}
        title="Delete Discount"
        subtitle="This discount will be removed and unavailable for new bookings. Historical bookings remain unchanged."
        size="sm"
        footer={
          <>
            <button
              type="button"
              className={`${sharedStyles.btnSecondary} type-button`}
              onClick={() => setDeletingDiscount(null)}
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
              {deleting ? "Deleting..." : "Delete Discount"}
            </button>
          </>
        }
      >
        {deleteError && (
          <div className={sharedStyles.feedbackErr} role="alert" style={{ marginBottom: 12 }}>
            <Typography variant="bodySm" as="span">{deleteError}</Typography>
          </div>
        )}
        <Typography variant="bodySm" as="p">
          Are you sure you want to delete <strong>{deletingDiscount?.name}</strong>?
        </Typography>
      </FinanceModal>
    </section>
  );
}
