"use client";

import {
  useMemo,
  useState,
  useRef,
  useEffect,
  useCallback,
  useId,
} from "react";
import Breadcrumbs from "@/components/ui/Breadcrumbs";
import { useSeekerBreadcrumbs } from "@/components/seeker/SeekerShellContext";
import {
  buildPasswordContext,
  getPasswordHint,
  getPasswordStrength,
  getPasswordStrengthColor,
  getPasswordStrengthLabel,
} from "@/lib/passwordValidation";
import {
  MOCK_SEEKER_EMAIL,
  MOCK_WALLET_BALANCE,
  buildGoogleCalendarUrl,
  calculateBookingTotal,
  calculateSessionConsultationFee,
  formatConfirmationSchedule,
  getSlotDateById,
  parseSlotDateOffset,
  resolveConsultationPerMinuteRate,
  resolveDurationMinutes,
  type ConsultationType,
} from "@/lib/booking";
import { type Expert, expertSlug } from "@/lib/experts";
import BookingConfirmation from "./BookingConfirmation";
import {
  CHECKOUT_OTP_LENGTH,
  CHECKOUT_REGISTRATION_TOUCHED_DEFAULT,
  MIN_CONTEXT_LENGTH,
  INITIAL_PAYMENT_DETAILS,
  type CheckoutProps,
  type PaymentMethodId,
  type ContextImprovementStyleId,
  type CheckoutRegistrationFieldKey,
  type CheckoutRegistrationValues,
  type PaymentDetailsState,
} from "./checkoutTypes";
import {
  isCheckoutRegistrationComplete,
  formatCurrency,
  getDetailedPaymentMethodLabel,
} from "./checkoutUtils";
import CheckoutStepper from "./CheckoutStepper";
import StepConsultationType from "./StepConsultationType";
import StepQuestionContext from "./StepQuestionContext";
import StepPickSlot from "./StepPickSlot";
import StepBookingSummary from "./StepBookingSummary";
import CheckoutSidebar from "./CheckoutSidebar";
import CheckoutAuthModal from "./CheckoutAuthModal";
import CheckoutStepFooter from "./CheckoutStepFooter";
import SlotExpiredModal from "./SlotExpiredModal";
import {
  classifyBookingSlotError,
  evaluateSlotExpiry,
  findFirstAvailableDateOffset,
  resolveSlotStartAtIso,
  type SlotExpiryReason,
} from "@/lib/checkoutSlotValidation";
import {
  registerSeeker,
  verifySeekerOtp,
  resendSeekerOtp,
  getSeekerResendStatus,
  seekerLogin,
  SeekerOtpRequiredError,
  setSeekerId,
  getSeekerId,
  removeSeekerId,
  setSeekerToken,
  getSeekerToken,
  removeSeekerToken,
  getPublicExpert,
  updateSeekerOnboarding,
} from "@/lib/api";
import { savePendingSeekerOtpSession } from "@/lib/seekerAuth";
import { useOtpResend } from "@/hooks/useOtpResend";
import { useLoginOtpBlock } from "@/hooks/useLoginOtpBlock";
import { OTP_RESEND_COOLDOWN_SECONDS } from "@/lib/otpResend";
import {
  deriveSeekerQuestionPrefill,
  fetchSeekerProfileData,
  getStoredSeekerProfile,
  SEEKER_PROFILE_UPDATED_EVENT,
  saveStoredSeekerProfile,
  type SeekerProfileData,
} from "@/lib/seekerProfileApi";
import { isValidSeekerPhone, normalizeSeekerPhone } from "@/lib/seekerPhone";
import { isDuplicateRegistrationMessage } from "@/lib/expertOnboardingStatus";
import { openRazorpayCheckout } from "@/lib/razorpay";
import {
  BookingApiError,
  buildScheduledStartAt,
  clearBookingIdempotencyKey,
  createBookingOrder,
  fetchBooking,
  fetchBookingOptions,
  getBookingIdempotencyKey,
  verifyBookingPayment,
  type BookingOptions,
} from "@/lib/seekerBookingApi";
import { previewBookingDiscount, type DiscountPreviewResponse } from "@/lib/discountsApi";
import styles from "./Checkout.module.css";

export default function Checkout({ expert, seeker = false }: CheckoutProps) {
  const [currentStep, setCurrentStep] = useState(1);
  const [maxStepReached, setMaxStepReached] = useState(1);

  useEffect(() => {
    setMaxStepReached((prev) => Math.max(prev, currentStep));
  }, [currentStep]);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [isSubmittingLogin, setIsSubmittingLogin] = useState(false);
  const {
    blockedSeconds: loginBlockedSeconds,
    blockMessage: loginBlockMessage,
    handleLoginBlockError,
    clearBlock: clearLoginBlock,
  } = useLoginOtpBlock();
  const [bookingOptions, setBookingOptions] = useState<BookingOptions | null>(null);
  const [discountPreview, setDiscountPreview] = useState<DiscountPreviewResponse["preview"] | null>(null);
  const [selectedDiscountId, setSelectedDiscountId] = useState<string | null>(null);
  const [couponCodeInput, setCouponCodeInput] = useState("");
  const [appliedCouponCode, setAppliedCouponCode] = useState<string | null>(null);
  const [discountNotice, setDiscountNotice] = useState<string | null>(null);
  const [bookingError, setBookingError] = useState("");
  const [confirmedBookingId, setConfirmedBookingId] = useState("");
  const initialRawFormat = String(
    expert.activeFormats && expert.activeFormats.length > 0
      ? expert.activeFormats[0]
      : expert.formats && expert.formats.length > 0
      ? expert.formats[0]
      : expert.formatPrices && Object.keys(expert.formatPrices).length > 0
      ? Object.keys(expert.formatPrices)[0]
      : "video",
  ).toLowerCase();
  const initialFormat = (
    initialRawFormat === "written" || initialRawFormat === "chat"
      ? "text"
      : initialRawFormat === "live"
      ? "group"
      : initialRawFormat
  ) as ConsultationType;

  const [consultationType, setConsultationType] = useState<ConsultationType | null>(
    () => initialFormat
  );
  const [selectedDuration, setSelectedDuration] = useState("15min");
  const [customDurationMinutes, setCustomDurationMinutes] = useState("");
  const initialAvailableDateOffset = useMemo(() => {
    if (!expert.availabilities || expert.availabilities.length === 0) return 0;
    const today = new Date();
    // The server-provided booking rule is applied by SlotCalendarView once
    // booking options load. This initial choice only excludes past slots.
    const bufferAdvance = Date.now();
    const parseMinutes = (value: string) => {
      if (!value) return null;
      const ampmMatch = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
      if (ampmMatch) {
        let hour = Number(ampmMatch[1]);
        if (ampmMatch[3].toUpperCase() === "PM" && hour !== 12) hour += 12;
        if (ampmMatch[3].toUpperCase() === "AM" && hour === 12) hour = 0;
        return hour * 60 + Number(ampmMatch[2]);
      }
      const h24Match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
      if (h24Match) {
        return Number(h24Match[1]) * 60 + Number(h24Match[2]);
      }
      return null;
    };

    for (let offset = 0; offset < 28; offset++) {
      const d = new Date(today);
      d.setDate(today.getDate() + offset);
      const dayName = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()];
      const matchingRules = expert.availabilities.filter((rule) =>
        rule.days.some((day) => {
          const cleanD = day.trim().toLowerCase();
          return cleanD.startsWith(dayName.toLowerCase()) || dayName.toLowerCase().startsWith(cleanD.slice(0, 3));
        })
      );
      if (matchingRules.length > 0) {
        const hasFutureSlot = matchingRules.some((rule) => {
          const minutes = parseMinutes(rule.fromTime);
          if (minutes === null) return true;
          const slotDate = new Date(d);
          slotDate.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
          return slotDate.getTime() >= bufferAdvance;
        });
        if (hasFutureSlot) return offset;
      }
    }
    return 0;
  }, [expert.availabilities]);

  const [selectedDate, setSelectedDate] = useState(`date-${initialAvailableDateOffset}`);
  const latestSelectedDateRef = useRef(selectedDate);
  latestSelectedDateRef.current = selectedDate;
  const [selectedSlot, setSelectedSlot] = useState("");
  const [selectedSlotTime, setSelectedSlotTime] = useState("");
  const [selectedSlotStartAt, setSelectedSlotStartAt] = useState("");
  const [slotExpiredModal, setSlotExpiredModal] = useState<{
    isOpen: boolean;
    reason: SlotExpiryReason;
    scheduleLabel: string;
    presentTimeLabel?: string;
    minimumLeadTimeMinutes?: number;
  }>({
    isOpen: false,
    reason: "past_start_time",
    scheduleLabel: "",
  });
  const bookingOptionsRequestIdRef = useRef(0);
  const hasUserSelectedSinceRedirectRef = useRef(false);
  const [subject, setSubject] = useState("");
  const [context, setContext] = useState("");
  const [showContextImprovementPanel, setShowContextImprovementPanel] = useState(false);
  const [selectedContextImproveStyle, setSelectedContextImproveStyle] =
    useState<ContextImprovementStyleId | null>(null);
  const [selectedContextChips, setSelectedContextChips] = useState<string[]>([]);
  const userEditedQuestionRef = useRef({
    subject: false,
    context: false,
    chips: false,
  });

  const handleSubjectChange = useCallback((value: string) => {
    userEditedQuestionRef.current.subject = true;
    setSubject(value);
  }, []);

  const handleContextChange = useCallback((value: string) => {
    userEditedQuestionRef.current.context = true;
    setContext(value);
  }, []);

  const handleSelectedContextChipsChange = useCallback((chips: string[]) => {
    userEditedQuestionRef.current.chips = true;
    setSelectedContextChips(chips);
  }, []);

  const [registerFirstName, setRegisterFirstName] = useState("");
  const [registerLastName, setRegisterLastName] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPhone, setRegisterPhone] = useState("");

  useEffect(() => {
    const applyProfile = (data: Partial<SeekerProfileData>) => {
      if (data.name) {
        const parts = data.name.trim().split(" ");
        setRegisterFirstName((prev) => prev || parts[0] || "Priya");
        setRegisterLastName((prev) => prev || parts.slice(1).join(" ") || "Sharma");
      }
      if (data.email) {
        setRegisterEmail((prev) => prev || data.email || MOCK_SEEKER_EMAIL);
      }
      if (data.phone !== undefined) {
        setRegisterPhone(normalizeSeekerPhone(data.phone || ""));
      }

      const prefill = deriveSeekerQuestionPrefill(data);
      if (!userEditedQuestionRef.current.subject && prefill.subject) {
        setSubject((prev) => prev || prefill.subject);
      }
      if (!userEditedQuestionRef.current.context && prefill.context) {
        setContext((prev) => prev || prefill.context);
      }
      if (
        !userEditedQuestionRef.current.chips &&
        prefill.selectedContextChips.length > 0
      ) {
        setSelectedContextChips((prev) =>
          prev.length > 0 ? prev : prefill.selectedContextChips,
        );
      }
    };

    const stored = getStoredSeekerProfile();
    applyProfile(stored);
    if (getSeekerToken() && getSeekerId()) {
      setRegisterOtpVerified(true);
    }

    void fetchSeekerProfileData()
      .then((fetched) => {
        applyProfile(fetched);
        if (getSeekerToken() && getSeekerId()) {
          setRegisterOtpVerified(true);
        }
      })
      .catch(() => {});

    if (typeof window !== "undefined") {
      const handleUpdate = () => {
        applyProfile(getStoredSeekerProfile());
      };
      window.addEventListener(SEEKER_PROFILE_UPDATED_EVENT, handleUpdate);
      return () => {
        window.removeEventListener(SEEKER_PROFILE_UPDATED_EVENT, handleUpdate);
      };
    }
  }, []);

  const expertIdentifier = expert.id || expertSlug(expert.name);
  const [publicExpertData, setPublicExpertData] = useState<Expert | null>(null);

  const refreshBookingOptions = useCallback(async (clearSelection = false) => {
    const requestId = ++bookingOptionsRequestIdRef.current;
    const identifier = expert.id || expertSlug(expert.name);
    const token = getSeekerToken();

    if (token) {
      try {
        const options = await fetchBookingOptions(identifier);
        if (bookingOptionsRequestIdRef.current !== requestId) return null;
        setBookingOptions(options);
        if (options.formats.length > 0) {
          setConsultationType((current) =>
            current && options.formats.includes(current)
              ? current
              : (options.formats[0] as ConsultationType),
          );
        }
        if (clearSelection) {
          setSelectedSlot("");
          setSelectedSlotTime("");
          setSelectedSlotStartAt("");
        }
        return options;
      } catch (error) {
        if (bookingOptionsRequestIdRef.current !== requestId) return null;
        console.warn("[Checkout] Notice fetching bookingOptions API:", error);
        const pubExp = await getPublicExpert(identifier).catch(() => null);
        if (bookingOptionsRequestIdRef.current === requestId && pubExp) {
          setPublicExpertData(pubExp);
        }
        return null;
      }
    }

    try {
      const pubExp = await getPublicExpert(identifier);
      if (bookingOptionsRequestIdRef.current !== requestId || !pubExp) return null;
      setPublicExpertData(pubExp);
      const formats = pubExp.formats;
      if (formats && formats.length > 0) {
        setConsultationType((current) =>
          current && formats.includes(current)
            ? current
            : (formats[0] as ConsultationType),
        );
      }
      if (clearSelection) {
        setSelectedSlot("");
        setSelectedSlotTime("");
        setSelectedSlotStartAt("");
      }
    } catch (error) {
      console.error("[Checkout] Error fetching public expert API:", error);
    }
    return null;
  }, [expert]);

  useEffect(() => {
    void refreshBookingOptions(true);
    return () => {
      bookingOptionsRequestIdRef.current += 1;
    };
  }, [refreshBookingOptions, expertIdentifier, seeker]);

  const bookingExpert = useMemo<Expert>(() => {
    const source = publicExpertData || expert;
    return {
      ...source,
      id: bookingOptions?.expertId || publicExpertData?.id || expert.id,
      timezone: bookingOptions?.timezone || publicExpertData?.timezone || expert.timezone || "Asia/Kolkata",
      formats: (bookingOptions?.formats && bookingOptions.formats.length > 0)
        ? bookingOptions.formats
        : (publicExpertData?.formats && publicExpertData.formats.length > 0)
        ? publicExpertData.formats
        : expert.formats,
      formatPrices: bookingOptions?.formatPrices || publicExpertData?.formatPrices || expert.formatPrices,
      availabilities: (bookingOptions?.availabilities && bookingOptions.availabilities.length > 0)
        ? bookingOptions.availabilities
        : (publicExpertData?.availabilities && publicExpertData.availabilities.length > 0)
        ? publicExpertData.availabilities
        : expert.availabilities,
    };
  }, [bookingOptions, publicExpertData, expert]);

  const [currentSeekerId, setCurrentSeekerId] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerTouched, setRegisterTouched] = useState(CHECKOUT_REGISTRATION_TOUCHED_DEFAULT);
  const [registerSubmitAttempted, setRegisterSubmitAttempted] = useState(false);
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [registerOtpSent, setRegisterOtpSent] = useState(false);
  const [registerOtpVerified, setRegisterOtpVerified] = useState(false);
  const [registerOtpDigits, setRegisterOtpDigits] = useState<string[]>(
    Array(CHECKOUT_OTP_LENGTH).fill("")
  );
  const registerOtpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [useCredits, setUseCredits] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId | null>(null);
  const [paymentDetails, setPaymentDetails] = useState<PaymentDetailsState>(INITIAL_PAYMENT_DETAILS);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [bookingConfirmed, setBookingConfirmed] = useState(false);
  const [isAuthLogin, setIsAuthLogin] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginSubmitAttempted, setLoginSubmitAttempted] = useState(false);

  useEffect(() => {
    if (showAuthModal) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [showAuthModal]);

  const breadcrumbItems = useMemo(
    () => [
      { label: seeker ? "Our Experts" : "Discover", href: seeker ? "/seeker/discover/" : "/expert/" },
      {
        label: expert.name,
        href: seeker
          ? `/seeker/expert/${expertSlug(expert.name)}/`
          : `/expert/${expertSlug(expert.name)}/`,
      },
      { label: "Checkout" },
    ],
    [expert.name, seeker]
  );

  const breadcrumbNode = useMemo(
    () => <Breadcrumbs items={breadcrumbItems} />,
    [breadcrumbItems]
  );

  const inlineBreadcrumbNode = useMemo(
    () => <div className={styles.breadcrumbWrap}>{breadcrumbNode}</div>,
    [breadcrumbNode]
  );

  useSeekerBreadcrumbs(seeker ? breadcrumbNode : null);

  const selectedDurationMinutes = resolveDurationMinutes(selectedDuration, customDurationMinutes);
  const perMinuteRate = consultationType
    ? resolveConsultationPerMinuteRate(bookingExpert.formatPrices, bookingExpert.price, consultationType)
    : 0;
  const consultationFee = selectedDurationMinutes !== null
    ? calculateSessionConsultationFee(perMinuteRate, selectedDurationMinutes)
    : 0;
  const creditsActive = currentStep >= 4 && useCredits;
  const breakdown = calculateBookingTotal(
    consultationFee,
    MOCK_WALLET_BALANCE,
    creditsActive,
    discountPreview
      ? {
          originalConsultationFee: Math.round(discountPreview.originalConsultationFee / 100),
          discountAmount: Math.round(discountPreview.discountAmount / 100),
          discountName: discountPreview.appliedDiscount?.name ?? null,
          discountLabel: discountPreview.appliedDiscount?.label ?? null,
          discountedConsultationFee: Math.round(discountPreview.consultationFee / 100),
          gst: Math.round(discountPreview.gst / 100),
          taxName: discountPreview.taxName ?? null,
          taxPercentage: discountPreview.taxPercentage ?? 0,
          totalAmount: Math.round(discountPreview.totalAmount / 100),
        }
      : null,
  );

  useEffect(() => {
    const targetId = bookingOptions?.expertId || expertIdentifier;
    if (!targetId || !consultationType || !selectedDurationMinutes) {
      return;
    }
    let active = true;
    previewBookingDiscount({
      expertId: targetId,
      consultationType,
      durationMinutes: selectedDurationMinutes,
      selectedDiscountId,
      couponCode: appliedCouponCode,
    })
      .then((res) => {
        if (!active) return;
        setDiscountPreview(res.preview);
        if (res.preview.invalidSelectedDiscount) {
          setSelectedDiscountId(null);
          setDiscountNotice(
            res.preview.invalidSelectedDiscount.reason === "DISCOUNT_OVERRIDDEN_BY_EXPERT"
              ? "Your previously selected Admin discount was overridden by an active Expert discount. Please choose an available offer or continue without a discount."
              : "Your previously selected discount is no longer eligible. Please choose an available offer or continue without a discount.",
          );
        } else {
          setDiscountNotice(null);
          if (!selectedDiscountId && res.preview.appliedDiscount?.id && appliedCouponCode) {
            setSelectedDiscountId(res.preview.appliedDiscount.id);
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        if (appliedCouponCode) {
          setAppliedCouponCode(null);
          setDiscountNotice(err instanceof Error ? err.message : "Invalid or ineligible promo code.");
        } else {
          setDiscountPreview(null);
        }
      });
    return () => {
      active = false;
    };
  }, [bookingOptions?.expertId, expertIdentifier, consultationType, selectedDurationMinutes, selectedDiscountId, appliedCouponCode]);

  const selectedDateLabel = getSlotDateById(selectedDate);
  const scheduleLabel =
    selectedDateLabel && selectedSlotTime
      ? `${selectedDateLabel.headerDate}, ${selectedSlotTime}`
      : "—";

  const canContinueStep1 = Boolean(consultationType && selectedDurationMinutes !== null);
  const contextLength = context.trim().length;
  const canContinueStep2 =
    subject.trim().length >= MIN_CONTEXT_LENGTH && contextLength >= MIN_CONTEXT_LENGTH;
  const canContinueStep3 = Boolean(selectedDate && selectedSlot && selectedSlotTime);
  const registerFormValues: CheckoutRegistrationValues = {
    firstName: registerFirstName,
    lastName: registerLastName,
    email: registerEmail,
    phoneNumber: registerPhone,
    password: registerPassword,
  };
  const registerPasswordContext = buildPasswordContext({
    email: registerEmail,
    firstName: registerFirstName,
    lastName: registerLastName,
  });
  const registerPasswordStrength = getPasswordStrength(
    registerPassword,
    registerPasswordContext
  );
  const registerPasswordStrengthColor = getPasswordStrengthColor(
    registerPassword,
    registerPasswordContext
  );
  const registerPasswordStrengthLabel = getPasswordStrengthLabel(
    registerPassword,
    registerPasswordContext
  );
  const registerPasswordHint = getPasswordHint(registerPassword, registerPasswordContext);
  const isRegisterFormComplete = isCheckoutRegistrationComplete(registerFormValues);
  const isRegisterFormFilled = Boolean(
    registerFirstName.trim() &&
      registerLastName.trim() &&
      registerEmail.trim() &&
      registerPhone.trim() &&
      registerPassword.trim()
  );
  const isFullyCoveredByCredits = creditsActive && breakdown.total === 0;
  const isNetbankingValid =
    paymentMethod === "netbanking" ? Boolean(paymentDetails.netbanking.bankId) : true;
  const isCardValid =
    paymentMethod === "card"
      ? Boolean(paymentDetails.card.cardNumber.replace(/\D/g, "").length >= 12)
      : true;
  const canContinueStep4 =
    isFullyCoveredByCredits ||
    (Boolean(paymentMethod) && isNetbankingValid && isCardValid);
  const canSendRegisterOtp = isRegisterFormFilled;
  const canContinueStep5 =
    isRegisterFormComplete && registerOtpVerified && termsAccepted;

  const markRegisterFieldTouched = (field: CheckoutRegistrationFieldKey) => {
    setRegisterTouched((prev) => ({ ...prev, [field]: true }));
  };

  const {
    resendAttempts: registerOtpResendAttempts,
    maxResendAttempts: registerOtpMaxResendAttempts,
    blockedUntil: registerOtpBlockedUntil,
    resendSeconds: registerOtpResendSeconds,
    isResending: registerOtpIsResending,
    handleResend: handleResendRegisterOtp,
    resetCooldown: resetRegisterOtpCooldown,
  } = useOtpResend({
    active: Boolean(registerOtpSent && currentSeekerId),
    initialCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    fetchStatus: () =>
      currentSeekerId
        ? getSeekerResendStatus(currentSeekerId)
        : Promise.resolve({ resendAttempts: 0, maxResendAttempts: 3, blockedUntil: null }),
    onResendRequest: async () => {
      if (!currentSeekerId) {
        throw new Error("Registration session expired. Please register again.");
      }
      return resendSeekerOtp({ seekerId: currentSeekerId });
    },
    onSuccess: () => {
      setRegisterOtpVerified(false);
      setRegisterOtpDigits(Array(CHECKOUT_OTP_LENGTH).fill(""));
      registerOtpInputRefs.current[0]?.focus();
    },
    onError: (msg: string | null) => {
      if (msg) setBookingError(msg);
    },
  });

  const previousRegisterContactRef = useRef({
    phone: registerPhone,
    email: registerEmail,
  });

  useEffect(() => {
    const previous = previousRegisterContactRef.current;
    const contactChanged =
      previous.phone !== registerPhone || previous.email !== registerEmail;
    previousRegisterContactRef.current = { phone: registerPhone, email: registerEmail };

    if (!registerOtpSent || !contactChanged) return;
    setRegisterOtpVerified(false);
    setRegisterOtpDigits(Array(CHECKOUT_OTP_LENGTH).fill(""));
    resetRegisterOtpCooldown();
  }, [registerPhone, registerEmail, registerOtpSent, resetRegisterOtpCooldown]);

  const updateRegisterOtpDigit = useCallback((index: number, value: string) => {
    const char = value.replace(/\D/g, "").slice(-1);
    setRegisterOtpDigits((prev) => {
      const next = [...prev];
      next[index] = char;
      const isComplete = char && next.every((digit) => digit !== "");
      if (isComplete) {
        setRegisterOtpVerified(true);
        if (currentSeekerId) {
          verifySeekerOtp({ seekerId: currentSeekerId, code: next.join("") })
            .then((res) => {
              if (res.token) setSeekerToken(res.token);
            })
            .catch((err) => console.warn("OTP verification notice:", err));
        }
      } else {
        setRegisterOtpVerified(false);
      }
      return next;
    });
    if (char && index < CHECKOUT_OTP_LENGTH - 1) {
      registerOtpInputRefs.current[index + 1]?.focus();
    }
  }, [currentSeekerId]);

  const handleRegisterOtpKeyDown = (
    index: number,
    event: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (event.key === "Backspace" && !registerOtpDigits[index] && index > 0) {
      registerOtpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleRegisterOtpPaste = (event: React.ClipboardEvent) => {
    event.preventDefault();
    const pasted = event.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, CHECKOUT_OTP_LENGTH);
    if (!pasted) return;

    const next = Array(CHECKOUT_OTP_LENGTH).fill("");
    pasted.split("").forEach((char, index) => {
      next[index] = char;
    });
    setRegisterOtpDigits(next);
    setRegisterOtpVerified(next.every((digit) => digit !== ""));
    if (next.every((digit) => digit !== "") && currentSeekerId) {
      verifySeekerOtp({ seekerId: currentSeekerId, code: next.join("") })
        .then((res) => {
          if (res.token) setSeekerToken(res.token);
        })
        .catch((err) => console.warn("OTP verification notice:", err));
    }
    const focusIndex = Math.min(pasted.length, CHECKOUT_OTP_LENGTH - 1);
    registerOtpInputRefs.current[focusIndex]?.focus();
  };

  const handleSendRegisterOtp = async () => {
    setRegisterSubmitAttempted(true);
    setRegisterTouched({
      firstName: true,
      lastName: true,
      email: true,
      phoneNumber: true,
      password: true,
    });
    if (!isRegisterFormComplete) return;

    try {
      const fullName = [registerFirstName.trim(), registerLastName.trim()].filter(Boolean).join(" ");
      const response = await registerSeeker({
        fullName,
        email: registerEmail.trim(),
        password: registerPassword,
        phone: registerPhone.trim(),
      });
      if (response?.seekerId) {
        setCurrentSeekerId(response.seekerId);
        setSeekerId(response.seekerId);
      }
      if ((response as any)?.token) {
        setSeekerToken((response as any).token);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Registration failed.";
      if (isDuplicateRegistrationMessage(message)) {
        setBookingError(`${message} Please log in to your existing account.`);
        setLoginEmail(registerEmail.trim());
        setIsAuthLogin(true);
        setShowAuthModal(true);
        return;
      }
      console.warn("Seeker registration API notice:", err);
      setBookingError(message);
      return;
    }

    setRegisterOtpSent(true);
    setRegisterOtpVerified(false);
    setRegisterOtpDigits(Array(CHECKOUT_OTP_LENGTH).fill(""));
    resetRegisterOtpCooldown();
    queueMicrotask(() => registerOtpInputRefs.current[0]?.focus());
  };

  const resetRegisterOtpState = useCallback(() => {
    setRegisterOtpSent(false);
    setRegisterOtpVerified(false);
    setRegisterOtpDigits(Array(CHECKOUT_OTP_LENGTH).fill(""));
    resetRegisterOtpCooldown();
  }, [resetRegisterOtpCooldown]);

  const redirectToPickSlotForExpiredSlot = useCallback((params: {
    reason: SlotExpiryReason;
    previousScheduleLabel: string;
    minimumLeadTimeMinutes?: number;
    fingerprint?: string;
    serverNowIso?: string;
  }) => {
    if (params.fingerprint) {
      clearBookingIdempotencyKey(params.fingerprint);
    }
    hasUserSelectedSinceRedirectRef.current = false;
    setBookingError("");
    setShowAuthModal(false);
    resetRegisterOtpState();
    setSelectedSlot("");
    setSelectedSlotTime("");
    setSelectedSlotStartAt("");
    setMaxStepReached(3);
    setCurrentStep(3);

    const serverNowMs = params.serverNowIso ? Date.parse(params.serverNowIso) : Number.NaN;
    const referenceNowMs = Number.isFinite(serverNowMs) ? serverNowMs : Date.now();
    const effectiveLeadMinutes =
      params.minimumLeadTimeMinutes ?? bookingOptions?.minimumLeadTimeMinutes ?? 0;

    const nextOffset = findFirstAvailableDateOffset({
      availabilities: bookingExpert.availabilities,
      occupiedSlots: bookingOptions?.occupiedSlots,
      timezone: bookingOptions?.timezone || bookingExpert.timezone || "Asia/Kolkata",
      slotDurationMinutes: bookingOptions?.slotDurationMinutes,
      minimumLeadTimeMinutes: effectiveLeadMinutes,
      advanceBookingWindowDays: bookingOptions?.advanceBookingWindowDays,
      nowMs: referenceNowMs,
    });
    const nextDateId = `date-${nextOffset}`;
    latestSelectedDateRef.current = nextDateId;
    setSelectedDate(nextDateId);

    const referenceTimezone =
      bookingOptions?.timezone || bookingExpert.timezone || "Asia/Kolkata";
    const presentTimeFormatted = (() => {
      try {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: referenceTimezone,
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        }).formatToParts(new Date(referenceNowMs));
        const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
        return `${get("month").toUpperCase()} ${get("day")}, ${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()}`;
      } catch {
        return new Intl.DateTimeFormat("en-IN", {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        }).format(new Date(referenceNowMs));
      }
    })();

    setSlotExpiredModal({
      isOpen: true,
      reason: params.reason,
      scheduleLabel: params.previousScheduleLabel,
      presentTimeLabel: presentTimeFormatted,
      minimumLeadTimeMinutes:
        params.minimumLeadTimeMinutes ?? bookingOptions?.minimumLeadTimeMinutes,
    });

    void refreshBookingOptions(false).then((freshOptions) => {
      if (!freshOptions || hasUserSelectedSinceRedirectRef.current) return;
      const refreshedOffset = findFirstAvailableDateOffset({
        availabilities: freshOptions.availabilities,
        occupiedSlots: freshOptions.occupiedSlots,
        timezone: freshOptions.timezone || "Asia/Kolkata",
        slotDurationMinutes: freshOptions.slotDurationMinutes,
        minimumLeadTimeMinutes: freshOptions.minimumLeadTimeMinutes,
        advanceBookingWindowDays: freshOptions.advanceBookingWindowDays,
        nowMs: referenceNowMs,
      });
      const refreshedDateId = `date-${refreshedOffset}`;
      latestSelectedDateRef.current = refreshedDateId;
      setSelectedDate(refreshedDateId);
    });
  }, [bookingExpert.availabilities, bookingExpert.timezone, bookingOptions, refreshBookingOptions, resetRegisterOtpState]);

  const validateSelectedSlotStillBookable = useCallback((): boolean => {
    if (!selectedSlot || !selectedSlotTime) return false;
    const tz = bookingOptions?.timezone || bookingExpert.timezone || "Asia/Kolkata";
    const scheduledStartAt =
      selectedSlotStartAt ||
      resolveSlotStartAtIso(latestSelectedDateRef.current, selectedSlotTime, tz);
    const evaluation = evaluateSlotExpiry({
      scheduledStartAtIso: scheduledStartAt,
      minimumLeadTimeMinutes: bookingOptions?.minimumLeadTimeMinutes,
    });
    if (evaluation.expired) {
      const fp = consultationType && selectedDurationMinutes !== null
        ? [expertIdentifier, consultationType, scheduledStartAt, selectedDurationMinutes].join(":")
        : undefined;
      redirectToPickSlotForExpiredSlot({
        reason: evaluation.reason,
        previousScheduleLabel: scheduleLabel,
        minimumLeadTimeMinutes: evaluation.minimumLeadTimeMinutes,
        fingerprint: fp,
      });
      return false;
    }
    return true;
  }, [
    selectedSlot,
    selectedSlotTime,
    selectedSlotStartAt,
    bookingOptions?.timezone,
    bookingOptions?.minimumLeadTimeMinutes,
    bookingExpert.timezone,
    selectedDurationMinutes,
    consultationType,
    expertIdentifier,
    scheduleLabel,
    redirectToPickSlotForExpiredSlot,
  ]);

  const handleLoginSubmit = async () => {
    setLoginSubmitAttempted(true);
    if (!loginEmail.trim() || !loginPassword.trim() || isSubmittingLogin) return;

    clearLoginBlock();
    setIsSubmittingLogin(true);
    try {
      const authRes = await seekerLogin({
        email: loginEmail.trim(),
        password: loginPassword.trim(),
      });
      if (authRes?.token) {
        setSeekerToken(authRes.token);
      }
      if (authRes?.user?.id) {
        setSeekerId(authRes.user.id);
      }
      setRegisterEmail(loginEmail.trim());
      setRegisterOtpVerified(true);
      setTermsAccepted(true);
      setShowAuthModal(false);
      if (!validateSelectedSlotStillBookable()) {
        return;
      }
      setCurrentStep(4);
      void refreshBookingOptions(false);
    } catch (err) {
      if (handleLoginBlockError(err)) {
        return;
      }
      if (err instanceof SeekerOtpRequiredError) {
        savePendingSeekerOtpSession({
          seekerId: err.seekerId,
          email: err.email,
          phone: err.phone,
          flow: "login",
        });
        setCurrentSeekerId(err.seekerId);
        setRegisterEmail(err.email);
        setRegisterPhone(normalizeSeekerPhone(err.phone));
        setLoginEmail(err.email);
        setRegisterOtpSent(true);
        setRegisterOtpVerified(false);
        setRegisterOtpDigits(Array(CHECKOUT_OTP_LENGTH).fill(""));
        resetRegisterOtpCooldown();
        setBookingError("");
        setShowAuthModal(true);
        return;
      }
      const msg = err instanceof Error ? err.message : "Seeker login failed.";
      console.warn("Seeker login API notice:", err);
      setBookingError(msg);
    } finally {
      setIsSubmittingLogin(false);
    }
  };

  const stepCanContinue =
    currentStep === 1
      ? canContinueStep1
      : currentStep === 2
        ? canContinueStep2
        : currentStep === 3
          ? canContinueStep3
          : false;

  function goToStep(step: number) {
    if (step > 3 && !canContinueStep3) return;
    if (step >= 1 && step <= maxStepReached) {
      if (showAuthModal && step < 4) {
        setShowAuthModal(false);
        resetRegisterOtpState();
      }
      setCurrentStep(step);
    }
  }

  function selectSlotDate(dateId: string) {
    hasUserSelectedSinceRedirectRef.current = true;
    latestSelectedDateRef.current = dateId;
    if (dateId !== selectedDate) {
      setSelectedSlot("");
      setSelectedSlotTime("");
      setSelectedSlotStartAt("");
    }
    setSelectedDate(dateId);
  }

  const handleSelectSlotTime = useCallback((time: string) => {
    hasUserSelectedSinceRedirectRef.current = true;
    setSelectedSlotTime(time);
    if (!time) {
      setSelectedSlotStartAt("");
      return;
    }
    const tz = bookingOptions?.timezone || bookingExpert.timezone || "Asia/Kolkata";
    try {
      setSelectedSlotStartAt(
        resolveSlotStartAtIso(latestSelectedDateRef.current, time, tz),
      );
    } catch {
      setSelectedSlotStartAt("");
    }
  }, [bookingOptions?.timezone, bookingExpert.timezone]);

  function handleContinue() {
    if (!stepCanContinue) return;
    if (currentStep === 3) {
      if (!validateSelectedSlotStillBookable()) return;
      const isSeeker = Boolean(getSeekerToken() && getSeekerId());
      const isAuthenticated = Boolean(seeker || registerOtpVerified || isSeeker);
      if (isAuthenticated) {
        setCurrentStep(4);
      } else {
        setShowAuthModal(true);
      }
      return;
    }
    if (currentStep < 3) {
      setCurrentStep((step) => step + 1);
    }
  }

  function handleAuthContinue() {
    setRegisterSubmitAttempted(true);
    if (!canContinueStep5) return;

    if (!getSeekerId() && currentSeekerId) {
      setSeekerId(currentSeekerId);
    }

    setShowAuthModal(false);
    if (!validateSelectedSlotStillBookable()) {
      return;
    }
    setCurrentStep(4);
    void refreshBookingOptions(false);
  }

  const [invoiceId] = useState(() => `JTY-${Math.floor(100000 + Math.random() * 900000)}`);

  const confirmationSchedule = formatConfirmationSchedule(
    selectedDate,
    selectedSlotTime,
    false
  );

  const calendarUrl = buildGoogleCalendarUrl({
    expertName: bookingExpert.name,
    dateId: selectedDate,
    slotTime: selectedSlotTime,
    bookingId: confirmedBookingId || invoiceId,
    durationMinutes: selectedDurationMinutes ?? 30,
  });

  async function handleConfirmBooking() {
    if (isProcessingPayment) return;
    setIsProcessingPayment(true);
    setBookingError("");

    const hasSeekerSession = Boolean(getSeekerToken() && getSeekerId());
    if (!hasSeekerSession) {
      setIsProcessingPayment(false);
      setBookingError("Your seeker session expired or is invalid. Please log in or register to complete booking.");
      setShowAuthModal(true);
      return;
    }
    if (!getSeekerId() && currentSeekerId) {
      setSeekerId(currentSeekerId);
    }

    let attemptedScheduledStartAt = "";
    let attemptedFingerprint = "";

    try {
      if (!consultationType || !selectedSlot || !selectedSlotTime) {
        throw new Error("Select a consultation type and available slot");
      }
      if (selectedDurationMinutes === null) {
        throw new Error("Select a valid session duration between 1 and 360 minutes");
      }
      const durationMinutes = selectedDurationMinutes;

      const scheduledStartAt = selectedSlotStartAt || resolveSlotStartAtIso(
        latestSelectedDateRef.current,
        selectedSlotTime,
        bookingOptions?.timezone || bookingExpert.timezone || "Asia/Kolkata",
      );
      attemptedScheduledStartAt = scheduledStartAt;
      const fingerprint = [expertIdentifier, consultationType, scheduledStartAt, durationMinutes].join(":");
      attemptedFingerprint = fingerprint;

      const slotExpiry = evaluateSlotExpiry({
        scheduledStartAtIso: scheduledStartAt,
        minimumLeadTimeMinutes: bookingOptions?.minimumLeadTimeMinutes,
      });
      if (slotExpiry.expired) {
        redirectToPickSlotForExpiredSlot({
          reason: slotExpiry.reason,
          previousScheduleLabel: scheduleLabel,
          minimumLeadTimeMinutes: slotExpiry.minimumLeadTimeMinutes,
          fingerprint,
        });
        return;
      }

      const phoneToSave = normalizeSeekerPhone(registerPhone);
      if (!isValidSeekerPhone(phoneToSave)) {
        throw new Error("Enter a valid 10-digit phone number before confirming your booking.");
      }
      const savedProfile = await updateSeekerOnboarding({ phone: phoneToSave });
      const savedPhone = typeof savedProfile.seeker.phone === "string"
        ? savedProfile.seeker.phone
        : "";
      const normalizedSavedPhone = normalizeSeekerPhone(savedPhone);
      if (!isValidSeekerPhone(normalizedSavedPhone)) {
        throw new Error("Your phone number could not be saved. Please try again.");
      }
      setRegisterPhone(normalizedSavedPhone);
      saveStoredSeekerProfile({ phone: normalizedSavedPhone });

      const idempotencyKey = getBookingIdempotencyKey(fingerprint);
      const userFullName =
        [registerFirstName, registerLastName].filter(Boolean).join(" ") || "Priya Sharma";
      const userEmailAddress = registerEmail || MOCK_SEEKER_EMAIL;
      const userPhoneNumber = normalizedSavedPhone;

      const created = await createBookingOrder({
        expertId: bookingOptions?.expertId || expertIdentifier,
        consultationType,
        subject,
        context,
        scheduledStartAt,
        durationMinutes,
        useCredits,
        idempotencyKey,
        selectedDiscountId,
        couponCode: appliedCouponCode,
      });
      if (created.booking.status === "confirmed") {
        setConfirmedBookingId(created.booking.id);
        setBookingConfirmed(true);
        clearBookingIdempotencyKey(fingerprint);
        return;
      }
      if (["expired", "payment_failed"].includes(created.booking.status)) {
        clearBookingIdempotencyKey(fingerprint);
        throw new Error("The previous payment reservation expired. Click Confirm again to create a new booking.");
      }
      if (!created.razorpayOrder) throw new Error("Payment order was not returned by the server");
      const checkoutResult = await openRazorpayCheckout({
        order: created.razorpayOrder,
        expertName: bookingExpert.name,
        userName: userFullName,
        userEmail: userEmailAddress,
        userPhone: userPhoneNumber,
      });
      let verified = await verifyBookingPayment(created.booking.id, checkoutResult);
      for (let attempt = 0; verified.status === "payment_verified" && attempt < 5; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        const latest = await fetchBooking(created.booking.id).catch(() => null);
        if (latest) verified = latest;
      }
      const validVerifiedStatuses = ["confirmed", "payment_verified", "awaiting_expert", "pending", "accepted"];
      if (!verified || !validVerifiedStatuses.includes(String(verified.status || "").toLowerCase())) {
        throw new Error("Payment verification failed. Please check My Bookings.");
      }
      setConfirmedBookingId(verified.id);
      setBookingConfirmed(true);
      clearBookingIdempotencyKey(fingerprint);
    } catch (err) {
      // console.error("Failed to process Razorpay payment:", err);
      const classified = classifyBookingSlotError(err, attemptedScheduledStartAt);
      if (classified.isExpiredSlotError) {
        redirectToPickSlotForExpiredSlot({
          reason: classified.reason,
          previousScheduleLabel: scheduleLabel,
          minimumLeadTimeMinutes: classified.minimumLeadTimeMinutes,
          fingerprint: attemptedFingerprint || undefined,
          serverNowIso: err instanceof BookingApiError ? err.serverNow : undefined,
        });
        return;
      }
      const errMsg = err instanceof Error ? err.message : "Unable to complete booking";
      if (errMsg.toLowerCase().includes("not authorized") || errMsg.toLowerCase().includes("sign in")) {
        removeSeekerToken();
        removeSeekerId();
        setRegisterOtpVerified(false);
        setBookingError("Your seeker session expired or is invalid. Please log in or register to complete booking.");
        setShowAuthModal(true);
      } else {
        setBookingError(errMsg);
      }
    } finally {
      setIsProcessingPayment(false);
    }
  }

  function handleBack() {
    if (showAuthModal) {
      setShowAuthModal(false);
      resetRegisterOtpState();
      return;
    }
    if (currentStep === 4) {
      setCurrentStep(3);
      return;
    }
    goToStep(currentStep - 1);
  }



  if (bookingConfirmed) {
    return (
      <section className={`${styles.checkout} ${seeker ? styles.checkoutSeeker : ""}`}>
        <div className={`container ${styles.inner} ${styles.innerConfirmed}`}>
          {!seeker ? inlineBreadcrumbNode : null}
          <BookingConfirmation
            expertName={bookingExpert.name}
            scheduleLabel={confirmationSchedule}
            bookingId={confirmedBookingId || invoiceId}
            email={registerEmail || MOCK_SEEKER_EMAIL}
            calendarUrl={calendarUrl}
          />
        </div>
      </section>
    );
  }

  const completedSteps = [
    currentStep > 1 && canContinueStep1,
    currentStep > 2 && canContinueStep2,
    currentStep > 3 && canContinueStep3,
    bookingConfirmed,
  ];

  return (
    <section className={`${styles.checkout} ${seeker ? styles.checkoutSeeker : ""}`}>
      <div className={`container ${styles.inner}`}>
        {!seeker ? inlineBreadcrumbNode : null}

        <CheckoutStepper
          currentStep={currentStep}
          maxStepReached={maxStepReached}
          completedSteps={completedSteps}
          onGoToStep={goToStep}
        />

        <div className={styles.layout}>
          <div className={styles.layoutMain}>
            <div className={styles.stepViewport}>
              {bookingError ? <p className={styles.bookingError} role="alert">{bookingError}</p> : null}
              {currentStep === 1 && (
                <StepConsultationType
                  expert={bookingExpert}
                  consultationType={consultationType}
                  onSelectConsultationType={setConsultationType}
                  selectedDuration={selectedDuration}
                  onSelectDuration={setSelectedDuration}
                  customDurationMinutes={customDurationMinutes}
                  onCustomDurationMinutesChange={setCustomDurationMinutes}
                />
              )}

              {currentStep === 2 && (
                <StepQuestionContext
                  subject={subject}
                  onSubjectChange={handleSubjectChange}
                  context={context}
                  onContextChange={handleContextChange}
                  selectedContextChips={selectedContextChips}
                  onSelectedContextChipsChange={handleSelectedContextChipsChange}
                  showContextImprovementPanel={showContextImprovementPanel}
                  onShowContextImprovementPanelChange={setShowContextImprovementPanel}
                  selectedContextImproveStyle={selectedContextImproveStyle}
                  onSelectedContextImproveStyleChange={setSelectedContextImproveStyle}
                />
              )}

              {currentStep === 3 && (
                <StepPickSlot
                  expert={bookingExpert}
                  selectedDate={selectedDate}
                  selectedSlot={selectedSlot}
                  onSelectDate={selectSlotDate}
                  onSelectSlot={(slotId) => {
                    hasUserSelectedSinceRedirectRef.current = true;
                    setSelectedSlot(slotId);
                  }}
                  onSelectSlotTime={handleSelectSlotTime}
                  occupiedSlots={bookingOptions?.occupiedSlots}
                  timezone={bookingOptions?.timezone}
                  slotDurationMinutes={bookingOptions?.slotDurationMinutes}
                  minimumLeadTimeMinutes={bookingOptions?.minimumLeadTimeMinutes}
                  advanceBookingWindowDays={bookingOptions?.advanceBookingWindowDays}
                />
              )}

              {currentStep === 4 && (
                <StepBookingSummary
                  expert={bookingExpert}
                  consultationType={consultationType}
                  durationMinutes={selectedDurationMinutes}
                  scheduleLabel={scheduleLabel}
                  paymentMethod={paymentMethod}
                  paymentDetails={paymentDetails}
                  subject={subject}
                  context={context}
                  registerFirstName={registerFirstName}
                  registerLastName={registerLastName}
                  registerEmail={registerEmail}
                  registerPhone={registerPhone}
                  onRegisterPhoneChange={(value) => setRegisterPhone(normalizeSeekerPhone(value).slice(0, 10))}
                  invoiceId={invoiceId}
                  breakdown={breakdown}
                  availableDiscounts={discountPreview?.availableDiscounts ?? []}
                  selectedDiscountId={selectedDiscountId}
                  onSelectDiscount={(nextId) => {
                    setDiscountNotice(null);
                    setSelectedDiscountId(nextId);
                  }}
                  couponCodeInput={couponCodeInput}
                  onCouponCodeInputChange={setCouponCodeInput}
                  onApplyCoupon={() => {
                    const trimmed = couponCodeInput.trim().toUpperCase();
                    setDiscountNotice(null);
                    setSelectedDiscountId(null);
                    setAppliedCouponCode(trimmed || null);
                  }}
                  discountNotice={discountNotice}
                />
              )}

              {showAuthModal ? (
                <CheckoutAuthModal
                  onClose={() => setShowAuthModal(false)}
                  registerOtpSent={registerOtpSent}
                  isAuthLogin={isAuthLogin}
                  onSetIsAuthLogin={setIsAuthLogin}
                  loginEmail={loginEmail}
                  onLoginEmailChange={(value) => {
                    setLoginEmail(value);
                    clearLoginBlock();
                  }}
                  loginPassword={loginPassword}
                  onLoginPasswordChange={(value) => {
                    setLoginPassword(value);
                    clearLoginBlock();
                  }}
                  loginSubmitAttempted={loginSubmitAttempted}
                  isSubmittingLogin={isSubmittingLogin}
                  loginBlockedSeconds={loginBlockedSeconds}
                  loginBlockMessage={loginBlockMessage}
                  onLoginSubmit={handleLoginSubmit}
                  registerFirstName={registerFirstName}
                  onRegisterFirstNameChange={setRegisterFirstName}
                  registerLastName={registerLastName}
                  onRegisterLastNameChange={setRegisterLastName}
                  registerEmail={registerEmail}
                  onRegisterEmailChange={setRegisterEmail}
                  registerPhone={registerPhone}
                  onRegisterPhoneChange={setRegisterPhone}
                  registerPassword={registerPassword}
                  onRegisterPasswordChange={setRegisterPassword}
                  registerTouched={registerTouched}
                  onMarkRegisterFieldTouched={markRegisterFieldTouched}
                  registerSubmitAttempted={registerSubmitAttempted}
                  showRegisterPassword={showRegisterPassword}
                  onToggleShowRegisterPassword={() =>
                    setShowRegisterPassword((prev) => !prev)
                  }
                  registerPasswordStrength={registerPasswordStrength}
                  registerPasswordStrengthColor={registerPasswordStrengthColor}
                  registerPasswordStrengthLabel={registerPasswordStrengthLabel}
                  registerPasswordHint={registerPasswordHint}
                  canSendRegisterOtp={canSendRegisterOtp}
                  onSendRegisterOtp={handleSendRegisterOtp}
                  onResetRegisterOtpState={resetRegisterOtpState}
                  registerOtpDigits={registerOtpDigits}
                  registerOtpInputRefs={registerOtpInputRefs}
                  updateRegisterOtpDigit={updateRegisterOtpDigit}
                  handleRegisterOtpKeyDown={handleRegisterOtpKeyDown}
                  handleRegisterOtpPaste={handleRegisterOtpPaste}
                  registerOtpResendSeconds={registerOtpResendSeconds}
                  registerOtpIsResending={registerOtpIsResending}
                  registerOtpResendAttempts={registerOtpResendAttempts}
                  registerOtpMaxResendAttempts={registerOtpMaxResendAttempts}
                  registerOtpBlockedUntil={registerOtpBlockedUntil}
                  onResendRegisterOtp={() => void handleResendRegisterOtp()}
                  termsAccepted={termsAccepted}
                  onTermsAcceptedChange={setTermsAccepted}
                  canContinueStep5={canContinueStep5}
                  onAuthContinue={handleAuthContinue}
                />
              ) : null}
            </div>

            <CheckoutStepFooter
              currentStep={currentStep}
              stepCanContinue={stepCanContinue}
              onBack={handleBack}
              onContinue={handleContinue}
            />
          </div>

          <CheckoutSidebar
            expert={bookingExpert}
            consultationType={consultationType}
            consultationFee={consultationFee}
            durationMinutes={selectedDurationMinutes}
            perMinuteRate={perMinuteRate}
            scheduleLabel={scheduleLabel}
            breakdown={breakdown}
            onConfirmBooking={currentStep === 4 ? handleConfirmBooking : undefined}
            isProcessingPayment={isProcessingPayment}
          />
        </div>
      </div>

      <SlotExpiredModal
        isOpen={slotExpiredModal.isOpen}
        reason={slotExpiredModal.reason}
        expiredScheduleLabel={slotExpiredModal.scheduleLabel}
        presentTimeLabel={slotExpiredModal.presentTimeLabel}
        minimumLeadTimeMinutes={slotExpiredModal.minimumLeadTimeMinutes}
        onClose={() =>
          setSlotExpiredModal((prev) => ({
            ...prev,
            isOpen: false,
          }))
        }
      />
    </section>
  );
}
