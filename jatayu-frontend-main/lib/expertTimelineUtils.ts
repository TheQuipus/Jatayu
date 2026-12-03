import type {
  ExpertTimelineEvent,
  ExpertTimelineFilterCategory,
} from "./adminExpertApi";

export const TIMELINE_FILTER_TABS: Array<{
  id: ExpertTimelineFilterCategory;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "pre_approval", label: "Pre-Approval" },
  { id: "sessions", label: "Sessions" },
  { id: "wallet", label: "Wallet" },
  { id: "account", label: "Account" },
];

export const SEEKER_TIMELINE_FILTER_TABS: Array<{
  id: ExpertTimelineFilterCategory;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "onboarding", label: "Onboarding" },
  { id: "sessions", label: "Sessions" },
  { id: "wallet", label: "Wallet" },
  { id: "account", label: "Account" },
];

export function formatTimelineTimestamp(isoString: string, category?: string): string {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();

  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  const formattedHours = String(hours).padStart(2, "0");

  const label = getTimelineCategoryLabel(category);
  return `${day}/${month}/${year} ${formattedHours}:${minutes} ${ampm} • ${label}`;
}

export function getTimelineCategoryLabel(category?: string): string {
  switch (category) {
    case "onboarding":
      return "onboarding";
    case "section_review":
      return "section-review";
    case "approval":
      return "approval";
    case "sessions":
      return "session";
    case "wallet":
      return "wallet";
    case "account":
      return "account";
    case "profile":
      return "profile";
    default:
      return "activity";
  }
}

export function formatTimelineAmount(amountPaise?: number): string | null {
  if (typeof amountPaise !== "number" || !Number.isFinite(amountPaise) || amountPaise === 0) {
    return null;
  }
  const sign = amountPaise > 0 ? "+" : "-";
  const rupees = Math.abs(amountPaise) / 100;
  return `${sign}₹${rupees.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function filterAndSortTimelineEvents(
  events: ExpertTimelineEvent[],
  filter: ExpertTimelineFilterCategory,
): ExpertTimelineEvent[] {
  const byId = new Map<string, ExpertTimelineEvent>();
  for (const event of events) {
    if (!event?.id || byId.has(event.id)) continue;
    if (filter === "all" || event.filterGroup === filter) {
      byId.set(event.id, event);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const aMs = new Date(a.timestamp).getTime();
    const bMs = new Date(b.timestamp).getTime();
    const safeA = Number.isNaN(aMs) ? 0 : aMs;
    const safeB = Number.isNaN(bMs) ? 0 : bMs;
    return safeB - safeA;
  });
}

export function formatActorLine(event: ExpertTimelineEvent): string {
  const name = event.actor?.name || "System";
  const role = event.actor?.role;
  if (event.eventType === "application_approved") {
    return `Approved by ${name}${role ? ` (${role})` : ""}`;
  }
  if (event.eventType === "onboarding_completed") {
    return `Completed by ${name}`;
  }
  if (event.eventType === "dropout_followup_sent") {
    return `Follow-up sent by ${name}`;
  }
  if (role === "Applicant" || event.phase === "pre_approval") {
    if (role === "Applicant") {
      return event.eventType === "dropout"
        ? `Dropout recorded for ${name}`
        : `Completed by ${name}`;
    }
    return `Reviewed by ${name}${role ? ` (${role})` : ""}`;
  }
  return `${name}${role ? ` (${role})` : ""}`;
}

