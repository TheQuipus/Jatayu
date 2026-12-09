"use client";

import React, { useCallback, useState, useEffect, useMemo, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BadgeCheck,
  Briefcase,
  CalendarDays,
  Check,
  ClipboardList,
  Clock,
  Download,
  Flag,
  Headphones,
  Info,
  Languages,
  MapPin,
  MessageSquare,
  Megaphone,
  Star,
  Video,
  Users,
  X,
  Zap,
} from "lucide-react";
import { getRequestDetailById, mapExpertRequestDetail, type RequestDetailModel } from "@/lib/expertRequestDetailStore";
import { getExpertRequestById } from "@/lib/api";
import { toggleGlobalSupportForm } from "@/lib/supportApi";
import { completeAgoraSession } from "@/lib/agoraSessionApi";
import { getSessionClosesAtMs } from "@/lib/sessionWindowState";
import ExpertReportForm from "@/app/expert/(app)/report/[requestId]/ExpertReportForm";
import AcceptRequestModal from "./AcceptRequestModal";
import DeclineRequestModal from "./DeclineRequestModal";
import ExpertCancelModal from "./ExpertCancelModal";
import RescheduleRequestModal from "./RescheduleRequestModal";
import ExpertActiveRoom from "./ExpertActiveRoom";
import { useExpertActiveRoom } from "@/components/expert/ExpertShellContext";
import ContinueButton from "@/components/ui/ContinueButton";
import SecondaryCTA from "@/components/ui/SecondaryCTA";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { downloadRequestSummaryPdf } from "@/lib/requestSummaryPdf";
import {
  updateStoredRequestStatus,
  getStoredRequests,
  updateRequestStatusAsync,
  type ClientRequest,
} from "@/lib/expertRequests";
import styles from "@/components/seeker/bookings/BookingDetailInfo.module.css";

function formatExpertPaymentStatus(rawStatus?: string | null): {
  label: string;
  tone: "paid" | "pending" | "failed";
} {
  const normalized = String(rawStatus || "pending")
    .trim()
    .toLowerCase()
    .replaceAll("_", " ");
  if (normalized === "paid") return { label: "Paid", tone: "paid" };
  if (normalized === "paid with credits") return { label: "Paid with Credits", tone: "paid" };
  if (normalized === "refunded") return { label: "Refunded", tone: "paid" };
  if (normalized === "partially refunded") return { label: "Partially Refunded", tone: "pending" };
  if (normalized === "refund pending") return { label: "Refund Pending", tone: "pending" };
  if (normalized === "refund held") return { label: "Settlement Held for Review", tone: "pending" };
  if (normalized === "refund failed") return { label: "Refund Failed", tone: "failed" };
  if (normalized === "pending") return { label: "Pending", tone: "pending" };
  const titleCased = normalized
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
  return { label: titleCased || "Pending", tone: "pending" };
}

export default function ExpertRequestDetail({ requestId }: { requestId?: string }) {
  const router = useRouter();
  const params = useParams();
  const activeRequestId = (params?.id as string) || requestId || "req-1";

  const [data, setData] = useState<RequestDetailModel>(() => getRequestDetailById(activeRequestId));
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState("");
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState("");

  const [requestStatus, setRequestStatus] = useState<"new" | "pending" | "accepted" | "declined" | "completed" | "cancelled">(() => {
    if (typeof window !== "undefined") {
      const stored = getStoredRequests();
      const match = stored.find((r) => r.id === activeRequestId);
      if (match) return match.status;
    }
    return data.status;
  });

  const [fastForwarded, setFastForwarded] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return window.sessionStorage.getItem("fast_forward_timer") === "true";
    }
    return false;
  });

  const toggleFastForward = () => {
    if (typeof window === "undefined") return;
    const next = !fastForwarded;
    setFastForwarded(next);
    if (next) {
      window.sessionStorage.setItem("fast_forward_timer", "true");
    } else {
      window.sessionStorage.removeItem("fast_forward_timer");
    }
    setCurrentTime(Date.now());
  };

  const expirySyncedForRef = useRef<string | null>(null);

  const loadRequestDetail = useCallback(async () => {
    try {
      const request = await getExpertRequestById(activeRequestId);
      const detail = mapExpertRequestDetail(request);
      setData(detail);
      setRequestStatus(detail.status);
      updateStoredRequestStatus(detail.id, detail.status);
      setLoading(false);
      return detail;
    } catch (err) {
      console.error("Failed to load expert request detail from API:", err);
      setLoadError(err instanceof Error ? err.message : "Unable to load request details.");
      setLoading(false);
      return null;
    }
  }, [activeRequestId]);

  useEffect(() => {
    let isSubscribed = true;
    setLoading(true);
    setLoadError("");

    getExpertRequestById(activeRequestId)
      .then((request) => {
        if (isSubscribed) {
          const detail = mapExpertRequestDetail(request);
          setData(detail);
          setRequestStatus(detail.status);
          updateStoredRequestStatus(detail.id, detail.status);
          setLoading(false);
        }
      })
      .catch((err) => {
        console.error("Failed to load expert request detail from API:", err);
        if (isSubscribed) {
          setLoadError(err instanceof Error ? err.message : "Unable to load request details.");
          setLoading(false);
        }
      });

    return () => {
      isSubscribed = false;
    };
  }, [activeRequestId]);

  const [showAcceptModal, setShowAcceptModal] = useState(false);
  const [showDeclineModal, setShowDeclineModal] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [isInActiveRoom, setIsInActiveRoom] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());

  useExpertActiveRoom(isInActiveRoom);

  useEffect(() => {
    if (requestStatus !== "accepted") return;
    const interval = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [requestStatus]);

  const closesAtMs = useMemo(
    () =>
      getSessionClosesAtMs({
        sessionAccess: data.sessionAccess,
        scheduledStartAt: data.scheduledStartAt,
        scheduledEndAt: data.scheduledEndAt,
        scheduledDate: data.sessionDetails?.requestedDate,
        duration: data.sessionDetails?.duration,
      }),
    [
      data.sessionAccess,
      data.scheduledStartAt,
      data.scheduledEndAt,
      data.sessionDetails?.requestedDate,
      data.sessionDetails?.duration,
    ],
  );
  const isExpiredSession = closesAtMs !== null && currentTime >= closesAtMs;

  useEffect(() => {
    if (requestStatus !== "accepted" || closesAtMs === null) return;
    const triggerExpirySync = () => {
      if (expirySyncedForRef.current === data.id) return;
      expirySyncedForRef.current = data.id;
      void completeAgoraSession(data.id, "expert")
        .catch(() => undefined)
        .then(() => {
          updateStoredRequestStatus(data.id, "completed");
          setRequestStatus("completed");
          return loadRequestDetail();
        })
        .catch(() => undefined);
    };

    const remaining = closesAtMs - Date.now();
    if (remaining <= 0) {
      triggerExpirySync();
      return;
    }

    const timer = window.setTimeout(triggerExpirySync, remaining + 250);
    return () => window.clearTimeout(timer);
  }, [data.id, requestStatus, closesAtMs, loadRequestDetail]);

  const targetTimeMs = useMemo(() => {
    if (data.sessionAccess?.opensAt) {
      return new Date(data.sessionAccess.opensAt).getTime();
    }
    if (data.scheduledStartAt) return new Date(data.scheduledStartAt).getTime();
    const text = data.sessionDetails.requestedDate;
    if (text.includes("Tomorrow")) {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(14, 0, 0, 0);
      return d.getTime();
    }
    const parsed = Date.parse(text);
    if (!isNaN(parsed) && parsed > Date.now()) {
      return parsed;
    }
    return Date.now() + (1 * 60 * 60 + 45 * 60) * 1000;
  }, [data.sessionDetails.requestedDate, data.scheduledStartAt, data.sessionAccess?.opensAt]);

  const countdownText = useMemo(() => {
    if (
      requestStatus !== "accepted" ||
      fastForwarded ||
      (typeof window !== "undefined" &&
        (window.location.search.includes("testJoin") ||
          window.location.search.includes("action=join")))
    ) {
      return null;
    }

    const diffMs = targetTimeMs - currentTime;
    if (diffMs <= 0) {
      return null;
    }

    const totalSeconds = Math.floor(diffMs / 1000);
    const totalMinutes = Math.floor(totalSeconds / 60);
    const totalHours = Math.floor(totalMinutes / 60);
    const totalDays = Math.floor(totalHours / 24);

    const remainingSecs = totalSeconds % 60;
    const remainingMins = totalMinutes % 60;
    const remainingHrs = totalHours % 24;

    const hh = String(remainingHrs).padStart(2, "0");
    const mm = String(remainingMins).padStart(2, "0");
    const ss = String(remainingSecs).padStart(2, "0");

    if (totalDays > 0) {
      const dd = String(totalDays).padStart(2, "0");
      return `${dd}D:${hh}H:${mm}M`;
    }
    return `${hh}:${mm}:${ss}`;
  }, [requestStatus, targetTimeMs, currentTime, fastForwarded]);

  useEffect(() => {
    const handleJoinSession = (event: Event) => {
      const targetId = (event as CustomEvent<{ requestId?: string }>).detail?.requestId;
      if (targetId === activeRequestId && requestStatus === "accepted" && !countdownText) {
        setIsInActiveRoom(true);
      }
    };
    window.addEventListener("jatayu:expert:join_session", handleJoinSession);
    return () => {
      window.removeEventListener("jatayu:expert:join_session", handleJoinSession);
    };
  }, [activeRequestId, requestStatus, countdownText]);

  useEffect(() => {
    const stored = getStoredRequests();
    const match = stored.find((r) => r.id === activeRequestId);
    if (match) {
      setRequestStatus(match.status);
    } else {
      setRequestStatus(data.status);
    }
  }, [activeRequestId, data.status]);

  const clientRequestAdapter: ClientRequest = {
    id: data.id,
    clientName: data.client.name,
    clientAvatar: data.client.avatar,
    title: data.title,
    description: data.proposal.summary,
    status: requestStatus,
    price: Number(data.sessionDetails.proposedPrice.replace(/[^0-9.]/g, "")) || 0,
    timeAgo: data.timeReceivedAgo,
    dateLabel: data.sessionDetails.requestedDate,
    durationLabel: data.sessionDetails.duration,
    formatLabel: data.sessionDetails.format,
    createdAt: Date.now(),
  };

  const handleConfirmAccept = async () => {
    await updateRequestStatusAsync(data.id, "accepted");
    setRequestStatus("accepted");
    setShowAcceptModal(false);
  };

  const handleConfirmDecline = async (reqId: string, reason: string, notes: string) => {
    await updateRequestStatusAsync(data.id, "declined", reason, notes);
    setRequestStatus("declined");
    setShowDeclineModal(false);
  };

  const handleDownloadSummary = async () => {
    setDownloadingPdf(true);
    setPdfError("");
    try {
      await downloadRequestSummaryPdf(data);
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : "Unable to generate the PDF summary.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const nameParts = data.client.name.split(" ");
  const firstName = nameParts[0] || "";
  const lastName = nameParts.slice(1).join(" ") || "";
  const formatLower = data.sessionDetails.format.toLowerCase();
  const SessionTypeIcon = formatLower.includes("text")
    ? MessageSquare
    : formatLower.includes("group")
      ? Users
      : formatLower.includes("shoutout")
        ? Megaphone
        : Video;

  if (loading) {
    return <section className={styles.detail}><div className={`container ${styles.detailInner}`}><p>Loading request details…</p></div></section>;
  }

  if (loadError) {
    return <section className={styles.detail}><div className={`container ${styles.detailInner}`}><p role="alert">{loadError}</p><button type="button" onClick={() => router.push("/expert/requests")}>Back to Requests</button></div></section>;
  }

  if (isInActiveRoom) {
    return (
      <ExpertActiveRoom
        requestId={data.id}
        clientName={data.client.name}
        clientAvatar={data.client.avatar}
        clientRole={`${data.client.role} · ${data.client.company}`}
        title={data.title}
        proposedPrice={data.sessionDetails.proposedPrice}
        formatLabel={data.sessionDetails.format}
        scheduledEndAt={data.scheduledEndAt}
        onLeaveRoom={() => setIsInActiveRoom(false)}
        onFinishSession={async () => {
          setIsInActiveRoom(false);
          if (closesAtMs !== null && Date.now() >= closesAtMs) {
            await completeAgoraSession(data.id, "expert").catch(() => undefined);
            updateStoredRequestStatus(data.id, "completed");
            setRequestStatus("completed");
            await loadRequestDetail();
            return;
          }
          updateStoredRequestStatus(data.id, "accepted");
          setRequestStatus("accepted");
        }}
      />
    );
  }

  return (
    <section className={styles.detail}>
      <div className={`container ${styles.detailInner}`}>
        {/* Page Top / Back Button */}
        <div className={styles.pageTop}>
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined" && window.history.length > 1) {
                router.back();
              } else {
                router.push("/expert/requests");
              }
            }}
            className={styles.backLink}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Back to Requests</span>
          </button>
        </div>

        {/* Main Layout Grid matched 1:1 with Seeker BookingDetailInfo */}
        <div className={styles.mainGrid}>
          {/* Left Main Column */}
          <div className={styles.mainCol}>
            {/* Booking Hero (Client Profile Card & Info Header) */}
            <div className={styles.bookingHero}>
              <article className={styles.bookingExpertCard}>
                {data.client.role ? (
                  <div className={styles.expertCategoryBadge}>
                    <span className={styles.expertCategoryDot} />
                    {data.client.role.toUpperCase()}
                  </div>
                ) : null}
                <div className={styles.bookingExpertImageWrap}>
                  <Image
                    src={data.client.avatar}
                    alt={data.client.name}
                    fill
                    className={styles.bookingExpertImage}
                    sizes="348px"
                    priority
                  />
                </div>
                <div className={styles.bookingExpertOverlay}>
                  <p className={styles.bookingExpertName}>
                    {data.client.name.toUpperCase()}
                    {data.client.isVerified && (
                      <BadgeCheck size={18} className={styles.expertVerified} aria-hidden="true" />
                    )}
                  </p>
                  {(data.client.role || data.client.company) && <p className={styles.bookingExpertDesc}>{[data.client.role, data.client.company].filter(Boolean).join(" • ")}</p>}
                </div>
              </article>

              <div className={styles.bookingExpertInfo}>
                <h1 className={`display ${styles.displayName}`}>
                  <span>{firstName}</span>
                  <span className="t-muted">{lastName}</span>
                </h1>

                {(data.client.role || data.client.company) && <p className={styles.roleSub}>{data.client.role}{data.client.company ? <> at <strong>{data.client.company}</strong></> : null}</p>}

                <div className={styles.starDivider}>
                  <span className={styles.dividerStar}>✦</span>
                  <span className={styles.dividerLine} />
                </div>

                {(data.client.totalSessions > 0 || data.client.stats.sessionsBooked > 0) && <div className={styles.ratingsRow}>
                  <div className={styles.ratingItem}>
                    <Star size={16} fill="#EAB308" stroke="#EAB308" />
                    <span className={styles.ratingText}>
                      <strong>{data.client.totalSessions}</strong> sessions completed
                    </span>
                  </div>
                  <div className={styles.ratingItem}>
                    <Briefcase size={16} className={styles.statsIcon} />
                    <span className={styles.ratingText}>
                      <strong>{data.client.stats.sessionsBooked} Bookings</strong>
                    </span>
                  </div>
                </div>}

                <div className={styles.metaRow}>
                  <div className={styles.metaItem}>
                    <div className={styles.metaIconBadge}>
                      <MapPin size={13} />
                    </div>
                    <span className={styles.metaVal}>{data.client.location}</span>
                  </div>
                  <div className={styles.metaItem}>
                    <div className={styles.metaIconBadge}>
                      <Clock size={13} />
                    </div>
                    <span className={styles.metaVal}>{data.client.timezone}</span>
                  </div>
                  {data.client.isOnline && (
                    <div className={`${styles.metaItem} ${styles.metaItemGreen}`}>
                      <Zap size={14} fill="currentColor" />
                      <span className={styles.metaVal}>Online now</span>
                    </div>
                  )}
                </div>

                <div className={styles.bioText}>
                  {data.title ? (
                    <p style={{ fontWeight: 700, color: "var(--ink)", marginBottom: "4px" }}>
                      Subject: {data.title}
                    </p>
                  ) : null}
                  <p style={{ margin: 0 }}>{data.proposal.summary}</p>
                </div>
              </div>
            </div>

            {/* Status Chewy Banner Anchor matched 1:1 with BookingDetailInfo */}
            <div className={styles.badgeFloatAnchor}>
              {requestStatus === "declined" || requestStatus === "cancelled" ? (() => {
                const isSeekerCancelled = data.cancelledByRole === "seeker";
                const isAdminCancelled = data.cancelledByRole === "admin";
                const reasonLabel = data.cancellationReasonLabel || data.cancellationReason || null;
                const rawNote = isAdminCancelled
                  ? (data.expertCancellationNotes ?? data.cancellationNotes)
                  : data.cancellationNotes;
                const trimmedNote = rawNote?.trim() || null;
                const showNote = Boolean(trimmedNote && trimmedNote !== reasonLabel);

                return (
                  <div className={styles.completedBadgeWrap}>
                    <div className={styles.chewyCard}>
                      <div className={`${styles.chewyTopHeader} ${styles.chewyTopHeaderRed}`}>
                        <span>
                          {isSeekerCancelled
                            ? "Cancelled by Seeker"
                            : isAdminCancelled
                              ? "Cancelled by Admin"
                              : "Session Cancelled"}
                        </span>
                      </div>
                      <div className={styles.chewyBody}>
                        <ul className={styles.cancelDetailsList}>
                          <li className={styles.cancelDetailItem}>
                            <strong className={styles.cancelDetailLabel}>Cancelled by:</strong>{" "}
                            {isSeekerCancelled
                              ? "Seeker"
                              : isAdminCancelled
                                ? "Platform Admin"
                                : "You (Expert)"}
                          </li>
                          {reasonLabel && (
                            <li className={styles.cancelDetailItem}>
                              <strong className={styles.cancelDetailLabel}>Reason:</strong>{" "}
                              {reasonLabel}
                            </li>
                          )}
                          {showNote && (
                            <li className={styles.cancelDetailItem}>
                              <strong className={styles.cancelDetailLabel}>Note:</strong>{" "}
                              {trimmedNote}
                            </li>
                          )}
                        </ul>
                      </div>
                    </div>
                  </div>
                );
              })() : requestStatus === "completed" || (requestStatus === "accepted" && isExpiredSession) ? (
                <div className={styles.completedBadgeWrap}>
                  <div className={styles.chewyCard}>
                    <div className={styles.chewyTopHeader}>
                      <span>Session Completed</span>
                    </div>
                    <div className={styles.chewyBody}>
                      <p className={styles.chewyDesc}>
                        The scheduled consultation has ended and is now part of your session history.
                      </p>
                    </div>
                  </div>
                </div>
              ) : requestStatus === "accepted" && !countdownText ? (
                <div className={styles.completedBadgeWrap}>
                  <div className={styles.chewyCard}>
                    <div className={styles.chewyTopHeader}>
                      <span>Session Active</span>
                    </div>
                    <div className={styles.chewyBody}>
                      <h3 className={styles.chewyTitle}>Your Session Is Live</h3>
                      <p className={styles.chewyDesc}>
                        Your client is waiting in the active room. Click below to join now.
                      </p>
                      <ContinueButton
                        label="Join Session"
                        onClick={() => setIsInActiveRoom(true)}
                        className={styles.giveReviewBtn}
                      />
                    </div>
                  </div>
                </div>
              ) : requestStatus === "accepted" && countdownText ? (
                <div className={styles.completedBadgeWrap}>
                  <div className={styles.chewyCard}>
                    <div className={`${styles.chewyTopHeader} ${styles.chewyTopHeaderBlue}`}>
                      <span>Your Session Starts In</span>
                    </div>
                    <div className={styles.chewyBody}>
                      <div className={styles.countdownValueDisplay}>{countdownText}</div>
                      <div className={styles.reviewEarnNotice}>
                        Join room activates {data.sessionAccess?.joinBeforeMinutes || 5}m prior
                      </div>
                    </div>
                  </div>
                </div>
              ) : (requestStatus === "new" || requestStatus === "pending") ? (
                <div className={styles.completedBadgeWrap}>
                  <div className={styles.chewyCard}>
                    <div className={`${styles.chewyTopHeader} ${styles.chewyTopHeaderAmber}`}>
                      <span>Awaiting Your Acceptance</span>
                    </div>
                    <div className={styles.chewyBody}>
                      <h3 className={styles.chewyTitle}>New Consultation Request</h3>
                      <p className={styles.chewyDesc}>
                        {data.client.name} requested a {data.sessionDetails.duration} session on {data.sessionDetails.requestedDate}.
                      </p>
                      <div style={{ display: "flex", gap: "10px", marginTop: "12px", width: "100%" }}>
                        <ContinueButton
                          label="Accept Request"
                          onClick={() => setShowAcceptModal(true)}
                          className={styles.giveReviewBtn}
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowDeclineModal(true)}
                          style={{
                            flex: 1,
                            padding: "10px 16px",
                            borderRadius: "8px",
                            fontWeight: 600,
                            fontSize: "14px",
                            border: "1px solid var(--scorpion)",
                            background: "transparent",
                            color: "var(--ink)",
                            cursor: "pointer",
                          }}
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Request Details Card */}
            <article className={styles.sessionCard}>
              <div className={styles.sectionHead}>
                <ClipboardList size={16} aria-hidden="true" />
                <h2 className={styles.sectionTitle}>Request Details</h2>
              </div>

              <div className={styles.sessionSummary}>
                <div className={styles.summaryMain}>
                  <span className={styles.summaryIconWrap} aria-hidden="true">
                    <SessionTypeIcon size={22} strokeWidth={2} />
                  </span>
                  <div className={styles.summaryCopy}>
                    <h1 className={styles.summaryTitle}>{data.sessionDetails.format}</h1>
                    <p className={styles.summaryMeta}>
                      Request ID: {data.id}
                    </p>
                    <p className={styles.summaryMeta}>
                      Submitted on {data.submittedDate}
                    </p>
                  </div>
                </div>
              </div>

              <div className={styles.sessionGrid}>
                <div className={styles.sessionInset}>
                  <span className={styles.sessionLabel}>Scheduled For</span>
                  <strong className={styles.sessionValue}>{data.sessionDetails.requestedDate}</strong>
                  <span className={styles.sessionHint}>{data.sessionDetails.duration}</span>
                </div>

                <div className={styles.sessionInset}>
                  <span className={styles.sessionLabel}>Duration & Format</span>
                  <strong className={styles.sessionValue}>{data.sessionDetails.duration}</strong>
                  <span className={styles.sessionHint}>{data.sessionDetails.format} • {data.sessionDetails.language}</span>
                </div>
              </div>
            </article>
          </div>

          {/* Right Sidebar Column */}
          <aside className={styles.rightCol}>
            <div className={styles.rightColInner}>
              {/* Payment Summary Card */}
              <div className={styles.bookingBox}>
                <div className={styles.bookingHeader}>
                  <span className={styles.bookingHeaderTitle}>Payment Summary</span>
                  <span className={styles.bookingHeaderDots} />
                  <div className={styles.soundwaveIcon} aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                </div>

                <div className={styles.panelBody}>
                  {(() => {
                    const paymentBadge = formatExpertPaymentStatus(data.paymentStatus);
                    return (
                      <div className={styles.paymentHead}>
                        <span className={styles.paymentStatusLabel}>Status</span>
                        <span
                          className={`${styles.paymentBadge} ${
                            paymentBadge.tone === "paid"
                              ? styles.paymentBadgePaid
                              : paymentBadge.tone === "failed"
                                ? styles.paymentBadgeFailed
                                : styles.paymentBadgePending
                          }`}
                        >
                          {paymentBadge.label}
                        </span>
                      </div>
                    );
                  })()}

                  <div className={styles.priceList}>
                    <div className={styles.priceRow}>
                      <span>Consultation Fee</span>
                      <strong>{data.paymentDetails?.consultationFee || data.sessionDetails.proposedPrice}</strong>
                    </div>
                    {data.paymentDetails && <>
                    <div className={styles.priceRow}>
                      <span>Platform Fee</span><strong>{data.paymentDetails.platformFee}</strong>
                    </div>
                    <div className={styles.priceRow}><span>GST</span><strong>{data.paymentDetails.gst}</strong></div>
                    <div className={styles.priceRow}><span>Credits Applied</span><strong>{data.paymentDetails.creditsApplied}</strong></div>
                    </>}
                  </div>

                  <div className={styles.totalRow}>
                    <span>Total Payout</span>
                    <strong>{data.paymentDetails?.payable || data.sessionDetails.proposedPrice}</strong>
                  </div>

                  <SecondaryCTA
                    label={downloadingPdf ? "Generating PDF…" : "Download Summary PDF"}
                    showArrow={false}
                    leadingIcon={<Download size={14} aria-hidden="true" />}
                    onClick={() => void handleDownloadSummary()}
                    disabled={downloadingPdf}
                    className={styles.sidebarInvoiceBtn}
                  />
                  {pdfError && <p role="alert" className={styles.policyText}>{pdfError}</p>}
                </div>

                <div className={styles.bookingFooter} aria-hidden="true" />
              </div>

              {/* Manage Request Card */}
              {requestStatus === "new" || requestStatus === "pending" || requestStatus === "accepted" ? (
                <div className={styles.bookingBox}>
                  <div className={styles.bookingHeader}>
                    <span className={styles.bookingHeaderTitle}>Manage Request</span>
                    <span className={styles.bookingHeaderDots} />
                    <div className={styles.soundwaveIcon} aria-hidden="true">
                      <span />
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>

                  <div className={styles.panelBody}>
                    <div className={styles.manageActions}>
                      {requestStatus === "new" || requestStatus === "pending" ? (
                        <>
                          <button
                            type="button"
                            className={styles.manageAction}
                            onClick={() => setShowAcceptModal(true)}
                          >
                            <span
                              className={styles.manageActionIcon}
                              style={{ background: "color-mix(in srgb, var(--green) 16%, var(--white))", color: "var(--green)" }}
                              aria-hidden="true"
                            >
                              <Check size={18} />
                            </span>
                            <span className={styles.manageActionCopy}>
                              <strong>Accept Request</strong>
                              <span>Confirm session for {data.sessionDetails.proposedPrice}</span>
                            </span>
                          </button>

                          <button
                            type="button"
                            className={styles.manageAction}
                            onClick={() => setShowDeclineModal(true)}
                          >
                            <span
                              className={`${styles.manageActionIcon} ${styles.manageActionIconDanger}`}
                              aria-hidden="true"
                            >
                              <X size={18} />
                            </span>
                            <span className={styles.manageActionCopy}>
                              <strong>Decline Request</strong>
                              <span>Decline booking and notify client</span>
                            </span>
                          </button>
                        </>
                      ) : requestStatus === "accepted" ? (() => {
                        const isLiveSessionActive = !countdownText && !isExpiredSession;
                        const isManageLocked = isExpiredSession || isLiveSessionActive;

                        return (
                          <>
                            <button
                              type="button"
                              disabled={isManageLocked}
                              className={`${styles.manageAction} ${
                                isManageLocked ? styles.manageActionDisabled : ""
                              }`}
                              onClick={() => {
                                if (!isManageLocked) setShowRescheduleModal(true);
                              }}
                            >
                              <span
                                className={styles.manageActionIcon}
                                style={{ background: "color-mix(in srgb, var(--ink) 10%, var(--white))", color: "var(--ink)" }}
                                aria-hidden="true"
                              >
                                <CalendarDays size={18} />
                              </span>
                              <span className={styles.manageActionCopy}>
                                <strong>Reschedule Session</strong>
                                <span>
                                  {isManageLocked
                                    ? "Unavailable during or after active session"
                                    : "Propose a new date or time for this session"}
                                </span>
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={isManageLocked}
                              className={`${styles.manageAction} ${
                                isManageLocked ? styles.manageActionDisabled : ""
                              }`}
                              onClick={() => {
                                if (!isManageLocked) setShowCancelModal(true);
                              }}
                            >
                              <span
                                className={`${styles.manageActionIcon} ${styles.manageActionIconDanger}`}
                                aria-hidden="true"
                              >
                                <X size={18} />
                              </span>
                              <span className={styles.manageActionCopy}>
                                <strong>Cancel Session</strong>
                                <span>
                                  {isManageLocked
                                    ? "Cancellation unavailable during active session"
                                    : "Cancel accepted session & notify client"}
                                </span>
                              </span>
                            </button>
                          </>
                        );
                      })() : null}
                    </div>

                    {requestStatus === "accepted" && (!countdownText || isExpiredSession) && (
                      <p className={styles.manageDisabledNotice}>
                        Unavailable — the live session join window is open or has ended. For urgent assistance, please contact Expert Support.
                      </p>
                    )}

                    <div className={styles.policyBox}>
                      <Info size={16} className={styles.policyIcon} aria-hidden="true" />
                      <p className={styles.policyText}>
                        <strong>Response Window:</strong> {data.respondTimeLeft}. Escrow funds are held safely until session completion.
                      </p>
                    </div>
                  </div>

                  <div className={styles.bookingFooter} aria-hidden="true" />
                </div>
              ) : null}

              {/* Need Assistance Box */}
              <div className={styles.bookingBox}>
                <div className={styles.bookingHeader}>
                  <span className={styles.bookingHeaderTitle}>Need Assistance?</span>
                  <span className={styles.bookingHeaderDots} />
                  <div className={styles.soundwaveIcon} aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                </div>

                <div className={styles.panelBody}>
                  <div className={styles.helpList}>
                    <button
                      type="button"
                      data-support-trigger="true"
                      onClick={() => toggleGlobalSupportForm()}
                      className={styles.helpItem}
                    >
                      <Headphones size={16} aria-hidden="true" />
                      <span>Contact Expert Support</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsReportModalOpen(true)}
                      className={styles.helpItem}
                    >
                      <Flag size={16} aria-hidden="true" />
                      <span>Report Client Issue</span>
                    </button>
                  </div>
                </div>

                <div className={styles.bookingFooter} aria-hidden="true" />
              </div>
            </div>
          </aside>
        </div>
      </div>

      {/* Modals */}
      {showAcceptModal && (
        <AcceptRequestModal
          request={clientRequestAdapter}
          onClose={() => setShowAcceptModal(false)}
          onConfirm={handleConfirmAccept}
        />
      )}

      {showDeclineModal && (
        <DeclineRequestModal
          request={clientRequestAdapter}
          onClose={() => setShowDeclineModal(false)}
          onConfirm={handleConfirmDecline}
        />
      )}

      {showCancelModal && (
        <ExpertCancelModal
          request={clientRequestAdapter}
          isOpen={showCancelModal}
          onClose={() => setShowCancelModal(false)}
          onReschedule={() => {
            setShowCancelModal(false);
            setShowRescheduleModal(true);
          }}
          onCancelled={async (result) => {
            if (result?.request) {
              const detail = mapExpertRequestDetail(result.request);
              setData(detail);
              setRequestStatus(detail.status);
              updateStoredRequestStatus(detail.id, detail.status);
            } else {
              await loadRequestDetail();
            }
          }}
        />
      )}

      {showRescheduleModal && (
        <RescheduleRequestModal
          request={clientRequestAdapter}
          onClose={() => setShowRescheduleModal(false)}
          onConfirmReschedule={(_reqId, slotLabel, _note) => {
            setShowRescheduleModal(false);
          }}
        />
      )}

      {isReportModalOpen && (
        <ExpertReportForm
          request={data}
          onClose={() => setIsReportModalOpen(false)}
        />
      )}
    </section>
  );
}
