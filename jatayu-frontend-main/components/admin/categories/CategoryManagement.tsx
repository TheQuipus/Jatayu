"use client";

import { useCallback, useEffect, useState } from "react";
import { Edit2, Plus, Search, Trash2 } from "lucide-react";
import Typography from "@/components/ui/Typography";
import FinancePageHeader from "@/components/admin/finance/shared/FinancePageHeader";
import { FinanceModal } from "@/components/admin/finance/shared/FinanceModal";
import FinancePagination from "@/components/admin/finance/shared/FinancePagination";
import sharedStyles from "@/components/admin/finance/shared/FinanceShared.module.css";
import { ApiError } from "@/lib/api";
import {
  createAdminCategory,
  deleteAdminCategory,
  getAdminCategories,
  toggleAdminCategoryStatus,
  updateAdminCategory,
  type CategoryRecord,
  type CategoryStatus,
} from "@/lib/categoriesApi";
import styles from "./CategoryManagement.module.css";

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

export default function CategoryManagement() {
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | CategoryStatus>("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Add / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryRecord | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [descriptionInput, setDescriptionInput] = useState("");
  const [statusInput, setStatusInput] = useState<CategoryStatus>("active");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Delete modal state
  const [deletingCategory, setDeletingCategory] = useState<CategoryRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getAdminCategories({
        search: appliedSearch,
        status: statusFilter,
        page,
        limit: PAGE_LIMIT,
      });
      setCategories(res.categories);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load categories.";
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, statusFilter, page]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadCategories();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadCategories]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const openAddModal = () => {
    setEditingCategory(null);
    setNameInput("");
    setDescriptionInput("");
    setStatusInput("active");
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (category: CategoryRecord) => {
    setEditingCategory(category);
    setNameInput(category.name);
    setDescriptionInput(category.description ?? "");
    setStatusInput(category.status);
    setFormError(null);
    setFormOpen(true);
  };

  const closeFormModal = useCallback(() => {
    if (submitting) return;
    setFormOpen(false);
    setEditingCategory(null);
    setFormError(null);
  }, [submitting]);

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = nameInput.trim().replace(/\s+/g, " ");
    if (trimmedName.length < 2) {
      setFormError("Category name must be at least 2 characters.");
      return;
    }

    const duplicateLocal = categories.some(
      (item) =>
        item.id !== editingCategory?.id &&
        item.name.trim().replace(/\s+/g, " ").toLowerCase() === trimmedName.toLowerCase(),
    );
    if (duplicateLocal) {
      setFormError("A category with this name already exists.");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      if (editingCategory) {
        const updated = await updateAdminCategory(editingCategory.id, {
          name: trimmedName,
          description: descriptionInput.trim() || null,
          status: statusInput,
        });
        setCategories((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item)),
        );
      } else {
        const created = await createAdminCategory({
          name: trimmedName,
          description: descriptionInput.trim() || null,
          status: statusInput,
        });
        if (page === 1 && (statusFilter === "all" || statusFilter === created.status) && !appliedSearch) {
          setCategories((prev) => [created, ...prev].slice(0, PAGE_LIMIT));
          setTotal((prev) => prev + 1);
        } else {
          await loadCategories();
        }
      }
      setFormOpen(false);
      setEditingCategory(null);
    } catch (err) {
      if (err instanceof ApiError || err instanceof Error) {
        setFormError(err.message);
      } else {
        setFormError("Unable to save category.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (category: CategoryRecord) => {
    if (togglingId) return;
    const nextStatus: CategoryStatus = category.status === "active" ? "inactive" : "active";
    setTogglingId(category.id);
    try {
      const updated = await toggleAdminCategoryStatus(category.id, nextStatus);
      if (statusFilter !== "all" && statusFilter !== updated.status) {
        await loadCategories();
      } else {
        setCategories((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item)),
        );
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to update category status.");
    } finally {
      setTogglingId(null);
    }
  };

  const openDeleteModal = (category: CategoryRecord) => {
    setDeletingCategory(category);
    setDeleteError(null);
  };

  const closeDeleteModal = useCallback(() => {
    if (deleting) return;
    setDeletingCategory(null);
    setDeleteError(null);
  }, [deleting]);

  const handleConfirmDelete = async () => {
    if (!deletingCategory || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAdminCategory(deletingCategory.id);
      setDeletingCategory(null);
      const remainingOnPage = categories.filter((c) => c.id !== deletingCategory.id);
      if (remainingOnPage.length === 0 && page > 1) {
        setPage((prev) => Math.max(1, prev - 1));
      } else {
        await loadCategories();
      }
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Failed to delete category.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className={styles.dashboard}>
      <div className={`container ${styles.dashboardInner}`}>
        <FinancePageHeader
          title="Professional Category"
          titleAccent="Management"
          accentPosition="end"
          subtitle="Create, edit, enable, disable, and manage platform consultation categories."
          actions={
            <button
              type="button"
              className={`${sharedStyles.btnPrimary} type-button`}
              onClick={openAddModal}
            >
              <Plus size={16} aria-hidden="true" />
              Add Category
            </button>
          }
        />

        <div className={styles.controlsBar} role="search" aria-label="Filter categories">
          <div className={styles.searchWrap}>
            <Search size={16} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by category name or description..."
              className={`${styles.searchInput} type-body`}
              aria-label="Search categories"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "all" | CategoryStatus);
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
                  <th>Category Name</th>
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
                        Loading categories…
                      </Typography>
                    </td>
                  </tr>
                ) : categories.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={styles.emptyStateCell}>
                      <Typography as="p" variant="body">
                        No categories found.
                      </Typography>
                      <Typography as="p" variant="bodySm">
                        {appliedSearch || statusFilter !== "all"
                          ? "Try adjusting your search or status filter."
                          : "Click Add Category to create your first category."}
                      </Typography>
                    </td>
                  </tr>
                ) : (
                  categories.map((category) => {
                    const isActive = category.status === "active";
                    return (
                      <tr key={category.id}>
                        <td>
                          <Typography as="span" variant="body" className={styles.categoryName}>
                            {category.name}
                          </Typography>
                        </td>
                        <td className={`${styles.descriptionCell} type-body-sm`}>
                          {category.description || "—"}
                        </td>
                        <td>
                          <div className={styles.statusCell}>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={isActive}
                              aria-label={`${isActive ? "Disable" : "Enable"} ${category.name}`}
                              className={`${styles.switchBtn} ${isActive ? styles.switchBtnActive : ""}`}
                              disabled={togglingId === category.id}
                              onClick={() => void handleToggleStatus(category)}
                            >
                              <span className={styles.switchThumb} aria-hidden="true" />
                            </button>
                            <span className={isActive ? styles.badgeActive : styles.badgeInactive}>
                              {isActive ? "Active" : "Inactive"}
                            </span>
                          </div>
                        </td>
                        <td className={`${styles.dateText} type-body-sm`}>
                          {formatDate(category.createdAt)}
                        </td>
                        <td className={`${styles.dateText} type-body-sm`}>
                          {formatDate(category.updatedAt)}
                        </td>
                        <td>
                          <div className={styles.actionsCell}>
                            <button
                              type="button"
                              className={styles.actionBtn}
                              onClick={() => openEditModal(category)}
                              aria-label={`Edit ${category.name}`}
                            >
                              <Edit2 size={14} aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              className={`${styles.actionBtn} ${styles.actionBtnDanger}`}
                              onClick={() => openDeleteModal(category)}
                              aria-label={`Delete ${category.name}`}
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

          <div className={styles.paginationWrap}>
            <FinancePagination
              page={page}
              totalPages={totalPages}
              totalItems={total}
              shownCount={categories.length}
              itemLabel="categories"
              onPageChange={setPage}
            />
          </div>
        </div>
      </div>

      {/* Add / Edit Category Modal */}
      <FinanceModal
        isOpen={formOpen}
        onClose={closeFormModal}
        title={editingCategory ? "Edit Category" : "Add Category"}
        subtitle={
          editingCategory
            ? "Update category details. Existing expert and booking associations remain intact."
            : "Create a new category to make it available across Expert Onboarding and Discover."
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              className={`${sharedStyles.btnSecondary} type-button`}
              onClick={closeFormModal}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="category-form"
              className={`${sharedStyles.btnPrimary} type-button`}
              disabled={submitting}
            >
              {submitting ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        <form id="category-form" onSubmit={handleFormSubmit} className={styles.formStack}>
          <div className={styles.fieldGroup}>
            <Typography as="label" variant="label" htmlFor="category-name-input">
              Category Name *
            </Typography>
            <input
              id="category-name-input"
              type="text"
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="e.g., AI & Machine Learning"
              maxLength={120}
              required
              className={`${sharedStyles.inputControl} type-input`}
            />
          </div>

          <div className={styles.fieldGroup}>
            <Typography as="label" variant="label" htmlFor="category-description-input">
              Description
            </Typography>
            <textarea
              id="category-description-input"
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              placeholder="Optional short description for this category"
              className={`${styles.textarea} type-input`}
            />
          </div>

          <div className={styles.fieldGroup}>
            <Typography as="label" variant="label" htmlFor="category-status-select">
              Status
            </Typography>
            <select
              id="category-status-select"
              value={statusInput}
              onChange={(e) => setStatusInput(e.target.value as CategoryStatus)}
              className={`${sharedStyles.selectControl} type-body-sm`}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          {formError && (
            <Typography as="p" variant="error" className={styles.errorText} role="alert">
              {formError}
            </Typography>
          )}
        </form>
      </FinanceModal>

      {/* Delete Confirmation Modal */}
      <FinanceModal
        isOpen={Boolean(deletingCategory)}
        onClose={closeDeleteModal}
        title="Delete Category"
        subtitle={
          deletingCategory
            ? `Are you sure you want to delete "${deletingCategory.name}"?`
            : undefined
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              className={`${sharedStyles.btnSecondary} type-button`}
              onClick={closeDeleteModal}
              disabled={deleting}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${sharedStyles.btnPrimary} ${styles.dangerBtn} type-button`}
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </>
        }
      >
        <div className={styles.formStack}>
          <Typography as="p" variant="body">
            Categories associated with active expert profiles, seekers, or bookings cannot be deleted.
          </Typography>
          {deleteError && (
            <Typography as="p" variant="error" className={styles.errorText} role="alert">
              {deleteError}
            </Typography>
          )}
        </div>
      </FinanceModal>
    </section>
  );
}
