"use client";

import Image from "next/image";
import { useState, useEffect } from "react";
import { Star, CheckCircle2, X } from "lucide-react";
import Lottie from "lottie-react";
import starAnimation from "@/public/Lottie/Star.json";
import coinAnimation from "@/public/Lottie/coin_p.json";
import ContinueButton from "@/components/ui/ContinueButton";
import type { BookingDetail } from "@/lib/seekerDashboard";
import type {
  ExpertCategoryRatings,
  ExpertQualityKey,
  ExpertQualityOption,
  ReviewFeedbackDetails,
} from "@/lib/reviewApi";
import styles from "./ReviewScreen.module.css";

const EXPERT_QUALITY_QUESTIONS: ReadonlyArray<{ key: ExpertQualityKey; label: string }> = [
  { key: "expertise", label: "Expertise" },
  { key: "communication", label: "Communication" },
  { key: "punctuality", label: "Punctuality" },
  { key: "valueForMoney", label: "Value for Money" },
  { key: "clarityOfGuidance", label: "Clarity of Guidance" },
  { key: "professionalism", label: "Professionalism" },
];

const QUALITY_OPTIONS: ReadonlyArray<ExpertQualityOption> = [
  "Poor",
  "Average",
  "Good",
  "Excellent",
];

const RECOMMENDATION_SCORES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

type ReviewScreenProps = {
  booking: BookingDetail;
  onSubmit: (rating: number, comment: string, details?: ReviewFeedbackDetails) => void | Promise<number>;
  onCancel?: () => void;
};

export default function ReviewScreen({
  booking,
  onSubmit,
  onCancel,
}: ReviewScreenProps) {
  const [rating, setRating] = useState(0);
  const [hoveredRating, setHoveredRating] = useState<number | null>(null);
  const [animatedStar, setAnimatedStar] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [categoryRatings, setCategoryRatings] = useState<ExpertCategoryRatings>({});
  const [recommendationScore, setRecommendationScore] = useState<number | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creditsAwarded, setCreditsAwarded] = useState(0);
  const [error, setError] = useState('');
  const [submittedData, setSubmittedData] = useState<{ rating: number; comment: string } | null>(null);

  const activeTarget = hoveredRating !== null ? hoveredRating : rating;

  useEffect(() => {
    if (!activeTarget) {
      setAnimatedStar(null);
      return;
    }
    const delay = (activeTarget - 1) * 70;
    const timer = setTimeout(() => {
      setAnimatedStar(activeTarget);
    }, delay);
    return () => clearTimeout(timer);
  }, [activeTarget]);

  const handleToggleCategory = (key: ExpertQualityKey, option: ExpertQualityOption) => {
    setCategoryRatings((prev) => {
      if (prev[key] === option) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: option };
    });
  };

  const handleToggleRecommendation = (score: number) => {
    setRecommendationScore((prev) => (prev === score ? null : score));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rating === 0) {
      alert("Please select a star rating first.");
      return;
    }
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const normalizedCategories =
        Object.keys(categoryRatings).length > 0 ? categoryRatings : null;
      const details: ReviewFeedbackDetails = {
        categoryRatings: normalizedCategories,
        recommendationScore,
      };
      setCreditsAwarded((await onSubmit(rating, comment.trim(), details)) || 0);
      setSubmittedData({ rating, comment: comment.trim() });
      setIsSubmitted(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to save review');
    } finally { setSaving(false); }
  };

  const ratingLabels: Record<number, string> = {
    1: "Bad",
    2: "Poor",
    3: "Fair",
    4: "Good",
    5: "Excellent",
  };

  const emojiMap: Record<number, { name: string; url: string }> = {
    1: {
      name: "Rage",
      url: "https://fonts.gstatic.com/s/e/notoemoji/latest/1f621/512.webp",
    },
    2: {
      name: "Sad",
      url: "https://fonts.gstatic.com/s/e/notoemoji/latest/1f61e/512.webp",
    },
    3: {
      name: "Neutral Face",
      url: "https://fonts.gstatic.com/s/e/notoemoji/latest/1f610/512.webp",
    },
    4: {
      name: "Smile with Big Eyes",
      url: "https://fonts.gstatic.com/s/e/notoemoji/latest/1f603/512.webp",
    },
    5: {
      name: "Heart-Face",
      url: "https://fonts.gstatic.com/s/e/notoemoji/latest/1f970/512.webp",
    },
  };

  if (isSubmitted) {
    const finalRating = submittedData?.rating || rating;
    const finalComment = submittedData?.comment || comment.trim();

    return (
      <section className={styles.reviewSection}>
        <div className={`container ${styles.reviewContainer}`}>
          <div className={`${styles.reviewCard} ${styles.animatedSuccessCard}`}>
            <div className={styles.reviewHeader}>
              <span className={styles.reviewHeaderTitle}>Thanks for your review!</span>
              {onCancel ? (
                <button
                  type="button"
                  onClick={onCancel}
                  className={styles.headerCloseBtn}
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              ) : (
                <X size={18} className={styles.headerCrossIcon} />
              )}
            </div>

            <div className={styles.submittedBody}>
              <div className={styles.animatedBadgeWrap}>
                <div className={styles.successIconBadge}>
                  <CheckCircle2 size={44} className={styles.successCheckIcon} />
                </div>
              </div>

              <h2 className={styles.submittedTitle}>Thanks for your review!</h2>
              <div className={styles.creditsEarnedBadge}>
                <Lottie
                  animationData={coinAnimation}
                  loop={true}
                  autoplay={true}
                  style={{ width: 28, height: 28 }}
                />
                <span>{creditsAwarded > 0 ? `+${creditsAwarded} Credits Earned` : 'Review already submitted'}</span>
              </div>
              <ul className={styles.submittedDesc}>
                <li>
                  Thank you for sharing your experience with <strong>{booking.expert.name}</strong>.
                </li>
                <li>
                  {creditsAwarded > 0 ? `You have earned ${creditsAwarded} credits for your feedback!` : 'Your review has already been saved.'}
                </li>
              </ul>

              <div className={styles.submittedSummaryBox}>
                <div className={styles.submittedStarsRow}>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      size={22}
                      fill={i < finalRating ? "#FFBC09" : "transparent"}
                      stroke={i < finalRating ? "#FFBC09" : "#9E9E9E"}
                      className={styles.animatedSummaryStar}
                      style={{ animationDelay: `${i * 100}ms` }}
                    />
                  ))}
                  <span className={styles.submittedRatingLabel}>
                    {ratingLabels[finalRating]}
                  </span>
                </div>
                {finalComment ? (
                  <p className={styles.submittedCommentQuote}>
                    &ldquo;{finalComment}&rdquo;
                  </p>
                ) : (
                  <p className={styles.noCommentText}>No written review provided</p>
                )}
              </div>
            </div>
            <div className={styles.reviewFooter} aria-hidden="true" />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.reviewSection}>
      <div className={`container ${styles.reviewContainer}`}>
        <div className={styles.reviewCard}>
          <div className={styles.reviewHeader}>
            <div className={styles.reviewHeaderTitle}>
              <span>Rate your session &amp; earn 15 credits</span>
              <div className={styles.headerCoinWrap} aria-hidden="true">
                <Lottie
                  animationData={coinAnimation}
                  loop={true}
                  autoplay={true}
                  style={{ width: 24, height: 24 }}
                />
              </div>
            </div>
            {onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className={styles.headerCloseBtn}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            ) : (
              <X size={18} className={styles.headerCrossIcon} />
            )}
          </div>

          <div className={styles.reviewBody}>
            <div className={styles.reviewIntro}>
              <h3 className={styles.expertNameTitle}>{booking.expert.name}</h3>
              <div className={styles.avatarRow}>
                <div
                  className={`${styles.reviewAvatar} ${activeTarget > 0 ? styles.reviewAvatarShifted : ""
                    }`}
                >
                  <Image
                    src={booking.expert.image}
                    alt={booking.expert.name}
                    fill
                    className={styles.reviewAvatarImg}
                    sizes="80px"
                  />
                </div>
                <div
                  className={`${styles.emojiBadgeCircle} ${activeTarget > 0 ? styles.emojiBadgeCircleActive : ""
                    }`}
                  title={activeTarget > 0 ? emojiMap[activeTarget]?.name : undefined}
                >
                  {activeTarget > 0 ? (
                    <Image
                      key={`emoji-img-${activeTarget}`}
                      src={emojiMap[activeTarget].url}
                      alt={emojiMap[activeTarget].name}
                      width={64}
                      height={64}
                      unoptimized
                      className={styles.emojiImg}
                    />
                  ) : null}
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmit} className={styles.reviewForm}>
              <div className={styles.ratingFormGroup}>
                <div className={styles.starsBlock}>
                  <div className={styles.sectionPromptWithCoin}>
                    <span>Give ratings &amp; earn 5 credits</span>
                    <div className={styles.inlineCoinWrap} aria-hidden="true">
                      <Lottie
                        animationData={coinAnimation}
                        loop={true}
                        autoplay={true}
                        style={{ width: 20, height: 20 }}
                      />
                    </div>
                  </div>
                  <div className={styles.starRatingSelector}>
                  {[1, 2, 3, 4, 5].map((starValue) => {
                    const isSelectedLottie =
                      animatedStar === starValue && activeTarget === starValue;
                    const isHighlighted =
                      activeTarget !== 0 && starValue <= activeTarget;

                    return (
                      <button
                        key={starValue}
                        type="button"
                        className={styles.starBtn}
                        onMouseEnter={() => setHoveredRating(starValue)}
                        onMouseLeave={() => setHoveredRating(null)}
                        onClick={() => setRating((prev) => (prev === starValue ? 0 : starValue))}
                        aria-label={`Rate ${starValue} star${starValue > 1 ? "s" : ""}`}
                      >
                        {isSelectedLottie ? (
                          <Lottie
                            key={`lottie-${starValue}-${activeTarget}`}
                            animationData={starAnimation}
                            loop={false}
                            autoplay={true}
                            style={{
                              width: 108,
                              height: 108,
                              transform: "translateY(-5px) scale(1.65)",
                              pointerEvents: "none",
                            }}
                          />
                        ) : isHighlighted ? (
                          <Star
                            key={`star-filled-${starValue}-${activeTarget}`}
                            size={44}
                            fill="#FFBC09"
                            stroke="#FFBC09"
                            className={`${styles.ratingStarIcon} ${styles.ratingStarIconFilled}`}
                            style={{ animationDelay: `${(starValue - 1) * 70}ms` }}
                          />
                        ) : (
                          <Star
                            size={44}
                            fill="transparent"
                            stroke="#9E9E9E"
                            className={styles.ratingStarIcon}
                          />
                        )}
                      </button>
                    );
                  })}
                  </div>
                </div>
              </div>

              <div className={styles.commentFormGroup}>
                <div className={styles.sectionHeadingWithCoin}>
                  <label className={styles.formLabel} htmlFor="review-comment">
                    Provide a review &amp; earn 5 credits
                  </label>
                  <div className={styles.inlineCoinWrap} aria-hidden="true">
                    <Lottie
                      animationData={coinAnimation}
                      loop={true}
                      autoplay={true}
                      style={{ width: 20, height: 20 }}
                    />
                  </div>
                </div>
                <div className={styles.textareaWrap}>
                  <textarea
                    id="review-comment"
                    value={comment}
                    maxLength={160}
                    onChange={(e) => setComment(e.target.value.slice(0, 160))}
                    placeholder="Share details about what advice was helpful, communication quality, or general takeaways (optional)..."
                    className={styles.commentTextarea}
                    rows={4}
                  />
                  <span className={styles.charCounter}>{comment.length}/160</span>
                </div>
              </div>

              <div className={styles.qualitySection}>
                <div className={styles.sectionHeadingWithCoin}>
                  <h4 className={styles.formLabel}>
                    Feedback on Expert Quality &amp; earn 5 credits
                  </h4>
                  <div className={styles.inlineCoinWrap} aria-hidden="true">
                    <Lottie
                      animationData={coinAnimation}
                      loop={true}
                      autoplay={true}
                      style={{ width: 20, height: 20 }}
                    />
                  </div>
                </div>

                <div className={styles.qualityQuestionsList}>
                  {EXPERT_QUALITY_QUESTIONS.map((question) => (
                    <div key={question.key} className={styles.questionGroup}>
                      <span className={styles.questionLabel}>{question.label}</span>
                      <div
                        className={styles.pillRadioRow}
                        role="radiogroup"
                        aria-label={question.label}
                      >
                        {QUALITY_OPTIONS.map((option) => {
                          const isSelected = categoryRatings[question.key] === option;
                          return (
                            <button
                              key={option}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              onClick={() => handleToggleCategory(question.key, option)}
                              className={`${styles.pillRadioOption} ${isSelected ? styles.pillRadioOptionActive : ""}`}
                            >
                              <span className={styles.pillRadioCircle} aria-hidden="true" />
                              <span>{option}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                <div className={styles.questionGroup}>
                  <span className={styles.questionLabel}>How likely are you to recommend this expert?</span>
                  <div
                    className={styles.npsPillRow}
                    role="radiogroup"
                    aria-label="How likely are you to recommend this expert?"
                  >
                    {RECOMMENDATION_SCORES.map((score) => {
                      const isSelected = recommendationScore === score;
                      return (
                        <button
                          key={score}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => handleToggleRecommendation(score)}
                          className={`${styles.pillRadioOption} ${styles.npsPillOption} ${isSelected ? styles.pillRadioOptionActive : ""}`}
                        >
                          <span>{score}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className={styles.formActions}>
                {error && <p role="alert">{error}</p>}
                <ContinueButton
                  type="submit"
                  label={saving ? 'Submitting…' : 'Submit Feedback'}
                  disabled={rating === 0 || saving}
                  className={styles.submitReviewBtn}
                />
              </div>
            </form>
          </div>
          <div className={styles.reviewFooter} aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}
