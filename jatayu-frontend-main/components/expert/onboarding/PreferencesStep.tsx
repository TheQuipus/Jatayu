"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowRight,
  Video,
  Phone,
  FileText,
  MessageSquare,
  Check,
} from "lucide-react";
import OnboardingStepTitle from "./OnboardingStepTitle";
import OnboardingProgressBar from "./OnboardingProgressBar";
import TextButton from "@/components/ui/TextButton";
import ContinueButton from "@/components/ui/ContinueButton";
import shared from "./onboarding.shared.module.css";
import styles from "./PreferencesStep.module.css";
import {
  areRequiredSessionPreferencesValid,
  CONSULTATION_FORMATS,
  SESSION_LENGTHS,
} from "./preferencesData";
import { fetchActiveSessionTypes, type SessionTypeRecord } from "@/lib/sessionTypesApi";

type PreferencesStepProps = {
  userName: string;
  selectedFormats: string[];
  onSelectedFormatsChange: (formats: string[]) => void;
  selectedLengths: string[];
  onSelectedLengthsChange: (lengths: string[]) => void;
  formatPrices: Record<string, string>;
  onFormatPricesChange: (prices: Record<string, string>) => void;
  acceptCustomRequests: boolean;
  onAcceptCustomRequestsChange: (value: boolean) => void;
  stepCompletion: boolean[];
  onStepCompleteChange?: (step: number, complete: boolean) => void;
  onBack: () => void;
  onContinue: () => void;
  onJumpToStep?: (step: number) => void;
};

const FORMAT_ICONS: Record<string, typeof Video> = {
  video: Video,
  text: FileText,
  written: FileText,
  shoutout: Phone,
  group: MessageSquare,
  live: MessageSquare,
};

export default function PreferencesStep({
  userName,
  selectedFormats,
  onSelectedFormatsChange,
  selectedLengths,
  onSelectedLengthsChange,
  formatPrices,
  onFormatPricesChange,
  acceptCustomRequests,
  onAcceptCustomRequestsChange,
  stepCompletion,
  onStepCompleteChange,
  onBack,
  onContinue,
  onJumpToStep,
}: PreferencesStepProps) {
  const formatPriceInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [hasAttemptedContinue, setHasAttemptedContinue] = useState(false);
  const [activeSessionTypes, setActiveSessionTypes] = useState<SessionTypeRecord[] | null>(null);

  useEffect(() => {
    let active = true;
    fetchActiveSessionTypes({ onlySupported: true })
      .then((list) => {
        if (active) setActiveSessionTypes(list);
      })
      .catch(() => {
        if (active) setActiveSessionTypes([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const canContinue = areRequiredSessionPreferencesValid(selectedFormats, formatPrices);
  const showValidationError = selectedFormats.length > 0 && !canContinue;

  useEffect(() => {
    onStepCompleteChange?.(6, canContinue);
  }, [canContinue, onStepCompleteChange]);

  const formats = (activeSessionTypes ?? []).map((st) => {
    // Preserve legacy key ('written' for 'text') if already stored on this expert
    const existingAlias = st.aliases.find(
      (a) => selectedFormats.includes(a) || formatPrices[a] !== undefined,
    );
    const formatKey = existingAlias || (st.id === "text" && selectedFormats.includes("written") ? "written" : st.id);
    const fallbackDesc = CONSULTATION_FORMATS.find(
      (f) => f.id === formatKey || f.id === st.id || st.aliases.includes(f.id),
    )?.desc;
    return {
      id: formatKey,
      title: st.name,
      desc: st.description || fallbackDesc || "",
      icon: FORMAT_ICONS[st.technicalKey || st.id] || MessageSquare,
    };
  });

  const lengths = SESSION_LENGTHS;

  const focusFormatPriceInput = (id: string) => {
    requestAnimationFrame(() => {
      const input = formatPriceInputRefs.current[id];
      if (!input) return;
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    });
  };

  const handleToggleFormat = (id: string) => {
    if (selectedFormats.includes(id)) {
      onSelectedFormatsChange(selectedFormats.filter((x) => x !== id));
      const next = { ...formatPrices };
      delete next[id];
      onFormatPricesChange(next);
    } else {
      onSelectedFormatsChange([...selectedFormats, id]);
      focusFormatPriceInput(id);
    }
  };

  const handleFormatPriceChange = (id: string, raw: string) => {
    onFormatPricesChange({
      ...formatPrices,
      [id]: raw.replace(/\D/g, "").slice(0, 7),
    });
  };

  const handleContinue = () => {
    if (!canContinue) {
      setHasAttemptedContinue(true);
      return;
    }

    onContinue();
  };

  const handleToggleLength = (id: string) => {
    if (selectedLengths.includes(id)) {
      onSelectedLengthsChange(selectedLengths.filter((x) => x !== id));
    } else {
      onSelectedLengthsChange([...selectedLengths, id]);
    }
  };

  return (
    <section className={shared.card}>
      <svg width="0" height="0" style={{ position: "absolute", pointerEvents: "none" }} aria-hidden="true">
        <defs>
          <clipPath id="custom-clip" clipPathUnits="objectBoundingBox">
            <path d="M0,0.086 L0.018,0 H0.676 L0.696,0.086 H0.978 L1,0.311 V0.743 L0.984,0.839 L0.955,0.845 L0.9,1 H0 V0.086 Z" fillOpacity="0.05" strokeOpacity="0.1"/>
          </clipPath>
        </defs>
      </svg>
      <div className={shared.cardHeader}>
      <div className={shared.topHeader}>
        <OnboardingStepTitle userName={userName} />
      </div>

      {/* Progress Tracker */}
      <OnboardingProgressBar currentStep={6} stepCompletion={stepCompletion} onStepClick={onJumpToStep} />

      </div>

      <div className={shared.cardBody}>
{/* Heading */}
      <h1 className={`${shared.questionTitle} ${styles.questionTitle}`}>
        Define your <span className={shared.accentWord}>consultation style</span>
      </h1>

      <p className={`${shared.questionSubtitle} ${styles.questionSubtitle}`}>
        Choose how you want to interact with clients to ensure the best matches.
      </p>

      {/* Available Formats Section */}
      <div className={styles.preferencesSection}>
        {/* 2x2 Formats Grid */}
        <div className={styles.formatsGrid}>
          {formats.map((fmt) => {
            const IconComponent = fmt.icon;
            const isSelected = selectedFormats.includes(fmt.id);
            const price = Number.parseInt(formatPrices[fmt.id] ?? "", 10);
            const hasValidPrice = Number.isFinite(price) && price > 0;

            return (
              <div
                key={fmt.id}
                onClick={() => handleToggleFormat(fmt.id)}
                className={`${styles.formatCard} ${isSelected ? styles.formatCardSelected : ""}`}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleToggleFormat(fmt.id);
                  }
                }}
              >
                {/* SVG border overlay */}
                <svg className={styles.cardBorderSvg} viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
                  <path
                    d="M0,0.086 L0.018,0 H0.676 L0.696,0.086 H0.978 L1,0.311 V0.743 L0.984,0.839 L0.955,0.845 L0.9,1 H0 V0.086 Z"
                    fill="none"
                    stroke={isSelected ? "#E53B17" : "#FFFFFF"}
                    strokeOpacity={isSelected ? 1 : 0.08}
                    strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                <div
                  className={`${styles.formatCheckbox} ${isSelected ? styles.formatCheckboxSelected : ""}`}
                  aria-hidden="true"
                >
                  {isSelected && hasValidPrice && <Check size={10} strokeWidth={3} />}
                </div>

                <div className={styles.formatCardBody}>
                  <div className={styles.formatCardInner}>
                    <div className={styles.formatInfo}>
                      {/* Heading and Icon in a flex row */}
                      <div className={styles.formatHeaderRow}>
                        <h3 className={styles.formatTitle}>{fmt.title}
                        </h3>
                        <IconComponent className={`${styles.formatIcon} ${isSelected ? styles.formatIconSelected : ""}`} />
                      </div>
                      <p className={styles.formatDesc}>{fmt.desc}</p>
                    </div>
                  </div>

                  <div
                    className={`${styles.formatPriceRow} ${!isSelected ? styles.formatPriceRowHidden : ""}`}
                    onClick={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                    aria-hidden={!isSelected}
                  >
                    <span
                      className={`${styles.formatPriceCurrency} ${
                        Boolean(formatPrices[fmt.id]) ? styles.formatPriceActive : ""
                      }`}
                    >
                      ₹
                    </span>
                    {isSelected ? (
                      <input
                        ref={(element) => {
                          formatPriceInputRefs.current[fmt.id] = element;
                        }}
                        type="text"
                        inputMode="numeric"
                        className={styles.formatPriceInput}
                        style={{
                          width: `${Math.min(7, Math.max(1, (formatPrices[fmt.id] ?? "").length))}ch`,
                        }}
                        value={formatPrices[fmt.id] ?? ""}
                        onChange={(event) => handleFormatPriceChange(fmt.id, event.target.value)}
                        maxLength={7}
                        placeholder="0"
                        spellCheck={false}
                        autoComplete="off"
                        max={9999999}
                        aria-label={`${fmt.title} rate in rupees per minute`}
                        aria-invalid={showValidationError && !(Number.parseInt(formatPrices[fmt.id] ?? "", 10) > 0)}
                        aria-describedby={showValidationError ? "preferences-validation-error" : undefined}
                      />
                    ) : (
                      <span className={styles.formatPriceInputPlaceholder}>0</span>
                    )}
                    <span
                      className={`${styles.formatPriceUnit} ${
                        Boolean(formatPrices[fmt.id]) ? styles.formatPriceActive : ""
                      }`}
                    >
                      /min
                    </span>
                    {/* {!hasValidPrice && (
                      <span className={styles.formatPriceAttention} aria-hidden="true">
                        !
                      </span>
                    )} */}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {showValidationError && (
          <p id="preferences-validation-error" className={styles.preferencesValidationError} role="alert">
              {selectedFormats.length === 0
                ? "Select at least one consultation type."
                : "NOTE: Enter a rate greater than ₹0 per minute for each selected consultation type."}
          </p>
        )}
      </div>

      {/* Session Lengths Section */}
      <div
        className={styles.preferencesSection}
        style={{ marginBottom: "28px" }}
      >
        <h2 className={styles.preferencesSectionLabel}>
          Preferred Session Lengths (Optional)
        </h2>
        <div className={styles.lengthsRow}>
          {lengths.map((len) => {
            const isSelected = selectedLengths.includes(len.id);

            return (
              <button
                key={len.id}
                type="button"
                onClick={() => handleToggleLength(len.id)}
                className={`${styles.lengthPill} ${isSelected ? styles.lengthPillSelected : ""}`}
              >
                {len.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Accept Custom Requests Toggle Card */}
      {/* <div className={styles.toggleCard}>
        <div className={styles.toggleTextWrap}>
          <h3 className={styles.toggleTitle}>Accept Custom Requests</h3>
          <p className={styles.toggleDesc}>Allow users to message you with unique consultation formats.</p>
        </div>
        <button
          type="button"
          onClick={() => onAcceptCustomRequestsChange(!acceptCustomRequests)}
          className={`${styles.switchTrack} ${acceptCustomRequests ? styles.switchTrackActive : ""}`}
          aria-pressed={acceptCustomRequests}
          aria-label="Accept Custom Requests Toggle"
        >
          <span className={`${styles.switchThumb} ${acceptCustomRequests ? styles.switchThumbActive : ""}`} />
        </button>
      </div> */}

      {/* Step 6 Footer */}
      </div>

      <div className={shared.onboardingFooter}>
        <div className={shared.footerLeft}>
          <div className={shared.avatarMiniWrap}>
            <Image
              src="/assets/img/avatar1.png"
              alt="Expert advisor"
              width={36}
              height={36}
              className={shared.avatarMini}
            />
          </div>
          <div className={shared.footerTip}>
            <strong>Preferences Set +10%</strong>
            <small>Clear preferences help users understand what to expect.</small>
          </div>
        </div>

        <div className={shared.footerActions}>
          <TextButton label="Back" onClick={onBack} />
          <ContinueButton onClick={handleContinue} disabled={!canContinue} />
        </div>
      </div>
    </section>
  );
}
