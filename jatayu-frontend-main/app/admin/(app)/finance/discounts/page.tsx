import type { Metadata } from "next";
import DiscountManagement from "@/components/admin/finance/discounts/DiscountManagement";

export const metadata: Metadata = {
  title: "Discount Management — Jatayu Admin",
  description: "Manage platform, category, session, expert, and service discounts.",
};

export default function AdminFinanceDiscountsPage() {
  return <DiscountManagement />;
}
