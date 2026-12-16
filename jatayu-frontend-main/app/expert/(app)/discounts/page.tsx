import type { Metadata } from "next";
import ExpertDiscountManagement from "@/components/expert/discounts/ExpertDiscountManagement";

export const metadata: Metadata = {
  title: "Discount Management — Jatayu Expert",
  description: "Create and manage promotional discounts for your consultation services.",
};

export default function ExpertDiscountsPage() {
  return <ExpertDiscountManagement />;
}
