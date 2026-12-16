"use client";

import { useCallback, useEffect, useState } from "react";
import { Edit2, Plus } from "lucide-react";
import Typography from "@/components/ui/Typography";
import FinancePageHeader from "@/components/admin/finance/shared/FinancePageHeader";
import { FinanceModal } from "@/components/admin/finance/shared/FinanceModal";
import FinancePagination from "@/components/admin/finance/shared/FinancePagination";
import sharedStyles from "@/components/admin/finance/shared/FinanceShared.module.css";
import { ApiError } from "@/lib/api";
import {
  createAdminSessionType,
  getAdminSessionTypes,
  toggleAdminSessionTypeStatus,
  updateAdminSessionType,
  type SessionTypeRecord,
  type SessionTypeStatus,
} from "@/lib/sessionTypesApi";
import styles from "@/components/admin/categories/CategoryManagement.module.css";

const PAGE_LIMIT = 10;

function formatDate(iso?: string): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function SessionTypeManagement() {
  const [sessionTypes, setSessionTypes] = useState<SessionTypeRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<"all" | SessionTypeStatus>("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Add / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingSessionType, setEditingSessionType] = useState<SessionTypeRecord | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [descriptionInput, setDescriptionInput] = useState("");
  const [statusInput, setStatusInput] = useState<SessionTypeStatus>("active");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadSessionTypes = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getAdminSessionTypes({
        status: statusFilter,
        page,
        limit: PAGE_LIMIT,
      });
      setSessionTypes(res.sessionTypes);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load session types.";
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadSessionTypes();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadSessionTypes]);

  // Temporarily disabled while Add Session Type creation is restricted in UI
  const _openAddModal = () => {
    setEditingSessionType(null);
    setNameInput("");
    setDescriptionInput("");
    setStatusInput("active");
    setFormError(null);
    setFormOpen(true);
  };
  void _openAddModal;

  const openEditModal = (item: SessionTypeRecord) => {
    setEditingSessionType(item);
    setNameInput(item.name);
    setDescriptionInput(item.description ?? "");
    setStatusInput(item.status);
    setFormError(null);
    setFormOpen(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = nameInput.trim().replace(/\s+/g, " ");
    if (cleanedName.length < 2) {
      setFormError("Session type name must be at least 2 characters.");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      if (editingSessionType) {
        await updateAdminSessionType(editingSessionType.id, {
          name: cleanedName,
          description: descriptionInput.trim() || null,
          status: statusInput,
        });
      } else {
        await createAdminSessionType({
          name: cleanedName,
          description: descriptionInput.trim() || null,
          status: statusInput,
        });
      }
      setFormOpen(false);
      await loadSessionTypes();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError(err instanceof Error ? err.message : "Unable to save session type.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (item: SessionTypeRecord) => {
    const nextStatus: SessionTypeStatus = item.status === "active" ? "inactive" : "active";
    setTogglingId(item.id);
    setLoadError(null);
    try {
      await toggleAdminSessionTypeStatus(item.id, nextStatus);
      await loadSessionTypes();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to update session type status.");
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <section className={styles.dashboard}>
      <div className={`container ${styles.dashboardInner}`}>
        <FinancePageHeader
          title="Session Type"
          titleAccent="Management"
          accentPosition="end"
          subtitle="View, edit, enable, and disable platform consultation session types."
          actions={
            <button
              type="button"
              className={`${sharedStyles.btnPrimary} type-button`}
              disabled
              aria-disabled="true"
              title="Adding new session types is temporarily disabled"
            >
              <Plus size={16} aria-hidden="true" />
              Add Session Type
            </button>
          }
        />

        <div className={`${styles.controlsBar} ${styles.controlsBarEnd}`} aria-label="Filter session types">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "all" | SessionTypeStatus);
              setPage(1);
            }}
            className={`${styles.statusSelect} type-body-sm`}
            aria-label="Filter by status"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        {loadError && (
          <div className={styles.errorBanner} role="alert">
            <Typography as="p" variant="error" className={styles.errorText}>
              {loadError}
            </Typography>
          </div>
        )}

        <div className={styles.tableCard}>
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Session Type Name</th>
                  <th>Description</th>
                  <th>Status</th>
                  <th>Created Date</th>
                  <th>Last Updated Date</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className={styles.emptyStateCell}>
                      <Typography as="p" variant="body">
                        Loading session types…
                      </Typography>
                    </td>
                  </tr>
                ) : sessionTypes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={styles.emptyStateCell}>
                      <Typography as="p" variant="body">
                        No session types found.
                      </Typography>
                      <Typography as="p" variant="bodySm">
                        {statusFilter !== "all"
                          ? "Try adjusting your status filter."
                          : "No session types are currently configured."}
                      </Typography>
                    </td>
                  </tr>
                ) : (
                  sessionTypes.map((item) => {
                    const isActive = item.status === "active";
                    return (
                      <tr key={item.id}>
                        <td>
                          <Typography as="span" variant="body" className={styles.categoryName}>
                            {item.name}
                          </Typography>
                        </td>
                        <td className={`${styles.descriptionCell} type-body-sm`}>
                          {item.description || "—"}
                        </td>
                        <td>
                          <div className={styles.statusCell}>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={isActive}
                              aria-label={`${isActive ? "Disable" : "Enable"} ${item.name}`}
                              className={`${styles.switchBtn} ${isActive ? styles.switchBtnActive : ""}`}
                              disabled={togglingId === item.id}
                              onClick={() => void handleToggleStatus(item)}
                            >
                              <span className={styles.switchThumb} aria-hidden="true" />
                            </button>
                            <span className={isActive ? styles.badgeActive : styles.badgeInactive}>
                              {isActive ? "Active" : "Inactive"}
                            </span>
                          </div>
                        </td>
                        <td className={`${styles.dateText} type-body-sm`}>
                          {formatDate(item.createdAt)}
                        </td>
                        <td className={`${styles.dateText} type-body-sm`}>
                          {formatDate(item.updatedAt)}
                        </td>
                        <td>
                          <div className={styles.actionsCell}>
                            <button
                              type="button"
                              className={styles.actionBtn}
                              onClick={() => openEditModal(item)}
                              aria-label={`Edit ${item.name}`}
                            >
                              <Edit2 size={14} aria-hidden="true" />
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

          <div className={styles.paginationWrap}>
            <FinancePagination
              page={page}
              totalPages={totalPages}
              totalItems={total}
              shownCount={sessionTypes.length}
              itemLabel="session types"
              onPageChange={setPage}
            />
          </div>
        </div>
      </div>

      {/* Add / Edit Session Type Modal */}
      <FinanceModal
        isOpen={formOpen}
        onClose={() => !submitting && setFormOpen(false)}
        title={editingSessionType ? "Edit Session Type" : "Add Session Type"}
        subtitle={
          editingSessionType
            ? "Update the session type display name, description, or status."
            : "Create a new centralized consultation session type."
        }
        size="sm"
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
              form="session-type-form"
              className={`${sharedStyles.btnPrimary} type-button`}
              disabled={submitting}
            >
              {submitting ? "Saving…" : editingSessionType ? "Save Changes" : "Create Session Type"}
            </button>
          </>
        }
      >
        <form id="session-type-form" onSubmit={(e) => void handleFormSubmit(e)} className={styles.formBody}>
          {formError && (
            <div className={styles.errorBanner} role="alert">
              <Typography as="p" variant="error" className={styles.errorText}>
                {formError}
              </Typography>
            </div>
          )}

          <div className={sharedStyles.formGroup}>
            <label htmlFor="session-type-name" className={`${sharedStyles.formLabel} type-label`}>
              Session Type Name
            </label>
            <input
              id="session-type-name"
              type="text"
              className={`${sharedStyles.formInput} type-input`}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g., 1:1 Video Call"
              required
              autoFocus
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="session-type-description" className={`${sharedStyles.formLabel} type-label`}>
              Description (Optional)
            </label>
            <textarea
              id="session-type-description"
              className={`${sharedStyles.formTextarea} type-input`}
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              placeholder="Brief description of this consultation mode..."
              rows={3}
            />
          </div>

          <div className={sharedStyles.formGroup}>
            <label htmlFor="session-type-status" className={`${sharedStyles.formLabel} type-label`}>
              Status
            </label>
            <select
              id="session-type-status"
              className={`${sharedStyles.formSelect} type-input`}
              value={statusInput}
              onChange={(e) => setStatusInput(e.target.value as SessionTypeStatus)}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </form>
      </FinanceModal>
    </section>
  );
}
