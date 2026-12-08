"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import AdminSessionDetail from "@/components/admin/sessions/AdminSessionDetail";

function AdminSessionReviewContent() {
  const searchParams = useSearchParams();
  const bookingId = searchParams.get("bookingId") || "";
  return <AdminSessionDetail bookingId={bookingId} />;
}

export default function AdminSessionReviewPage() {
  return (
    <Suspense fallback={null}>
      <AdminSessionReviewContent />
    </Suspense>
  );
}

