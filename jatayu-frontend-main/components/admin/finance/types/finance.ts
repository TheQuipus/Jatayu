export type RefundStatus = "pending" | "approved" | "rejected" | "escalated";
export type RefundPriority = "critical" | "high" | "normal";
export type RefundMethod = "bank_refund" | "jatayu_credit";
export type RefundOutcome =
  | "awaiting_decision"
  | "refund_completed"
  | "credit_issued"
  | "no_refund"
  | "under_review";

export type TransactionStatus = "success" | "failed" | "pending" | "refunded";
export type SettlementStatus = "settled" | "in_escrow" | "held_disputed" | "reversed" | "awaiting" | "not_settled";
export type ReconciliationStatus = "matched" | "mismatch" | "in_progress";
export type PaymentType = "upi" | "card" | "netbanking" | "wallet";
export type PaymentGateway = "Razorpay" | "PhonePe" | "Cashfree" | "PayU";

export type PayoutBatchStatus = "pending" | "processed" | "partial_fail" | "failed" | "on_hold" | "processing";
export type PayoutRiskLevel = "high" | "medium" | "normal";
export type PayoutMethod = "UPI" | "IMPS" | "NEFT" | "UPI + IMPS" | "Bank Transfer";
export type PayoutProvider = "Razorpay X" | "Cashfree" | "PayU";

export type RiskFlagCode =
  | "kyc_expired"
  | "active_dispute"
  | "verify_pan"
  | "legal_hold"
  | "failed_transfers";

export interface RiskFlagItem {
  code: RiskFlagCode;
  label: string;
  severity: "danger" | "warning" | "info";
}

export interface DailyFinanceRecord {
  dateIso: string;
  gmvPaise: number;
  commissionPaise: number;
  settledPaise: number;
}

export interface CategoryCommissionPoint {
  category: string;
  commissionPaise: number;
  sharePercent: number;
  color: string;
}

export interface TransactionVolumePoint {
  label: string;
  dateIso: string;
  volumePaise: number;
  count: number;
}

export interface RefundCaseRecord {
  id: string;
  bookingId: string;
  bookingTitle: string;
  transactionId: string;
  priority: RefundPriority;
  slaBreached: boolean;
  slaText: string;
  userName: string;
  userRole: "Seeker" | "Event Organizer";
  expertName: string;
  amountPaise: number;
  gstPaise: number;
  refundMethod: RefundMethod;
  reason: string;
  reasonDetail: string;
  status: RefundStatus;
  outcome: RefundOutcome;
  outcomeDetail: string;
  requestedAt: string;
  requestedDateIso: string;
  assignedTo?: string;
  reviewNotes?: string;
}

export interface PaymentTransactionRecord {
  id: string;
  bookingId: string;
  bookingTitle: string;
  gatewayRef: string;
  userName: string;
  userRole: "Seeker";
  amountPaise: number;
  gstPaise: number;
  paymentType: PaymentType;
  gateway: PaymentGateway;
  gatewaySubId: string;
  settlementStatus: SettlementStatus;
  settlementDetail: string;
  status: TransactionStatus;
  reconciliationStatus: ReconciliationStatus;
  reconciliationDetail?: string;
  createdAt: string;
  dateKey: string;
}

export interface PayoutBatchRecord {
  id: string;
  title: string;
  expertName?: string;
  expertCategory?: string;
  kycVerified?: boolean;
  scheduleLabel: string;
  createdLabel: string;
  scheduledDate: string;
  scheduledDateIso: string;
  priority: PayoutRiskLevel;
  reviewRequired?: boolean;
  provider: PayoutProvider;
  providerApi: string;
  expertCount: number;
  totalAmountPaise: number;
  commissionPaise: number;
  tdsPaise: number;
  amountSubLabel: string;
  method: PayoutMethod;
  methodDetail?: string;
  status: PayoutBatchStatus;
  statusDetail: string;
  riskFlags: RiskFlagItem[];
  isMock?: boolean;
}

export interface ExpertBalanceRecord {
  id: string;
  expertName: string;
  category: string;
  availablePaise: number;
  inEscrowPaise: number;
  onHoldPaise: number;
  preferredMethod: PayoutMethod;
  kycStatus: "verified" | "pending" | "expired";
  nextPayoutDate: string;
}

export interface ScheduledReleaseRecord {
  id: string;
  cycleName: string;
  releaseAt: string;
  provider: PayoutProvider;
  expertCount: number;
  estimatedAmountPaise: number;
  status: "scheduled" | "ready_for_approval" | "paused";
}

export interface PayoutExceptionRecord {
  id: string;
  batchId: string;
  expertName: string;
  reason: string;
  amountPaise: number;
  provider: PayoutProvider;
  flaggedAt: string;
  severity: "high" | "medium";
  actionLabel: string;
}
