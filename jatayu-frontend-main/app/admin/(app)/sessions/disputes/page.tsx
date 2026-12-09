"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import AdminDisputeDetail from "@/components/admin/sessions/AdminDisputeDetail";

function AdminDisputeReviewContent() {
  const searchParams = useSearchParams();
  const disputeId = searchParams.get("disputeId") || "";
  return <AdminDisputeDetail disputeId={disputeId} />;
}

export default function AdminSessionDisputeReviewPage() {
  return (
    <Suspense fallback={null}>
      <AdminDisputeReviewContent />
    </Suspense>
  );
}

