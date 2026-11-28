"use client";

import { useCallback, useMemo, useRef, useState, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Breadcrumbs from "@/components/ui/Breadcrumbs";
import { useSeekerBreadcrumbs } from "@/components/seeker/SeekerShellContext";
import type { BookingDetail } from "@/lib/seekerDashboard";
import ActiveRoom from "./ActiveRoom";
import ReviewScreen from "./ReviewScreen";
import { getBookingReview, submitBookingReview, type ReviewFeedbackDetails } from '@/lib/reviewApi';
import { completeAgoraSession } from "@/lib/agoraSessionApi";
import { getSessionClosesAtMs } from "@/lib/sessionWindowState";
import BookingDetailInfo from "./BookingDetailInfo";
import { useAgoraRoom, type AgoraTextMessage } from "@/hooks/useAgoraRoom";

type BookingDetailViewProps = {
  booking: BookingDetail;
  onRefreshBooking?: () => Promise<void>;
};

export default function BookingDetailView({ booking, onRefreshBooking }: BookingDetailViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const action = searchParams.get("action");
  const from = searchParams.get("from");

  // Session states: 'detail' | 'active' | 'completed'
  const [sessionState, setSessionState] = useState<'detail' | 'active' | 'completed'>(
    action === 'join' && booking.sessionAccess?.canJoin
      ? 'active'
      : (booking.status === 'completed' ? 'completed' : 'detail')
  );

  useEffect(() => {
    if (action === 'join' && booking.sessionAccess?.canJoin) {
      setSessionState('active');
    }
  }, [action, booking.sessionAccess?.canJoin]);

  // Chat messages
  const [chatMessages, setChatMessages] = useState<Array<{
    id: string;
    sender: 'seeker' | 'expert';
    text: string;
    timestamp: string;
  }>>([]);

  const [newMessage, setNewMessage] = useState("");
  const handleAgoraMessage = useCallback((message: AgoraTextMessage) => {
    setChatMessages((previous) => [...previous, {
      ...message,
      id: message.id || `agora-${Date.now()}-${Math.random()}`,
      timestamp: new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    }]);
  }, []);
  const agora = useAgoraRoom({
    bookingId: booking.id,
    role: "seeker",
    enabled: sessionState === "active",
    requestVideo: booking.consultationType === "video",
    requestAudio: booking.consultationType !== "text",
    onMessage: handleAgoraMessage,
  });

  // Notes tab state
  const [notes, setNotes] = useState("");
  const [notesSavedStatus, setNotesSavedStatus] = useState<"idle" | "saving" | "saved">("idle");

  // Submitted review details (persisted during current page mount)
  const [submittedReview, setSubmittedReview] = useState<{
    rating: number;
    comment: string;
    date: string;
    reply?: string | null;
  } | null>(null);
  const [canReview, setCanReview] = useState(false);

  // Notes autosave simulation
  useEffect(() => {
    if (!notes) return;
    const savingTimeout = setTimeout(() => {
      setNotesSavedStatus("saving");
    }, 0);
    const savedTimeout = setTimeout(() => {
      setNotesSavedStatus("saved");
    }, 800);
    return () => {
      clearTimeout(savingTimeout);
      clearTimeout(savedTimeout);
    };
  }, [notes]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim()) return;

    const sent = await agora.sendMessage(newMessage);
    if (sent) setNewMessage("");
  };

  const expirySyncedForRef = useRef<string | null>(null);
  const closesAtMs = useMemo(() => getSessionClosesAtMs(booking), [booking]);

  useEffect(() => {
    let active = true;
    setSubmittedReview(null);
    setCanReview(false);
    getBookingReview(booking.id).then(({ review, canReview }) => {
      if (active) setCanReview(canReview);
      if (active && review) setSubmittedReview({ rating: review.rating, comment: review.comment, date: new Date(review.createdAt).toLocaleDateString('en-IN'), reply: review.reply });
    }).catch((error) => console.error('Unable to load review:', error.message));
    return () => { active = false; };
  }, [booking.id, booking.status, sessionState]);

  useEffect(() => {
    if (booking.status !== "confirmed" || closesAtMs === null) return;
    let active = true;
    const triggerExpirySync = () => {
      if (expirySyncedForRef.current === booking.id) return;
      expirySyncedForRef.current = booking.id;
      void completeAgoraSession(booking.id, "seeker")
        .catch(() => undefined)
        .then(() => onRefreshBooking?.())
        .catch(() => undefined)
        .then(() => getBookingReview(booking.id))
        .then(({ review, canReview: nextCanReview }) => {
          if (!active) return;
          setCanReview(nextCanReview);
          if (review) {
            setSubmittedReview({
              rating: review.rating,
              comment: review.comment,
              date: new Date(review.createdAt).toLocaleDateString("en-IN"),
              reply: review.reply,
            });
          }
          setSessionState((prev) => (prev === "active" ? prev : "completed"));
        })
        .catch(() => undefined);
    };

    const remaining = closesAtMs - Date.now();
    if (remaining <= 0) {
      triggerExpirySync();
      return () => { active = false; };
    }

    const timer = window.setTimeout(triggerExpirySync, remaining + 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [booking.id, booking.status, closesAtMs, onRefreshBooking]);

  const handleSubmitReview = async (
    rating: number,
    comment: string,
    details?: ReviewFeedbackDetails,
  ) => {
    const { review, creditsAwarded } = await submitBookingReview(booking.id, rating, comment, details);
    setCanReview(false);
    setSubmittedReview({
      rating: review.rating,
      comment: review.comment,
      date: new Date(review.createdAt).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric"
      })
    });
    setSessionState('completed');
    return creditsAwarded;
  };

  const breadcrumbNode = useMemo(() => {
    if (sessionState === "active") {
      return null;
    }
    return (
      <Breadcrumbs
        items={[
          { label: "Bookings", href: "/seeker/bookings" },
          { label: booking.referenceId },
        ]}
      />
    );
  }, [booking.referenceId, sessionState]);

  useSeekerBreadcrumbs(breadcrumbNode);

  if (sessionState === 'active') {
    return (
      <ActiveRoom
        booking={booking}
        notes={notes}
        setNotes={setNotes}
        notesSavedStatus={notesSavedStatus}
        chatMessages={chatMessages}
        newMessage={newMessage}
        setNewMessage={setNewMessage}
        onSendMessage={handleSendMessage}
        agora={agora}
        onLeaveRoom={() => {
          if (from === "calendar") {
            router.push("/seeker/bookings");
          } else {
            setSessionState('detail');
            router.replace(`/seeker/bookings/${booking.id}`);
          }
        }}
        onFinishSession={async () => {
          if (closesAtMs !== null && Date.now() < closesAtMs) {
            setSessionState("detail");
            router.replace(`/seeker/bookings/${booking.id}`);
            return;
          }
          await completeAgoraSession(booking.id, "seeker").catch(() => undefined);
          await onRefreshBooking?.().catch(() => undefined);
          setSessionState("completed");
          router.replace(`/seeker/bookings/${booking.id}/?action=review`);
        }}
      />
    );
  }

  return (
    <BookingDetailInfo
      booking={booking}
      sessionState={sessionState}
      onJoinSession={() => setSessionState('active')}
      onSubmitReview={handleSubmitReview}
      submittedReview={submittedReview}
      canReview={canReview}
      notes={notes}
    />
  );
}
