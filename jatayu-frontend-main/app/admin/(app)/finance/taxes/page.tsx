import type { Metadata } from "next";
import TaxManagement from "@/components/admin/finance/taxes/TaxManagement";

export const metadata: Metadata = {
  title: "Tax Management | Jatayu Admin",
  description: "Manage platform tax rules mapped to session types.",
};

export default function AdminTaxManagementPage() {
  return <TaxManagement />;
}
