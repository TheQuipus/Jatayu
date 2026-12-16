import type { Metadata } from "next";
import CommissionManagement from "@/components/admin/finance/commissions/CommissionManagement";

export const metadata: Metadata = {
  title: "Commission Management | Jatayu Admin",
  description: "Manage platform-wide default and individual expert commission rates.",
};

export default function AdminCommissionManagementPage() {
  return <CommissionManagement />;
}
