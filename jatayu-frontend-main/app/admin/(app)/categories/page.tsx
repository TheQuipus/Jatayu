import type { Metadata } from "next";
import CategoryManagement from "@/components/admin/categories/CategoryManagement";

export const metadata: Metadata = {
  title: "Category Management — Jatayu Admin",
  description: "Manage centralized consultation categories across Jatayu.",
};

export default function AdminCategoriesPage() {
  return <CategoryManagement />;
}
