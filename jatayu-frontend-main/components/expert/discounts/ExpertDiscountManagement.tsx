"use client";

import { useCallback, useEffect, useState } from "react";
import { Edit2, Plus, Search, Trash2 } from "lucide-react";
import Typography from "@/components/ui/Typography";
import { FinanceModal } from "@/components/admin/finance/shared/FinanceModal";
import FinancePagination from "@/components/admin/finance/shared/FinancePagination";
import sharedStyles from "@/components/admin/finance/shared/FinanceShared.module.css";
import { ApiError } from "@/lib/api";
import { fetchExpertProfileRecord } from "@/lib/expertProfileApi";
import { fetchActiveSessionTypes, type SessionTypeRecord } from "@/lib/sessionTypesApi";
import {
  createExpertDiscount,
  deleteExpertDiscount,
  getExpertDiscounts,
  toggleExpertDiscountStatus,
  updateExpertDiscount,
  type DiscountCalculationType,
  type DiscountRecord,
  type DiscountStatus,
} from "@/lib/discountsApi";
import styles from "./ExpertDiscountManagement.module.css";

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

interface ExpertOwnedService {
  id: string;
  label: string;
  pricePerMinute: number | null;
}

export default function ExpertDiscountManagement() {
  const [discounts, setDiscounts] = useState<DiscountRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [ownedServices, setOwnedServices] = useState<ExpertOwnedService[]>([]);
  const [sessionTypeMap, setSessionTypeMap] = useState<Map<string, SessionTypeRecord>>(new Map());

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState<DiscountRecord | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [descriptionInput, setDescriptionInput] = useState("");
  const [discountTypeInput, setDiscountTypeInput] = useState<DiscountCalculationType>("percentage");
  const [discountValueInput, setDiscountValueInput] = useState("");
  const [scopeInput, setScopeInput] = useState<"overall" | "product">("overall");
  const [selectedServicesInput, setSelectedServicesInput] = useState<string[]>([]);
  const [startDateInput, setStartDateInput] = useState(defaultStartLocal);
  const [endDateInput, setEndDateInput] = useState(defaultEndLocal);
  const [usageLimitInput, setUsageLimitInput] = useState("");
  const [statusInput, setStatusInput] = useState<DiscountStatus>("active");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Delete modal state
  const [deletingDiscount, setDeletingDiscount] = useState<DiscountRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadDiscounts = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getExpertDiscounts({
        search: appliedSearch,
        status: statusFilter,
        page,
        limit: PAGE_LIMIT,
      });
      setDiscounts(res.discounts);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load your discounts.");
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, statusFilter, page]);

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
    let active = true;
    Promise.all([
      fetchExpertProfileRecord().catch(() => null),
      fetchActiveSessionTypes({ onlySupported: true }).catch(() => []),
    ]).then(([profile, sessionTypes]) => {
      if (!active) return;
      const stMap = new Map<string, SessionTypeRecord>();
      for (const st of sessionTypes) {
        stMap.set(st.id, st);
      }
      setSessionTypeMap(stMap);

      const rawFormats = Array.isArray(profile?.selectedFormats) ? profile.selectedFormats : [];
      const formatPrices = (profile?.formatPrices && typeof profile.formatPrices === "object"
        ? profile.formatPrices
        : {}) as Record<string, unknown>;

      const seen = new Set<string>();
      const services: ExpertOwnedService[] = [];
      for (const st of sessionTypes) {
        const matchedRaw = rawFormats.find(
          (f) => f === st.id || st.aliases.includes(String(f).toLowerCase()),
        );
        const priceKey = matchedRaw ?? (formatPrices[st.id] !== undefined ? st.id : st.aliases.find((a) => formatPrices[a] !== undefined));
        if (matchedRaw || priceKey) {
          if (!seen.has(st.id)) {
            seen.add(st.id);
            const rawPrice = priceKey ? Number(formatPrices[priceKey]) : NaN;
            services.push({
              id: st.id,
              label: st.name,
              pricePerMinute: Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null,
            });
          }
        }
      }
      // If expert hasn't configured formats yet, still don't show unowned formats
      setOwnedServices(services);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const openAddModal = () => {
    setEditingDiscount(null);
    setNameInput("");
    setDescriptionInput("");
    setDiscountTypeInput("percentage");
    setDiscountValueInput("");
    setScopeInput("overall");
    setSelectedServicesInput([]);
    setStartDateInput(defaultStartLocal());
    setEndDateInput(defaultEndLocal());
    setUsageLimitInput("");
    setStatusInput("active");
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (discount: DiscountRecord) => {
    setEditingDiscount(discount);
    setNameInput(discount.name);
    setDescriptionInput(discount.description || "");
    setDiscountTypeInput(discount.discountType);
    setDiscountValueInput(String(discount.discountValue));
    setScopeInput(discount.scope === "product" ? "product" : "overall");
    setSelectedServicesInput(
      (discount.applicableServices || []).map((s) => s.consultationType),
    );
    setStartDateInput(toDatetimeLocalValue(discount.startDate));
    setEndDateInput(toDatetimeLocalValue(discount.endDate));
    setUsageLimitInput(discount.usageLimit !== null ? String(discount.usageLimit) : "");
    setStatusInput(discount.status);
    setFormError(null);
    setFormOpen(true);
  };

  const toggleService = (id: string) => {
    setSelectedServicesInput((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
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
    if (scopeInput === "product" && selectedServicesInput.length === 0) {
      setFormError("Select at least one of your offered services.");
      return;
    }
    if (!startDateInput || !endDateInput || new Date(endDateInput) <= new Date(startDateInput)) {
      setFormError("End date & time must be after start date & time.");
      return;
    }

    const payload = {
      name: nameInput.trim(),
      description: descriptionInput.trim() || null,
      discountType: discountTypeInput,
      discountValue: numericVal,
      scope: scopeInput,
      applicableServices: scopeInput === "product" ? selectedServicesInput : [],
      startDate: new Date(startDateInput).toISOString(),
      endDate: new Date(endDateInput).toISOString(),
      usageLimit: usageLimitInput.trim() ? Number(usageLimitInput) : null,
      status: statusInput,
    };

    setSubmitting(true);
    try {
      if (editingDiscount) {
        const res = await updateExpertDiscount(editingDiscount.id, payload);
        setFeedback(res.message);
      } else {
        const res = await createExpertDiscount(payload);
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
      const res = await toggleExpertDiscountStatus(discount.id, nextStatus);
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
      const res = await deleteExpertDiscount(deletingDiscount.id);
      setFeedback(res.message);
      setDeletingDiscount(null);
      await loadDiscounts();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Unable to delete discount.");
    } finally {
      setDeleting(false);
    }
  };

  const formatServiceTarget = (d: DiscountRecord): string => {
    if (d.scope === "overall") return "Overall Services";
    const names = (d.applicableServices || []).map(
      (s) => sessionTypeMap.get(s.consultationType)?.name || s.consultationType,
    );
    return names.length ? names.join(", ") : "Selected Service";
  };

  return (
    <div className={styles.page}>
      <div className={`container ${styles.pageInner}`}>
        <div className={styles.headerRow}>
          <div className={styles.headerText}>
            <Typography as="h1" variant="pageTitle" className={styles.pageTitle}>
              Discount <span className={styles.accentWord}>Management</span>
            </Typography>
            <Typography as="p" variant="pageSubtitle" className={styles.pageSubtitle}>
              Create and manage promotional pricing for your consultation services.
            </Typography>
          </div>
          <button
            type="button"
            className={`${styles.primaryBtn} type-button`}
            onClick={openAddModal}
          >
            <Plus size={16} aria-hidden="true" />
            Add Discount
          </button>
        </div>

        {feedback && (
          <div className={styles.feedbackOk} role="status">
            <Typography variant="bodySm" as="span">{feedback}</Typography>
          </div>
        )}

        {loadError && (
          <div className={styles.feedbackErr} role="alert">
            <Typography variant="bodySm" as="span">{loadError}</Typography>
          </div>
        )}

        <div className={styles.controlsBar} role="search" aria-label="Filter your discounts">
          <div className={styles.searchWrap}>
            <Search size={16} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              className={`${styles.searchInput} type-body`}
              placeholder="Search your discounts..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search discounts"
            />
          </div>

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
        </div>

        <div className={styles.card}>
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th><Typography variant="label" as="span">Discount Name</Typography></th>
                  <th><Typography variant="label" as="span">Discount Type</Typography></th>
                  <th><Typography variant="label" as="span">Applicable Service</Typography></th>
                  <th><Typography variant="label" as="span">Discount Value</Typography></th>
                  <th><Typography variant="label" as="span">Start Date</Typography></th>
                  <th><Typography variant="label" as="span">End Date</Typography></th>
                  <th><Typography variant="label" as="span">Status</Typography></th>
                  <th><Typography variant="label" as="span">Actions</Typography></th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={8}>
                      <div className={styles.emptyState}>
                        <Typography variant="bodySm" as="p">Loading discounts...</Typography>
                      </div>
                    </td>
                  </tr>
                ) : discounts.length === 0 ? (
                  <tr>
                    <td colSpan={8}>
                      <div className={styles.emptyState}>
                        <Typography variant="sectionTitle" as="p">No discounts yet</Typography>
                        <Typography variant="bodySm" as="p" className={styles.subMeta}>
                          Click Add Discount to create a promotional offer for your services.
                        </Typography>
                      </div>
                    </td>
                  </tr>
                ) : (
                  discounts.map((d) => {
                    const statusBadgeClass =
                      d.effectiveStatus === "active"
                        ? styles.badgeActive
                        : d.effectiveStatus === "expired"
                          ? styles.badgeExpired
                          : styles.badgeInactive;
                    const statusLabel =
                      d.effectiveStatus === "active"
                        ? "Active"
                        : d.effectiveStatus === "expired"
                          ? "Expired"
                          : "Inactive";
                    return (
                      <tr key={d.id}>
                        <td>
                          <div className={styles.nameCell}>
                            <Typography variant="bodySm" as="span"><strong>{d.name}</strong></Typography>
                            <Typography variant="caption" as="span" className={styles.subMeta}>
                              Used: {d.usageCount}{d.usageLimit ? ` / ${d.usageLimit}` : " (Unlimited)"}
                            </Typography>
                            {d.overriddenByAdmin && (
                              <Typography variant="caption" as="span" className={styles.overrideNote}>
                                Disabled by Admin
                              </Typography>
                            )}
                          </div>
                        </td>
                        <td>
                          <Typography variant="bodySm" as="span">
                            {d.discountType === "percentage" ? "Percentage" : "Fixed Amount"}
                          </Typography>
                        </td>
                        <td>
                          <Typography variant="bodySm" as="span">{formatServiceTarget(d)}</Typography>
                        </td>
                        <td>
                          <Typography variant="numeric" as="span">
                            {d.discountType === "percentage" ? `${d.discountValue}%` : `₹${d.discountValue}`}
                          </Typography>
                        </td>
                        <td>
                          <Typography variant="caption" as="span">{formatDateTime(d.startDate)}</Typography>
                        </td>
                        <td>
                          <Typography variant="caption" as="span">{formatDateTime(d.endDate)}</Typography>
                        </td>
                        <td>
                          <span className={`${statusBadgeClass} type-caption`}>
                            {statusLabel}
                          </span>
                        </td>
                        <td>
                          <div className={styles.actionsCell}>
                            <button
                              type="button"
                              className={styles.iconBtn}
                              title="Edit discount"
                              aria-label={`Edit ${d.name}`}
                              onClick={() => openEditModal(d)}
                            >
                              <Edit2 size={14} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className={styles.toggleBtn}
                              disabled={
                                togglingId === d.id ||
                                d.effectiveStatus === "expired" ||
                                (d.overriddenByAdmin && d.status === "inactive")
                              }
                              title={
                                d.overriddenByAdmin && d.status === "inactive"
                                  ? "Disabled by Admin"
                                  : undefined
                              }
                              onClick={() => void handleToggleStatus(d)}
                            >
                              <Typography variant="caption" as="span">
                                {d.status === "active" ? "Disable" : "Enable"}
                              </Typography>
                            </button>
                            <button
                              type="button"
                              className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                              title="Delete discount"
                              aria-label={`Delete ${d.name}`}
                              onClick={() => { setDeleteError(null); setDeletingDiscount(d); }}
                            >
                              <Trash2 size={14} aria-hidden="true" />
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
            shownCount={discounts.length}
            itemLabel="discounts"
            onPageChange={setPage}
          />
        </div>
      </div>

      {/* Add / Edit Modal */}
      <FinanceModal
        isOpen={formOpen}
        onClose={() => !submitting && setFormOpen(false)}
        title={editingDiscount ? "Edit Discount" : "Add Discount"}
        subtitle="Offer promotional pricing on your consultation services."
        size="lg"
        footer={
          <>
            <button
              type="button"
              className={`${styles.secondaryBtn} type-button`}
              onClick={() => setFormOpen(false)}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="expert-discount-form"
              className={`${styles.primaryBtn} type-button`}
              disabled={submitting}
            >
              {submitting ? "Saving..." : editingDiscount ? "Save Changes" : "Add Discount"}
            </button>
          </>
        }
      >
        <form id="expert-discount-form" onSubmit={(e) => void handleFormSubmit(e)} className={styles.formGrid}>
          {formError && (
            <div className={`${styles.feedbackErr} ${styles.formGroupFull}`} role="alert">
              <Typography variant="bodySm" as="span">{formError}</Typography>
            </div>
          )}

          <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
            <label htmlFor="exp-disc-name" className={`${sharedStyles.formLabel} type-label`}>
              Discount Name *
            </label>
            <input
              id="exp-disc-name"
              type="text"
              className={`${sharedStyles.formInput} type-input`}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. Early Bird Offer"
              required
            />
          </div>

          <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
            <label htmlFor="exp-disc-desc" className={`${sharedStyles.formLabel} type-label`}>
              Discount Description
            </label>
            <textarea
              id="exp-disc-desc"
              className={`${sharedStyles.formTextarea} type-input`}
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              placeholder="Describe your offer..."
              rows={2}
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="exp-disc-type" className={`${sharedStyles.formLabel} type-label`}>
              Discount Type *
            </label>
            <select
              id="exp-disc-type"
              className={`${sharedStyles.formSelect} type-input`}
              value={discountTypeInput}
              onChange={(e) => setDiscountTypeInput(e.target.value as DiscountCalculationType)}
            >
              <option value="percentage">Percentage (%)</option>
              <option value="fixed">Fixed Amount (₹)</option>
            </select>
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="exp-disc-val" className={`${sharedStyles.formLabel} type-label`}>
              Discount Value ({discountTypeInput === "percentage" ? "%" : "₹"}) *
            </label>
            <input
              id="exp-disc-val"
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
            <label htmlFor="exp-disc-scope" className={`${sharedStyles.formLabel} type-label`}>
              Applicable Scope *
            </label>
            <select
              id="exp-disc-scope"
              className={`${sharedStyles.formSelect} type-input`}
              value={scopeInput}
              onChange={(e) => {
                const next = e.target.value === "product" ? "product" : "overall";
                setScopeInput(next);
                if (next === "overall") setSelectedServicesInput([]);
              }}
            >
              <option value="overall">Overall Services</option>
              <option value="product">Selected Service</option>
            </select>
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="exp-disc-status" className={`${sharedStyles.formLabel} type-label`}>
              Status *
            </label>
            <select
              id="exp-disc-status"
              className={`${sharedStyles.formSelect} type-input`}
              value={statusInput}
              onChange={(e) => setStatusInput(e.target.value as DiscountStatus)}
              disabled={Boolean(editingDiscount?.overriddenByAdmin)}
            >
              <option value="active">Enable (Active)</option>
              <option value="inactive">Disable (Inactive)</option>
            </select>
          </div>

          {scopeInput === "product" && (
            <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
              <span className={`${sharedStyles.formLabel} type-label`}>
                Select Service *
              </span>
              <div className={styles.selectorBox}>
                {ownedServices.length === 0 ? (
                  <Typography variant="bodySm" as="p" className={styles.subMeta}>
                    No active supported services configured on your profile yet.
                  </Typography>
                ) : (
                  ownedServices.map((svc) => (
                    <label key={svc.id} className={styles.checkboxRow}>
                      <input
                        type="checkbox"
                        checked={selectedServicesInput.includes(svc.id)}
                        onChange={() => toggleService(svc.id)}
                      />
                      <Typography variant="bodySm" as="span">
                        {svc.label}
                        {svc.pricePerMinute ? ` (₹${svc.pricePerMinute}/min)` : ""}
                      </Typography>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}

          <div className={sharedStyles.formGroup}>
            <label htmlFor="exp-disc-start" className={`${sharedStyles.formLabel} type-label`}>
              Start Date &amp; Time *
            </label>
            <input
              id="exp-disc-start"
              type="datetime-local"
              className={`${sharedStyles.formInput} type-input`}
              value={startDateInput}
              onChange={(e) => setStartDateInput(e.target.value)}
              required
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="exp-disc-end" className={`${sharedStyles.formLabel} type-label`}>
              End Date &amp; Time *
            </label>
            <input
              id="exp-disc-end"
              type="datetime-local"
              className={`${sharedStyles.formInput} type-input`}
              value={endDateInput}
              onChange={(e) => setEndDateInput(e.target.value)}
              required
            />
          </div>

          <div className={`${sharedStyles.formGroup} ${styles.formGroupFull}`}>
            <label htmlFor="exp-disc-limit" className={`${sharedStyles.formLabel} type-label`}>
              Usage Limit (Optional)
            </label>
            <input
              id="exp-disc-limit"
              type="number"
              min="1"
              step="1"
              className={`${sharedStyles.formInput} type-input`}
              value={usageLimitInput}
              onChange={(e) => setUsageLimitInput(e.target.value)}
              placeholder="Unlimited"
            />
          </div>
        </form>
      </FinanceModal>

      {/* Delete Modal */}
      <FinanceModal
        isOpen={Boolean(deletingDiscount)}
        onClose={() => !deleting && setDeletingDiscount(null)}
        title="Delete Discount"
        subtitle="Historical confirmed bookings will retain their original pricing."
        size="sm"
        footer={
          <>
            <button
              type="button"
              className={`${styles.secondaryBtn} type-button`}
              onClick={() => setDeletingDiscount(null)}
              disabled={deleting}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${styles.dangerBtn} type-button`}
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
            >
              {deleting ? "Deleting..." : "Delete Discount"}
            </button>
          </>
        }
      >
        {deleteError && (
          <div className={styles.feedbackErr} role="alert" style={{ marginBottom: 12 }}>
            <Typography variant="bodySm" as="span">{deleteError}</Typography>
          </div>
        )}
        <Typography variant="bodySm" as="p">
          Are you sure you want to delete <strong>{deletingDiscount?.name}</strong>?
        </Typography>
      </FinanceModal>
    </div>
  );
}
