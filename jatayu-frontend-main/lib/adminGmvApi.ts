import { ApiError, getAdminToken } from "@/lib/api";
import { handleAdminApiUnauthorized } from "@/lib/adminIdleSession";
import { publicApiBase } from "@/lib/publicApiBase";

export interface GmvSummary {
  currency: string;
  currenciesDetected: string[];
  multiCurrencyWarning: boolean;
  bookingCount: number;
  recognisedCount: number;
  grossGmvPaise: number;
  netGmvPaise: number;
  totalCollectionPaise: number;
  netCollectionPaise: number;
  totalDiscountsPaise: number;
  quipusDiscountsPaise: number;
  expertDiscountsPaise: number;
  customerTaxPaise: number;
  platformCommissionPaise: number;
  commissionGstPaise: number;
  expertPayablePaise: number;
  refundsPaise: number;
  refundedServiceValuePaise: number;
  refundedCustomerTaxPaise: number;
  pendingPayoutsPaise: number;
  completedPayoutsPaise: number;
  dateBasis: {
    gmv: string;
    collection: string;
    refund: string;
    payout: string;
  };
}

export interface GmvTransactionRow {
  snapshotId: string;
  bookingId: string;
  seekerId: string;
  seekerName: string;
  seekerEmail: string | null;
  expertId: string;
  expertName: string;
  expertEmail: string | null;
  categoryId: string | null;
  categoryName: string;
  sessionTypeId: string;
  sessionTypeName: string;
  consultationType: string;
  originalPricePaise: number;
  quantity: number;
  grossGmvPaise: number;
  selectedDiscountId: string | null;
  selectedDiscountName: string | null;
  selectedDiscountCode: string | null;
  discountCreatorRole: string | null;
  discountFundingSource: string;
  quipusDiscountPaise: number;
  expertDiscountPaise: number;
  totalDiscountPaise: number;
  netBookingValuePaise: number;
  taxableAmountPaise: number;
  customerTaxRate: number;
  customerTaxPaise: number;
  customerChargesPaise: number;
  totalCustomerPayablePaise: number;
  totalCollectedPaise: number;
  netCollectedPaise: number;
  platformCommissionPaise: number;
  commissionRate: number;
  commissionGstRate: number;
  commissionGstPaise: number;
  expertPayablePaise: number;
  refundedServiceValuePaise: number;
  refundedCustomerTaxPaise: number;
  totalRefundedPaise: number;
  netGmvPaise: number;
  currency: string;
  paymentModel: string;
  gmvStatus: string;
  gmvRecognisedAt: string | null;
  paymentStatus: string;
  refundStatus: string;
  payoutStatus: string;
  payoutAmountPaise: number;
  bookingStatus: string | null;
  finalizedAt: string;
  payoutPaidAt: string | null;
  refundCompletedAt: string | null;
  calculationVersion: string;
  commercialRuleVersion: string;
}

export interface GmvBreakdownGroup {
  key: string;
  label: string;
  bookings: number;
  grossGmvPaise: number;
  netGmvPaise: number;
  totalDiscountPaise: number;
  totalCollectedPaise: number;
  platformCommissionPaise: number;
}

export interface GmvBreakdownResponse {
  breakdown: {
    byCategory: GmvBreakdownGroup[];
    bySessionType: GmvBreakdownGroup[];
    byPaymentModel: GmvBreakdownGroup[];
  };
}

export interface ReconciliationExceptionRow {
  id: string;
  exceptionType: string;
  severity: string;
  bookingId: string | null;
  paymentId: string | null;
  refundId: string | null;
  payoutId: string | null;
  description: string;
  expectedAmountPaise: number | null;
  actualAmountPaise: number | null;
  status: string;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface FinancialAuditLogRow {
  id: string;
  entityType: string;
  entityId: string;
  bookingId: string | null;
  eventType: string;
  actorRole: string;
  actorId: string | null;
  reason: string | null;
  previousValues: Record<string, unknown> | null;
  updatedValues: Record<string, unknown> | null;
  transactionReference: string | null;
  calculationVersion: string | null;
  occurredAt: string;
}

export interface GmvFilterParams {
  startDate?: string;
  endDate?: string;
  bookingId?: string;
  expertId?: string;
  categoryId?: string;
  sessionTypeId?: string;
  paymentModel?: string;
  paymentStatus?: string;
  refundStatus?: string;
  payoutStatus?: string;
  search?: string;
  sortBy?: string;
  sortOrder?: string;
  page?: number;
  limit?: number;
}

const BASE_URL = publicApiBase();

function buildQuery(params: GmvFilterParams = {}): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "" && v !== "all") {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
}

async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers });
  const body = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) {
    handleAdminApiUnauthorized(res.status, typeof body?.code === "string" ? body.code : undefined);
    throw new ApiError("Your admin session has expired. Please sign in again.", res.status, "UNAUTHORIZED");
  }
  if (!res.ok) {
    throw new ApiError(body?.message || "Request failed", res.status, body?.code);
  }
  return body as T;
}

export function fetchFinanceOverview(params: { startDate?: string; endDate?: string } = {}) {
  return adminFetch<{
    overview: {
      range: { start: string; end: string };
      kpis: {
        totalGmvPaise: number;
        gmvGrowthPct: number | null;
        commissionPaise: number;
        avgCommissionRatePct: number | null;
        commissionGrowthPct: number | null;
        settledPaise: number;
        settledGrowthPct: number | null;
        pendingPaise: number;
        pendingPayoutAmountPaise: number;
        pendingPayoutCount: number;
        refundsPaise: number;
        openRefundCount: number;
        refundRatePct: number | null;
        inEscrowPaise: number;
        inEscrowCount: number;
        escrowAvailable: boolean;
      };
      trendSeries: Array<{
        key: string;
        label: string;
        tooltipLabel: string;
        gmvPaise: number;
        settledPaise: number;
        commissionPaise: number;
      }>;
      categories: Array<{
        category: string;
        commissionPaise: number;
        sharePercent: number;
        gmvPaise: number;
        bookings: number;
        color: string;
      }>;
      payouts: Array<{
        id: string;
        bookingId: string;
        expertId: string;
        expertName: string;
        expertCategory: string;
        kycVerified: boolean;
        method: string;
        methodDetail: string;
        totalAmountPaise: number;
        commissionPaise: number;
        commissionRate: number;
        scheduledDate: string;
        scheduledDateIso: string | null;
        status: string;
        holdReason: string | null;
      }>;
      transactions: Array<{
        id: string;
        bookingId: string;
        bookingTitle: string;
        userName: string;
        amountPaise: number;
        gstPaise: number;
        gateway: string;
        settlementStatus: string;
        status: string;
        dateKey: string | null;
      }>;
      refunds: Array<{
        id: string;
        bookingId: string;
        bookingTitle: string;
        userName: string;
        expertName: string;
        amountPaise: number;
        refundedServiceValuePaise: number;
        refundedCustomerTaxPaise: number;
        reason: string;
        status: string;
        requestedDateIso: string | null;
      }>;
      settlementCards: Array<{
        id: string;
        label: string;
        statusLabel: string;
        tone: "success" | "warning" | "danger" | "info" | "purple" | "neutral";
        amountPaise: number;
        count: number;
      }>;
    };
  }>(`/api/admin/gmv/overview${buildQuery(params)}`);
}

export function fetchGmvSummary(params: GmvFilterParams = {}) {
  return adminFetch<{ summary: GmvSummary }>(`/api/admin/gmv/summary${buildQuery(params)}`);
}

export function fetchGmvTransactions(params: GmvFilterParams = {}) {
  return adminFetch<{
    transactions: GmvTransactionRow[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>(`/api/admin/gmv/transactions${buildQuery(params)}`);
}

export function fetchGmvBreakdown(params: GmvFilterParams = {}) {
  return adminFetch<GmvBreakdownResponse>(`/api/admin/gmv/breakdown${buildQuery(params)}`);
}

export async function downloadGmvExport(params: GmvFilterParams = {}, format: "csv" | "excel" = "csv") {
  const token = getAdminToken();
  const qs = buildQuery(params);
  const joinChar = qs ? "&" : "?";
  const res = await fetch(`${BASE_URL}/api/admin/gmv/export${qs}${joinChar}format=${format}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (res.status === 401 || res.status === 403) {
    handleAdminApiUnauthorized(res.status);
    throw new ApiError("Your admin session has expired. Please sign in again.", res.status, "UNAUTHORIZED");
  }
  if (!res.ok) {
    throw new ApiError("Unable to export GMV report.", res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `quipus-gmv-report-${new Date().toISOString().slice(0, 10)}.${format === "excel" ? "xls" : "csv"}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function fetchBookingFinancialDetails(bookingId: string) {
  return adminFetch<{
    bookingId: string;
    snapshot: GmvTransactionRow | null;
    stages: Array<{
      id: string;
      stageNumber: number;
      stageLabel: string | null;
      amountPaise: number;
      status: string;
      paidAt: string | null;
    }>;
    payments: Array<{
      id: string;
      razorpayOrderId: string | null;
      razorpayPaymentId: string | null;
      amount: number;
      status: string;
      paymentType: string;
      paidAt: string | null;
    }>;
    refunds: Array<{
      id: string;
      gatewayRefundId: string | null;
      refundType: string;
      totalRefundPaise: number;
      refundedServiceValuePaise: number;
      refundedCustomerTaxPaise: number;
      status: string;
      completedAt: string | null;
    }>;
    auditLogs: FinancialAuditLogRow[];
  }>(`/api/payments/booking/${encodeURIComponent(bookingId)}`);
}

export function fetchReconciliationExceptions(status = "open", page = 1) {
  return adminFetch<{
    exceptions: ReconciliationExceptionRow[];
    total: number;
    page: number;
    totalPages: number;
  }>(`/api/admin/gmv/reconciliation?status=${encodeURIComponent(status)}&page=${page}`);
}

export function runReconciliationCheck() {
  return adminFetch<{
    summary: { checkedSnapshots: number; checkedPaidBookings: number; newExceptionsCreated: number };
  }>("/api/admin/gmv/reconciliation/run", { method: "POST" });
}

export function resolveReconciliationException(
  exceptionId: string,
  payload: { status: "resolved" | "ignored"; resolutionNotes: string },
) {
  return adminFetch<{ exception: ReconciliationExceptionRow }>(
    `/api/admin/gmv/reconciliation/${encodeURIComponent(exceptionId)}`,
    { method: "PATCH", body: JSON.stringify(payload) },
  );
}

export function fetchFinancialAuditLogs(page = 1, entityType = "all") {
  return adminFetch<{
    logs: FinancialAuditLogRow[];
    total: number;
    page: number;
    totalPages: number;
  }>(`/api/admin/gmv/audit-logs?page=${page}&entityType=${encodeURIComponent(entityType)}`);
}
