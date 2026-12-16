import type { Metadata } from "next";
import SessionTypeManagement from "@/components/admin/session-types/SessionTypeManagement";

export const metadata: Metadata = {
  title: "Session Type Management — Jatayu Admin",
  description: "Manage centralized consultation session types across Jatayu.",
};

export default function AdminSessionTypesPage() {
  return <SessionTypeManagement />;
}
