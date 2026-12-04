"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import {
  BadgeCheck,
  Captions,
  Clock,
  Disc,
  Flag,
  Headphones,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  Phone,
  PlusCircle,
  ScreenShare,
  Shield,
  Video,
  VideoOff,
} from "lucide-react";
import ConfirmModal from "@/components/ui/ConfirmModal";
import ContinueButton from "@/components/ui/ContinueButton";
import ReportForm from "@/app/seeker/report/[bookingId]/ReportForm";
import { formatCurrency, type BookingDetail } from "@/lib/seekerDashboard";
import styles from "./ActiveRoom.module.css";
import type { AgoraRoomState } from "@/hooks/useAgoraRoom";
import ExtendSessionChatOverlay from "@/components/demo/ExtendSessionChatOverlay";
import { openRazorpayCheckout } from "@/lib/razorpay";
import { verifyExtensionPayment } from "@/lib/seekerBookingApi";
import { toggleGlobalSupportForm } from "@/lib/supportApi";

export type ChatMessage = {
  id: string;
  sender: "seeker" | "expert";
  text: string;
  timestamp: string;
};

export type ActiveVideoRoomProps = {
  booking: BookingDetail;
  notes: string;
  setNotes: (notes: string) => void;
  notesSavedStatus: "idle" | "saving" | "saved";
  chatMessages: ChatMessage[];
  newMessage: string;
  setNewMessage: (msg: string) => void;
  onSendMessage: (e: React.FormEvent) => void;
  onLeaveRoom: () => void;
  onFinishSession: () => void;
  agora: AgoraRoomState;
};

export default function ActiveVideoRoom({
  booking,
  notes,
  setNotes,
  notesSavedStatus,
  chatMessages,
  newMessage,
  setNewMessage,
  onSendMessage,
  onLeaveRoom,
  onFinishSession,
  agora,
}: ActiveVideoRoomProps) {
  const isAudioOnly = ["audio", "shoutout"].includes(String(booking.consultationType));
  // Video toggle states
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(isAudioOnly);
  const [isTranscriptVisible, setIsTranscriptVisible] = useState(true);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(() => Math.max(0, Math.ceil(
    (new Date(booking.scheduledEndAt || Date.now()).getTime() - Date.now()) / 1000,
  )));
  const [isExtendChatOpen, setIsExtendChatOpen] = useState(false);
  const [extensionMessagesVisible, setExtensionMessagesVisible] = useState(true);
  const [extensionPaymentOrder, setExtensionPaymentOrder] = useState<{ id: string; amount: number; currency: string } | null>(null);
  const [extensionPaymentBusy, setExtensionPaymentBusy] = useState(false);

  const videoContainerRef = useRef<HTMLDivElement>(null);
  const remoteVideoElementRef = useRef<HTMLDivElement>(null);
  const localVideoElementRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (remoteVideoElementRef.current) agora.playRemoteVideo(remoteVideoElementRef.current);
  }, [agora, agora.remoteVideoVersion]);
  useEffect(() => {
    if (localVideoElementRef.current) agora.playLocalVideo(localVideoElementRef.current);
  }, [agora, agora.status]);

  useEffect(() => {
    const timer = setInterval(() => {
      const endAt = agora.scheduledEndAt || booking.scheduledEndAt;
      setSecondsRemaining(endAt ? Math.max(0, Math.ceil((new Date(endAt).getTime() - Date.now()) / 1000)) : 0);
    }, 1000);
    return () => clearInterval(timer);
  }, [agora.scheduledEndAt, booking.scheduledEndAt]);

  useEffect(() => {
    if (agora.hasEnded) onFinishSession();
  }, [agora.hasEnded, onFinishSession]);

  const formatTimer = (totalSecs: number) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const handleExtendSession = () => {
    setIsExtendChatOpen(true);
    setExtensionMessagesVisible(true);
  };

  const handleExtensionPayment = (order: { id: string; amount: number; currency: string }) => {
    setExtensionPaymentOrder(order);
  };

  const payForExtension = async () => {
    if (!extensionPaymentOrder || extensionPaymentBusy) return;
    setExtensionPaymentBusy(true);
    try {
      const payment = await openRazorpayCheckout({ order: extensionPaymentOrder, expertName: booking.expert.name,
        userName: "Seeker", userEmail: "", userPhone: "" });
      const result = await verifyExtensionPayment(booking.id, payment);
      agora.applyExtendedEndAt(result.extendedEndAt);
      setExtensionPaymentOrder(null);
      setIsExtendChatOpen(false);
    } catch (error) {
      console.error("Extension payment failed:", error);
    } finally {
      setExtensionPaymentBusy(false);
    }
  };

  const toggleFullscreen = () => {
    if (!videoContainerRef.current) return;

    if (!document.fullscreenElement) {
      videoContainerRef.current.requestFullscreen().catch((err) => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`);
      });
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, []);

  // Reusable confirmation modal state
  const [confirmModalConfig, setConfirmModalConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    confirmText: string;
    cancelText: string;
    variant: "warning" | "danger" | "default";
    onConfirmAction: () => void;
  }>({
    isOpen: false,
    title: "",
    message: "",
    confirmText: "",
    cancelText: "",
    variant: "default",
    onConfirmAction: () => { },
  });



  const handleLeaveClick = () => {
    setConfirmModalConfig({
      isOpen: true,
      title: "Leave Active Video Session?",
      message: "Are you sure you want to leave the video call? You can return anytime before the consultation ends.",
      confirmText: "Yes, Leave",
      cancelText: "No, Stay",
      variant: "warning",
      onConfirmAction: onLeaveRoom,
    });
  };

  const handleFinishClick = () => {
    setConfirmModalConfig({
      isOpen: true,
      title: "Finish Consultation?",
      message: (
        <ul
          style={{
            listStyle: "disc",
            textAlign: "left",
            paddingLeft: "20px",
            width: "fit-content",
            maxWidth: "100%",
            margin: "0 auto",
          }}
        >
          <li>Are you sure you want to leave this session?</li>
          <li>You can rejoin anytime before the session ends.</li>
        </ul>
      ),
      confirmText: "Yes, Finish Session",
      cancelText: "No, Keep Call Active",
      variant: "danger",
      onConfirmAction: () => { void agora.stopTranscription().finally(onFinishSession); },
    });
  };

  return (
    <section className={styles.sessionRoom}>
      <div className="container">
        <div className={styles.roomGrid}>
          {/* Left Column: Video Feed & Live Transcript */}
          <div className={styles.roomMain}>
            <div ref={videoContainerRef} className={styles.videoFeedContainer}>
              {isAudioOnly ? (
                <div className={styles.videoPlaceholder}>
                  <div className={styles.videoPlaceholderAvatar}>
                    <Image
                      src={booking.expert.image}
                      alt={booking.expert.name}
                      fill
                      sizes="120px"
                      className={styles.placeholderAvatarImg}
                    />
                  </div>
                  <span>Video Paused</span>
                </div>
              ) : (
                <div className={styles.activeVideoFeed}>
                  <div ref={remoteVideoElementRef} style={{ position: "absolute", inset: 0, zIndex: 1 }} />
                  <Image
                    src={booking.expert.image}
                    alt={booking.expert.name}
                    fill
                    className={styles.videoFeedImage}
                    priority
                  />
                  <div className={styles.localVideoPip}>
                    <div
                      ref={localVideoElementRef}
                      className={styles.localVideoFeed}
                      style={{ opacity: isVideoOff ? 0 : 1 }}
                    />
                    {isVideoOff && (
                      <div className={styles.localVideoOffOverlay} aria-label="Camera off">
                        <VideoOff size={18} />
                        <span>Camera Off</span>
                      </div>
                    )}
                    {isMuted && (
                      <div className={styles.localMuteBadge} aria-label="Microphone muted" title="Microphone muted">
                        <MicOff size={12} />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Top Left Recording Badge */}
              {isRecording && (
                <div className={styles.recordingBadge}>
                  <span className={styles.recordingDot} />
                  <span>REC</span>
                </div>
              )}

              {/* Top Right Timer Badge & Extend Session Button (When Red) */}
              <div className={styles.videoTopRightBar}>
                <div
                  className={`${styles.timerBadge} ${secondsRemaining > 300
                    ? styles.timerGreen
                    : secondsRemaining > 120
                      ? styles.timerYellow
                      : styles.timerRed
                    }`}
                >
                  <Clock size={18} className={styles.timerIcon} />
                  <span>{formatTimer(secondsRemaining)} remaining</span>
                </div>

                {secondsRemaining > 0 && secondsRemaining <= agora.extensionOfferBeforeMinutes * 60 && (
                  <ContinueButton
                    label="Extend Session"
                    showArrow={false}
                    onClick={handleExtendSession}
                    className={styles.extendSessionBtnPrimary}
                    title="Extend session by 15 minutes"
                  />
                )}
              </div>

              {/* Google Meet style Video Call Controls Overlay */}
              <div className={styles.videoControls}>
                <button
                  type="button"
                  className={`${styles.controlBtn} ${isMuted ? styles.controlBtnDanger : ""}`}
                  onClick={() => { void agora.toggleMute(); setIsMuted(!isMuted); }}
                  title={isMuted ? "Unmute Mic" : "Mute Mic"}
                >
                  {isMuted ? <MicOff size={16} /> : <Mic size={16} />}
                </button>

                <button
                  type="button"
                  className={`${styles.controlBtn} ${isVideoOff ? styles.controlBtnDanger : ""}`}
                  onClick={() => { if (!isAudioOnly) { void agora.toggleVideo(); setIsVideoOff(!isVideoOff); } }}
                  disabled={isAudioOnly}
                  title={isVideoOff ? "Turn Video On" : "Turn Video Off"}
                >
                  {isVideoOff ? <VideoOff size={16} /> : <Video size={16} />}
                </button>

                <button
                  type="button"
                  className={`${styles.controlBtn} ${isRecording ? styles.controlBtnRecording : ""}`}
                  onClick={() => setIsRecording(!isRecording)}
                  title={isRecording ? "Stop Recording" : "Start Recording"}
                >
                  <Disc size={16} />
                </button>

                <button
                  type="button"
                  className={`${styles.controlBtn} ${isTranscriptVisible ? styles.controlBtnActive : ""}`}
                  onClick={() => setIsTranscriptVisible(!isTranscriptVisible)}
                  title={isTranscriptVisible ? "Hide Captions" : "Show Captions"}
                >
                  <Captions size={16} />
                </button>

                <button
                  type="button"
                  className={styles.controlBtn}
                  onClick={toggleFullscreen}
                  title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
                >
                  {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
                </button>

                <button
                  type="button"
                  className={`${styles.controlBtn} ${styles.controlBtnEndCall}`}
                  onClick={handleFinishClick}
                  title="End Call"
                >
                  <Phone size={16} style={{ transform: "rotate(135deg)" }} />
                </button>
              </div>
              {isExtendChatOpen ? (
                <button type="button" onClick={() => setExtensionMessagesVisible((value) => !value)} className={styles.extensionMessageToggle}>
                  {extensionMessagesVisible ? "Hide extension messages" : "Show extension messages"}
                </button>
              ) : null}
            </div>

            <ExtendSessionChatOverlay role="seeker" bookingId={booking.id} isOpen={isExtendChatOpen}
              isVisible={extensionMessagesVisible}
              expertName={booking.expert.name} expertImage={booking.expert.image} clientName="You"
              clientImage="/assets/img/manportrait.png" onPaymentRequired={handleExtensionPayment}
              onExtensionActivated={agora.applyExtendedEndAt}
              onPendingExtensionSync={() => setIsExtendChatOpen(true)}
              onExtendSessionAdded={(secs) => setSecondsRemaining((prev) => prev + secs)}
              channelName={`jatayu_session_${booking.id || "agora"}`} />

            {extensionPaymentOrder ? (
              <aside className={styles.extensionPaymentDrawer} role="dialog" aria-label="Pay for session extension">
                <button type="button" className={styles.extensionPaymentClose} onClick={() => setExtensionPaymentOrder(null)}>×</button>
                <strong>Complete extension payment</strong>
                <p>The expert approved your request. Payment must be captured before the session time is extended.</p>
                <div className={styles.extensionPaymentAmount}>
                  ₹{(extensionPaymentOrder.amount / 100).toLocaleString("en-IN")}
                </div>
                <ContinueButton label={extensionPaymentBusy ? "Opening payment…" : "Pay with Razorpay"}
                  disabled={extensionPaymentBusy} onClick={() => void payForExtension()} />
              </aside>
            ) : null}

            {/* Live Transcript Panel */}
            {isTranscriptVisible && (
              <div className={styles.transcriptPanel}>
                <div className={styles.transcriptHeader}>
                  <Captions size={14} className={styles.transcriptIcon} />
                  <span className={styles.transcriptTitle}>Transcript</span>
                  <span className={styles.bookingHeaderDots} />
                  <div className={styles.soundwaveIcon} aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                </div>

                <div className={styles.transcriptBody}>
                  {agora.transcriptSegments.length === 0 ? (
                    <div className={styles.transcriptLine}><span className={styles.transcriptText}>Live transcript will appear when someone speaks.</span></div>
                  ) : agora.transcriptSegments.map((segment) => (
                    <div className={`${styles.transcriptLine} ${!segment.isFinal ? styles.transcriptLineCurrent : ''}`} key={`${segment.speakerUid}-${segment.sequence}`}>
                      <span className={`${styles.transcriptSpeaker} ${segment.speakerUid === '1' ? styles.transcriptSpeakerYou : ''}`}>
                        {segment.speakerUid === '1' ? 'You' : 'Expert'}
                      </span>
                      <span className={styles.transcriptText}>{segment.text}</span>
                      <span className={styles.transcriptTime}>{formatTimer(Math.floor(segment.startMs / 1000))}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Expert summary + Notes notepad + Need Help */}
          <aside className={styles.roomSidebar}>
            <div className={styles.roomSidebarInner}>
              {/* Session Info Box */}
              <div className={styles.bookingBox}>
                <div className={styles.bookingHeader}>
                  <span className={styles.bookingHeaderTitle}>Session Info</span>
                  <span className={styles.bookingHeaderDots} />
                  <div className={styles.soundwaveIcon} aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
                <div className={styles.panelBody}>
                  <div className={styles.sessionInfoExpertRow}>
                    <div className={styles.sessionInfoExpertAvatar}>
                      <Image
                        src={booking.expert.image}
                        alt={booking.expert.name}
                        fill
                        className={styles.sessionInfoExpertImg}
                        sizes="52px"
                      />
                    </div>
                    <div className={styles.sessionInfoExpertText}>
                      <h3 className={styles.sessionInfoExpertName}>
                        {booking.expert.name}
                        <BadgeCheck size={14} className={styles.verifiedIcon} />
                      </h3>
                      <p className={styles.sessionInfoExpertRole}>
                        {booking.expert.role || "Startup & VC Expert"}
                      </p>
                    </div>
                  </div>

                  <div className={styles.sessionInfoDetailsList}>
                    <div className={styles.sessionInfoDetailRow}>
                      <span className={styles.sessionInfoDetailKey}>Booking ID</span>
                      <strong className={styles.sessionInfoDetailVal}>
                        {booking.referenceId}
                      </strong>
                    </div>
                    <div className={styles.sessionInfoDetailRow}>
                      <span className={styles.sessionInfoDetailKey}>Service</span>
                      <strong className={styles.sessionInfoDetailVal}>
                        1:1 Video Call
                      </strong>
                    </div>
                    <div className={styles.sessionInfoDetailRow}>
                      <span className={styles.sessionInfoDetailKey}>Amount Paid</span>
                      <strong className={styles.sessionInfoDetailVal}>
                        {formatCurrency(booking.totalPaid)}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Notepad Box */}
              <div className={styles.bookingBox}>
                <div className={styles.bookingHeader}>
                  <span className={styles.bookingHeaderTitle}>Session Notes</span>
                  <span className={styles.bookingHeaderDots} />
                  <div className={styles.soundwaveIcon} aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
                <div className={styles.panelBody}>
                  <div className={styles.notepadContainer}>
                    <textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Type personal advice, milestones, or to-dos shared during the session here..."
                      className={styles.notepadArea}
                    />
                    <div className={styles.notepadFooter}>
                      <span>Your notes are private and auto-saved.</span>
                      {notesSavedStatus !== "idle" && (
                        <span
                          className={`${styles.saveStatus} ${
                            notesSavedStatus === "saving"
                              ? styles["saveStatus-saving"]
                              : styles["saveStatus-saved"]
                          }`}
                        >
                          {notesSavedStatus === "saving" ? "Saving..." : "Saved ✓"}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Help and Support Box */}
              <div className={styles.bookingBox}>
                <div className={styles.bookingHeader}>
                  <span className={styles.bookingHeaderTitle}>Help and Support</span>
                  <span className={styles.bookingHeaderDots} />
                  <div className={styles.soundwaveIcon} aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                </div>

                <div className={styles.panelBody}>
                  <p className={styles.helpCopy}>
                    Having issues with your booking or the expert? Our support team is
                    here to help.
                  </p>
                  <ul className={styles.helpLinks}>
                    <li>
                      <button
                        type="button"
                        data-support-trigger="true"
                        onClick={() => toggleGlobalSupportForm()}
                        className={styles.helpLink}
                      >
                        <Headphones size={14} aria-hidden="true" />
                        Contact Support
                      </button>
                    </li>
                    <li>
                      <Link href="/terms-of-service/" className={styles.helpLink}>
                        <Shield size={14} aria-hidden="true" />
                        Quality Assurance Policy
                      </Link>
                    </li>
                    <li>
                      <button
                        type="button"
                        onClick={() => setIsReportModalOpen(true)}
                        className={styles.helpLinkDanger}
                      >
                        <Flag size={14} aria-hidden="true" />
                        Report an Issue
                      </button>
                    </li>
                  </ul>
                </div>

                <div className={styles.bookingFooter} aria-hidden="true" />
              </div>
            </div>
          </aside>
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmModalConfig.isOpen}
        onClose={() => setConfirmModalConfig((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={confirmModalConfig.onConfirmAction}
        title={confirmModalConfig.title}
        message={confirmModalConfig.message}
        confirmText={confirmModalConfig.confirmText}
        cancelText={confirmModalConfig.cancelText}
        variant={confirmModalConfig.variant}
      />

      {isReportModalOpen && (
        <ReportForm
          booking={booking}
          onClose={() => setIsReportModalOpen(false)}
        />
      )}
    </section>
  );
}
