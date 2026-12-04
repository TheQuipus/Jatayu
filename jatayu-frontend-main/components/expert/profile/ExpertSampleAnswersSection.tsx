"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import ChamferCardBorder from "@/components/ui/ChamferCardBorder";
import ContinueButton from "@/components/ui/ContinueButton";
import SecondaryCTA from "@/components/ui/SecondaryCTA";
import ShinyText from "@/components/ui/ShinyText";
import TonePillButton from "@/components/ui/TonePillButton";
import {
  createExpertSampleAnswer,
  deleteExpertSampleAnswer,
  getExpertSampleAnswers,
  improveExpertSampleAnswer,
  setExpertSampleAnswerPublishStatus,
  updateExpertSampleAnswer,
  type ExpertSampleAnswerItem,
  type ExpertSampleAnswerTone,
  type ExpertSampleAnswersSummary,
  type ExpertSuggestedQuestionItem,
} from "@/lib/api";
import styles from "./ExpertSampleAnswersSection.module.css";

const MIN_ANSWER_CHARS = 20;
const MAX_ANSWER_CHARS = 1000;
const MAX_PUBLISHED_ANSWERS = 5;

const TONE_PILLS: Array<{ id: ExpertSampleAnswerTone; label: string }> = [
  { id: "casual", label: "Casual" },
  { id: "professional", label: "Professional" },
  { id: "concise", label: "Concise" },
];

export interface UnifiedSampleAnswerSlot {
  id: string;
  question: string;
  answer: string;
  hasAnswer: boolean;
  isPublished: boolean;
  source: string;
  sortOrder: number;
  publishedAt?: string | null;
}

export interface ExpertSampleAnswersSectionProps {
  onSummaryChange?: (summary: ExpertSampleAnswersSummary) => void;
}

export function buildUnifiedSampleAnswerSlots(
  answers: ExpertSampleAnswerItem[] = [],
  suggestedQuestions: ExpertSuggestedQuestionItem[] = [],
): UnifiedSampleAnswerSlot[] {
  const byId = new Map<string, UnifiedSampleAnswerSlot>();

  for (const item of suggestedQuestions) {
    if (!item || !item.id) continue;
    byId.set(item.id, {
      id: item.id,
      question: item.question,
      answer: "",
      hasAnswer: false,
      isPublished: false,
      source: item.source || "ai",
      sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : 0,
      publishedAt: null,
    });
  }

  for (const item of answers) {
    if (!item || !item.id) continue;
    byId.set(item.id, {
      id: item.id,
      question: item.question,
      answer: typeof item.answer === "string" ? item.answer : "",
      hasAnswer: typeof item.answer === "string" && item.answer.trim().length > 0,
      isPublished: Boolean(item.isPublished),
      source: item.source || "ai",
      sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : 0,
      publishedAt: item.publishedAt ?? null,
    });
  }

  return Array.from(byId.values()).sort((a, b) => a.sortOrder - b.sortOrder);
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

function emitProfileUpdated() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("expert-profile-updated"));
  }
}

export default function ExpertSampleAnswersSection({
  onSummaryChange,
}: ExpertSampleAnswersSectionProps) {
  const [slots, setSlots] = useState<UnifiedSampleAnswerSlot[]>([]);
  const [summary, setSummary] = useState<ExpertSampleAnswersSummary>({
    eligible: true,
    publishedCount: 0,
    draftCount: 0,
    suggestedCount: 0,
    maxPublished: MAX_PUBLISHED_ANSWERS,
    remainingPublishSlots: MAX_PUBLISHED_ANSWERS,
    maxQuestions: 7,
    completed: false,
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busyById, setBusyById] = useState<Record<string, string | undefined>>({});
  const [errorById, setErrorById] = useState<Record<string, string | undefined>>({});
  const [aiNoticeById, setAiNoticeById] = useState<Record<string, string | undefined>>({});
  const [aiPanelOpenById, setAiPanelOpenById] = useState<Record<string, boolean>>({});
  const [aiLoadingById, setAiLoadingById] = useState<Record<string, boolean>>({});
  const [aiOptionsById, setAiOptionsById] = useState<
    Record<string, { casual: string; professional: string; concise: string } | undefined>
  >({});
  const [selectedToneById, setSelectedToneById] = useState<
    Record<string, ExpertSampleAnswerTone>
  >({});

  const applySummary = useCallback(
    (nextSummary: ExpertSampleAnswersSummary) => {
      setSummary(nextSummary);
      onSummaryChange?.(nextSummary);
    },
    [onSummaryChange],
  );

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await getExpertSampleAnswers();
      const orderedSlots = buildUnifiedSampleAnswerSlots(
        res.answers || [],
        res.suggestedQuestions || [],
      );
      setSlots(orderedSlots);
      if (res.summary) {
        applySummary(res.summary);
      }
      setDrafts((prev) => {
        const next: Record<string, string> = {};
        for (const slot of orderedSlots) {
          next[slot.id] = slot.hasAnswer ? slot.answer : (prev[slot.id] || "");
        }
        return next;
      });
      setOpenIds((prev) => {
        if (prev.size > 0) return prev;
        return orderedSlots[0]?.id ? new Set([orderedSlots[0].id]) : new Set();
      });
    } catch (err) {
      setLoadError(getApiErrorMessage(err, "Unable to load sample questions right now."));
    } finally {
      setLoading(false);
    }
  }, [applySummary]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const toggleCard = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const setCardBusy = (id: string, action?: string) => {
    setBusyById((prev) => ({ ...prev, [id]: action }));
  };

  const updateSlotFromMutation = (
    updatedRow: ExpertSampleAnswerItem | ExpertSuggestedQuestionItem,
    nextSummary: ExpertSampleAnswersSummary,
    hasAnswer: boolean,
  ) => {
    const answerText = hasAnswer && "answer" in updatedRow ? updatedRow.answer : "";
    const published = hasAnswer && "isPublished" in updatedRow ? Boolean(updatedRow.isPublished) : false;

    setSlots((prev) =>
      prev.map((slot) =>
        slot.id === updatedRow.id
          ? {
              ...slot,
              question: updatedRow.question,
              answer: answerText,
              hasAnswer,
              isPublished: published,
              publishedAt:
                hasAnswer && "publishedAt" in updatedRow ? updatedRow.publishedAt ?? null : null,
            }
          : slot,
      ),
    );
    setDrafts((prev) => ({ ...prev, [updatedRow.id]: answerText }));
    applySummary(nextSummary);
    emitProfileUpdated();
  };

  const handleSaveOrPublish = async (
    slot: UnifiedSampleAnswerSlot,
    mode: "save-draft" | "publish" | "save-changes",
  ) => {
    const rawDraft = drafts[slot.id] ?? "";
    const trimmed = rawDraft.trim();
    if (trimmed.length < MIN_ANSWER_CHARS || trimmed.length > MAX_ANSWER_CHARS) {
      setErrorById((prev) => ({
        ...prev,
        [slot.id]: `Answer must be between ${MIN_ANSWER_CHARS} and ${MAX_ANSWER_CHARS} characters.`,
      }));
      return;
    }

    const nextPublished = mode === "publish" ? true : mode === "save-draft" ? false : slot.isPublished;
    if (nextPublished && !slot.isPublished && summary.publishedCount >= summary.maxPublished) {
      setErrorById((prev) => ({
        ...prev,
        [slot.id]: `You can publish up to ${summary.maxPublished} sample answers. Unpublish an existing answer first.`,
      }));
      return;
    }

    setCardBusy(slot.id, mode);
    setErrorById((prev) => ({ ...prev, [slot.id]: undefined }));
    setAiNoticeById((prev) => ({ ...prev, [slot.id]: undefined }));

    try {
      const res = !slot.hasAnswer
        ? await createExpertSampleAnswer({
            questionId: slot.id,
            answer: trimmed,
            isPublished: nextPublished,
          })
        : trimmed === slot.answer.trim() && mode === "publish"
          ? await setExpertSampleAnswerPublishStatus(slot.id, true)
          : await updateExpertSampleAnswer(slot.id, {
              answer: trimmed,
              isPublished: nextPublished,
            });

      updateSlotFromMutation(res.sampleAnswer, res.summary, true);
      setAiPanelOpenById((prev) => ({ ...prev, [slot.id]: false }));
    } catch (err) {
      setErrorById((prev) => ({
        ...prev,
        [slot.id]: getApiErrorMessage(err, "Unable to save sample answer."),
      }));
    } finally {
      setCardBusy(slot.id, undefined);
    }
  };

  const handleUnpublish = async (slot: UnifiedSampleAnswerSlot) => {
    setCardBusy(slot.id, "unpublish");
    setErrorById((prev) => ({ ...prev, [slot.id]: undefined }));
    setAiNoticeById((prev) => ({ ...prev, [slot.id]: undefined }));
    try {
      const res = await setExpertSampleAnswerPublishStatus(slot.id, false);
      updateSlotFromMutation(res.sampleAnswer, res.summary, true);
    } catch (err) {
      setErrorById((prev) => ({
        ...prev,
        [slot.id]: getApiErrorMessage(err, "Unable to unpublish sample answer."),
      }));
    } finally {
      setCardBusy(slot.id, undefined);
    }
  };

  const handleClear = async (slot: UnifiedSampleAnswerSlot) => {
    setCardBusy(slot.id, "clear");
    setErrorById((prev) => ({ ...prev, [slot.id]: undefined }));
    setAiNoticeById((prev) => ({ ...prev, [slot.id]: undefined }));
    try {
      const res = await deleteExpertSampleAnswer(slot.id);
      updateSlotFromMutation(res.suggestedQuestion, res.summary, false);
      setAiPanelOpenById((prev) => ({ ...prev, [slot.id]: false }));
      setAiOptionsById((prev) => ({ ...prev, [slot.id]: undefined }));
    } catch (err) {
      setErrorById((prev) => ({
        ...prev,
        [slot.id]: getApiErrorMessage(err, "Unable to clear sample answer."),
      }));
    } finally {
      setCardBusy(slot.id, undefined);
    }
  };

  const handleImprove = async (
    slot: UnifiedSampleAnswerSlot,
    tone: ExpertSampleAnswerTone = "professional",
  ) => {
    const rawDraft = drafts[slot.id] ?? "";
    const trimmed = rawDraft.trim();
    if (trimmed.length < MIN_ANSWER_CHARS) {
      setErrorById((prev) => ({
        ...prev,
        [slot.id]: `Write at least ${MIN_ANSWER_CHARS} characters before using JATAYU AI.`,
      }));
      return;
    }

    const existingOptions = aiOptionsById[slot.id];
    const matchesExistingVariant = existingOptions
      && (rawDraft === existingOptions.casual
        || rawDraft === existingOptions.professional
        || rawDraft === existingOptions.concise);

    if (existingOptions && matchesExistingVariant) {
      setSelectedToneById((prev) => ({ ...prev, [slot.id]: tone }));
      setDrafts((prev) => ({ ...prev, [slot.id]: existingOptions[tone] }));
      setErrorById((prev) => ({ ...prev, [slot.id]: undefined }));
      return;
    }

    setAiLoadingById((prev) => ({ ...prev, [slot.id]: true }));
    setErrorById((prev) => ({ ...prev, [slot.id]: undefined }));
    setAiNoticeById((prev) => ({ ...prev, [slot.id]: undefined }));

    try {
      const res = await improveExpertSampleAnswer({
        questionId: slot.id,
        question: slot.question,
        draftAnswer: trimmed.slice(0, MAX_ANSWER_CHARS),
        tone,
      });
      setAiOptionsById((prev) => ({ ...prev, [slot.id]: res.options }));
      setSelectedToneById((prev) => ({ ...prev, [slot.id]: tone }));
      setAiPanelOpenById((prev) => ({ ...prev, [slot.id]: true }));
      setDrafts((prev) => ({ ...prev, [slot.id]: res.improved }));
      if (res.notice) {
        setAiNoticeById((prev) => ({ ...prev, [slot.id]: res.notice }));
      }
    } catch (err) {
      setErrorById((prev) => ({
        ...prev,
        [slot.id]: getApiErrorMessage(err, "Unable to improve draft right now."),
      }));
    } finally {
      setAiLoadingById((prev) => ({ ...prev, [slot.id]: false }));
    }
  };

  const publishLimitReached = summary.publishedCount >= summary.maxPublished;

  return (
    <section
      id="sample-answers"
      className={styles.section}
      aria-labelledby="sample-answers-heading"
    >
      <div className={styles.headerRow}>
        <div className={styles.headerCopy}>
          <div className={styles.headingGroup}>
            <span className={styles.indexPill}>08</span>
            <h2 id="sample-answers-heading" className={styles.sectionTitle}>
              Sample Answers
            </h2>
          </div>
          <p className={styles.subtitle}>
            Answering sample questions boosts your profile credibility and helps seekers trust your expertise before booking.
          </p>
        </div>

        <div className={styles.countBadge} aria-live="polite">
          <span className={styles.countValue}>
            {summary.publishedCount} / {summary.maxPublished}
          </span>
          <span className={styles.countLabel}>published</span>
        </div>
      </div>

      {publishLimitReached && (
        <div className={styles.capNotice} role="status">
          <AlertCircle size={15} className={styles.capNoticeIcon} aria-hidden="true" />
          <span>
            You have reached the maximum of {summary.maxPublished} published sample answers. Unpublish one below to publish a different answer.
          </span>
        </div>
      )}

      {loading ? (
        <div className={styles.stateCard}>Loading your personalized sample questions...</div>
      ) : loadError ? (
        <div className={styles.errorStateCard}>
          <div className={styles.errorStateCopy}>
            <AlertCircle size={16} aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <SecondaryCTA
            type="button"
            label="Retry"
            showArrow={false}
            className={styles.secondaryBtn}
            onClick={() => void loadWorkspace()}
          />
        </div>
      ) : (
        <div className={styles.grid}>
          <ul className={styles.accList}>
            {slots.map((slot, index) => {
              const isOpen = openIds.has(slot.id);
              const numLabel = String(index + 1).padStart(3, "0");
              const draft = drafts[slot.id] ?? "";
              const trimmedLen = draft.trim().length;
              const isDraftValid = trimmedLen >= MIN_ANSWER_CHARS && trimmedLen <= MAX_ANSWER_CHARS;
              const isDirty = draft.trim() !== slot.answer.trim();
              const busyAction = busyById[slot.id];
              const isBusy = Boolean(busyAction);
              const isAiLoading = Boolean(aiLoadingById[slot.id]);
              const isAiPanelOpen = Boolean(aiPanelOpenById[slot.id]);
              const canUseAiAssist = trimmedLen >= MIN_ANSWER_CHARS;
              const selectedTone = selectedToneById[slot.id] || "professional";
              const cardError = errorById[slot.id];
              const aiNotice = aiNoticeById[slot.id];
              const canPublishThisSlot = slot.isPublished || !publishLimitReached;
              const panelId = `sample-answer-panel-${slot.id}`;
              const textareaId = `sample-answer-input-${slot.id}`;

              return (
                <li
                  key={slot.id}
                  className={`${styles.accItem} ${isOpen ? styles.isOpen : ""}`}
                >
                  <ChamferCardBorder variant="trust" className={styles.cardBorder} />

                  <div className={styles.cardInner}>
                    <button
                      type="button"
                      className={styles.accBtn}
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => toggleCard(slot.id)}
                    >
                      <div className={styles.accTop}>
                        <span className={styles.accNum}>
                          <Image
                            src="/assets/box.svg"
                            alt=""
                            width={12}
                            height={12}
                            className="mark"
                            aria-hidden="true"
                          />
                          {numLabel}
                        </span>
                        <span className={styles.accDots} aria-hidden="true" />
                        <span className={styles.slotStatusPill}>
                          <span
                            className={`${styles.slotStatusDot} ${
                              slot.isPublished
                                ? styles.slotStatusDotPublished
                                : slot.hasAnswer
                                  ? styles.slotStatusDotDraft
                                  : styles.slotStatusDotSuggested
                            }`}
                            aria-hidden="true"
                          />
                          {slot.isPublished ? "Published" : slot.hasAnswer ? "Draft" : "Suggested"}
                        </span>
                        <span className={styles.accPlus} aria-hidden="true">
                          <Image
                            src="/assets/plusicon.svg"
                            alt=""
                            width={34}
                            height={34}
                          />
                        </span>
                      </div>
                      <span className={styles.accTitle}>{slot.question}</span>
                    </button>

                    <div
                      id={panelId}
                      className={`${styles.accCollapse} ${isOpen ? styles.accCollapseOpen : ""}`}
                    >
                      <div className={styles.accCollapseInner}>
                        <div className={styles.accBody}>
                          <div className={styles.textareaBox}>
                            <textarea
                              id={textareaId}
                              className={styles.textarea}
                              rows={4}
                              maxLength={MAX_ANSWER_CHARS}
                              placeholder="Share a clear, actionable answer so seekers understand your perspective..."
                              value={draft}
                              disabled={isBusy}
                              onChange={(event) => {
                                const nextValue = event.target.value;
                                setDrafts((prev) => ({ ...prev, [slot.id]: nextValue }));
                                if (errorById[slot.id]) {
                                  setErrorById((prev) => ({ ...prev, [slot.id]: undefined }));
                                }
                                if (aiNoticeById[slot.id]) {
                                  setAiNoticeById((prev) => ({ ...prev, [slot.id]: undefined }));
                                }
                              }}
                            />

                            <div className={styles.boxFooter}>
                              {canUseAiAssist ? (
                                isAiPanelOpen ? (
                                  <div className={styles.pillsHeaderRow}>
                                    {TONE_PILLS.map((pill) => (
                                      <TonePillButton
                                        key={pill.id}
                                        type="button"
                                        label={pill.label}
                                        selected={selectedTone === pill.id}
                                        disabled={isBusy || isAiLoading}
                                        className={styles.tonePillButton}
                                        onClick={() => void handleImprove(slot, pill.id)}
                                      />
                                    ))}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className={styles.aiAssistTextBtn}
                                    disabled={isBusy || isAiLoading}
                                    onClick={() => void handleImprove(slot, "professional")}
                                  >
                                    <ShinyText
                                      text={isAiLoading ? "Improving..." : "Improve with JATAYU AI"}
                                      icon="sparkles"
                                      iconSize={14}
                                      speed={2.5}
                                      color="#E53B17"
                                      shineColor="#ffffff"
                                      disabled={isBusy || isAiLoading}
                                      className={styles.aiAssistShinyText}
                                    />
                                  </button>
                                )
                              ) : (
                                <div />
                              )}

                              <span
                                className={`${styles.charCounter} ${
                                  trimmedLen > 0 && trimmedLen < MIN_ANSWER_CHARS
                                    ? styles.charCounterWarn
                                    : ""
                                }`}
                              >
                                {draft.length} / {MAX_ANSWER_CHARS}
                              </span>
                            </div>
                          </div>

                          {trimmedLen > 0 && trimmedLen < MIN_ANSWER_CHARS && !cardError && (
                            <p className={styles.helperHint}>
                              Write at least {MIN_ANSWER_CHARS} characters to save or publish ({MIN_ANSWER_CHARS - trimmedLen} more needed).
                            </p>
                          )}

                          {cardError && (
                            <div className={styles.inlineError} role="alert">
                              <AlertCircle size={14} aria-hidden="true" />
                              <span>{cardError}</span>
                            </div>
                          )}

                          {aiNotice && !cardError && (
                            <div className={styles.inlineNotice} role="status">
                              <AlertCircle size={14} aria-hidden="true" />
                              <span>{aiNotice}</span>
                            </div>
                          )}

                          <div className={styles.cardActions}>
                            <div className={styles.leftActions}>
                              {slot.hasAnswer && slot.isPublished && (
                                <SecondaryCTA
                                  type="button"
                                  label={busyAction === "unpublish" ? "Unpublishing..." : "Unpublish"}
                                  showArrow={false}
                                  className={styles.secondaryBtn}
                                  disabled={isBusy}
                                  onClick={() => void handleUnpublish(slot)}
                                />
                              )}

                              {slot.hasAnswer && (
                                <SecondaryCTA
                                  type="button"
                                  label={busyAction === "clear" ? "Clearing..." : "Clear"}
                                  showArrow={false}
                                  className={styles.clearBtn}
                                  disabled={isBusy}
                                  onClick={() => void handleClear(slot)}
                                />
                              )}
                            </div>

                            <div className={styles.rightActions}>
                              {!slot.hasAnswer ? (
                                <>
                                  <SecondaryCTA
                                    type="button"
                                    label={busyAction === "save-draft" ? "Saving..." : "Save Draft"}
                                    showArrow={false}
                                    className={styles.secondaryBtn}
                                    disabled={!isDraftValid || isBusy}
                                    onClick={() => void handleSaveOrPublish(slot, "save-draft")}
                                  />
                                  <ContinueButton
                                    type="button"
                                    label={busyAction === "publish" ? "Publishing..." : "Publish"}
                                    showArrow={false}
                                    className={styles.primaryBtn}
                                    disabled={!isDraftValid || isBusy || !canPublishThisSlot}
                                    title={
                                      !canPublishThisSlot
                                        ? `Maximum ${summary.maxPublished} published answers reached`
                                        : undefined
                                    }
                                    onClick={() => void handleSaveOrPublish(slot, "publish")}
                                  />
                                </>
                              ) : !slot.isPublished ? (
                                <>
                                  {isDirty && (
                                    <SecondaryCTA
                                      type="button"
                                      label={busyAction === "save-changes" ? "Saving..." : "Save Changes"}
                                      showArrow={false}
                                      className={styles.secondaryBtn}
                                      disabled={!isDraftValid || isBusy}
                                      onClick={() => void handleSaveOrPublish(slot, "save-changes")}
                                    />
                                  )}
                                  <ContinueButton
                                    type="button"
                                    label={busyAction === "publish" ? "Publishing..." : "Publish"}
                                    showArrow={false}
                                    className={styles.primaryBtn}
                                    disabled={!isDraftValid || isBusy || !canPublishThisSlot}
                                    title={
                                      !canPublishThisSlot
                                        ? `Maximum ${summary.maxPublished} published answers reached`
                                        : undefined
                                    }
                                    onClick={() => void handleSaveOrPublish(slot, "publish")}
                                  />
                                </>
                              ) : (
                                <ContinueButton
                                  type="button"
                                  label={busyAction === "save-changes" ? "Saving..." : "Save Changes"}
                                  showArrow={false}
                                  className={styles.primaryBtn}
                                  disabled={!isDraftValid || !isDirty || isBusy}
                                  onClick={() => void handleSaveOrPublish(slot, "save-changes")}
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
