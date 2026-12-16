"use client";

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Code,
  Palette,
  LineChart,
  Megaphone,
  Coins,
  Heart,
  Scale,
  Briefcase,
  Database,
  type LucideIcon,
} from "lucide-react";
import {
  buildAudiencePersistencePayload,
  getPreferredExpertSelectionValues,
} from "@/lib/expertAudience";
import styles from "./page.module.css";
import RegisterStep from "@/components/expert/onboarding/RegisterStep";
import LoginStep from "@/components/expert/onboarding/LoginStep";
import OtpStep from "@/components/expert/onboarding/OtpStep";
import CategoryStep from "@/components/expert/onboarding/CategoryStep";
import SkillsStep from "@/components/expert/onboarding/SkillsStep";
import ExperienceStep from "@/components/expert/onboarding/ExperienceStep";
import IdentityStep from "@/components/expert/onboarding/IdentityStep";
import CredentialsStep from "@/components/expert/onboarding/CredentialsStep";
import PreferencesStep from "@/components/expert/onboarding/PreferencesStep";
import AudienceStep from "@/components/expert/onboarding/AudienceStep";
import AvailabilityStep from "@/components/expert/onboarding/AvailabilityStep";
import ReviewStep from "@/components/expert/onboarding/ReviewStep";
import SignupCompleteStep from "@/components/expert/onboarding/SignupCompleteStep";
import AccountStatusStep from "@/components/expert/onboarding/AccountStatusStep";
import SuccessStep from "@/components/expert/onboarding/SuccessStep";
import RealtimeNotificationToast from "@/components/ui/RealtimeNotificationToast";
import { EXPERT_ONBOARDING_STEPS } from "@/components/expert/onboarding/OnboardingProgressBar";
import {
  createEmptyEducationDegree,
  createEmptyEmploymentPosition,
  deriveExperienceLevel,
  isEducationDegreeStarted,
  isEducationDegreeValid,
  isEmploymentPositionValid,
  parseEmploymentPositions,
  type EducationDegree,
  type EmploymentPosition,
} from "@/lib/expertEmployment";
import { isAvailabilityStepEmpty, isAvailabilityValid } from "@/lib/expertAvailability";
import { isValidPortfolioUrl } from "@/lib/portfolioUrl";
import { areRequiredSessionPreferencesValid } from "@/components/expert/onboarding/preferencesData";
import {
  getProfile,
  getDigilockerKycStatus,
  submitOnboarding,
  updateProfile,
  type AuthResponse,
  type AuthUser,
  type LinkedinConnectResponse,
} from "@/lib/api";
import {
  buildCredentialsPayload,
  clearAuthSession,
  clearExpertAuthOnly,
  clearPendingOtpSession,
  getPostAuthDestination,
  getCompletedOnboardingStepFlags,
  getStoredAuthUser,
  isAuthenticated,
  isNavigationHref,
  isSignupOtpSession,
  parseCredentialsFromProfile,
  persistAuthSession,
  readPendingOtpSession,
  resolveOnboardingStep,
  savePendingOtpSession,
  type BackendCredentialRecord,
  type ExpertOnboardingStep,
} from "@/lib/expertAuth";
import { buildExpertAccountStatus, type ExpertAccountStatus } from "@/lib/expertOnboardingStatus";
import { EXPERT_LOGIN_HREF } from "@/lib/joinAsExpertNav";
import { getOtpBackStep } from "@/lib/otpFlow";
import { notifyOnboardingStepChange } from "@/lib/onboardingHeaderState";
import { generateUUID } from "@/lib/uuid";
import {
  getExpertProfileLocation,
  normalizeBackendProfile,
  type BackendExpertProfile,
} from "@/lib/expertProfileApi";
import {
  deriveLocationFromTimezone,
} from "@/lib/expertApplicationMedia";
import {
  clearExpertApplicationDraft,
  saveExpertApplicationDraft,
} from "@/lib/expertApplicationsStore";
import type {
  ExpertCertificate,
  ExpertKycPhotos,
  GovernmentIdData,
  PortfolioLink,
  PortfolioSampleFile,
} from "@/lib/expertApplicationSubmission";
import { normalizeKycPhotos } from "@/lib/expertKycPhotos";
import { areKycPhotosComplete } from "@/lib/expertKycPhotos";
import {
  canNavigateToOnboardingStep,
  getExpertOnboardingStepCompletion,
} from "@/lib/expertOnboardingNavigation";
import type { TimeSlot } from "@/lib/expertAvailability";
import {
  addExpertSecondarySkill,
  cleanExpertCategorySkills,
  EXPERT_SKILL_CATEGORIES,
  EXPERT_SKILLS_BY_CATEGORY as skillsByCategory,
  removeExpertSecondarySkill,
  selectExpertPrimarySkill,
  toggleExpertSecondarySkill,
} from "@/lib/expertSkillCatalog";
import { fetchActiveCategories } from "@/lib/categoriesApi";

const categoryIcons = {
  software: Code,
  design: Palette,
  business: LineChart,
  marketing: Megaphone,
  finance: Coins,
  health: Heart,
  legal: Scale,
  product: Briefcase,
  data: Database,
};

type CategoryOption = {
  id: string;
  label: string;
  icon: LucideIcon;
};

const defaultCategories: CategoryOption[] = EXPERT_SKILL_CATEGORIES.map((category) => ({
  ...category,
  icon: categoryIcons[category.id],
}));

type OnboardingStep = ExpertOnboardingStep;

type ExpertOnboardingProfile = AuthUser & {
  linkedinId?: string;
  category?: string;
  skills?: string[];
  professionalTitle?: string;
  tagLine?: string;
  bio?: string;
  profilePhotoSrc?: string;
  selectedFormats?: string[];
  selectedLengths?: string[];
  formatPrices?: Record<string, string>;
  targetAudience?: string[] | string;
  focusAreas?: string[];
  timezone?: string;
  onboardingMetadata?: Record<string, unknown>;
  credentials?: BackendCredentialRecord[];
  availabilities?: Array<{
    id?: string;
    days?: string[];
    fromTime?: string;
    toTime?: string;
  }>;
};

function asOnboardingProfile(profile: Record<string, unknown>): ExpertOnboardingProfile {
  return profile as unknown as ExpertOnboardingProfile;
}

function isGovernmentIdData(value: unknown): value is GovernmentIdData {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (record.source === "digilocker" && typeof record.type === "string") return true;
  return typeof record.type === "string" && Boolean(record.front);
}

function ExpertOnboardingPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [step, setStep] = useState<OnboardingStep>("register");
  const [routeInitialized, setRouteInitialized] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [employmentPositions, setEmploymentPositions] = useState<EmploymentPosition[]>([
    createEmptyEmploymentPosition(),
  ]);
  const [educationDegrees, setEducationDegrees] = useState<EducationDegree[]>([
    createEmptyEducationDegree(),
  ]);
  const [professionalTitle, setProfessionalTitle] = useState("");
  const [selectedFormats, setSelectedFormats] = useState<string[]>([]);
  const [selectedLengths, setSelectedLengths] = useState<string[]>([]);
  const [formatPrices, setFormatPrices] = useState<Record<string, string>>({});
  const [tagLine, setTagLine] = useState("");
  const [bio, setBio] = useState("");
  const [profilePhotoSrc, setProfilePhotoSrc] = useState(
    "/assets/img/manportrait.png",
  );
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const categoriesRef = useRef<CategoryOption[]>([]);
  const [customSkills, setCustomSkills] = useState<Record<string, string[]>>({});
  const [customCategories, setCustomCategories] = useState<CategoryOption[]>([]);
  const [registeredPhone, setRegisteredPhone] = useState("");
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [registeredName, setRegisteredName] = useState("");
  const [profileLocation, setProfileLocation] = useState("");
  const [expertId, setExpertId] = useState("");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savedStepCompletion, setSavedStepCompletion] = useState<Record<number, boolean>>({});
  const [liveStepCompletion, setLiveStepCompletion] = useState<Record<number, boolean>>({});
  const [linkedin, setLinkedin] = useState("");
  const [portfolio, setPortfolio] = useState("");
  const [portfolioSamples, setPortfolioSamples] = useState<PortfolioSampleFile[]>([]);
  const [certificates, setCertificates] = useState<ExpertCertificate[]>([]);
  const [governmentId, setGovernmentId] = useState<GovernmentIdData | null>(null);
  const [kycVideoUrl, setKycVideoUrl] = useState("");
  const [kycPhotos, setKycPhotos] = useState<ExpertKycPhotos>({});
  const [languages, setLanguages] = useState<string[]>([]);
  const [selectedAudiences, setSelectedAudiences] = useState<string[]>([]);
  const [timezone, setTimezone] = useState("");
  const [availabilitySlots, setAvailabilitySlots] = useState<TimeSlot[] | null>(null);
  const [acceptCustomRequests, setAcceptCustomRequests] = useState(false);
  const [isSubmittingApplication, setIsSubmittingApplication] = useState(false);
  const [accountStatus, setAccountStatus] = useState<ExpertAccountStatus | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [initialLoginEmail, setInitialLoginEmail] = useState("");
  const otpFlowLockRef = useRef(false);
  const signupFlowRef = useRef(false);
  const loginIntentRef = useRef(false);
  const digilockerReturnRef = useRef(false);

  const resetOnboardingFormState = useCallback(() => {
    setSelectedCategory("");
    setSelectedSkills([]);
    setEmploymentPositions([createEmptyEmploymentPosition()]);
    setEducationDegrees([createEmptyEducationDegree()]);
    setProfessionalTitle("");
    setSelectedFormats([]);
    setSelectedLengths([]);
    setFormatPrices({});
    setTagLine("");
    setBio("");
    setProfilePhotoSrc("/assets/img/manportrait.png");
    setCustomSkills({});
    setCustomCategories([]);
    setRegisteredPhone("");
    setRegisteredEmail("");
    setRegisteredName("");
    setProfileLocation("");
    setExpertId("");
    setProfileError(null);
    setSavedStepCompletion({});
    setLiveStepCompletion({});
    setLinkedin("");
    setPortfolio("");
    setPortfolioSamples([]);
    setCertificates([]);
    setGovernmentId(null);
    setKycVideoUrl("");
    setKycPhotos({});
    setLanguages([]);
    setSelectedAudiences([]);
    setTimezone("");
    setAvailabilitySlots(null);
    setAcceptCustomRequests(false);
    setAccountStatus(null);
    setAuthUser(null);
    clearExpertApplicationDraft();
  }, []);

  const clearStepPassed = (step: number) => {
    setSavedStepCompletion((prev) => (
      prev[step] ? { ...prev, [step]: false } : prev
    ));
    setLiveStepCompletion((prev) => (
      prev[step] ? { ...prev, [step]: false } : prev
    ));
  };

  useEffect(() => {
    let active = true;
    fetchActiveCategories().then((activeCats) => {
      if (!active) return;
      const mapped = activeCats.map((cat) => ({
        id: cat.id,
        label: cat.name,
        icon: categoryIcons[cat.id as keyof typeof categoryIcons] ?? Briefcase,
      }));
      categoriesRef.current = mapped;
      setCategories(mapped);
      setCustomCategories((prevCustom) =>
        prevCustom.filter(
          (custom) =>
            !mapped.some(
              (m) =>
                m.id === custom.id.replace(/^custom-/, "")
                || m.label.toLowerCase() === custom.label.toLowerCase(),
            ),
        ),
      );
      setSelectedCategory((prevSelected) => {
        if (!prevSelected) return prevSelected;
        const stripped = prevSelected.replace(/^custom-/, "").toLowerCase();
        const matched = mapped.find(
          (m) => m.id.toLowerCase() === stripped || m.label.toLowerCase() === stripped,
        );
        return matched ? matched.id : prevSelected;
      });
    });
    return () => {
      active = false;
    };
  }, []);

  function hydrateFromProfile(profile: ExpertOnboardingProfile) {
    const user = {
      ...profile,
      ...normalizeBackendProfile(profile as BackendExpertProfile),
    } as ExpertOnboardingProfile;
    if (user.fullName) setRegisteredName(user.fullName);
    if (user.email) setRegisteredEmail(user.email);
    if (user.phone) setRegisteredPhone(user.phone);
    if (user.id) setExpertId(user.id);

    if (user.category) {
      const saved = user.category;
      const known = categoriesRef.current.find(
        (item) => item.id === saved || item.label.toLowerCase() === saved.toLowerCase(),
      );
      if (known) {
        setSelectedCategory(known.id);
      } else {
        const customId = `custom-${saved.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "category"}`;
        setCustomCategories((prev) => {
          if (prev.some((item) => item.id === customId || item.label === saved)) return prev;
          return [...prev, { id: customId, label: saved, icon: Briefcase }];
        });
        setSelectedCategory(customId);
      }
    }

    if (user.skills?.length) {
      setSelectedSkills(user.skills);
      const categoryId =
        categoriesRef.current.find(
          (item) => item.id === user.category || item.label.toLowerCase() === String(user.category || "").toLowerCase(),
        )?.id || "";
      const knownSkills = new Set(skillsByCategory[categoryId] || []);
      const extras = user.skills.filter((skill) => !knownSkills.has(skill));
      if (extras.length > 0 && categoryId) {
        setCustomSkills((prev) => ({
          ...prev,
          [categoryId]: Array.from(new Set([...(prev[categoryId] || []), ...extras])),
        }));
      }
    }

    if (user.professionalTitle) setProfessionalTitle(user.professionalTitle);
    if (user.tagLine) setTagLine(user.tagLine);
    if (user.bio) setBio(user.bio);
    if (user.profilePhotoSrc) setProfilePhotoSrc(user.profilePhotoSrc);
    if (user.selectedFormats?.length) setSelectedFormats(user.selectedFormats);
    if (user.selectedLengths?.length) setSelectedLengths(user.selectedLengths);
    if (user.formatPrices) setFormatPrices(user.formatPrices);
    if (user.timezone) setTimezone(user.timezone);

    const audiences = getPreferredExpertSelectionValues(
      user.targetAudience,
      user.onboardingMetadata?.audiences,
    );
    setSelectedAudiences(audiences);

    const savedEmploymentPositions = parseEmploymentPositions(
      user.onboardingMetadata?.employmentPositions,
    );
    const { employmentPositions: jobs, educationDegrees: degrees } = parseCredentialsFromProfile(
      user.credentials,
    );
    if (savedEmploymentPositions?.length) {
      setEmploymentPositions(savedEmploymentPositions);
    } else if (jobs.length > 0) {
      setEmploymentPositions(jobs);
    }
    if (degrees.length > 0) setEducationDegrees(degrees);

    if (user.availabilities?.length) {
      setAvailabilitySlots(
        user.availabilities.map((slot) => ({
          id: slot.id || `slot-${generateUUID()}`,
          days: slot.days || [],
          from: slot.fromTime || "",
          to: slot.toTime || "",
        })),
      );
    }

    const metadata = user.onboardingMetadata ?? {};
    setProfileLocation(getExpertProfileLocation(metadata));
    if (typeof metadata.linkedin === "string") setLinkedin(metadata.linkedin);
    if (typeof metadata.portfolio === "string") setPortfolio(metadata.portfolio);
    const languages = getPreferredExpertSelectionValues(metadata.languages, user.focusAreas);
    setLanguages(languages);
    if (typeof metadata.acceptCustomRequests === "boolean") {
      setAcceptCustomRequests(metadata.acceptCustomRequests);
    }
    if (typeof metadata.kycVideoUrl === "string") setKycVideoUrl(metadata.kycVideoUrl);
    setKycPhotos(normalizeKycPhotos(metadata.kycPhotos));
    if (isGovernmentIdData(metadata.governmentId)) setGovernmentId(metadata.governmentId);
    if (Array.isArray(metadata.certificates)) {
      setCertificates(metadata.certificates as ExpertCertificate[]);
    }
    if (Array.isArray(metadata.portfolioSamples)) {
      setPortfolioSamples(metadata.portfolioSamples as PortfolioSampleFile[]);
    }

    setAuthUser(user);
    setAccountStatus(buildExpertAccountStatus(user));
    setSavedStepCompletion(getCompletedOnboardingStepFlags(user.onboardingStep));
    setLiveStepCompletion({});
  }

  const handleLinkedinProfileFetched = useCallback((response: LinkedinConnectResponse) => {
    const profile = asOnboardingProfile(response.expert);
    hydrateFromProfile(profile);
    setAuthUser((current) => ({
      ...(current || profile),
      id: profile.id,
      email: profile.email,
      fullName: profile.fullName,
      onboardingStep: profile.onboardingStep,
      status: profile.status,
      profilePhotoSrc: profile.profilePhotoSrc,
      linkedinId: profile.linkedinId,
    }));
  }, []);

  function routeAfterAuth(user: AuthUser, options?: { freshSignup?: boolean }) {
    if (options?.freshSignup) {
      signupFlowRef.current = false;
      setStep("signup-complete");
      return;
    }

    const destination = getPostAuthDestination(user);
    if (isNavigationHref(destination)) {
      window.location.assign(destination);
      return;
    }

    setStep(destination);
  }

  function buildPortfolioLinks(linkedinUrl: string, portfolioUrl: string): PortfolioLink[] {
    const links: PortfolioLink[] = [];

    if (linkedinUrl.trim()) {
      links.push({
        id: "portfolio-linkedin",
        url: linkedinUrl.trim(),
        platform: "LinkedIn",
      });
    }

    if (portfolioUrl.trim()) {
      links.push({
        id: "portfolio-site",
        url: portfolioUrl.trim(),
        platform: "Portfolio",
      });
    }

    return links;
  }

  const handleStepCompleteChange = useCallback((step: number, complete: boolean) => {
    setLiveStepCompletion((prev) => {
      if (prev[step] === complete) return prev;
      return { ...prev, [step]: complete };
    });
  }, []);

  const validity = useMemo(() => {
    const isPositionStarted = (position: EmploymentPosition) =>
      Boolean(
        position.jobTitle.trim() ||
        position.company.trim() ||
        position.startMonth ||
        position.startYear ||
        position.endMonth ||
        position.endYear ||
        position.responsibilities.trim() ||
        position.currentlyWorking,
      );
    const positionsValid = employmentPositions.every(
      (position) => !isPositionStarted(position) || isEmploymentPositionValid(position),
    );
    const degreesValid = educationDegrees.every(
      (degree) => !isEducationDegreeStarted(degree) || isEducationDegreeValid(degree),
    );
    const experienceHasValidEntry =
      employmentPositions.some(isEmploymentPositionValid) ||
      educationDegrees.some(
        (degree) => isEducationDegreeStarted(degree) && isEducationDegreeValid(degree),
      ) ||
      Boolean(
        linkedin.trim() ||
        (portfolio.trim() && isValidPortfolioUrl(portfolio)) ||
        portfolioSamples.length > 0,
      );

    return [
      Boolean(selectedCategory),
      selectedSkills.length > 0,
      positionsValid && degreesValid && experienceHasValidEntry,
      Boolean(professionalTitle.trim() && tagLine.trim() && bio.trim()),
      Boolean(kycVideoUrl || areKycPhotosComplete(kycPhotos) || liveStepCompletion[5]),
      areRequiredSessionPreferencesValid(selectedFormats, formatPrices),
      languages.length > 0 && selectedAudiences.length > 0,
      isAvailabilityValid(timezone, availabilitySlots ?? []),
      false,
    ];
  }, [
    selectedCategory,
    selectedSkills,
    employmentPositions,
    educationDegrees,
    linkedin,
    portfolio,
    portfolioSamples,
    professionalTitle,
    tagLine,
    bio,
    kycVideoUrl,
    kycPhotos,
    liveStepCompletion,
    selectedFormats,
    formatPrices,
    languages,
    selectedAudiences,
    timezone,
    availabilitySlots,
  ]);

  const emptyOptionalSteps = useMemo(
    () => [
      false,
      selectedSkills.length === 0,
      employmentPositions.every((position) => !position.jobTitle.trim() && !position.company.trim() &&
        !position.startMonth && !position.startYear && !position.endMonth && !position.endYear &&
        !position.responsibilities.trim() && !position.currentlyWorking) &&
        educationDegrees.every((degree) => !isEducationDegreeStarted(degree)) &&
        !linkedin.trim() && !portfolio.trim() && portfolioSamples.length === 0,
      !professionalTitle.trim() && !tagLine.trim() && !bio.trim(),
      !governmentId && !kycVideoUrl && !areKycPhotosComplete(kycPhotos) && certificates.length === 0,
      false,
      false,
      isAvailabilityStepEmpty(timezone, availabilitySlots ?? []),
      false,
    ],
    [
      selectedSkills,
      employmentPositions,
      educationDegrees,
      linkedin,
      portfolio,
      portfolioSamples,
      professionalTitle,
      tagLine,
      bio,
      governmentId,
      kycVideoUrl,
      kycPhotos,
      certificates,
      availabilitySlots,
    ],
  );
  const saved = useMemo(
    () => Array.from({ length: EXPERT_ONBOARDING_STEPS.length }, (_, index) =>
      Boolean(savedStepCompletion[index + 1]),
    ),
    [savedStepCompletion],
  );
  const live = useMemo(
    () => [
      Boolean(liveStepCompletion[1] || selectedCategory),
      Boolean(liveStepCompletion[2] || selectedSkills.length > 0),
      Boolean(liveStepCompletion[3]),
      Boolean(liveStepCompletion[4]),
      Boolean(liveStepCompletion[5] || kycVideoUrl || areKycPhotosComplete(kycPhotos)),
      Boolean(liveStepCompletion[6]),
      Boolean(liveStepCompletion[7]),
      Boolean(liveStepCompletion[8]),
      Boolean(liveStepCompletion[9]),
    ],
    [liveStepCompletion, selectedCategory, selectedSkills, kycVideoUrl, kycPhotos],
  );
  const stepCompletion = useMemo(
    () => getExpertOnboardingStepCompletion(validity, emptyOptionalSteps, saved, live),
    [validity, emptyOptionalSteps, saved, live],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    setRouteInitialized(true);
    const params = new URLSearchParams(window.location.search);
    const flow = params.get("flow");
    const resume = params.get("resume");
    const auth = params.get("auth");
    const nameParam = params.get("name");

    if (nameParam) {
      setRegisteredName(decodeURIComponent(nameParam));
    }

    // Honor ?auth=login before ?flow=signup so the login URL is never
    // overridden by a stale Next searchParams signup value.
    if (auth === "login") {
      loginIntentRef.current = true;
      signupFlowRef.current = false;
      clearAuthSession();
      setStep("login");
      return;
    }

    if (params.get("code") && params.get("state")) {
      setStep("register");
      return;
    }

    if (flow === "signup") {
      signupFlowRef.current = true;
      clearAuthSession();
      resetOnboardingFormState();
      setStep("register");
      return;
    }

    if (resume === "otp") {
      const pending = readPendingOtpSession();
      if (pending) {
        otpFlowLockRef.current = true;
        signupFlowRef.current = isSignupOtpSession(pending);
        setExpertId(pending.expertId);
        setRegisteredEmail(pending.email);
        setRegisteredPhone(pending.phone);
        if (pending.fullName) setRegisteredName(pending.fullName);
        setStep("otp");
      }
      return;
    }

    if (resume === "category" && isAuthenticated()) {
      setStep("category");
      setRegisteredName((prev) => prev || "Expert");
      return;
    }

    const kycReturn = params.get("kyc");
    if (
      isAuthenticated() &&
      (kycReturn === "success" || kycReturn === "denied" || kycReturn === "error")
    ) {
      digilockerReturnRef.current = true;
      setStep("credentials");
      return;
    }

    const stepParam = params.get("step");
    if (stepParam && isAuthenticated()) {
      if (stepParam === "credentials") digilockerReturnRef.current = true;
      setStep(stepParam as ExpertOnboardingStep);
      return;
    }
  }, [searchParams]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!routeInitialized) return;
    const currentParams = new URLSearchParams(window.location.search);
    if (currentParams.has("code") && currentParams.has("state")) return;
    let targetQuery = "";
    if (step === "register") {
      targetQuery = "?flow=signup";
    } else if (step === "login") {
      targetQuery = "?auth=login";
    } else if (step === "otp") {
      targetQuery = "?resume=otp";
    } else {
      targetQuery = `?step=${encodeURIComponent(step)}`;
    }
    const targetUrl = `/expert/expert-onboarding/${targetQuery}`;
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.replaceState(null, "", targetUrl);
    }
    notifyOnboardingStepChange();
  }, [routeInitialized, step]);

  useEffect(() => {
    if (loginIntentRef.current) return;
    if (signupFlowRef.current) return;
    if (readPendingOtpSession()) return;
    if (otpFlowLockRef.current) return;
    if (!isAuthenticated()) return;

    const storedUser = getStoredAuthUser();
    if (storedUser) {
      hydrateFromProfile(storedUser as unknown as ExpertOnboardingProfile);
      setAuthUser(storedUser);
      setAccountStatus(buildExpertAccountStatus(storedUser));
      if (!digilockerReturnRef.current) routeAfterAuth(storedUser);
    }

    let active = true;

    getProfile()
      .then((profile) => {
        if (!active) return;
        if (otpFlowLockRef.current) return;
        if (readPendingOtpSession()) return;

        const user = asOnboardingProfile(profile);
        hydrateFromProfile(user);
        if (digilockerReturnRef.current) {
          setStep("credentials");
          return;
        }
        routeAfterAuth(user);
      })
      .catch(() => {
        // If GET profile endpoint doesn't exist or fails, fallback to stored user from login
        if (storedUser) {
          if (digilockerReturnRef.current) setStep("credentials");
          else routeAfterAuth(storedUser);
        } else {
          clearAuthSession();
          setStep("login");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const handleAuthSuccess = (response: AuthResponse, options?: { freshSignup?: boolean }) => {
    const user = persistAuthSession(response);
    setExpertId(user.id);
    setRegisteredName(user.fullName);
    setRegisteredEmail(user.email);
    if (user.phone) setRegisteredPhone(user.phone);
    setAuthUser(user);
    setAccountStatus(buildExpertAccountStatus(user));

    if (options?.freshSignup) {
      routeAfterAuth(user, { freshSignup: true });
      return;
    }

    const destination = getPostAuthDestination(user);
    if (isNavigationHref(destination)) {
      window.location.assign(destination);
      return;
    }

    routeAfterAuth(user);
  };

  const handleContinueFromSignupComplete = () => {
    setStep("category");
  };

  const handleContinueFromAccountStatus = () => {
    if (!authUser || !accountStatus) return;

    const destination = getPostAuthDestination(authUser);
    if (isNavigationHref(destination)) {
      window.location.assign(destination);
      return;
    }

    if (accountStatus.phase === "submitted" || accountStatus.phase === "rejected") {
      setStep("success");
      return;
    }

    setStep(resolveOnboardingStep(authUser));
  };

  const handleRegisterComplete = ({
    expertId: nextExpertId,
    phone,
    fullName,
    email,
  }: {
    expertId: string;
    phone: string;
    fullName: string;
    email: string;
  }) => {
    signupFlowRef.current = true;
    otpFlowLockRef.current = true;
    savePendingOtpSession({
      expertId: nextExpertId,
      phone,
      email,
      fullName,
      flow: "signup",
    });
    setExpertId(nextExpertId);
    setRegisteredPhone(phone);
    setRegisteredEmail(email);
    setRegisteredName(fullName);
    setStep("otp");
    clearExpertAuthOnly();
  };

  const handleLoginRequiresOtp = ({
    expertId: nextExpertId,
    email,
    phone,
    fullName,
  }: {
    expertId: string;
    email: string;
    phone: string;
    fullName?: string;
  }) => {
    otpFlowLockRef.current = true;
    signupFlowRef.current = false;
    savePendingOtpSession({
      expertId: nextExpertId,
      email,
      phone,
      fullName,
      flow: "login",
    });
    setExpertId(nextExpertId);
    setRegisteredEmail(email);
    setRegisteredPhone(phone);
    if (fullName) setRegisteredName(fullName);
    setStep("otp");
    clearExpertAuthOnly();
  };

  const handleLoginComplete = async (response: AuthResponse) => {
    clearPendingOtpSession();
    otpFlowLockRef.current = false;
    signupFlowRef.current = false;
    loginIntentRef.current = false;
    const authUser = persistAuthSession(response);
    setExpertId(authUser.id);
    setRegisteredName(authUser.fullName);
    setRegisteredEmail(authUser.email);
    if (authUser.phone) setRegisteredPhone(authUser.phone);
    setAuthUser(authUser);
    setAccountStatus(buildExpertAccountStatus(authUser));

    try {
      const profile = await getProfile();
      const snapshot = asOnboardingProfile(profile);
      hydrateFromProfile(snapshot);
      routeAfterAuth(snapshot);
    } catch {
      routeAfterAuth(authUser);
    }
  };

  const handleOtpComplete = (response: AuthResponse) => {
    otpFlowLockRef.current = false;
    clearPendingOtpSession();

    const user = persistAuthSession(response);
    setExpertId(user.id);
    setRegisteredName(user.fullName);
    setRegisteredEmail(user.email);
    if (user.phone) setRegisteredPhone(user.phone);
    if (user.profilePhotoSrc) setProfilePhotoSrc(user.profilePhotoSrc);
    setAuthUser(user);
    setAccountStatus(buildExpertAccountStatus(user));

    const fromSignup = signupFlowRef.current;
    signupFlowRef.current = false;
    const isFreshSignup = fromSignup && (user.onboardingStep === "category" || !user.onboardingStep);

    if (isFreshSignup) {
      routeAfterAuth(user, { freshSignup: true });
      return;
    }

    const destination = getPostAuthDestination(user);
    if (isNavigationHref(destination)) {
      window.location.assign(destination);
      return;
    }

    void getProfile()
      .then((profile) => {
        const snapshot = asOnboardingProfile(profile);
        hydrateFromProfile(snapshot);
        routeAfterAuth(snapshot);
      })
      .catch(() => {
        routeAfterAuth(user);
      });
  };

const handleBackToRegister = () => {
clearPendingOtpSession();
signupFlowRef.current = true;
setStep("register");
};

const handleBackFromOtp = () => {
const pending = readPendingOtpSession();
clearPendingOtpSession();

if (pending && getOtpBackStep(pending.flow) === "login") {
  otpFlowLockRef.current = false;
  signupFlowRef.current = false;
  loginIntentRef.current = true;
  setInitialLoginEmail(pending.email || registeredEmail);
  setStep("login");
  router.replace(EXPERT_LOGIN_HREF);
  return;
}

handleBackToRegister();
};

const handleOtpBack = () => {
const pending = readPendingOtpSession();
if (!pending) {
  handleBackToRegister();
  return;
}
handleBackFromOtp();
};

  const handleSwitchToLogin = (emailPrefill?: string) => {
    loginIntentRef.current = true;
    signupFlowRef.current = false;
    if (typeof emailPrefill === "string" && emailPrefill.trim()) {
      setInitialLoginEmail(emailPrefill.trim());
    }
    clearAuthSession();
    setStep("login");
    router.replace(EXPERT_LOGIN_HREF);
  };

  const handleSwitchToRegister = () => {
    loginIntentRef.current = false;
    signupFlowRef.current = true;
    clearAuthSession();
    resetOnboardingFormState();
    setStep("register");
    router.replace("/expert/expert-onboarding/?flow=signup");
  };

  const saveProfileStep = async (
    payload: Parameters<typeof updateProfile>[0],
    photoFile?: File | null,
  ) => {
    setProfileError(null);
    let profileSaved = true;
    try {
      await updateProfile(payload, photoFile);
    } catch (err) {
      profileSaved = false;
      const message = err instanceof Error
        ? err.message
        : "Unable to save this onboarding step to your profile.";
      setProfileError(message);
      console.warn("Backend updateProfile failed:", err);
    }
    try {
      saveExpertApplicationDraft({
        categoryLabel: typeof payload.category === "string" ? payload.category : undefined,
        skills: Array.isArray(payload.skills) ? payload.skills : undefined,
        professionalTitle: typeof payload.professionalTitle === "string" ? payload.professionalTitle : undefined,
        tagLine: typeof payload.tagLine === "string" ? payload.tagLine : undefined,
        bio: typeof payload.bio === "string" ? payload.bio : undefined,
        governmentId: governmentId ?? undefined,
        kycVideoUrl,
        kycPhotos,
        certificates,
      });
    } catch {
      // Ignore local storage error
    }
    return profileSaved;
  };

  const handleCategoryContinue = async () => {
    try {
      await saveProfileStep({
        step: "skills",
        category: activeCategoryLabel || selectedCategory,
      });
    } catch (error) {
      console.warn("Could not save category", error);
    } finally {
      setStep("skills");
    }
  };

  const handleAddCustomCategory = (label: string, aiSkills?: string[]) => {
    const trimmed = label.trim();
    if (!trimmed) return;

    const baseId = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const id = `custom-${baseId || "category"}`;

    const exists = [...categories, ...customCategories].some(
      (cat) => cat.id === id || cat.label.toLowerCase() === trimmed.toLowerCase(),
    );

    if (exists) {
      const existing = [...categories, ...customCategories].find(
        (cat) => cat.id === id || cat.label.toLowerCase() === trimmed.toLowerCase(),
      );
      if (existing) {
        setSelectedCategory(existing.id);
        if (aiSkills && aiSkills.length > 0) {
          skillsByCategory[existing.id] = cleanExpertCategorySkills(trimmed, aiSkills);
        }
        setSelectedSkills([]);
        clearStepPassed(2);
      }
      return;
    }

    if (aiSkills && aiSkills.length > 0) {
      skillsByCategory[id] = cleanExpertCategorySkills(trimmed, aiSkills);
    }

    setCustomCategories((prev) => [...prev, { id, label: trimmed, icon: Briefcase }]);
    setSelectedCategory(id);
    setSelectedSkills([]);
    clearStepPassed(2);
  };

  const handleSelectCategory = (id: string) => {
    const selection = selectExpertPrimarySkill(selectedCategory, id, selectedSkills);
    if (selectedCategory !== selection.category) {
      setSelectedCategory(selection.category);
      setSelectedSkills(selection.skills);
      clearStepPassed(2);
    }
  };

  const handleRemoveCustomCategory = (id: string) => {
    setCustomCategories((prev) => prev.filter((cat) => cat.id !== id));
    if (selectedCategory === id) {
      setSelectedCategory("");
      setSelectedSkills([]);
      clearStepPassed(2);
    }
    setCustomSkills((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const allCategories = [...categories, ...customCategories];

  const handleBackToCategory = () => {
    setStep("category");
  };

  const handleSkillsContinue = async () => {
    try {
      await saveProfileStep({
        step: "experience",
        skills: selectedSkills,
      });
    } catch (error) {
      console.warn("Could not save skills", error);
    } finally {
      setStep("experience");
    }
  };

  const buildExperiencePersistencePayload = () => ({
    experienceLevel: deriveExperienceLevel(employmentPositions),
    credentials: buildCredentialsPayload(employmentPositions, educationDegrees),
    onboardingMetadata: {
      linkedin,
      portfolio,
      portfolioSamples,
      employmentPositions,
    },
  });

  const handleBackToSkills = async () => {
    await saveProfileStep(buildExperiencePersistencePayload());
    setStep("skills");
  };

  const handleExperienceContinue = async () => {
    try {
      await saveProfileStep({
        step: "identity",
        ...buildExperiencePersistencePayload(),
      });
    } catch (error) {
      console.warn("Could not save experience", error);
    } finally {
      setStep("identity");
    }
  };

  const handleBackToExperience = () => {
    setStep("experience");
  };

  const handleIdentityContinue = async () => {
    try {
      await saveProfileStep({
        step: "credentials",
        professionalTitle,
        tagLine,
        bio,
        profilePhotoSrc,
      });
    } catch (error) {
      console.warn("Could not save identity", error);
    } finally {
      setStep("credentials");
    }
  };

  const handleBackToIdentity = () => {
    setStep("identity");
  };

  const handleCredentialsContinue = async () => {
    if (!kycVideoUrl && !areKycPhotosComplete(kycPhotos)) {
      try {
        const status = await getDigilockerKycStatus();
        if (status.kyc?.status !== "verified") {
          setProfileError("Complete DigiLocker or face capture verification before continuing.");
          return;
        }
      } catch (error) {
        setProfileError(
          error instanceof Error ? error.message : "Could not verify DigiLocker status.",
        );
        return;
      }
    }
    const profileSaved = await saveProfileStep({
      step: "preferences",
      onboardingMetadata: {
        governmentId,
        kycVideoUrl,
        kycPhotos,
        certificates,
      },
    });
    if (profileSaved) setStep("preferences");
  };

  const handleBackToCredentials = () => {
    setStep("credentials");
  };

  const handlePreferencesContinue = async () => {
    try {
      await saveProfileStep({
        step: "audience",
        selectedFormats,
        selectedLengths,
        formatPrices,
        onboardingMetadata: {
          acceptCustomRequests,
        },
      });
    } catch (error) {
      console.warn("Could not save preferences", error);
    } finally {
      setStep("audience");
    }
  };

  const handleBackToPreferences = () => {
    setStep("preferences");
  };

  const handleAudienceContinue = async ({
    languages: nextLanguages,
    audiences,
  }: {
    languages: string[];
    audiences: string[];
  }) => {
    setLanguages(nextLanguages);
    setSelectedAudiences(audiences);
    const profileSaved = await saveProfileStep(
      buildAudiencePersistencePayload(nextLanguages, audiences),
    );
    if (profileSaved) setStep("availability");
  };

  const handleBackToAudience = () => {
    setStep("audience");
  };

  const handleAvailabilityScheduleChange = useCallback(
    ({ timezone: nextTimezone, slots }: { timezone: string; slots: TimeSlot[] }) => {
      setTimezone(nextTimezone);
      setAvailabilitySlots(slots);
    },
    [],
  );

  const handleAvailabilityContinue = async () => {
    try {
      await saveProfileStep({
        step: "review",
        timezone,
        availabilitySlots: (availabilitySlots ?? []).map((slot) => ({
          days: slot.days,
          from: slot.from,
          to: slot.to,
        })),
      });
    } catch (error) {
      console.warn("Could not save availability", error);
    } finally {
      setStep("review");
    }
  };

  const handleBackToAvailability = () => {
    setStep("availability");
  };

  const handleReviewContinue = async ({
    name,
    professionalTitle: submittedProfessionalTitle,
    termsAccepted,
  }: {
    name: string;
    professionalTitle: string;
    termsAccepted: boolean;
  }) => {
    if (!termsAccepted || isSubmittingApplication) return;

    setIsSubmittingApplication(true);

    try {
      const resolvedProfessionalTitle =
        submittedProfessionalTitle || professionalTitle || activeCategoryLabel || "Expert";

      await saveProfileStep({
        step: "review",
        professionalTitle: resolvedProfessionalTitle,
        onboardingMetadata: {
          displayName: name || registeredName || undefined,
          termsAccepted,
        },
      });

      await submitOnboarding();

      setStep("success");
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Could not submit application.");
    } finally {
      setIsSubmittingApplication(false);
    }
  };

  const handleJumpToStepNumber = async (stepNumber: number) => {
    const target = EXPERT_ONBOARDING_STEPS[stepNumber - 1];
    const currentStepNumber = EXPERT_ONBOARDING_STEPS.indexOf(
      step as (typeof EXPERT_ONBOARDING_STEPS)[number],
    ) + 1;
    if (!canNavigateToOnboardingStep(stepNumber, currentStepNumber, stepCompletion)) return;
    if (!target) return;
    if (step === "experience" && target !== "experience") {
      await saveProfileStep(buildExperiencePersistencePayload());
    }
    setStep(target);
  };

  // Toggle skill selection
  const handleToggleSkill = (skill: string) => {
    setSelectedSkills((current) => toggleExpertSecondarySkill(current, skill));
  };

  // Add custom skill
  const handleAddCustomSkill = (skill: string) => {
    const trimmed = skill.trim();
    if (!trimmed) return;

    const categoryCustomList = customSkills[selectedCategory] || [];
    const baseSkillsList = skillsByCategory[selectedCategory] || [];
    const existingSkill = [...baseSkillsList, ...categoryCustomList].find(
      (s) => s.toLowerCase() === trimmed.toLowerCase(),
    );

    if (existingSkill) {
      setSelectedSkills((current) => addExpertSecondarySkill(current, existingSkill));
      return;
    }

    setCustomSkills({
      ...customSkills,
      [selectedCategory]: [...categoryCustomList, trimmed],
    });

    setSelectedSkills((current) => addExpertSecondarySkill(current, trimmed));
  };

  const handleRemoveCustomSkill = (skill: string) => {
    const categoryCustomList = customSkills[selectedCategory] || [];
    setCustomSkills({
      ...customSkills,
      [selectedCategory]: categoryCustomList.filter(
        (s) => s.toLowerCase() !== skill.toLowerCase(),
      ),
    });
    setSelectedSkills((current) => removeExpertSecondarySkill(current, skill));
  };

  // Retrieve current category options
  const activeCategoryInfo = allCategories.find((c) => c.id === selectedCategory);
  const activeCategoryLabel = activeCategoryInfo ? activeCategoryInfo.label : "";
  const baseSkills = skillsByCategory[selectedCategory] || [];
  const activeCustomSkills = customSkills[selectedCategory] || [];
  const pendingOtp = readPendingOtpSession();
  const otpExpertId = expertId || pendingOtp?.expertId || "";
  const otpEmail = registeredEmail || pendingOtp?.email || "";
  const otpPhone = registeredPhone || pendingOtp?.phone || "";
  const formStep: OnboardingStep = step;

  return (
    <main className={styles.pageContainer} data-onboarding-step={formStep}>
      {/* Blurred background image layer */}
      <div className={styles.bgWrapper}>
        <img
          src="/assets/img/hero-bg.png"
          alt=""
          className={styles.bgImage}
          role="presentation"
        />
        <div className={styles.bgOverlay} />
      </div>

      {formStep === "register" && (
        <RegisterStep
          onContinue={handleRegisterComplete}
          onOAuthSuccess={(response) => handleAuthSuccess(response)}
          onSwitchToLogin={handleSwitchToLogin}
        />
      )}

      {formStep === "login" && (
        <LoginStep
          onContinue={handleLoginComplete}
          onRequiresOtp={handleLoginRequiresOtp}
          onSwitchToRegister={handleSwitchToRegister}
          initialEmail={initialLoginEmail}
        />
      )}

      {step === "otp" && otpExpertId ? (
        <OtpStep
          expertId={otpExpertId}
          phone={otpPhone}
          email={otpEmail}
          onBack={handleBackFromOtp}
          onContinue={handleOtpComplete}
        />
      ) : null}

      {step === "otp" && !otpExpertId ? (
        <section className={styles.otpFallback}>
          <p>Verification session expired. Please register again to receive a new code.</p>
          <button type="button" onClick={handleOtpBack}>
            Back to Register
          </button>
        </section>
      ) : null}

      {step === "signup-complete" && (
        <SignupCompleteStep
          userName={registeredName}
          onContinue={handleContinueFromSignupComplete}
        />
      )}

      {step === "account-status" && accountStatus ? (
        <AccountStatusStep
          userName={registeredName}
          accountStatus={accountStatus}
          onContinue={handleContinueFromAccountStatus}
        />
      ) : null}

      {profileError ? (
        <p role="alert" style={{ color: "#ffb4b4", textAlign: "center", marginTop: "1rem" }}>
          {profileError}
        </p>
      ) : null}

      {step === "category" && (
        <CategoryStep
          userName={registeredName}
          categories={allCategories}
          selectedCategory={selectedCategory}
          stepCompletion={stepCompletion}
          onSelectCategory={handleSelectCategory}
          onAddCustomCategory={handleAddCustomCategory}
          onRemoveCustomCategory={handleRemoveCustomCategory}
          onContinue={handleCategoryContinue}
          onJumpToStep={handleJumpToStepNumber}
        />
      )}

      {step === "skills" && (
        <SkillsStep
          userName={registeredName}
          activeCategoryLabel={activeCategoryLabel}
          currentSkillsList={baseSkills}
          customSkillsList={activeCustomSkills}
          selectedSkills={selectedSkills}
          stepCompletion={stepCompletion}
          onToggleSkill={handleToggleSkill}
          onAddCustomSkill={handleAddCustomSkill}
          onRemoveCustomSkill={handleRemoveCustomSkill}
          onBack={handleBackToCategory}
          onContinue={handleSkillsContinue}
          onJumpToStep={handleJumpToStepNumber}
        />
      )}

      {step === "experience" && (
        <ExperienceStep
          userName={registeredName}
          employmentPositions={employmentPositions}
          educationDegrees={educationDegrees}
          linkedin={linkedin}
          linkedinConnected={Boolean(authUser?.linkedinId)}
          portfolio={portfolio}
          portfolioSamples={portfolioSamples}
          stepCompletion={stepCompletion}
          onStepCompleteChange={handleStepCompleteChange}
          onEmploymentPositionsChange={setEmploymentPositions}
          onEducationDegreesChange={setEducationDegrees}
          onLinkedinChange={setLinkedin}
          onLinkedinProfileFetched={handleLinkedinProfileFetched}
          onPortfolioChange={setPortfolio}
          onPortfolioSamplesChange={setPortfolioSamples}
          onBack={handleBackToSkills}
          onContinue={handleExperienceContinue}
          onJumpToStep={handleJumpToStepNumber}
        />
      )}

      {step === "identity" && (
        <IdentityStep
          userName={registeredName}
          categoryLabel={activeCategoryLabel}
          selectedSkills={selectedSkills}
          professionalTitle={professionalTitle}
          onProfessionalTitleChange={setProfessionalTitle}
          tagLine={tagLine}
          onTagLineChange={setTagLine}
          bio={bio}
          onBioChange={setBio}
          profilePhotoSrc={profilePhotoSrc}
          onProfilePhotoChange={setProfilePhotoSrc}
          experienceLevel={deriveExperienceLevel(employmentPositions)}
          employmentPositions={employmentPositions}
          educationDegrees={educationDegrees}
          languages={languages}
          stepCompletion={stepCompletion}
          onStepCompleteChange={handleStepCompleteChange}
          onBack={handleBackToExperience}
          onContinue={handleIdentityContinue}
          onJumpToStep={handleJumpToStepNumber}
        />
      )}

      {step === "credentials" && (
        <CredentialsStep
          userName={registeredName}
          kycVideoSrc={kycVideoUrl}
          onKycVideoChange={setKycVideoUrl}
          kycPhotos={kycPhotos}
          onKycPhotosChange={setKycPhotos}
          governmentId={governmentId}
          onGovernmentIdChange={setGovernmentId}
          certificates={certificates}
          onCertificatesChange={setCertificates}
          stepCompletion={stepCompletion}
          onStepCompleteChange={handleStepCompleteChange}
          onBack={handleBackToIdentity}
          onContinue={handleCredentialsContinue}
          onJumpToStep={handleJumpToStepNumber}
        />
      )}

      {step === "preferences" && (
        <PreferencesStep
          userName={registeredName}
          selectedFormats={selectedFormats}
          onSelectedFormatsChange={setSelectedFormats}
          selectedLengths={selectedLengths}
          onSelectedLengthsChange={setSelectedLengths}
          formatPrices={formatPrices}
          onFormatPricesChange={setFormatPrices}
          acceptCustomRequests={acceptCustomRequests}
          onAcceptCustomRequestsChange={setAcceptCustomRequests}
          stepCompletion={stepCompletion}
          onStepCompleteChange={handleStepCompleteChange}
          onBack={handleBackToCredentials}
          onContinue={handlePreferencesContinue}
          onJumpToStep={handleJumpToStepNumber}
        />
      )}

      {step === "audience" && (
        <AudienceStep
          userName={registeredName}
          initialLanguages={languages}
          initialAudiences={selectedAudiences}
          stepCompletion={stepCompletion}
          onStepCompleteChange={handleStepCompleteChange}
          onBack={handleBackToPreferences}
          onContinue={handleAudienceContinue}
          onJumpToStep={handleJumpToStepNumber}
        />
      )}

      {step === "availability" && (
        <AvailabilityStep
          userName={registeredName}
          initialTimezone={timezone || undefined}
          initialSlots={availabilitySlots ?? undefined}
          stepCompletion={stepCompletion}
          onStepCompleteChange={handleStepCompleteChange}
          onBack={handleBackToAudience}
          onContinue={handleAvailabilityContinue}
          onScheduleChange={handleAvailabilityScheduleChange}
          onJumpToStep={handleJumpToStepNumber}
        />
      )}

      {step === "review" && (
        <ReviewStep
          userName={registeredName}
          selectedSkills={selectedSkills}
          employmentPositions={employmentPositions}
          educationDegrees={educationDegrees}
          professionalTitle={professionalTitle}
          tagLine={tagLine}
          bio={bio}
          onBioChange={setBio}
          location={profileLocation}
          categoryLabel={
            allCategories.find((c) => c.id === selectedCategory)?.label ?? "Not selected"
          }
          linkedin={linkedin}
          portfolio={portfolio}
          portfolioSamples={portfolioSamples}
          governmentId={governmentId}
          kycVideoUrl={kycVideoUrl}
          certificates={certificates}
          languages={languages}
          selectedAudiences={selectedAudiences}
          timezone={timezone}
          availabilitySlots={availabilitySlots ?? []}
          selectedFormats={selectedFormats}
          selectedLengths={selectedLengths}
          formatPrices={formatPrices}
          profilePhotoSrc={profilePhotoSrc}
          stepCompletion={stepCompletion}
          onStepCompleteChange={handleStepCompleteChange}
          onBack={handleBackToAvailability}
          onSubmit={handleReviewContinue}
          onJumpToStep={(targetStep) => {
            setStep(targetStep as OnboardingStep);
          }}
          onProgressStepClick={handleJumpToStepNumber}
        />
      )}

      {step === "success" && (
        <SuccessStep
          userName={registeredName}
          professionalTitle={professionalTitle}
          tagLine={tagLine}
          bio={bio}
          categoryLabel={
            allCategories.find((c) => c.id === selectedCategory)?.label ?? "Not selected"
          }
          languages={languages}
          formatPrices={formatPrices}
          profilePhotoSrc={profilePhotoSrc}
        />
      )}
      <RealtimeNotificationToast />
    </main>
  );
}

export default function ExpertOnboardingPage() {
  return (
    <Suspense fallback={null}>
      <ExpertOnboardingPageContent />
    </Suspense>
  );
}
