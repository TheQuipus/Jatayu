"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  Lightbulb,
  LineChart,
  Scale,
  Coins,
  Heart,
} from "lucide-react";
import { SEEKER_PREDEFINED_CATEGORIES } from "@/lib/seekerCategories";
import { fetchActiveCategories } from "@/lib/categoriesApi";
import styles from "./page.module.css";
import WelcomeStep from "@/components/seeker/onboarding/WelcomeStep";
import CategoryStep from "@/components/seeker/onboarding/CategoryStep";
import NeedsStep from "@/components/seeker/onboarding/NeedsStep";
import RegisterStep from "@/components/seeker/onboarding/RegisterStep";
import LoginStep from "@/components/seeker/onboarding/LoginStep";
import OtpStep from "@/components/seeker/onboarding/OtpStep";
import FormatStep from "@/components/seeker/onboarding/FormatStep";
import { getLanguageName } from "@/components/seeker/onboarding/LanguageStep";
import BudgetStep from "@/components/seeker/onboarding/BudgetStep";
import PersonalisationStep from "@/components/seeker/onboarding/PersonalisationStep";
import ReviewStep from "@/components/seeker/onboarding/ReviewStep";
import SuccessStep from "@/components/seeker/onboarding/SuccessStep";
import SeekerPhoneStep from "@/components/seeker/onboarding/SeekerPhoneStep";
import type {
  ProgressCompletion,
  ProgressStepKey,
} from "@/components/seeker/onboarding/MatchingProgress";
import { getFormatTitle } from "@/components/seeker/onboarding/preferencesData";
import {
  buildSeekerProgressCompletion,
  isSeekerOnboardingStep,
  type SeekerOnboardingStepKey,
} from "@/components/seeker/onboarding/seekerOnboardingSteps";
import {
  getSeekerMe,
  submitSeekerOnboarding,
  updateSeekerOnboarding,
  type AuthResponse,
  type AuthUser,
  type UpdateSeekerOnboardingPayload,
} from "@/lib/api";
import {
  mapBackendSeekerToProfile,
  saveStoredSeekerProfile,
} from "@/lib/seekerProfileApi";
import {
  clearPendingSeekerOtpSession,
  clearSeekerAuthOnly,
  clearSeekerAuthSession,
  getSeekerPostAuthDestination,
  getStoredSeekerUser,
  isSeekerAuthenticated,
  persistSeekerAuthSession,
  readPendingSeekerOtpSession,
  savePendingSeekerOtpSession,
} from "@/lib/seekerAuth";
import { getOtpBackStep } from "@/lib/otpFlow";
import { notifyOnboardingStepChange } from "@/lib/onboardingHeaderState";

const CATEGORY_ICONS: Record<string, typeof Briefcase> = {
  "career-work": Briefcase,
  "legal-compliance": Scale,
  "business-entrepreneurship": LineChart,
  "personal-growth": Heart,
  "finance-investment": Coins,
};

const defaultCategories = [
  ...SEEKER_PREDEFINED_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    icon: CATEGORY_ICONS[category.id] ?? Briefcase,
  })),
  { id: "other-not-sure", label: "Other", icon: Lightbulb },
];

const topicsByCategory: Record<string, string[]> = {
  "career-work": [
    "Job Interview Prep",
    "Resume Review",
    "Salary Negotiation",
    "Leadership Skills",
    "Career Pivot",
    "Work-Life Balance",
    "Executive Coaching",
    "Remote Work",
    "Networking",
    "Personal Branding",
    "Promotion Strategy",
    "Burnout Recovery",
    "Skill Gap Analysis",
    "Portfolio Building",
    "LinkedIn Optimization",
    "Public Speaking",
    "Time Management",
    "Team Building",
    "Conflict Resolution",
    "Freelancing",
  ],
  "business-entrepreneurship": [
    "Startup strategy",
    "Go-to-market planning",
    "Fundraising",
    "Operations management",
    "Pricing strategy",
    "Growth planning",
  ],
  "personal-growth": [
    "Mindset coaching",
    "Habit building",
    "Confidence",
    "Life direction",
    "Stress management",
    "Work-life balance",
  ],
  "legal-compliance": [
    "Contract review",
    "Founder agreements",
    "Compliance requirements",
    "IP basics",
    "Risk management",
    "Regulatory guidance",
  ],
  "finance-investment": [
    "Budgeting",
    "Financial planning",
    "Investing basics",
    "Cashflow management",
    "Taxes",
    "Fundraising readiness",
  ],
  "other": [
    "Help me figure out what I need",
    "General mentorship",
    "Exploration session",
    "Clarity conversation",
    "Choosing the right category",
  ],
  software: [
    "Frontend Development",
    "Backend Architecture",
    "Mobile Apps",
    "Cloud & DevOps",
    "System Design",
    "Security & Cryptography",
    "Database Tuning",
    "AI / ML Models",
    "API Integrations",
  ],
  design: [
    "UI / UX Design",
    "Interaction Design",
    "Design Systems",
    "Wireframing",
    "Visual Branding",
    "User Research",
    "Prototyping",
    "Motion Design",
    "Webflow / Framer",
  ],
  business: [
    "Market Research",
    "Financial Modeling",
    "Growth Strategy",
    "Operations Management",
    "Mergers & Acquisitions",
    "Startup Scaling",
    "Go-to-Market",
    "Change Management",
    "Competitive Analysis",
    "Pricing Strategy",
  ],
  marketing: [
    "Meta & Google Ads",
    "SEO Strategy",
    "Content Marketing",
    "Brand Strategy",
    "Email Automation",
    "Product Marketing",
    "Conversion Optimization",
    "Influencer Marketing",
    "Growth Hacking",
  ],
  finance: [
    "VC Fundraising",
    "Tax Advisory & GST",
    "Bookkeeping",
    "Equity & Cap Tables",
    "CFO Services",
    "Treasury Management",
    "Valuation Audits",
    "Audit Preparation",
  ],
  health: [
    "Diet & Nutrition",
    "Mental Wellness",
    "Fitness Coaching",
    "Yoga & Mindfulness",
    "Sleep Hygiene",
    "Corporate Wellness",
    "Holistic Therapy",
  ],
  legal: [
    "Founder Agreements",
    "ESOP Structuring",
    "SaaS Contracts",
    "IP & Patents",
    "Regulatory Compliance",
    "Company Incorporation",
    "Data Privacy (GDPR)",
  ],
  product: [
    "Product Strategy",
    "Roadmapping",
    "Agile / Scrum",
    "User Story Mapping",
    "Product Analytics",
    "A/B Testing",
    "Feature Prioritization",
  ],
  data: [
    "Data Warehousing",
    "SQL / Postgres",
    "Python Analytics",
    "Predictive Modeling",
    "BI Dashboards",
    "Big Data Pipelines",
    "A/B Test Analytics",
  ],
};

const featuredTopicsByCategory: Partial<Record<string, string[]>> = {
  "career-work": [
    "Job Interview Prep",
    "Leadership Skills",
    "Career Pivot",
    "Networking",
  ],
};



function getFeaturedTopics(categoryId: string, topics: string[]): string[] {
  const curated = featuredTopicsByCategory[categoryId];
  if (curated) {
    return curated.filter((topic) => topics.includes(topic)).slice(0, 4);
  }

  return topics.slice(0, 4);
}

type OnboardingStep =
  | "phone"
  | "welcome"
  | "category"
  | "topics"
  | "needs"
  | "format"
  | "budget"
  | "personalisation"
  | "review"
  | "register"
  | "login"
  | "otp"
  | "success";

function SeekerOnboardingPageContent() {
  const router = useRouter();
  const [routeInitialized, setRouteInitialized] = useState(false);
  const [step, setStep] = useState<OnboardingStep>("register");
  const [editReturnStep, setEditReturnStep] = useState<OnboardingStep | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [needsSubject, setNeedsSubject] = useState<string>("");
  const [needsText, setNeedsText] = useState<string>("");
  const [selectedNeedChips, setSelectedNeedChips] = useState<string[]>([]);
  const [selectedFormats, setSelectedFormats] = useState<string[]>([]);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  const [profilePhotoSrc, setProfilePhotoSrc] = useState("/assets/img/manportrait.png");
  const [professionalTitle, setProfessionalTitle] = useState("");
  const [selectedBudget, setSelectedBudget] = useState<string>("");
  const [location, setLocation] = useState("");
  const [additionalContext, setAdditionalContext] = useState("");
  const [customTopics, setCustomTopics] = useState<Record<string, string[]>>({});
  const [categories, setCategories] = useState<typeof defaultCategories>([
    { id: "other-not-sure", label: "Other", icon: Lightbulb },
  ]);
  const categoriesRef = useRef(categories);
  const [customCategories, setCustomCategories] = useState<typeof defaultCategories>([]);

  useEffect(() => {
    let active = true;
    fetchActiveCategories().then((activeCats) => {
      if (!active) return;
      const mapped = [
        ...activeCats.map((cat) => ({
          id: cat.id,
          label: cat.name,
          icon: CATEGORY_ICONS[cat.id] ?? Briefcase,
        })),
        { id: "other-not-sure", label: "Other", icon: Lightbulb },
      ];
      categoriesRef.current = mapped;
      setCategories(mapped);
    });
    return () => {
      active = false;
    };
  }, []);
  const [registeredPhone, setRegisteredPhone] = useState("");
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [registeredName, setRegisteredName] = useState("");
  const [seekerId, setSeekerId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [isSavingStep, setIsSavingStep] = useState(false);
  const [stepSaveError, setStepSaveError] = useState<string | null>(null);

  const [prefilledLoginEmail, setPrefilledLoginEmail] = useState("");
  const profileHydrationRequestIdRef = useRef(0);

  async function hydrateSeekerProfileFromServer(
    fallbackUser?: AuthUser | null,
  ): Promise<Record<string, unknown>> {
    const requestId = ++profileHydrationRequestIdRef.current;
    const storedUser = fallbackUser ?? getStoredSeekerUser();

    let profileFromServer: Record<string, unknown> | null = null;
    try {
      if (isSeekerAuthenticated()) {
        profileFromServer = await getSeekerMe();
      }
    } catch {
      profileFromServer = null;
    }

    if (requestId !== profileHydrationRequestIdRef.current) {
      return (storedUser ?? {}) as Record<string, unknown>;
    }

    const hydratedData = (profileFromServer ?? (storedUser ?? {})) as Record<string, unknown>;
    hydrateSeekerFromProfile(hydratedData);

    if (profileFromServer) {
      saveStoredSeekerProfile(
        mapBackendSeekerToProfile(profileFromServer as Parameters<typeof mapBackendSeekerToProfile>[0]),
      );
    }

    return hydratedData;
  }

  function hydrateSeekerFromProfile(data: Record<string, unknown>) {
    if (data.id && typeof data.id === "string") setSeekerId(data.id);
    if (data.fullName && typeof data.fullName === "string") setRegisteredName(data.fullName);
    if (data.email && typeof data.email === "string") setRegisteredEmail(data.email);
    if (data.phone && typeof data.phone === "string") setRegisteredPhone(data.phone);

    const savedCategory = data.selectedCategory ?? data.category;
    if (typeof savedCategory === "string" && savedCategory) {
      const knownCat = categoriesRef.current.find(
        (c) => c.id === savedCategory || c.label.toLowerCase() === savedCategory.toLowerCase(),
      );
      if (knownCat) {
        setSelectedCategory(knownCat.id);
      } else {
        const customId = `custom-${savedCategory.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "category"}`;
        setCustomCategories((prev) => {
          if (prev.some((c) => c.id === customId || c.label === savedCategory)) return prev;
          return [...prev, { id: customId, label: savedCategory, icon: Briefcase }];
        });
        setSelectedCategory(customId);
      }
    }

    const savedTopics = Array.isArray(data.selectedTopics)
      ? data.selectedTopics
      : Array.isArray(data.topics)
        ? data.topics
        : null;
    if (savedTopics) {
      setSelectedTopics(savedTopics.map(String));
    }
    const metadata =
      data.onboardingMetadata && typeof data.onboardingMetadata === "object"
        ? (data.onboardingMetadata as Record<string, unknown>)
        : null;
    const savedNeedsSubject =
      typeof data.needsSubject === "string"
        ? data.needsSubject
        : typeof metadata?.needsSubject === "string"
          ? metadata.needsSubject
          : typeof metadata?.subject === "string"
            ? metadata.subject
            : null;
    if (typeof savedNeedsSubject === "string") setNeedsSubject(savedNeedsSubject);
    if (typeof data.needsText === "string") setNeedsText(data.needsText);
    if (Array.isArray(data.selectedNeedChips)) {
      setSelectedNeedChips(data.selectedNeedChips.map(String));
    }
    if (Array.isArray(data.selectedFormats)) {
      setSelectedFormats(data.selectedFormats.map(String));
    }
    if (typeof data.selectedBudget === "string") setSelectedBudget(data.selectedBudget);
    if (Array.isArray(data.selectedLanguages)) {
      setSelectedLanguages(data.selectedLanguages.map(String));
    }
    if (typeof data.location === "string") setLocation(data.location);
    if (typeof data.additionalContext === "string") setAdditionalContext(data.additionalContext);
    if (typeof data.profilePhotoSrc === "string" && data.profilePhotoSrc) {
      setProfilePhotoSrc(data.profilePhotoSrc);
    }
    const savedProfessionalTitle =
      typeof data.professionalTitle === "string"
        ? data.professionalTitle
        : typeof metadata?.professionalTitle === "string"
          ? metadata.professionalTitle
          : null;
    if (typeof savedProfessionalTitle === "string") {
      setProfessionalTitle(savedProfessionalTitle);
    }
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    setRouteInitialized(true);
    const params = new URLSearchParams(window.location.search);
    const auth = params.get("auth");
    const flow = params.get("flow");
    const resume = params.get("resume");

    if (auth === "login") {
      clearPendingSeekerOtpSession();
      clearSeekerAuthSession();
      setStep("login");
      return;
    }

    if (params.get("code") && params.get("state")) {
      setStep("register");
      return;
    }

    if (flow === "signup" || auth === "register" || auth === "signup") {
      clearPendingSeekerOtpSession();
      clearSeekerAuthSession();
      handleSwitchToRegister();
      return;
    }

    if (resume === "otp") {
      const pendingOtp = readPendingSeekerOtpSession();
      const seekerIdParam = params.get("seekerId");
      const emailParam = params.get("email");
      const phoneParam = params.get("phone");

      const effectiveSeekerId = pendingOtp?.seekerId || seekerIdParam || "";
      const effectiveEmail = pendingOtp?.email || emailParam || "";
      const effectivePhone = pendingOtp?.phone || phoneParam || "";

      if (effectiveSeekerId && effectiveEmail) {
        setSeekerId(effectiveSeekerId);
        setRegisteredEmail(effectiveEmail);
        setRegisteredPhone(effectivePhone);
        if (pendingOtp?.fullName) setRegisteredName(pendingOtp.fullName);
        setStep("otp");
        return;
      }
    }

    if (isSeekerAuthenticated() && !params.get("step")) {
      clearPendingSeekerOtpSession();
      const storedUser = getStoredSeekerUser();
      void (async () => {
        const hydratedData = await hydrateSeekerProfileFromServer(storedUser);
        const dest = getSeekerPostAuthDestination({
          ...(storedUser || {}),
          ...(hydratedData || {}),
        } as AuthUser);
        if (typeof dest === "string" && dest.startsWith("/")) {
          window.location.assign(dest);
          return;
        }
        setStep(dest as OnboardingStep);
      })();
      return;
    }

    const stepParam = params.get("step");
    if (stepParam && isSeekerAuthenticated()) {
      clearPendingSeekerOtpSession();
      const storedUser = getStoredSeekerUser();
      void (async () => {
        await hydrateSeekerProfileFromServer(storedUser);
        setStep(stepParam as OnboardingStep);
      })();
      return;
    }

    // Default for unauthenticated signup / initial visit: clear any old session and show register step
    clearSeekerAuthSession();
    clearPendingSeekerOtpSession();
    handleSwitchToRegister();
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!routeInitialized) return;
    const currentParams = new URLSearchParams(window.location.search);
    if (currentParams.has("code") && currentParams.has("state")) return;
    let targetQuery = "";
    if (step === "register") {
      targetQuery = "?flow=signup";
    } else if (step === "login") {
      return; // login redirects to /login?role=user
    } else if (step === "otp") {
      targetQuery = "?resume=otp";
    } else {
      targetQuery = `?step=${encodeURIComponent(step)}`;
    }
    const targetUrl = `/seeker/seeker-onboarding/${targetQuery}`;
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.replaceState(null, "", targetUrl);
    }
    notifyOnboardingStepChange();
  }, [routeInitialized, step]);

  const handleStartJourney = () => {
    setStep("register");
  };

  const saveStepAndContinue = async (
    payload: UpdateSeekerOnboardingPayload,
    nextStep: OnboardingStep,
  ) => {
    if (isSavingStep) return;

    setIsSavingStep(true);
    setStepSaveError(null);
    try {
      const response = await updateSeekerOnboarding(payload);
      if (response?.seeker && typeof response.seeker === "object") {
        saveStoredSeekerProfile(
          mapBackendSeekerToProfile(
            response.seeker as Parameters<typeof mapBackendSeekerToProfile>[0],
          ),
        );
      }
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "instant" });
      }
      setStep(nextStep);
    } catch (error) {
      setStepSaveError(
        error instanceof Error ? error.message : "Unable to save this step. Please try again.",
      );
    } finally {
      setIsSavingStep(false);
    }
  };

  const handleCategoryContinue = async () => {
    await saveStepAndContinue(
      {
        step: "needs",
        selectedCategory,
        selectedTopics,
      },
      "needs",
    );
  };

  const handleAddCustomCategory = (label: string) => {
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
        setSelectedTopics([]);
      }
      return;
    }

    setCustomCategories((prev) => [...prev, { id, label: trimmed, icon: Briefcase }]);
    setSelectedCategory(id);
    setSelectedTopics([]);
  };

  const allCategories = [...categories, ...customCategories];

  const handleRemoveCustomCategory = (id: string) => {
    setCustomCategories((prev) => prev.filter((cat) => cat.id !== id));
    if (selectedCategory === id) {
      setSelectedCategory("");
      setSelectedTopics([]);
    }
  };

  const handleBackToCategoryFromEdit = () => {
    if (!editReturnStep) return;
    setStep(editReturnStep);
    setEditReturnStep(null);
  };

  const handleBackToCategory = () => {
    setStep("category");
  };

  const handleTopicsContinue = () => {
    setStep("needs");
  };

  const handleBackToTopics = () => {
    setStep("topics");
  };

  const handleNeedsContinue = async () => {
    await saveStepAndContinue(
      {
        step: "format",
        needsText,
        selectedNeedChips,
        ...(needsSubject.trim()
          ? { onboardingMetadata: { needsSubject: needsSubject.trim() } }
          : {}),
      },
      "format",
    );
  };

  const handleBackToNeeds = () => {
    setStep("needs");
  };

  const handleFormatContinue = async () => {
    await saveStepAndContinue(
      {
        step: "budget",
        selectedFormats,
      },
      "budget",
    );
  };

  const handleBudgetContinue = async () => {
    await saveStepAndContinue(
      {
        step: "personalisation",
        selectedBudget,
      },
      "personalisation",
    );
  };

  const handlePersonalisationContinue = async () => {
    await saveStepAndContinue(
      {
        step: "review",
        selectedLanguages,
        location,
        additionalContext,
        profilePhotoSrc,
        onboardingMetadata: {
          professionalTitle: professionalTitle.trim(),
        },
      },
      "review",
    );
  };

  const handleReviewContinue = async () => {
    if (isSubmitting) return;

    setIsSubmitting(true);
    setSubmissionError(null);

    try {
      const response = await submitSeekerOnboarding({
        selectedCategory,
        selectedTopics,
        needsText,
        selectedNeedChips,
        selectedFormats,
        selectedBudget,
        selectedLanguages,
        location,
        additionalContext,
        profilePhotoSrc,
        onboardingMetadata: {
          source: "seeker-onboarding",
          ...(needsSubject.trim() ? { needsSubject: needsSubject.trim() } : {}),
          ...(professionalTitle.trim() ? { professionalTitle: professionalTitle.trim() } : {}),
        },
      });
      if (response?.seeker && typeof response.seeker === "object") {
        saveStoredSeekerProfile(
          mapBackendSeekerToProfile(
            response.seeker as Parameters<typeof mapBackendSeekerToProfile>[0],
          ),
        );
      }
      setStep("success");
    } catch (error) {
      setSubmissionError(
        error instanceof Error ? error.message : "Unable to complete onboarding. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBackToPersonalisation = () => {
    setStep("personalisation");
  };

  const handleEditStep = (stepName: OnboardingStep) => {
    setEditReturnStep("review");
    setStep(stepName);
  };

  const handleBackToBudget = () => {
    setStep("budget");
  };

  const handleBackToFormat = () => {
    setStep("format");
  };

  const handleRegisterComplete = ({
    seekerId: nextSeekerId,
    phone,
    fullName,
    email,
  }: {
    seekerId: string;
    phone: string;
    fullName: string;
    email: string;
  }) => {
    savePendingSeekerOtpSession({
      seekerId: nextSeekerId,
      phone,
      email,
      fullName,
      flow: "signup",
    });
    setSeekerId(nextSeekerId);
    setRegisteredPhone(phone);
    setRegisteredEmail(email);
    setRegisteredName(fullName);
    setStep("otp");
    clearSeekerAuthOnly();
  };

  const handleLoginRequiresOtp = ({
    seekerId: nextSeekerId,
    email,
    phone,
    fullName,
  }: {
    seekerId: string;
    email: string;
    phone: string;
    fullName?: string;
  }) => {
    savePendingSeekerOtpSession({
      seekerId: nextSeekerId,
      email,
      phone,
      fullName,
      flow: "login",
    });
    setSeekerId(nextSeekerId);
    setRegisteredEmail(email);
    setRegisteredPhone(phone);
    if (fullName) setRegisteredName(fullName);
    setStep("otp");
    clearSeekerAuthOnly();
  };

  const handleAuthSuccess = async (response: AuthResponse) => {
    persistSeekerAuthSession(response);

    const storedUser = getStoredSeekerUser();
    const hydratedData = await hydrateSeekerProfileFromServer(storedUser).catch(() => {
      return (storedUser ?? response.user) as unknown as Record<string, unknown>;
    });
    const normalizedPhone = typeof hydratedData.phone === "string"
      ? hydratedData.phone
      : typeof response.user.phone === "string"
        ? response.user.phone
        : "";

    if (response.user.fullName) setRegisteredName(response.user.fullName);
    if (response.user.email) setRegisteredEmail(response.user.email);
    if (normalizedPhone) setRegisteredPhone(normalizedPhone);
    if (hydratedData && typeof hydratedData === "object") {
      hydrateSeekerFromProfile(hydratedData);
    }

    const destination = getSeekerPostAuthDestination({
      ...(storedUser || {}),
      ...(hydratedData || {}),
      ...(response.user || {}),
      phone: normalizedPhone,
    } as AuthUser);
    if (typeof destination === "string" && destination.startsWith("/")) {
      window.location.assign(destination);
      return;
    }

    setStep(destination as OnboardingStep);
  };

  const handlePhoneContinue = async (phone: string) => {
    const response = await updateSeekerOnboarding({ phone });
    const savedSeeker = response.seeker;
    const savedPhone = typeof savedSeeker.phone === "string" ? savedSeeker.phone : "";
    saveStoredSeekerProfile(
      mapBackendSeekerToProfile(savedSeeker as Parameters<typeof mapBackendSeekerToProfile>[0]),
    );
    setRegisteredPhone(savedPhone);

    const storedUser = getStoredSeekerUser();
    const destination = getSeekerPostAuthDestination({
      ...(storedUser || {}),
      ...savedSeeker,
      phone: savedPhone,
    } as AuthUser);
    if (typeof destination === "string" && destination.startsWith("/")) {
      router.replace(destination);
      return;
    }
    setStep(destination as OnboardingStep);
  };

  const handleLoginComplete = (response: AuthResponse) => {
    clearPendingSeekerOtpSession();
    void handleAuthSuccess(response);
  };

  const handleOtpComplete = (response: AuthResponse) => {
    clearPendingSeekerOtpSession();
    void handleAuthSuccess(response);
  };

  const handleBackToRegister = () => {
    setStep("register");
    router.replace("/seeker/seeker-onboarding/?flow=signup");
  };

  const handleOtpBack = () => {
    const pendingOtp = readPendingSeekerOtpSession();
    clearPendingSeekerOtpSession();

    if (getOtpBackStep(pendingOtp?.flow) === "login") {
      setPrefilledLoginEmail(pendingOtp?.email || registeredEmail);
      setStep("login");
      router.replace("/seeker/seeker-onboarding/?auth=login");
      return;
    }

    handleBackToRegister();
  };

  const handleBackFromCategory = () => {
    if (editReturnStep) {
      handleBackToCategoryFromEdit();
      return;
    }

    setStep("register");
    router.replace("/seeker/seeker-onboarding/?flow=signup");
  };

  const handleSwitchToRegister = () => {
    clearPendingSeekerOtpSession();
    clearSeekerAuthSession();
    setSelectedCategory("");
    setSelectedTopics([]);
    setNeedsSubject("");
    setNeedsText("");
    setSelectedNeedChips([]);
    setSelectedFormats([]);
    setSelectedLanguages([]);
    setProfilePhotoSrc("/assets/img/manportrait.png");
    setSelectedBudget("");
    setLocation("");
    setAdditionalContext("");
    setCustomTopics({});
    setCustomCategories([]);
    setRegisteredPhone("");
    setRegisteredEmail("");
    setRegisteredName("");
    setSeekerId("");
    setIsSubmitting(false);
    setSubmissionError(null);
    setStepSaveError(null);
    setStep("register");
    router.replace("/seeker/seeker-onboarding/?flow=signup");
  };

  const handleSwitchToLogin = (email?: string) => {
    clearPendingSeekerOtpSession();
    const loginUrl = email
      ? `/login?role=user&email=${encodeURIComponent(email)}`
      : "/login?role=user";
    router.push(loginUrl);
  };

  const handleToggleTopic = (topic: string) => {
    if (selectedTopics.includes(topic)) {
      setSelectedTopics(selectedTopics.filter((t) => t !== topic));
    } else {
      if (selectedTopics.length < 5) {
        setSelectedTopics([...selectedTopics, topic]);
      } else {
        setSelectedTopics([...selectedTopics.slice(0, -1), topic]);
      }
    }
  };

  const handleAddCustomTopic = (topic: string) => {
    const trimmed = topic.trim();
    if (!trimmed) return;

    const categoryCustomList = customTopics[selectedCategory] || [];
    if (!categoryCustomList.includes(trimmed)) {
      setCustomTopics({
        ...customTopics,
        [selectedCategory]: [...categoryCustomList, trimmed],
      });
    }

    if (!selectedTopics.includes(trimmed)) {
      if (selectedTopics.length < 5) {
        setSelectedTopics([...selectedTopics, trimmed]);
      } else {
        setSelectedTopics([...selectedTopics.slice(0, -1), trimmed]);
      }
    }
  };

  const activeCategoryInfo = allCategories.find((c) => c.id === selectedCategory);
  const activeCategoryLabel = activeCategoryInfo ? activeCategoryInfo.label : "";
  const baseTopics = topicsByCategory[selectedCategory] || [];
  const activeCustomTopics = customTopics[selectedCategory] || [];
  const featuredTopics = getFeaturedTopics(selectedCategory, baseTopics);



  const getFormatLabel = () => {
    if (selectedFormats.length === 0) return "Not selected";
    return selectedFormats.map((id) => getFormatTitle(id)).join(", ");
  };

  const getLanguageLabel = () => {
    if (selectedLanguages.length === 0) return "Not selected";
    return selectedLanguages.map((id) => getLanguageName(id)).join(", ");
  };

  const getBudgetLabel = () => {
    if (selectedBudget === "budget") return "Budget-Friendly";
    if (selectedBudget === "standard") return "Standard";
    if (selectedBudget === "premium") return "Premium";
    if (selectedBudget === "elite") return "Elite";
    return selectedBudget;
  };

  const getBudgetPriceText = () => {
    if (selectedBudget === "budget") return "₹500–₹2,500";
    if (selectedBudget === "standard") return "₹2,500–₹8,000";
    if (selectedBudget === "premium") return "₹8,000–₹20,000";
    if (selectedBudget === "elite") return "₹20,000+";
    return "";
  };



  const progressDataCompletion = {
    category: Boolean(selectedCategory),
    needs: needsText.trim().length > 0,
    format: selectedFormats.length > 0,
    budget: Boolean(selectedBudget),
    personalisation: selectedLanguages.length > 0,
  };

  const progressAnchorStep: SeekerOnboardingStepKey | "success" =
    step === "success"
      ? "success"
      : isSeekerOnboardingStep(step)
        ? step
        : "category";

  const progressCompletion: ProgressCompletion = buildSeekerProgressCompletion(
    progressAnchorStep,
    progressDataCompletion,
  );



  const seekerDisplayName = registeredName || "";

  const handleProgressStepClick = (targetStep: ProgressStepKey) => {
    if (step === "review") {
      setEditReturnStep("review");
    } else {
      setEditReturnStep(null);
    }
    setStep(targetStep);
  };

  return (
    <main className={styles.pageContainer}>
      {stepSaveError ? (
        <p className={styles.stepSaveError} role="alert">
          {stepSaveError}
        </p>
      ) : null}
      <div className={styles.bgWrapper}>
        <img
          src="/assets/img/hero-bg.png"
          alt=""
          className={styles.bgImage}
          role="presentation"
        />
        <div className={styles.bgOverlay} />
      </div>

      {step === "welcome" && (
        <WelcomeStep onStart={handleStartJourney} />
      )}

      {step === "category" && (
        <CategoryStep
          userName={seekerDisplayName}
          categories={allCategories}
          selectedCategory={selectedCategory}
          onSelectCategory={(id) => {
            setSelectedCategory(id);
            setSelectedTopics([]);
          }}
          onAddCustomCategory={handleAddCustomCategory}
          onRemoveCustomCategory={handleRemoveCustomCategory}
          allowCustomCategory={true}
          variant="full"
          onBack={handleBackFromCategory}
          onContinue={handleCategoryContinue}
          progressCompletion={progressCompletion}
          onProgressStepClick={handleProgressStepClick}
        />
      )}

      {step === "needs" && (
        <NeedsStep
          userName={seekerDisplayName}
          subject={needsSubject}
          onChangeSubject={setNeedsSubject}
          step1CategoryOrTopic={selectedTopics.length > 0 ? selectedTopics.join(", ") : (activeCategoryLabel || selectedCategory)}
          needsText={needsText}
          onChangeNeedsText={setNeedsText}
          selectedNeedChips={selectedNeedChips}
          onSelectedNeedChipsChange={setSelectedNeedChips}
          onBack={handleBackToCategory}
          onContinue={handleNeedsContinue}
          progressCompletion={progressCompletion}
          onProgressStepClick={handleProgressStepClick}
        />
      )}

      {step === "format" && (
        <FormatStep
          userName={seekerDisplayName}
          selectedFormats={selectedFormats}
          onSelectedFormatsChange={setSelectedFormats}
          onBack={handleBackToNeeds}
          onContinue={handleFormatContinue}
          progressCompletion={progressCompletion}
          onProgressStepClick={handleProgressStepClick}
        />
      )}

      {step === "budget" && (
        <BudgetStep
          userName={seekerDisplayName}
          selectedBudget={selectedBudget}
          onSelectBudget={setSelectedBudget}
          onBack={handleBackToFormat}
          onContinue={handleBudgetContinue}
          progressCompletion={progressCompletion}
          onProgressStepClick={handleProgressStepClick}
        />
      )}

      {step === "personalisation" && (
        <PersonalisationStep
          userName={seekerDisplayName}
          categoryLabel={activeCategoryLabel}
          needsText={needsText}
          profilePhotoSrc={profilePhotoSrc}
          onProfilePhotoChange={setProfilePhotoSrc}
          professionalTitle={professionalTitle}
          onProfessionalTitleChange={setProfessionalTitle}
          selectedLanguages={selectedLanguages}
          onSelectedLanguagesChange={setSelectedLanguages}
          location={location}
          onChangeLocation={setLocation}
          additionalContext={additionalContext}
          onChangeAdditionalContext={setAdditionalContext}
          onBack={handleBackToBudget}
          onContinue={handlePersonalisationContinue}
          progressCompletion={progressCompletion}
          onProgressStepClick={handleProgressStepClick}
        />
      )}

      {step === "review" && (
        <ReviewStep
          userName={seekerDisplayName}
          categoryLabel={activeCategoryLabel}
          needsText={needsText}
          selectedFormatLabel={getFormatLabel()}
          selectedLanguageLabel={getLanguageLabel()}
          selectedBudgetLabel={getBudgetLabel()}
          selectedBudgetPriceText={getBudgetPriceText()}
          profilePhotoSrc={profilePhotoSrc}
          location={location}
          onChangeLocation={setLocation}
          additionalContext={additionalContext}
          onChangeAdditionalContext={setAdditionalContext}
          onEditStep={handleEditStep}
          onBack={handleBackToPersonalisation}
          onContinue={handleReviewContinue}
          isSubmitting={isSubmitting}
          submissionError={submissionError}
          progressCompletion={progressCompletion}
          onProgressStepClick={handleProgressStepClick}
        />
      )}

      {step === "register" && (
        <RegisterStep
          onContinue={handleRegisterComplete}
          onSocialContinue={handleLoginComplete}
          onSwitchToLogin={handleSwitchToLogin}
        />
      )}

      {step === "phone" && (
        <SeekerPhoneStep
          userName={registeredName}
          onContinue={handlePhoneContinue}
        />
      )}

      {step === "login" && (
        <LoginStep
          onContinue={handleLoginComplete}
          onRequiresOtp={handleLoginRequiresOtp}
          onSwitchToRegister={handleSwitchToRegister}
          initialEmail={prefilledLoginEmail}
        />
      )}

      {step === "otp" && seekerId ? (
        <OtpStep
          seekerId={seekerId}
          phone={registeredPhone}
          email={registeredEmail}
          onBack={handleOtpBack}
          onContinue={handleOtpComplete}
        />
      ) : null}

      {step === "otp" && !seekerId ? (
        <section className={styles.pageContainer}>
          <p>Verification session expired. Please register again to receive a new code.</p>
          <button type="button" onClick={handleOtpBack}>
            Back to Register
          </button>
        </section>
      ) : null}

      {step === "success" && (
        <SuccessStep
          userName={seekerDisplayName}
          selectedCategory={selectedCategory}
          selectedTopics={selectedTopics}
        />
      )}
    </main>
  );
}

export default function SeekerOnboardingPage() {
  return <SeekerOnboardingPageContent />;
}
