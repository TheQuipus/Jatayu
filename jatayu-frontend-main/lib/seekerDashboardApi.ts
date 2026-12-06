import { getSeekerToken } from "@/lib/api";
import { publicApiBase } from "@/lib/publicApiBase";

const BASE_URL = publicApiBase();

export type SeekerDashboardNextCall = {
  id: string;
  expertId: string;
  expertName: string;
  consultationType: string;
  scheduledStartAt: string;
};

export type SeekerDashboardUpdate = {
  id: string;
  eventType: string;
  title: string;
  body: string;
  href: string;
  isRead: boolean;
  createdAt: string | null;
};

export type SeekerDashboardSummary = {
  wallet: {
    balance: number;
    currency: string;
  };
  upcoming: {
    thisWeekCount: number;
    nextCall: SeekerDashboardNextCall | null;
  };
  activity: {
    completedSessions: number;
    hoursConsulted: number;
    expertsConnected: number;
    openTickets: number;
  };
  tickets: {
    activeCount: number;
    lastUpdatedAt: string | null;
  };
  trendingCategories: string[];
  recentUpdates: SeekerDashboardUpdate[];
};

export type WalletTopupOrderResponse = {
  order: {
    id: string;
    amount: number;
    currency: string;
    amountInr: number;
  };
};

export type WalletTopupVerifyPayload = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

export type WalletTopupVerifyResponse = {
  balance: number;
  creditedAmount: number;
  duplicate: boolean;
  transactionId: string | null;
};

async function seekerDashboardFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSeekerToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers,
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message = typeof data.message === "string" ? data.message : `Request failed (${response.status})`;
    const err = new Error(message) as Error & { status?: number; code?: string };
    err.status = response.status;
    err.code = typeof data.code === "string" ? data.code : undefined;
    throw err;
  }

  return data as T;
}

export async function getSeekerDashboardSummary(): Promise<SeekerDashboardSummary> {
  return seekerDashboardFetch<SeekerDashboardSummary>("/api/seeker/dashboard-summary", {
    method: "GET",
  });
}

export async function createWalletTopupOrder(amountInr: number): Promise<WalletTopupOrderResponse> {
  return seekerDashboardFetch<WalletTopupOrderResponse>("/api/seeker/wallet/topup/order", {
    method: "POST",
    body: JSON.stringify({ amountInr }),
  });
}

export async function verifyWalletTopupPayment(
  payload: WalletTopupVerifyPayload,
): Promise<WalletTopupVerifyResponse> {
  return seekerDashboardFetch<WalletTopupVerifyResponse>("/api/seeker/wallet/topup/verify", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

