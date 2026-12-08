import type { Metadata } from "next";
import AdminSessions from "@/components/admin/sessions/AdminSessions";

export const metadata: Metadata = {
  title: "Sessions — Jatayu Admin",
  description: "Monitor and manage platform consultation sessions.",
};

export default function AdminSessionsPage() {
  return <AdminSessions />;
}
