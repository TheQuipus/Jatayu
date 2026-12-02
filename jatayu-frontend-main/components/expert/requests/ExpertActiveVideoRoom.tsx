"use client";

import Image from "next/image";
import Link from "next/link";
import React, { useCallback, useState, useEffect, useRef } from "react";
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
import ExpertReportForm from "@/app/expert/(app)/report/[requestId]/ExpertReportForm";
import styles from "@/components/seeker/bookings/ActiveRoom.module.css";
import { useAgoraRoom } from "@/hooks/useAgoraRoom";
import { usePersistentSessionNotes } from "@/hooks/usePersistentSessionNotes";
import ExtendSessionChatOverlay from "@/components/demo/ExtendSessionChatOverlay";
import { toggleGlobalSupportForm } from "@/lib/supportApi";

export type ChatMessage = {
  id: string;
  sender: "expert" | "client";
  text: string;
  timestamp: string;
};

export type ExpertActiveVideoRoomProps = {
  requestId?: string;
  clientName: string;
  clientAvatar: string;
  clientRole?: string;
  title: string;
  proposedPrice?: string;
  formatLabel?: string;
  scheduledEndAt?: string;
  onLeaveRoom: () => void;
  onFinishSession: () => void;
};

export default function ExpertActiveVideoRoom({
  requestId = "req-1",
  clientName,
  clientAvatar,
  clientRole = "Head of Product",
  title,
  proposedPrice = "₹2,400.00",
  formatLabel = "Video Call",
  scheduledEndAt,
  onLeaveRoom,
  onFinishSession,
}: ExpertActiveVideoRoomProps) {
  const isAudioOnly = /audio|voice/i.test(formatLabel);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(isAudioOnly);
  const [isTranscriptVisible, setIsTranscriptVisible] = useState(true);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(() => Math.max(0, Math.ceil(
    (new Date(scheduledEndAt || Date.now()).getTime() - Date.now()) / 1000,
  )));
  const [extendNotification, setExtendNotification] = useState<string | null>(null);
  const [extensionMessagesVisible, setExtensionMessagesVisible] = useState(true);

  const { notes, setNotes, notesSavedStatus } = usePersistentSessionNotes("expert", requestId);

  const videoContainerRef = useRef<HTMLDivElement>(null);
  const remoteVideoElementRef = useRef<HTMLDivElement>(null);
  const localVideoElementRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const ignoreChatMessage = useCallback(() => undefined, []);
  const agora = useAgoraRoom({ bookingId: requestId, role: "expert", enabled: true, requestVideo: !isAudioOnly, onMessage: ignoreChatMessage });
  useEffect(() => {
    if (remoteVideoElementRef.current) agora.playRemoteVideo(remoteVideoElementRef.current);
  }, [agora, agora.remoteVideoVersion]);
  useEffect(() => {
    if (localVideoElementRef.current) agora.playLocalVideo(localVideoElementRef.current);
  }, [agora, agora.status]);

  useEffect(() => {
    const timer = setInterval(() => {
      const endAt = agora.scheduledEndAt || scheduledEndAt;
      setSecondsRemaining(endAt ? Math.max(0, Math.ceil((new Date(endAt).getTime() - Date.now()) / 1000)) : 0);
    }, 1000);
    return () => clearInterval(timer);
  }, [agora.scheduledEndAt, scheduledEndAt]);

  useEffect(() => {
    if (agora.hasEnded) onFinishSession();
  }, [agora.hasEnded, onFinishSession]);

  const formatTimer = (totalSecs: number) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const handleExtendSession = () => {
    setSecondsRemaining((prev) => prev + 900);
    setExtendNotification("Session successfully extended by 15 minutes!");
    setTimeout(() => {
      setExtendNotification(null);
    }, 4000);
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

  const dummyReportData = {
    id: requestId,
    client: {
      name: clientName,
      avatar: clientAvatar,
    },
    title,
    submittedDate: "Today",
    sessionDetails: {
      proposedPrice,
      format: formatLabel,
      requestedDate: "Today",
      duration: "30 mins",
    },
  };

  return (
    <section className={styles.sessionRoom}>
      {agora.status === "error" ? <p role="alert" style={{ textAlign: "center" }}>{agora.error}</p> : null}
      <div className="container">
        <div className={styles.roomGrid}>
          {/* Left Column: Video Feed & Live Transcript */}
          <div className={styles.roomMain}>
            <div ref={videoContainerRef} className={styles.videoFeedContainer}>
              {isAudioOnly ? (
                <div className={styles.videoPlaceholder}>
                  <div className={styles.videoPlaceholderAvatar}>
                    <Image
                      src={clientAvatar || "/assets/img/avatar1.png"}
                      alt={clientName}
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
                    src={
                      clientAvatar &&
                        !clientAvatar.includes("avatar")
                        ? clientAvatar
                        : "/assets/img/manportrait.png"
                    }
                    alt={clientName}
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

              {/* Top Right Timer Badge & Extend Session Button */}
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
              </div>

              {/* Video Call Controls Overlay */}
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
              <button type="button" onClick={() => setExtensionMessagesVisible((value) => !value)} className={styles.extensionMessageToggle}>
                {extensionMessagesVisible ? "Hide extension messages" : "Show extension messages"}
              </button>
            </div>

            {extensionMessagesVisible ? (
              <ExtendSessionChatOverlay role="expert" bookingId={requestId} expertName="You (Expert)"
                expertImage="/assets/img/team1.png" clientName={clientName}
                clientImage={clientAvatar || "/assets/img/manportrait.png"}
                onExtensionActivated={agora.applyExtendedEndAt}
                onExtendSessionAdded={(secs) => setSecondsRemaining((prev) => prev + secs)}
                channelName={`jatayu_session_${requestId || "agora"}`} />
            ) : null}

            {/* Live AI Transcript Panel */}
            {isTranscriptVisible && (
              <div className={styles.transcriptPanel}>
                <div className={styles.transcriptHeader}>
                  <Captions size={14} className={styles.transcriptIcon} />
                  <span className={styles.transcriptTitle}>Live Transcript</span>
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
                      <span className={`${styles.transcriptSpeaker} ${segment.speakerUid === '2' ? styles.transcriptSpeakerYou : ''}`}>
                        {segment.speakerUid === '2' ? 'You' : 'Client'}
                      </span>
                      <span className={styles.transcriptText}>{segment.text}</span>
                      <span className={styles.transcriptTime}>{formatTimer(Math.floor(segment.startMs / 1000))}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Client summary + Notes notepad + Need Help */}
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
                        src={clientAvatar || "/assets/img/avatar1.png"}
                        alt={clientName}
                        fill
                        className={styles.sessionInfoExpertImg}
                        sizes="52px"
                      />
                    </div>
                    <div className={styles.sessionInfoExpertText}>
                      <h3 className={styles.sessionInfoExpertName}>
                        {clientName}
                        <BadgeCheck size={14} className={styles.verifiedIcon} />
                      </h3>
                      <p className={styles.sessionInfoExpertRole}>{clientRole}</p>
                    </div>
                  </div>

                  <div className={styles.sessionInfoDetailsList}>
                    <div className={styles.sessionInfoDetailRow}>
                      <span className={styles.sessionInfoDetailKey}>Request ID</span>
                      <strong className={styles.sessionInfoDetailVal}>{requestId}</strong>
                    </div>
                    <div className={styles.sessionInfoDetailRow}>
                      <span className={styles.sessionInfoDetailKey}>Service</span>
                      <strong className={styles.sessionInfoDetailVal}>{formatLabel}</strong>
                    </div>
                    <div className={styles.sessionInfoDetailRow}>
                      <span className={styles.sessionInfoDetailKey}>Payout Amount</span>
                      <strong className={styles.sessionInfoDetailVal}>{proposedPrice}</strong>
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
                      <span>Notes are private and auto-saved.</span>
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
                    Having issues with your booking or the client? Our support team is here to help.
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
                      <button
                        type="button"
                        onClick={() => setIsReportModalOpen(true)}
                        className={styles.helpLinkDanger}
                      >
                        <Flag size={14} aria-hidden="true" />
                        Report Client Issue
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
        <ExpertReportForm
          request={dummyReportData as any}
          onClose={() => setIsReportModalOpen(false)}
        />
      )}
    </section>
  );
}
