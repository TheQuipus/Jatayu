"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  X,
  Check,
  ExternalLink,
  Briefcase,
  GraduationCap,
  Award,
  ShieldCheck,
  Clock,
  Globe,
  Sparkles,
  Trash2,
  Video,
  FileText,
  User,
  CheckCircle2,
  Calendar,
  Layers,
  Languages,
  Users,
  Building,
  DollarSign,
  AlertCircle,
  ChevronDown,
  Lock,
  AlertTriangle,
  Pencil,
} from "lucide-react";
import WeeklySchedulePanel from "@/components/expert/availability/WeeklySchedulePanel";
import ExpertSampleAnswersSection from "./ExpertSampleAnswersSection";
import PrimaryButton from "@/components/ui/PrimaryButton";
import ConfirmModal from "@/components/ui/ConfirmModal";
import ShinyText from "@/components/ui/ShinyText";
import SmartSearchSelect, { type SmartOption } from "@/components/admin/settings/SmartSearchSelect";
import {
  EXPERIENCE_LABELS,
  getSecondarySkills,
  isExpertProfileValid,
  type ExpertProfileData,
  type ExperienceLevel,
} from "@/lib/expertProfile";
import { fetchActiveCategories } from "@/lib/categoriesApi";
import { fetchActiveSessionTypes, type SessionTypeRecord } from "@/lib/sessionTypesApi";
import {
  addExpertSecondarySkill,
  cleanExpertCategorySkills,
  EXPERT_SKILL_CATEGORIES,
  MAX_EXPERT_SECONDARY_SKILLS,
  removeExpertSecondarySkill,
  selectExpertPrimarySkill,
  skillsForExpertCategory,
  toggleExpertSecondarySkill,
} from "@/lib/expertSkillCatalog";
import { saveExpertProfile } from "@/lib/expertStore";
import {
  fetchExpertProfileRecord,
  getBackendExpertEmail,
  mapBackendAvailability,
  mapBackendProfileToExpertData,
  saveExpertProfileData,
} from "@/lib/expertProfileApi";
import {
  saveExpertApplicationDraft,
} from "@/lib/expertApplicationsStore";
import {
  CONSULTATION_FORMATS,
  SESSION_LENGTHS,
  getLowestFormatPrice,
} from "@/components/expert/onboarding/preferencesData";
import {
  createEmptyEmploymentPosition,
  createEmptyEducationDegree,
  MONTH_OPTIONS,
  getYearOptions,
  type EducationDegree,
  type EmploymentPosition,
} from "@/lib/expertEmployment";
import { expertSlug } from "@/lib/experts";
import type {
  ExpertCertificate,
  GovernmentIdData,
  PortfolioSampleFile,
} from "@/lib/expertApplicationSubmission";
import { normalizeKycPhotos, type ExpertKycPhotos } from "@/lib/expertKycPhotos";
import type { TimeSlot } from "@/lib/expertAvailability";
import { buildCredentialsPayload, parseCredentialsFromProfile } from "@/lib/expertAuth";
import { EXPERT_PROFILE_EDIT_HREF } from "@/lib/expertDashboard";
import { useLinkedinProfileSync } from "@/hooks/useLinkedinProfileSync";
import styles from "./ExpertProfileEditor.module.css";
import {
  getDigilockerKycStatus,
  recommendSkillsForCategory,
  suggestOnboardingIdentityCopy,
  updateProfile as updateExpertProfile,
  type DigilockerKycStatusResponse,
  type ExpertSampleAnswersSummary,
  type LinkedinConnectResponse,
} from "@/lib/api";

const MAX_CHARS = 160;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

const AUDIENCE_OPTIONS = [
  { id: "startup", label: "Startup Founders", desc: "Early-stage & venture-backed leaders" },
  { id: "enterprise", label: "Enterprise Execs", desc: "VPs, Directors & department heads" },
  { id: "career", label: "Career Transitioners", desc: "Professionals seeking pivots or growth" },
  { id: "smb", label: "Small Business Owners", desc: "Operators, founders & SME managers" },
];

const SPOKEN_LANGUAGE_OPTIONS: SmartOption[] = [
  "English",
  "Hindi",
  "Bengali",
  "Marathi",
  "Telugu",
  "Tamil",
  "Gujarati",
  "Kannada",
  "Malayalam",
  "Odia",
  "Punjabi",
  "Arabic",
  "French",
  "German",
  "Mandarin",
  "Portuguese",
  "Spanish",
].map((language) => ({ value: language, label: language }));

function parseHoldReviewerNote(reviewerNote?: string | null): Record<string, string> {
  if (!reviewerNote || typeof reviewerNote !== "string") return {};
  const result: Record<string, string> = {};
  const regex = /\[(.*?)(?:\s*-\s*(?:Needs Clarification|Clarification|Rejected|REJECTED))?\]\s*:\s*([^;]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(reviewerNote)) !== null) {
    const rawTitle = match[1].trim().toLowerCase();
    const noteText = match[2].trim();

    if (rawTitle.includes("category") || rawTitle.includes("skill")) {
      result["category"] = noteText;
    } else if (rawTitle.includes("experience") || rawTitle.includes("portfolio") || rawTitle.includes("work")) {
      result["experience"] = noteText;
    } else if (rawTitle.includes("profile") || rawTitle.includes("identity")) {
      result["profile"] = noteText;
    } else if (rawTitle.includes("credential") || rawTitle.includes("kyc") || rawTitle.includes("education")) {
      result["credentials"] = noteText;
    } else if (rawTitle.includes("preference") || rawTitle.includes("pricing") || rawTitle.includes("consultation")) {
      result["preferences"] = noteText;
    } else if (rawTitle.includes("audience") || rawTitle.includes("language")) {
      result["audience"] = noteText;
    } else if (rawTitle.includes("availab") || rawTitle.includes("schedule")) {
      result["availability"] = noteText;
    }
  }
  return result;
}

function parseSectionAuditLogs(rawLogs: unknown): Record<string, { status: "waiting" | "received"; note: string }> {
  let logs: Array<Record<string, unknown>> = [];
  if (Array.isArray(rawLogs)) {
    logs = rawLogs;
  } else if (typeof rawLogs === "string") {
    try {
      const parsed = JSON.parse(rawLogs);
      if (Array.isArray(parsed)) logs = parsed;
    } catch {}
  }
  if (!logs.length) return {};

  const result: Record<string, { status: "waiting" | "received"; note: string }> = {};
  const sorted = [...logs].sort((a, b) => {
    const ta = new Date(String(a.timestamp || 0)).getTime();
    const tb = new Date(String(b.timestamp || 0)).getTime();
    return tb - ta;
  });

  for (const entry of sorted) {
    const secId = String(entry.sectionId || "");
    if (!secId || secId === "application" || result[secId]) continue;
    const action = String(entry.action || "");
    if (action === "clarification") {
      result[secId] = {
        status: "waiting",
        note: String(entry.note || "").trim(),
      };
    } else if (action === "clarification_response" || action === "response_received") {
      result[secId] = {
        status: "received",
        note: String(entry.note || "").trim(),
      };
    } else if (action === "approve") {
      result[secId] = {
        status: "received",
        note: "",
      };
    }
  }
  return result;
}

function safeParseJsonRecord(value: unknown): Record<string, any> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, any>;
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {}
  }
  return {};
}

export default function ExpertProfileEditor() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Profile Identity & Basic state
  const [profile, setProfile] = useState<ExpertProfileData>(() => mapBackendProfileToExpertData({}));
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [reviewStatus, setReviewStatus] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [skillInput, setSkillInput] = useState("");
  const [primarySkillInput, setPrimarySkillInput] = useState("");
  const [customPrimarySkill, setCustomPrimarySkill] = useState("");
  const [customSkillRecommendations, setCustomSkillRecommendations] = useState<Record<string, string[]>>({});
  const [isAddingCustomPrimarySkill, setIsAddingCustomPrimarySkill] = useState(false);
  const [loadingSkillCategory, setLoadingSkillCategory] = useState("");
  const [skillRecommendationError, setSkillRecommendationError] = useState("");
  const [skillSelectionNotice, setSkillSelectionNotice] = useState("");
  const [isGeneratingBio, setIsGeneratingBio] = useState(false);
  const [saved, setSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  // Full Onboarding state
  const [linkedin, setLinkedin] = useState("");
  const [portfolio, setPortfolio] = useState("");
  const [employmentPositions, setEmploymentPositions] = useState<EmploymentPosition[]>([]);
  const [educationDegrees, setEducationDegrees] = useState<EducationDegree[]>([]);
  const [selectedFormats, setSelectedFormats] = useState<string[]>([]);
  const [formatPrices, setFormatPrices] = useState<Record<string, string>>({});
  const [activeSessionTypes, setActiveSessionTypes] = useState<SessionTypeRecord[]>([]);
  const [selectedLengths, setSelectedLengths] = useState<string[]>([]);
  const [acceptCustomRequests, setAcceptCustomRequests] = useState(false);
  const [selectedAudiences, setSelectedAudiences] = useState<string[]>([]);
  const [governmentId, setGovernmentId] = useState<GovernmentIdData | undefined>(undefined);
  const [kycPhotos, setKycPhotos] = useState<ExpertKycPhotos>({});
  const [kycVideoUrl, setKycVideoUrl] = useState("");
  const [certificates, setCertificates] = useState<ExpertCertificate[]>([]);
  const [portfolioSamples, setPortfolioSamples] = useState<PortfolioSampleFile[]>([]);
  const [timezone, setTimezone] = useState("");
  const [availabilitySlots, setAvailabilitySlots] = useState<TimeSlot[]>([]);
  const [appId, setAppId] = useState("");
  const [sampleAnswersSummary, setSampleAnswersSummary] =
    useState<ExpertSampleAnswersSummary | null>(null);
  const [activeSectionTab, setActiveSectionTab] = useState<string>("all");
  const [kycStatus, setKycStatus] = useState<DigilockerKycStatusResponse | null>(null);
  const [kycLoading, setKycLoading] = useState(true);
  const [kycError, setKycError] = useState("");
  const [credentialsLoading, setCredentialsLoading] = useState(true);
  const [credentialsError, setCredentialsError] = useState("");
  const [linkedinConnected, setLinkedinConnected] = useState(false);
  const [linkedinError, setLinkedinError] = useState("");
  const [positionToDelete, setPositionToDelete] = useState<EmploymentPosition | null>(null);
  const [degreeToDelete, setDegreeToDelete] = useState<EducationDegree | null>(null);
  const [pendingClarifications, setPendingClarifications] = useState<
    Record<string, { status: string; note?: string }>
  >({});
  const [sectionDecisions, setSectionDecisions] = useState<
    Record<string, { decision: "approve" | "clarification" | "reject" | null; note?: string; notes?: Array<{ id: string; author: string; avatar: string; timestamp: string; text: string }>; clarificationStatus?: "waiting" | "received" }>
  >({});
  const [openSections, setOpenSections] = useState<Set<string>>(
    () => new Set(["category", "experience", "profile", "credentials", "preferences", "audience", "availability"])
  );
  const [editingSections, setEditingSections] = useState<Set<string>>(new Set());
  const [resolvedClarifications, setResolvedClarifications] = useState<Set<string>>(new Set());
  const [openClarificationId, setOpenClarificationId] = useState<string | null>(null);
  const [isSubmittedForReview, setIsSubmittedForReview] = useState<boolean>(false);
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);

  const [savedSectionId, setSavedSectionId] = useState<string | null>(null);
  const [activeSavingSectionId, setActiveSavingSectionId] = useState<string | null>(null);
  const categoryRecommendationRequests = useRef(new Set<string>());
  const spokenLanguageOptions = useMemo(() => {
    const options = new Map(SPOKEN_LANGUAGE_OPTIONS.map((option) => [option.value.toLowerCase(), option]));
    const selectedLanguages = new Set(profile.languages.map((language) => language.toLowerCase()));
    profile.languages.forEach((language) => {
      if (!options.has(language.toLowerCase())) {
        options.set(language.toLowerCase(), { value: language, label: language });
      }
    });
    return Array.from(options.values()).filter(
      (option) => !selectedLanguages.has(option.value.toLowerCase()),
    );
  }, [profile.languages]);

  const handleLinkedinProfileFetched = useCallback((response: LinkedinConnectResponse) => {
    const record = response.expert;
    const mappedProfile = mapBackendProfileToExpertData(record);
    const parsedCredentials = parseCredentialsFromProfile(record.credentials);

    setProfile((current) => ({
      ...current,
      name: mappedProfile.name || current.name,
      avatar: mappedProfile.avatar || current.avatar,
    }));
    if (parsedCredentials.employmentPositions.length > 0) {
      setEmploymentPositions(parsedCredentials.employmentPositions);
    }
    if (parsedCredentials.educationDegrees.length > 0) {
      setEducationDegrees(parsedCredentials.educationDegrees);
    }
    setLinkedinConnected(true);
    setLinkedinError("");
  }, []);

  const handleLinkedinError = useCallback((message: string) => {
    setLinkedinError(message);
  }, []);

  const { start: handleLinkedinSync, isLoading: isLinkedinSyncing } = useLinkedinProfileSync({
    onSuccess: handleLinkedinProfileFetched,
    onError: handleLinkedinError,
    returnPath: EXPERT_PROFILE_EDIT_HREF,
  });

  useEffect(() => {
    let active = true;
    getDigilockerKycStatus().then((data) => { if (active) setKycStatus(data); })
      .catch(() => { if (active) setKycError("Unable to load DigiLocker status. Please reload to retry."); })
      .finally(() => { if (active) setKycLoading(false); });
    return () => { active = false; };
  }, []);

  // Load only the authenticated expert's current backend profile.
  useEffect(() => {
    void fetchExpertProfileRecord()
      .then((record) => {
        const mappedProfile = mapBackendProfileToExpertData(record);
        setProfile({
          ...mappedProfile,
          skills: getSecondarySkills(mappedProfile.category, mappedProfile.skills),
        });
        setRegisteredEmail(getBackendExpertEmail(record));
        setAppId(record.applicationNumber || "");
        setReviewStatus(record.status || "draft");
        setSampleAnswersSummary(record.sampleAnswersSummary ?? null);
        setSelectedFormats(record.selectedFormats || []);
        setSelectedLengths(record.selectedLengths || []);
        setFormatPrices(record.formatPrices || {});

        const audiences = Array.isArray(record.targetAudience)
          ? record.targetAudience
          : (() => {
              try {
                const parsed = JSON.parse(record.targetAudience || "[]");
                return Array.isArray(parsed) ? parsed : [];
              } catch {
                return [];
              }
            })();
        setSelectedAudiences(audiences);

        const parsedCredentials = parseCredentialsFromProfile(record.credentials);
        setEmploymentPositions(parsedCredentials.employmentPositions);
        setEducationDegrees(parsedCredentials.educationDegrees);

        const availability = mapBackendAvailability(record);
        setTimezone(availability.timezone);
        setAvailabilitySlots(availability.slots);

        const metadata = record.onboardingMetadata || {};
        const appNum = record.applicationNumber || "";
        const initialResolved = new Set<string>();

        const clarMap = safeParseJsonRecord(metadata.sectionClarifications);
        const decMap = safeParseJsonRecord(metadata.sectionDecisions);
        const auditLogMap = parseSectionAuditLogs(metadata.sectionAuditLogs);
        const noteMap = parseHoldReviewerNote(record.reviewerNote);

        const allSectionsList = ["category", "experience", "profile", "credentials", "preferences", "audience", "availability"];
        const isOnHold = record.status === "on_hold";

        // Merge all sources of truth (strictly from server metadata)
        const combinedDecisions: Record<string, { decision: "approve" | "clarification" | "reject" | null; note?: string; notes?: Array<{ id: string; author: string; avatar: string; timestamp: string; text: string }>; clarificationStatus?: "waiting" | "received" }> = {};
        const combinedClarifications: Record<string, { status: string; note?: string; notes?: Array<{ id: string; author: string; avatar: string; timestamp: string; text: string }> }> = {};

        for (const secKey of allSectionsList) {
          const dec = decMap[secKey];
          const clar = clarMap[secKey];
          const audit = auditLogMap[secKey];
          const noteText = noteMap[secKey] || "";

          let effectiveDecision: "approve" | "clarification" | "reject" | null = dec?.decision || null;
          let effectiveNote = dec?.note || clar?.note || noteText || "";
          let effectiveNotes = dec?.notes || clar?.notes || [];
          let effectiveStatus: "waiting" | "received" | undefined = clar?.status || dec?.clarificationStatus;

          if (audit && isOnHold) {
            if (audit.status === "waiting") {
              effectiveDecision = effectiveDecision || "clarification";
              effectiveStatus = "waiting";
              if (!effectiveNote && audit.note) effectiveNote = audit.note;
            }
          }

          if (noteText && isOnHold) {
            effectiveDecision = effectiveDecision || "clarification";
            effectiveStatus = "waiting";
            effectiveNote = noteText;
          }

          if (effectiveDecision === "clarification" && isOnHold) {
            effectiveStatus = "waiting";
          }

          if (effectiveDecision) {
            combinedDecisions[secKey] = {
              decision: effectiveDecision,
              note: effectiveNote,
              notes: effectiveNotes,
              clarificationStatus: effectiveStatus,
            };
          }

          if (isOnHold && (effectiveDecision === "clarification" || effectiveStatus === "waiting")) {
            combinedClarifications[secKey] = {
              status: effectiveStatus || "waiting",
              note: effectiveNote,
              notes: effectiveNotes,
            };
          }
        }

        // Helper to check if a section is actively waiting for clarification
        const isSectionWaitingClarification = (secKey: string) => {
          if (!isOnHold) return false;
          const clar = combinedClarifications[secKey];
          const dec = combinedDecisions[secKey];
          if (dec?.decision === "clarification") {
            return dec.clarificationStatus !== "received" || clar?.status !== "received";
          }
          if (clar) {
            return clar.status === "waiting";
          }
          return false;
        };

        // Invalidate stale local storage keys for any section actively waiting clarification
        if (typeof window !== "undefined" && appNum) {
          if (isOnHold) {
            localStorage.removeItem(`jatayu_clarifications_submitted_${appNum}`);
            allSectionsList.forEach((sec) => {
              if (isSectionWaitingClarification(sec)) {
                localStorage.removeItem(`jatayu_clarification_resolved_${appNum}_${sec}`);
              } else if (localStorage.getItem(`jatayu_clarification_resolved_${appNum}_${sec}`) === "true") {
                initialResolved.add(sec);
              }
            });
          } else {
            // Clean up any stale clarification keys if application is not on hold
            localStorage.removeItem(`jatayu_clarifications_submitted_${appNum}`);
            allSectionsList.forEach((sec) => {
              localStorage.removeItem(`jatayu_clarification_resolved_${appNum}_${sec}`);
            });
          }
        }

        // Add backend-confirmed received clarifications (only if not waiting)
        if (!isOnHold) {
          Object.keys(combinedClarifications).forEach((key) => {
            if (combinedClarifications[key]?.status === "received" && !isSectionWaitingClarification(key)) {
              initialResolved.add(key);
            }
          });
          Object.keys(combinedDecisions).forEach((key) => {
            if (combinedDecisions[key]?.clarificationStatus === "received" && !isSectionWaitingClarification(key)) {
              initialResolved.add(key);
            }
          });
        }

        setResolvedClarifications(initialResolved);

        const hasWaiting = allSectionsList.some((sec) => isSectionWaitingClarification(sec));

        const cachedSubmitted = typeof window !== "undefined" && appNum
          ? localStorage.getItem(`jatayu_clarifications_submitted_${appNum}`) === "true"
          : false;

        if (isOnHold || hasWaiting) {
          setIsSubmittedForReview(false);
          if (typeof window !== "undefined" && appNum) {
            localStorage.removeItem(`jatayu_clarifications_submitted_${appNum}`);
          }
        } else if (metadata.clarificationsAllSubmitted || cachedSubmitted) {
          setIsSubmittedForReview(true);
        }

        setLinkedinConnected(Boolean(metadata.linkedinConnectedAt));
        if (typeof metadata.linkedin === "string") setLinkedin(metadata.linkedin);
        if (typeof metadata.portfolio === "string") setPortfolio(metadata.portfolio);
        if (typeof metadata.acceptCustomRequests === "boolean") {
          setAcceptCustomRequests(metadata.acceptCustomRequests);
        }
        setGovernmentId(metadata.governmentId && typeof metadata.governmentId === "object"
          ? metadata.governmentId as GovernmentIdData
          : undefined);
        setKycPhotos(normalizeKycPhotos(metadata.kycPhotos));
        setKycVideoUrl(typeof metadata.kycVideoUrl === "string" ? metadata.kycVideoUrl : "");
        setCertificates(Array.isArray(metadata.certificates)
          ? metadata.certificates as ExpertCertificate[]
          : []);
        setPortfolioSamples(Array.isArray(metadata.portfolioSamples)
          ? metadata.portfolioSamples as PortfolioSampleFile[]
          : []);

        setPendingClarifications(combinedClarifications);
        setSectionDecisions(combinedDecisions);
      })
      .catch(() => {
        setCredentialsError("Unable to load saved credentials. Please reload to retry.");
      }).finally(() => setCredentialsLoading(false));
  }, []);

  const isSampleAnswersEligible = Boolean(
    sampleAnswersSummary?.eligible
    || ["approved", "active"].includes(String(reviewStatus || "").toLowerCase()),
  );

  useEffect(() => {
    if (credentialsLoading || !isSampleAnswersEligible || typeof window === "undefined") {
      return;
    }
    if (window.location.hash !== "#sample-answers") {
      return;
    }
    const timer = window.setTimeout(() => {
      document.getElementById("sample-answers")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [credentialsLoading, isSampleAnswersEligible]);

  const [activeCategoryOptions, setActiveCategoryOptions] = useState<
    Array<{ id: string; label: string }>
  >([]);
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    fetchActiveCategories().then((cats) => {
      if (!active) return;
      setActiveCategoryOptions(cats.map((c) => ({ id: c.id, label: c.name })));
      setCategoriesLoaded(true);
    });
    fetchActiveSessionTypes({ onlySupported: true })
      .then((types) => {
        if (active) setActiveSessionTypes(types);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);

  const isUploadedPhoto =
    profile.avatar.startsWith("blob:") || profile.avatar.startsWith("data:");
  const secondarySkills = getSecondarySkills(profile.category, profile.skills);
  const catIdLower = (profile.categoryId || "").trim().toLowerCase();
  const catLower = profile.category.trim().toLowerCase();
  const matchedPrimaryCategory = activeCategoryOptions.find((category) =>
    (catIdLower && category.id.toLowerCase() === catIdLower)
    || category.id.toLowerCase() === catLower
    || category.label.toLowerCase() === catLower,
  );
  const primarySkill = matchedPrimaryCategory?.label || profile.category.trim();
  const primaryCategoryIsCustom = categoriesLoaded
    && Boolean(primarySkill)
    && !matchedPrimaryCategory;
  const displayedCustomPrimarySkill =
    customPrimarySkill || (primaryCategoryIsCustom ? primarySkill : "");
  const categoryRecommendations = customSkillRecommendations[primarySkill.toLowerCase()] || [];
  const isRecommendingPrimarySkill = isAddingCustomPrimarySkill
    || loadingSkillCategory === primarySkill.toLowerCase();
  const suggestedSkills = matchedPrimaryCategory
    ? skillsForExpertCategory(matchedPrimaryCategory.id)
    : categoryRecommendations;
  const suggestedSecondarySkills = suggestedSkills.filter(
    (skill) => skill.trim().toLowerCase() !== primarySkill.toLowerCase(),
  );

  useEffect(() => {
    if (!primaryCategoryIsCustom) return;
    const categoryKey = primarySkill.toLowerCase();
    if (
      Object.hasOwn(customSkillRecommendations, categoryKey)
      || categoryRecommendationRequests.current.has(categoryKey)
    ) return;

    let active = true;
    categoryRecommendationRequests.current.add(categoryKey);
    setLoadingSkillCategory(categoryKey);
    setSkillRecommendationError("");
    void recommendSkillsForCategory(primarySkill)
      .then((result) => {
        const isValid = result.valid !== false
          && (result.skills.length > 0 || result.valid === true);
        if (!isValid) {
          throw new Error(result.message || "No suggested skills were returned for this category.");
        }
        if (active) {
          setCustomSkillRecommendations((current) => ({
            ...current,
            [categoryKey]: cleanExpertCategorySkills(primarySkill, result.skills),
          }));
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setSkillRecommendationError(
            error instanceof Error ? error.message : "Unable to load skills for this category.",
          );
        }
      })
      .finally(() => {
        categoryRecommendationRequests.current.delete(categoryKey);
        setLoadingSkillCategory((current) => current === categoryKey ? "" : current);
      });

    return () => {
      active = false;
    };
  }, [customSkillRecommendations, primaryCategoryIsCustom, primarySkill]);

  useEffect(() => {
    return () => {
      if (profile.avatar.startsWith("blob:")) {
        URL.revokeObjectURL(profile.avatar);
      }
    };
  }, [profile.avatar]);

  const updateProfile = <K extends keyof ExpertProfileData>(key: K, value: ExpertProfileData[K]) => {
    setSaved(false);
    setProfile((current) => ({ ...current, [key]: value }));
  };

  const handlePhotoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setPhotoError("Please upload an image file.");
      return;
    }

    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError("Image must be 5MB or smaller.");
      return;
    }

    setPhotoError("");
    if (profile.avatar.startsWith("blob:")) {
      URL.revokeObjectURL(profile.avatar);
    }
    setPhotoFile(file);
    updateProfile("avatar", URL.createObjectURL(file));
  };

  const handleAiBioAssist = async () => {
    setIsGeneratingBio(true);
    setSaveError(null);
    try {
      const result = await suggestOnboardingIdentityCopy({
        fullName: profile.name, professionalTitle: profile.role, category: profile.category,
        skills: profile.skills, languages: profile.languages, currentBio: profile.bio,
        employment: employmentPositions, education: educationDegrees, field: "bio", intent: "improve",
      });
      if (!result.bio) throw new Error(result.notice || "No biography suggestion was returned.");
      updateProfile("bio", result.bio.slice(0, MAX_CHARS));
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to generate biography.");
    } finally {
      setIsGeneratingBio(false);
    }
  };

  const handleAddSkill = () => {
    const trimmed = skillInput.trim();
    if (!trimmed || !primarySkill || secondarySkills.length >= MAX_EXPERT_SECONDARY_SKILLS) return;
    const matchingSuggestion = suggestedSecondarySkills.find(
      (skill) => skill.toLowerCase() === trimmed.toLowerCase(),
    );
    setProfile((current) => ({
      ...current,
      skills: addExpertSecondarySkill(
        getSecondarySkills(current.category, current.skills),
        matchingSuggestion || trimmed,
      ),
    }));
    setSaved(false);
    setSkillInput("");
  };

  const handleRemoveSkill = (skill: string) => {
    setProfile((current) => ({
      ...current,
      skills: removeExpertSecondarySkill(
        getSecondarySkills(current.category, current.skills),
        skill,
      ),
    }));
    setSaved(false);
  };

  const handleToggleSkill = (skill: string) => {
    setProfile((current) => ({
      ...current,
      skills: toggleExpertSecondarySkill(
        getSecondarySkills(current.category, current.skills),
        skill,
      ),
    }));
    setSaved(false);
  };

  const handleSelectPrimarySkill = (category: string, categoryId?: string) => {
    const currentIdentity = profile.categoryId || profile.category;
    const nextIdentity = categoryId || category;
    const selection = selectExpertPrimarySkill(currentIdentity, nextIdentity, profile.skills);
    if (currentIdentity !== nextIdentity) {
      setSaved(false);
      setSkillSelectionNotice(
        profile.skills.length > 0
          ? "Changing the Primary Skill cleared the selected Core Skills, following onboarding."
          : "",
      );
      setProfile((current) => ({
        ...current,
        category,
        categoryId: categoryId || undefined,
        skills: selection.skills,
      }));
    }
    setSkillRecommendationError("");
  };

  const handleAddCustomPrimarySkill = async () => {
    const trimmed = primarySkillInput.trim();
    if (!trimmed || isRecommendingPrimarySkill) return;

    const matchingCategory = activeCategoryOptions.find(
      (category) => category.label.toLowerCase() === trimmed.toLowerCase(),
    );
    if (matchingCategory) {
      handleSelectPrimarySkill(matchingCategory.label, matchingCategory.id);
      setPrimarySkillInput("");
      return;
    }

    if (customPrimarySkill && customPrimarySkill.toLowerCase() !== trimmed.toLowerCase()) {
      setSkillRecommendationError("Onboarding allows one custom Primary Skill. Select the saved custom skill or a listed category.");
      return;
    }

    setIsAddingCustomPrimarySkill(true);
    setSkillRecommendationError("");
    const categoryKey = trimmed.toLowerCase();
    try {
      const result = await recommendSkillsForCategory(trimmed);
      const isValid = result.valid !== false
        && (result.skills.length > 0 || result.valid === true);
      if (!isValid) {
        setSkillRecommendationError(result.message || "Please enter a valid professional category name.");
        return;
      }
      setCustomSkillRecommendations((current) => ({
        ...current,
        [categoryKey]: cleanExpertCategorySkills(trimmed, result.skills),
      }));
      setCustomPrimarySkill(trimmed);
      handleSelectPrimarySkill(trimmed);
      setPrimarySkillInput("");
    } catch (error) {
      setCustomSkillRecommendations((current) => ({
        ...current,
        [categoryKey]: [],
      }));
      setCustomPrimarySkill(trimmed);
      handleSelectPrimarySkill(trimmed);
      setPrimarySkillInput("");
      setSkillRecommendationError(
        error instanceof Error
          ? `Category selected, but skill suggestions could not be loaded: ${error.message}`
          : "Category selected, but skill suggestions could not be loaded.",
      );
    } finally {
      setIsAddingCustomPrimarySkill(false);
    }
  };

  // Employment position helpers
  const handleAddPosition = () => {
    setEmploymentPositions((prev) => [...prev, createEmptyEmploymentPosition()]);
    setSaved(false);
  };

  const handleUpdatePosition = (id: string, updates: Partial<EmploymentPosition>) => {
    setEmploymentPositions((prev) =>
      prev.map((pos) => (pos.id === id ? { ...pos, ...updates } : pos)),
    );
    setSaved(false);
  };

  const persistCredentials = async (
    positions: EmploymentPosition[],
    degrees: EducationDegree[],
  ) => {
    setIsSaving(true);
    setSaveError(null);
    try {
      await updateExpertProfile({
        credentials: buildCredentialsPayload(positions, degrees),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const confirmRemovePosition = async () => {
    if (!positionToDelete) return;
    const previousPositions = employmentPositions;
    const nextPositions = employmentPositions.filter((pos) => pos.id !== positionToDelete.id);
    setEmploymentPositions(nextPositions);
    setPositionToDelete(null);
    try {
      await persistCredentials(nextPositions, educationDegrees);
    } catch (error) {
      setEmploymentPositions(previousPositions);
      setSaveError(error instanceof Error ? error.message : "Could not delete work experience.");
    }
  };

  // Education helpers
  const handleAddDegree = () => {
    setEducationDegrees((prev) => [...prev, createEmptyEducationDegree()]);
    setSaved(false);
  };

  const handleUpdateDegree = (id: string, updates: Partial<EducationDegree>) => {
    setEducationDegrees((prev) =>
      prev.map((deg) => (deg.id === id ? { ...deg, ...updates } : deg)),
    );
    setSaved(false);
  };

  const confirmRemoveDegree = async () => {
    if (!degreeToDelete) return;
    const previousDegrees = educationDegrees;
    const nextDegrees = educationDegrees.filter((degree) => degree.id !== degreeToDelete.id);
    setEducationDegrees(nextDegrees);
    setDegreeToDelete(null);
    try {
      await persistCredentials(employmentPositions, nextDegrees);
    } catch (error) {
      setEducationDegrees(previousDegrees);
      setSaveError(error instanceof Error ? error.message : "Could not delete education record.");
    }
  };

  // Format toggle & price
  const handleToggleFormat = (id: string) => {
    setSelectedFormats((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    setSaved(false);
  };

  const handlePriceChange = (id: string, val: string) => {
    setFormatPrices((prev) => ({ ...prev, [id]: val }));
    setSaved(false);
  };

  const handleToggleAudience = (id: string) => {
    setSelectedAudiences((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    setSaved(false);
  };

  const handleToggleLength = (id: string) => {
    setSelectedLengths((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    setSaved(false);
  };

  // Save full profile + onboarding data
  const handleSaveAll = async (triggerSecId?: string | unknown) => {
    const activeSecId = typeof triggerSecId === "string" ? triggerSecId : undefined;
    if (credentialsLoading || credentialsError) return;
    if (!profile.name.trim()) {
      setSaveError("Please provide your Full Name before saving profile updates.");
      return;
    }
    setIsSaving(true);
    setActiveSavingSectionId(activeSecId || "all");
    setSaveError(null);
    try {
      await saveExpertProfileData(profile, photoFile, {
        credentials: buildCredentialsPayload(employmentPositions, educationDegrees),
        selectedFormats,
        selectedLengths,
        formatPrices,
        targetAudience: selectedAudiences,
        focusAreas: profile.languages,
        timezone,
        availabilitySlots: availabilitySlots.map((slot) => ({
          days: slot.days,
          from: slot.from,
          to: slot.to,
        })),
        onboardingMetadata: {
          linkedin,
          portfolio,
          acceptCustomRequests,
          audiences: selectedAudiences,
          languages: profile.languages,
          governmentId,
          kycPhotos,
          kycVideoUrl,
          certificates,
          portfolioSamples,
        },
      });
      setPhotoFile(null);

      // Save draft / onboarding details
      saveExpertApplicationDraft({
        name: profile.name,
        professionalTitle: profile.role,
        categoryLabel: profile.category,
        skills: profile.skills,
        experienceLevel: profile.experienceLevel || undefined,
        tagLine: profile.tagLine,
        bio: profile.bio,
        location: profile.location,
        languages: profile.languages,
        linkedin,
        portfolio,
        employmentPositions,
        educationDegrees,
        formats: selectedFormats,
        formatPrices,
        lengths: selectedLengths,
        acceptCustomRequests,
        audiences: selectedAudiences,
        timezone,
        availabilitySlots,
        governmentId,
        kycVideoUrl,
        certificates,
        portfolioSamples,
      });

      setSaved(true);
      setSavedSectionId(activeSecId || null);
      window.setTimeout(() => {
        setSaved(false);
        setSavedSectionId(null);
      }, 2500);

      setResolvedClarifications((prev) => {
        const next = new Set(prev);
        if (activeSecId) next.add(activeSecId);
        return next;
      });
      if (typeof window !== "undefined" && appId && activeSecId) {
        try {
          localStorage.setItem(`jatayu_clarification_resolved_${appId}_${activeSecId}`, "true");
        } catch {
          // ignore
        }
      }

      setPendingClarifications((prev) => {
        const next = { ...prev };
        if (activeSecId) {
          if (next[activeSecId]) {
            next[activeSecId] = { ...next[activeSecId], status: "received" };
          }
        } else {
          Object.keys(next).forEach((key) => {
            if (next[key]?.status === "waiting") {
              next[key] = { ...next[key], status: "received" };
            }
          });
        }
        return next;
      });

      setSectionDecisions((prev) => {
        const next = { ...prev };
        if (activeSecId && next[activeSecId]) {
          next[activeSecId] = {
            ...next[activeSecId],
            clarificationStatus: "received",
          };
        }
        return next;
      });

      // Automatically find the next section requiring clarification or changes and scroll down to it
      if (activeSecId) {
        const ALL_PROFILE_SECTIONS = [
          { id: "category", num: "01", title: "Category & Skills" },
          { id: "experience", num: "02", title: "Work Experience & Portfolio" },
          { id: "profile", num: "03", title: "Profile Details" },
          { id: "credentials", num: "04", title: "Credentials & KYC" },
          { id: "preferences", num: "05", title: "Consultation Preferences & Pricing" },
          { id: "audience", num: "06", title: "Target Audience & Languages" },
          { id: "availability", num: "07", title: "Availability & Schedule" },
        ] as const;

        const currentIndex = ALL_PROFILE_SECTIONS.findIndex((s) => s.id === activeSecId);
        const candidates = [
          ...ALL_PROFILE_SECTIONS.slice(currentIndex + 1),
          ...ALL_PROFILE_SECTIONS.slice(0, Math.max(0, currentIndex)),
        ];

        const nextSection = candidates.find((s) => {
          if (s.id === activeSecId) return false;
          const clar = pendingClarifications[s.id];
          const dec = sectionDecisions[s.id];
          const isClar = (clar?.status === "waiting" || dec?.decision === "clarification") && clar?.status !== "received";
          const isRej = dec?.decision === "reject";
          return isClar || isRej;
        });

        if (nextSection) {
          setOpenSections((prev) => new Set(prev).add(nextSection.id));
          window.setTimeout(() => {
            const targetEl = document.getElementById(`${nextSection.id}-section`);
            if (targetEl) {
              targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
            }
          }, 200);
        }
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save profile.");
    } finally {
      setIsSaving(false);
      setActiveSavingSectionId(null);
    }
  };

  const isSectionLocked = useCallback(
    (secId: string): boolean => {
      const isProfileUnapproved = ["on_hold", "in_review", "pending_review", "pending", "draft"].includes(reviewStatus);
      const decision = sectionDecisions[secId]?.decision;
      return isProfileUnapproved && decision === "approve";
    },
    [reviewStatus, sectionDecisions]
  );

  const getSectionClarification = useCallback(
    (secId: string): string => {
      const decision = sectionDecisions[secId];
      const clar = pendingClarifications[secId];
      if (decision?.decision === "clarification" && decision.note) return decision.note;
      if (clar?.status === "waiting" && clar.note) return clar.note;
      if (clar?.note) return clar.note;
      if (decision?.notes && decision.notes.length > 0) {
        return decision.notes[decision.notes.length - 1].text;
      }
      return "";
    },
    [sectionDecisions, pendingClarifications]
  );

  const getSectionRejection = useCallback(
    (secId: string): string => {
      const decision = sectionDecisions[secId];
      if (decision?.decision === "reject" && decision.note) return decision.note;
      if (decision?.decision === "reject" && decision.notes && decision.notes.length > 0) {
        return decision.notes[decision.notes.length - 1].text;
      }
      return "";
    },
    [sectionDecisions]
  );

  const toggleSection = (secId: string) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(secId)) next.delete(secId);
      else next.add(secId);
      return next;
    });
  };

  const toggleAllSections = () => {
    if (openSections.size >= 7) {
      setOpenSections(new Set());
    } else {
      setOpenSections(new Set(["category", "experience", "profile", "credentials", "preferences", "audience", "availability"]));
    }
  };

  const handleToggleEditSection = (secId: string) => {
    if (isSectionLocked(secId)) return;
    setOpenSections((prev) => new Set(prev).add(secId));
    setEditingSections((prev) => {
      const next = new Set(prev);
      if (next.has(secId)) next.delete(secId);
      else next.add(secId);
      return next;
    });
  };

  const renderStatusBadge = (secId: string) => {
    const locked = isSectionLocked(secId);
    if (locked) {
      return (
        <span className={styles.sectionBadgeApproved}>
          <Lock size={11} /> Approved
        </span>
      );
    }
    const clar = getSectionClarification(secId);
    if (clar) {
      return (
        <span className={styles.sectionBadgeClarification}>
          <AlertCircle size={11} /> Clarification
        </span>
      );
    }
    const rej = getSectionRejection(secId);
    if (rej) {
      return (
        <span className={styles.sectionBadgeRejected}>
          <AlertTriangle size={11} /> Changes Required
        </span>
      );
    }
    const decision = sectionDecisions[secId]?.decision;
    if (decision === "approve") {
      return (
        <span className={styles.sectionBadgeApproved}>
          <CheckCircle2 size={11} /> Approved
        </span>
      );
    }
    return (
      <span className={styles.sectionBadgePending}>
        Pending Review
      </span>
    );
  };

  const publicProfileSlug = expertSlug(profile.name);
  const publicProfileUrl = `/expert/${publicProfileSlug}`;

  const yearOptions = useMemo(() => getYearOptions(35), []);


  const ALL_PROFILE_SECTIONS = useMemo(() => [
    {
      id: "category",
      num: "01",
      numPill: "001",
      title: "Category & Skills",
      displayName: "Category & Skills",
      subtitle: "Add your core competencies and tags so seekers find you for specific problems.",
      icon: Layers,
    },
    {
      id: "experience",
      num: "02",
      numPill: "002",
      title: "Work Experience & Portfolio",
      displayName: "Work Experience & Portfolio",
      subtitle: "Highlight your track record and professional achievements.",
      icon: Briefcase,
    },
    {
      id: "profile",
      num: "03",
      numPill: "003",
      title: "Profile Identity & Public Presence",
      displayName: "Profile Details",
      subtitle: "Your core name, avatar, bio, and social presence visible to seekers.",
      icon: User,
    },
    {
      id: "credentials",
      num: "04",
      numPill: "004",
      title: "Education & Certifications",
      displayName: "Credentials & KYC",
      subtitle: "Add your academic degrees, certifications, and verification files.",
      icon: Award,
    },
    {
      id: "preferences",
      num: "05",
      numPill: "005",
      title: "Consultation Preferences & Pricing",
      displayName: "Consultation Preferences & Pricing",
      subtitle: "Set up your session pricing, consultation formats, and communication channels.",
      icon: DollarSign,
    },
    {
      id: "audience",
      num: "06",
      numPill: "006",
      title: "Target Audience & Languages",
      displayName: "Target Audience & Languages",
      subtitle: "Specify the types of clients you advise and languages you speak fluently.",
      icon: Users,
    },
    {
      id: "availability",
      num: "07",
      numPill: "007",
      title: "Availability & Schedule",
      displayName: "Availability & Schedule",
      subtitle: "Set up your weekly recurring time slots for bookings.",
      icon: Calendar,
    },
  ], []);

  const clarificationSections = useMemo(() => {
    // Clarifications are strictly active only when the application is placed on hold
    if (reviewStatus !== "on_hold") {
      return [];
    }

    const list = ALL_PROFILE_SECTIONS.filter((s) => {
      const clarNote = getSectionClarification(s.id);
      const rejNote = getSectionRejection(s.id);
      const dec = sectionDecisions[s.id];
      const clar = pendingClarifications[s.id];
      if (dec?.decision === "approve") return false;
      return (
        dec?.decision === "clarification" ||
        dec?.decision === "reject" ||
        clar?.status === "waiting" ||
        Boolean(clar) ||
        Boolean(clarNote) ||
        Boolean(rejNote)
      );
    });

    // Fallback: If application is on hold, but no specific sections matched (e.g. general hold note),
    // ensure all unapproved sections can be edited in clarification accordions
    const effectiveSections = (list.length === 0 && reviewStatus === "on_hold")
      ? ALL_PROFILE_SECTIONS.filter((s) => sectionDecisions[s.id]?.decision !== "approve")
      : list;

    return effectiveSections.map((s, idx) => {
      const clarNote = getSectionClarification(s.id) || getSectionRejection(s.id);
      return {
        ...s,
        numPill: `00${idx + 1}`.slice(-3),
        note: clarNote || "Please review and update requested information",
      };
    });
  }, [ALL_PROFILE_SECTIONS, sectionDecisions, pendingClarifications, reviewStatus, getSectionClarification, getSectionRejection]);

  const approvedSections = useMemo(() => {
    const clarIds = new Set(clarificationSections.map((s) => s.id));
    return ALL_PROFILE_SECTIONS.filter((s) => !clarIds.has(s.id));
  }, [ALL_PROFILE_SECTIONS, clarificationSections]);

  const allClarificationsResolved =
    clarificationSections.length > 0 &&
    clarificationSections.every((s) => resolvedClarifications.has(s.id));

  const isClarificationActive =
    reviewStatus === "on_hold" && !isSubmittedForReview && clarificationSections.length > 0;

  const toggleClarificationSection = (secId: string) => {
    setOpenClarificationId((prev) => (prev === secId ? null : secId));
  };

  const hasAutoOpenedClarification = useRef(false);
  useEffect(() => {
    if (!hasAutoOpenedClarification.current && isClarificationActive && clarificationSections.length > 0) {
      hasAutoOpenedClarification.current = true;
      const firstUnresolved = clarificationSections.find((s) => !resolvedClarifications.has(s.id));
      if (firstUnresolved) {
        setOpenClarificationId(firstUnresolved.id);
      } else {
        setOpenClarificationId(clarificationSections[0].id);
      }
    }
  }, [isClarificationActive, clarificationSections, resolvedClarifications]);

  const handleSaveClarificationSection = async (secId: string) => {
    await handleSaveAll(secId);
    setResolvedClarifications((prev) => {
      const next = new Set(prev);
      next.add(secId);
      return next;
    });
    if (typeof window !== "undefined" && appId) {
      try {
        localStorage.setItem(`jatayu_clarification_resolved_${appId}_${secId}`, "true");
      } catch {
        // ignore
      }
    }

    const remaining = clarificationSections.filter(
      (s) => s.id !== secId && !resolvedClarifications.has(s.id)
    );
    if (remaining.length > 0) {
      const nextSec = remaining[0];
      setOpenClarificationId(nextSec.id);
      window.setTimeout(() => {
        const targetEl = document.getElementById(`clarification-${nextSec.id}`);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 200);
    }
  };

  const handleUpdateForReview = async () => {
    if (!allClarificationsResolved || isSubmittingReview) return;
    setIsSubmittingReview(true);
    try {
      await saveExpertProfileData(profile, photoFile, {
        selectedFormats,
        selectedLengths,
        formatPrices,
        targetAudience: selectedAudiences,
        credentials: buildCredentialsPayload(employmentPositions, educationDegrees),
        timezone,
        availabilitySlots: availabilitySlots.map((slot) => ({
          days: slot.days,
          from: slot.from,
          to: slot.to,
        })),
        onboardingMetadata: {
          linkedin,
          portfolio,
          acceptCustomRequests,
          audiences: selectedAudiences,
          languages: profile.languages,
          governmentId,
          kycPhotos,
          kycVideoUrl,
          certificates,
          portfolioSamples,
          clarificationsAllSubmitted: true,
          clarificationsSubmittedAt: new Date().toISOString(),
        },
      });

      setIsSubmittedForReview(true);
      if (typeof window !== "undefined" && appId) {
        try {
          localStorage.setItem(`jatayu_clarifications_submitted_${appId}`, "true");
          window.dispatchEvent(new Event("expert-applications-updated"));
        } catch {
          // ignore
        }
      }
    } catch (err) {
      console.error("Error submitting for review:", err);
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const renderSectionContent = (secId: string, isFrozen: boolean) => {
    switch (secId) {
      case "category":
        return (
          <>
              <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderLeft}>
            <div className={styles.sectionIconBox}>
              <Layers size={18} />
            </div>
            <div>
              <h2 className={styles.sectionTitle}>Skills & Specializations</h2>
              <p className={styles.sectionSubtitle}>
                Add your core competencies and tags so seekers find you for specific problems.
              </p>
            </div>
          </div>
        </div>

        <div className={styles.fieldGroup}>
          <div className={styles.fieldLabel}>Primary Skill</div>
          <p className={styles.skillsHint}>
            Choose one primary area, as in onboarding. Changing it clears selected Core Skills.
          </p>
          <div className={styles.chipsGrid} aria-label="Primary skill categories">
            {activeCategoryOptions.map((category) => {
              const isSelected = matchedPrimaryCategory?.id === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  className={`${styles.selectableChip} ${isSelected ? styles.selectableChipActive : ""}`}
                  onClick={() => handleSelectPrimarySkill(isSelected ? "" : category.label, isSelected ? "" : category.id)}
                  aria-pressed={isSelected}
                >
                  {isSelected && <Check size={13} />}
                  {category.label}
                </button>
              );
            })}
            {displayedCustomPrimarySkill && (
              <button
                type="button"
                className={`${styles.selectableChip} ${primaryCategoryIsCustom ? styles.selectableChipActive : ""}`}
                onClick={() => handleSelectPrimarySkill(primaryCategoryIsCustom ? "" : displayedCustomPrimarySkill)}
                aria-pressed={primaryCategoryIsCustom}
              >
                {primaryCategoryIsCustom && <Check size={13} />}
                {displayedCustomPrimarySkill}
              </button>
            )}
          </div>
          <div className={styles.skillInputRow}>
            <input
              type="text"
              value={primarySkillInput}
              onChange={(event) => {
                setPrimarySkillInput(event.target.value);
                setSkillRecommendationError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleAddCustomPrimarySkill();
                }
              }}
              className={styles.textField}
              placeholder="Add custom Primary Skill"
              aria-label="Add custom Primary Skill"
              disabled={isRecommendingPrimarySkill || Boolean(customPrimarySkill)}
            />
            <button
              type="button"
              className={styles.addBtn}
              onClick={() => void handleAddCustomPrimarySkill()}
              disabled={!primarySkillInput.trim() || isRecommendingPrimarySkill || Boolean(customPrimarySkill)}
            >
              {isRecommendingPrimarySkill ? "Checking..." : <><Plus size={14} /> Add</>}
            </button>
          </div>
          {customPrimarySkill && (
            <button
              type="button"
              className={styles.removeCustomPrimarySkillBtn}
              onClick={() => {
                if (primaryCategoryIsCustom) handleSelectPrimarySkill("");
                setCustomPrimarySkill("");
              }}
            >
              <X size={13} /> Remove custom Primary Skill
            </button>
          )}
          {skillRecommendationError && (
            <p className={styles.skillSelectionError} role="alert">{skillRecommendationError}</p>
          )}
          {skillSelectionNotice && (
            <p className={styles.skillsHint} role="status">{skillSelectionNotice}</p>
          )}

          <div className={styles.fieldLabel}>
            Core Skills ({secondarySkills.length}/{MAX_EXPERT_SECONDARY_SKILLS})
          </div>

          {suggestedSecondarySkills.length > 0 ? (
            <div className={styles.chipsGrid} aria-label="Available skills">
              {suggestedSecondarySkills.map((skill) => {
                const isSelected = secondarySkills.some(
                  (item) => item.toLowerCase() === skill.toLowerCase(),
                );
                return (
                  <button
                    key={skill}
                    type="button"
                    className={`${styles.selectableChip} ${isSelected ? styles.selectableChipActive : ""}`}
                    onClick={() => handleToggleSkill(skill)}
                    disabled={!isSelected && secondarySkills.length >= MAX_EXPERT_SECONDARY_SKILLS}
                    aria-pressed={isSelected}
                  >
                    {isSelected && <Check size={13} />}
                    {skill}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className={styles.skillsHint}>
              {isRecommendingPrimarySkill
                ? "Loading suggested skills for this Primary Skill..."
                : primarySkill
                  ? "No predefined skills are available for this category. Add your own below."
                  : "Choose a Primary Skill above to see relevant skills."}
            </p>
          )}
          <label htmlFor="profile-skills" className={styles.fieldLabel}>
            Add another skill
          </label>
          <div className={styles.skillInputRow}>
            <input
              id="profile-skills"
              type="text"
              value={skillInput}
              onChange={(e) => setSkillInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddSkill();
                }
              }}
              onBlur={() => {
                if (skillInput.trim()) handleAddSkill();
              }}
              className={styles.textField}
              placeholder="Type a skill and press Enter"
              disabled={!primarySkill || secondarySkills.length >= MAX_EXPERT_SECONDARY_SKILLS}
            />
            <button
              type="button"
              className={styles.addBtn}
              onClick={handleAddSkill}
              disabled={
                !skillInput.trim()
                || !primarySkill
                || secondarySkills.length >= MAX_EXPERT_SECONDARY_SKILLS
              }
            >
              <Plus size={14} /> Add
            </button>
          </div>

          <ul className={styles.skillList}>
            {secondarySkills.map((skill) => (
              <li key={skill} className={styles.skillPill}>
                <span>{skill}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveSkill(skill)}
                  aria-label={`Remove ${skill}`}
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        </div>

          </>
        );
      case "experience":
        return (
          <>
              <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderLeft}>
            <div className={styles.sectionIconBox}>
              <Briefcase size={18} />
            </div>
            <div>
              <h2 className={styles.sectionTitle}>Work Experience & Background</h2>
              <p className={styles.sectionSubtitle}>
                Detailed track record of past leadership, consulting roles, and degrees.
              </p>
            </div>
          </div>
          <button
            type="button"
            className={`${styles.linkedinSyncBtn} ${linkedinConnected ? styles.linkedinSyncBtnDone : ""}`}
            onClick={handleLinkedinSync}
            disabled={isLinkedinSyncing}
          >
            <span className={styles.linkedinMark} aria-hidden="true">in</span>
            {isLinkedinSyncing
              ? "Syncing..."
              : linkedinConnected
                ? "LinkedIn Synced"
                : "Fetch With LinkedIn"}
          </button>
        </div>

        {linkedinError && <p className={styles.errorNote} role="alert">{linkedinError}</p>}

        {/* Employment Positions */}
        <div className={styles.fieldGroup}>
          <div className={styles.fieldLabelRow}>
            <label className={styles.fieldLabel}>
              Employment Positions ({employmentPositions.length})
            </label>
          </div>

          <div className={styles.itemCardList}>
            {employmentPositions.map((pos) => (
              <div key={pos.id} className={styles.itemCard}>
                <div className={styles.itemCardHeader}>
                  <h4 className={styles.itemCardTitle}>
                    {pos.jobTitle || "Job Title"} at {pos.company || "Company"}
                  </h4>
                  <button
                    type="button"
                    className={styles.deleteItemBtn}
                    onClick={() => setPositionToDelete(pos)}
                    title="Remove Position"
                    aria-label={`Delete ${pos.jobTitle || "work experience"}${pos.company ? ` at ${pos.company}` : ""}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <div className={styles.fieldRow}>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Job Title</label>
                    <input
                      type="text"
                      value={pos.jobTitle}
                      onChange={(e) => handleUpdatePosition(pos.id, { jobTitle: e.target.value })}
                      className={styles.textField}
                      placeholder="e.g. VP of Product"
                    />
                  </div>

                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Company / Organization</label>
                    <input
                      type="text"
                      value={pos.company}
                      onChange={(e) => handleUpdatePosition(pos.id, { company: e.target.value })}
                      className={styles.textField}
                      placeholder="e.g. Microsoft"
                    />
                  </div>
                </div>

                <div className={styles.fieldRow}>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Start Year</label>
                    <select
                      value={pos.startYear}
                      onChange={(e) => handleUpdatePosition(pos.id, { startYear: e.target.value })}
                      className={styles.selectField}
                    >
                      <option value="">Select Year</option>
                      {yearOptions.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>End Year</label>
                    <select
                      value={pos.endYear}
                      disabled={pos.currentlyWorking}
                      onChange={(e) => handleUpdatePosition(pos.id, { endYear: e.target.value })}
                      className={styles.selectField}
                    >
                      <option value="">{pos.currentlyWorking ? "Present" : "Select Year"}</option>
                      {yearOptions.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Responsibilities & Impact</label>
                  <textarea
                    value={pos.responsibilities}
                    onChange={(e) =>
                      handleUpdatePosition(pos.id, { responsibilities: e.target.value })
                    }
                    className={styles.textareaField}
                    rows={2}
                    placeholder="Key highlights and scope of work."
                  />
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            className={styles.addBtn}
            style={{ minHeight: 34, padding: "0 12px", alignSelf: "flex-end" }}
            onClick={handleAddPosition}
          >
            <Plus size={13} /> Add Position
          </button>
        </div>

        {/* Education Degrees */}
        <div className={styles.fieldGroup} style={{ marginTop: 12 }}>
          <div className={styles.fieldLabelRow}>
            <label className={styles.fieldLabel}>
              Education & Degrees ({educationDegrees.length})
            </label>
          </div>

          <div className={styles.itemCardList}>
            {educationDegrees.map((deg) => (
              <div key={deg.id} className={styles.itemCard}>
                <div className={styles.itemCardHeader}>
                  <h4 className={styles.itemCardTitle}>
                    {deg.degree || "Degree"} — {deg.institution || "Institution"}
                  </h4>
                  <button
                    type="button"
                    className={styles.deleteItemBtn}
                    onClick={() => setDegreeToDelete(deg)}
                    title="Remove Degree"
                    aria-label={`Delete ${deg.degree || "education record"}${deg.institution ? ` from ${deg.institution}` : ""}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <div className={styles.fieldRow}>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Degree / Certification</label>
                    <input
                      type="text"
                      value={deg.degree}
                      onChange={(e) => handleUpdateDegree(deg.id, { degree: e.target.value })}
                      className={styles.textField}
                      placeholder="e.g. Master of Science"
                    />
                  </div>

                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Institution</label>
                    <input
                      type="text"
                      value={deg.institution}
                      onChange={(e) => handleUpdateDegree(deg.id, { institution: e.target.value })}
                      className={styles.textField}
                      placeholder="e.g. IIT Delhi"
                    />
                  </div>
                </div>

                <div className={styles.fieldRow}>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Field of Study</label>
                    <input
                      type="text"
                      value={deg.fieldOfStudy}
                      onChange={(e) => handleUpdateDegree(deg.id, { fieldOfStudy: e.target.value })}
                      className={styles.textField}
                      placeholder="e.g. Computer Science"
                    />
                  </div>

                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Graduation Year</label>
                    <select
                      value={deg.graduationYear}
                      onChange={(e) =>
                        handleUpdateDegree(deg.id, { graduationYear: e.target.value })
                      }
                      className={styles.selectField}
                    >
                      <option value="">Select Year</option>
                      {yearOptions.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            className={styles.addBtn}
            style={{ minHeight: 34, padding: "0 12px", alignSelf: "flex-end" }}
            onClick={handleAddDegree}
          >
            <Plus size={13} /> Add Degree
          </button>
        </div>

          </>
        );
      case "profile":
        return (
          <>
              <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderLeft}>
            <div className={styles.sectionIconBox}>
              <User size={18} />
            </div>
            <div>
              <h2 className={styles.sectionTitle}>Profile Identity & Public Presence</h2>
              <p className={styles.sectionSubtitle}>
                Your core name, avatar, bio, and social presence visible to seekers.
              </p>
            </div>
          </div>
        </div>

        {/* Profile Photo */}
        <div className={styles.photoUploadContainer}>
          <label
            htmlFor="profile-photo-upload"
            className={styles.photoAvatarWrap}
            aria-label="Upload profile photo"
          >
            <span className={styles.photoAvatarInner}>
              {!profile.avatar ? <User size={40} aria-label="No profile photo uploaded" /> : isUploadedPhoto ? (
                <img src={profile.avatar} alt="" className={styles.photoAvatar} />
              ) : (
                <Image
                  src={profile.avatar}
                  alt=""
                  width={80}
                  height={80}
                  className={styles.photoAvatar}
                />
              )}
            </span>
            <span className={styles.photoPlusBtn} aria-hidden="true">
              <Plus size={14} />
            </span>
          </label>
          <input
            ref={fileInputRef}
            id="profile-photo-upload"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className={styles.hiddenFileInput}
            onChange={handlePhotoChange}
          />
          <div className={styles.photoUploadInfo}>
            <h3 className={styles.photoUploadTitle}>Headshot & Profile Picture</h3>
            <p className={`${styles.photoUploadDesc} ${photoError ? styles.photoUploadDescError : ""}`}>
              {photoError || "Professional headshot recommended. JPG, PNG or WEBP up to 5MB."}
            </p>
          </div>
        </div>

        {/* Name & Title */}
        <div className={styles.fieldRow}>
          <div className={styles.fieldGroup}>
            <label htmlFor="profile-name" className={styles.fieldLabel}>
              Full Name
            </label>
            <input
              id="profile-name"
              type="text"
              value={profile.name}
              onChange={(e) => updateProfile("name", e.target.value)}
              className={styles.textField}
              placeholder="e.g. Aditya Dhar"
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="profile-title" className={styles.fieldLabel}>
              Professional Title
            </label>
            <input
              id="profile-title"
              type="text"
              value={profile.role}
              onChange={(e) => updateProfile("role", e.target.value)}
              className={styles.textField}
              placeholder="e.g. Principal UX Strategy Lead"
            />
          </div>
        </div>

        <div className={styles.fieldRow}>
          <div className={styles.fieldGroup}>
            <label htmlFor="profile-email" className={styles.fieldLabel}>
              Email Address
            </label>
            <input
              id="profile-email"
              type="email"
              value={registeredEmail}
              className={styles.textField}
              autoComplete="email"
              readOnly
            />
          </div>
        </div>

        {/* Experience Level */}
        <div className={styles.fieldRow}>
          <div className={styles.fieldGroup}>
            <label htmlFor="profile-experience" className={styles.fieldLabel}>
              Experience Level
            </label>
            <select
              id="profile-experience"
              value={profile.experienceLevel}
              onChange={(e) =>
                updateProfile("experienceLevel", e.target.value as ExperienceLevel)
              }
              className={styles.selectField}
            >
              <option value="">Select experience level</option>
              {(Object.keys(EXPERIENCE_LABELS) as ExperienceLevel[]).map((level) => (
                <option key={level} value={level}>
                  {EXPERIENCE_LABELS[level]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Tagline */}
        <div className={styles.fieldGroup}>
          <div className={styles.fieldLabelRow}>
            <label htmlFor="profile-tagline" className={styles.fieldLabel}>
              Public Tagline / Hook
            </label>
            <span className={styles.charCounter}>
              {profile.tagLine.length}/{MAX_CHARS}
            </span>
          </div>
          <div className={styles.textareaWrapper}>
            <textarea
              id="profile-tagline"
              value={profile.tagLine}
              onChange={(e) =>
                updateProfile("tagLine", e.target.value.slice(0, MAX_CHARS))
              }
              className={`${styles.textareaField} ${styles.textareaWithInlineCounter}`}
              rows={2}
              placeholder="A short, catchy hook that appears on expert cards and search results."
            />
            <span className={styles.textareaCounterInline}>
              {profile.tagLine.length}/{MAX_CHARS}
            </span>
          </div>
        </div>

        {/* Brief Introduction / Bio */}
        <div className={styles.fieldGroup}>
          <div className={styles.fieldLabelRow}>
            <label htmlFor="profile-bio" className={styles.fieldLabel}>
              Brief Introduction & Bio
            </label>
            <span className={styles.charCounter}>
              {profile.bio.length}/{MAX_CHARS}
            </span>
          </div>
          <textarea
            id="profile-bio"
            value={profile.bio}
            onChange={(e) => updateProfile("bio", e.target.value.slice(0, MAX_CHARS))}
            className={styles.textareaField}
            rows={4}
            placeholder="Tell clients about your background, notable achievements, and how you help them win."
          />
          <button
            type="button"
            className={styles.aiBioBtn}
            onClick={handleAiBioAssist}
            disabled={isGeneratingBio || !profile.role.trim()}
          >
            {isGeneratingBio ? (
              <span className={styles.aiBioLoadingText}>Writing with AI...</span>
            ) : (
              <ShinyText
                text="AI Assisted Bio Writing"
                icon="sparkles"
                iconSize={14}
                speed={2.5}
                color="#E53B17"
                shineColor="#ffffff"
                disabled={!profile.role.trim()}
                className={styles.aiBioShinyText}
              />
            )}
          </button>
        </div>

        {/* Location & Languages */}
        <div className={styles.fieldRow}>
          <div className={styles.fieldGroup}>
            <label htmlFor="profile-location" className={styles.fieldLabel}>
              Location / City
            </label>
            <input
              id="profile-location"
              type="text"
              value={profile.location}
              onChange={(e) => updateProfile("location", e.target.value)}
              className={styles.textField}
              placeholder="Enter your city and country"
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="profile-languages" className={styles.fieldLabel}>
              Languages Spoken
            </label>
            <SmartSearchSelect
              id="profile-languages"
              value=""
              options={spokenLanguageOptions}
              onChange={(language) => {
                if (!profile.languages.some((item) => item.toLowerCase() === language.toLowerCase())) {
                  updateProfile("languages", [...profile.languages, language]);
                }
              }}
              customValueTransform={(language) => language}
              placeholder="Select or search spoken languages..."
              aria-label="Languages Spoken"
            />
            {profile.languages.length > 0 ? (
              <div className={styles.chipsGrid} aria-label="Selected spoken languages">
                {profile.languages.map((language) => (
                  <button
                    key={language}
                    type="button"
                    className={styles.selectableChip}
                    aria-label={`Remove ${language}`}
                    onClick={() =>
                      updateProfile(
                        "languages",
                        profile.languages.filter((item) => item !== language),
                      )
                    }
                  >
                    <span>{language}</span>
                    <X size={14} aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Social & Portfolio Links */}
        <div className={styles.fieldRow}>
          <div className={styles.fieldGroup}>
            <label htmlFor="profile-linkedin" className={styles.fieldLabel}>
              LinkedIn Profile
            </label>
            <input
              id="profile-linkedin"
              type="text"
              value={linkedin}
              onChange={(e) => {
                setLinkedin(e.target.value);
                setSaved(false);
              }}
              className={styles.textField}
              placeholder="linkedin.com/in/username"
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="profile-portfolio" className={styles.fieldLabel}>
              Portfolio / Website URL
            </label>
            <input
              id="profile-portfolio"
              type="text"
              value={portfolio}
              onChange={(e) => {
                setPortfolio(e.target.value);
                setSaved(false);
              }}
              className={styles.textField}
              placeholder="https://yourportfolio.com"
            />
          </div>
        </div>

          </>
        );
      case "credentials":
        return (
          <>
              <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderLeft}>
            <div className={styles.sectionIconBox}>
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 className={styles.sectionTitle}>Credentials & KYC Verification</h2>
              <p className={styles.sectionSubtitle}>
                Identity verification documents, KYC video verification, and professional certifications.
              </p>
            </div>
          </div>
        </div>

        {credentialsError && <p role="alert">{credentialsError}</p>}
        {kycError && <p role="alert">{kycError}</p>}
        {credentialsLoading && <p role="status">Loading credentials…</p>}
        {!credentialsLoading && !credentialsError && <div className={styles.kycGrid}>
          {/* Government ID */}
          <div className={styles.kycCard}>
            <div className={styles.kycCardHeader}>
              <span className={styles.kycTitle}>Government ID</span>
              <span className={kycStatus?.kyc?.status === "verified" ? styles.kycBadgeVerified : styles.kycDetailText}>
                {kycLoading ? "Loading verification…" : kycError ? "Verification unavailable" : kycStatus?.kyc?.status === "verified" ? "DigiLocker verified" : governmentId?.front ? "Uploaded" : "Not uploaded"}
              </span>
            </div>
            <p className={styles.kycDetailText}>
              <strong>Document:</strong> {String(kycStatus?.governmentId?.name || kycStatus?.governmentId?.type || governmentId?.type?.toUpperCase() || "No identity document available")}
            </p>
            {typeof kycStatus?.governmentId?.uri === "string" && (
              <p className={styles.kycDetailText}>
                <a href={kycStatus.governmentId.uri} target="_blank" rel="noreferrer">Open DigiLocker identity document</a>
              </p>
            )}
            <p className={styles.kycDetailText}>
              <strong>Files:</strong> {[governmentId?.front?.name, governmentId?.back?.name].filter(Boolean).join(" & ") || "No manually uploaded files"}
            </p>
            {[governmentId?.front, governmentId?.back].flatMap((document) => document ? [document] : []).map((document) => (
              <p key={document.name} className={styles.kycDetailText}>
                {document.name}{document.size ? ` (${document.size})` : ""}
                {document.url && <> · <a href={document.url} target="_blank" rel="noreferrer">Open document</a></>}
              </p>
            ))}
            {!kycLoading && !kycError && <p className={styles.kycDetailText}>
              <strong>DigiLocker status:</strong> {String(kycStatus?.kyc?.status || "Not started").replaceAll("_", " ")}
              {kycStatus?.sandbox ? " (Sandbox)" : ""}
            </p>}
            {Array.isArray(kycStatus?.kyc?.issuedDocuments) && kycStatus.kyc.issuedDocuments.map((document, index) => (
              <p key={index} className={styles.kycDetailText}>
                {String(document?.name || document?.description || document?.doctype || "Issued document")}
                {typeof document?.uri === "string" && <> · <a href={document.uri} target="_blank" rel="noreferrer">Open document</a></>}
              </p>
            ))}
            <div className={styles.kycPhotoList}>
              {([
                { pose: "left", photo: kycPhotos.left },
                { pose: "centre", photo: kycPhotos.centre },
                { pose: "right", photo: kycPhotos.right },
              ] as const).flatMap((entry) => typeof entry.photo === "string"
                ? [{ pose: entry.pose, photo: entry.photo }]
                : [])
                .map(({ pose, photo }) => (
                  <figure className={styles.kycPhotoItem} key={pose}>
                    <Image src={photo} alt={`KYC ${pose} photo`} width={160} height={120} unoptimized />
                    <figcaption>{pose === "centre" ? "Center" : pose}</figcaption>
                  </figure>
                ))}
            </div>
            {!kycPhotos.left && !kycPhotos.centre && !kycPhotos.right && (
              <p className={styles.kycDetailText}>No manual KYC photos saved.</p>
            )}
            {kycVideoUrl && (
              <p className={styles.kycDetailText}>
                <a href={kycVideoUrl} target="_blank" rel="noreferrer">Open KYC verification video</a>
              </p>
            )}
          </div>

          {/* Certificates */}
          <div className={styles.kycCard}>
            <div className={styles.kycCardHeader}>
              <span className={styles.kycTitle}>Certifications & Licenses</span>
              <span className={styles.kycBadgeVerified}>
                <Award size={12} /> {certificates.length} Submitted
              </span>
            </div>
            {certificates.map((cert) => (
              <p key={cert.id} className={styles.kycDetailText}>
                • <strong>{cert.name || cert.fileName}</strong> {cert.issuer ? `(${cert.issuer})` : ""}
                {cert.url && <> · <a href={cert.url} download={cert.fileName} target="_blank" rel="noreferrer">View file</a></>}
              </p>
            ))}
            {certificates.length === 0 && <p className={styles.kycDetailText}>No certifications added.</p>}
          </div>

          {/* Portfolio Samples */}
          <div className={styles.kycCard}>
            <div className={styles.kycCardHeader}>
              <span className={styles.kycTitle}>Work Samples & Artifacts</span>
              <span className={styles.kycBadgeVerified}>
                <FileText size={12} /> {portfolioSamples.length} Files
              </span>
            </div>
            {portfolioSamples.map((ps) => (
              <p key={ps.id} className={styles.kycDetailText}>
                • {ps.fileName} ({ps.fileSize})
                {ps.url && <> · <a href={ps.url} download={ps.fileName} target="_blank" rel="noreferrer">View file</a></>}
              </p>
            ))}
            {portfolioSamples.length === 0 && <p className={styles.kycDetailText}>No work samples uploaded.</p>}
          </div>
        </div>}

          </>
        );
      case "preferences":
        return (
          <>
              <div className={styles.sectionHeader}>
          <div className={styles.sectionHeaderLeft}>
            <div className={styles.sectionIconBox}>
              <DollarSign size={18} />
            </div>
            <div>
              <h2 className={styles.sectionTitle}>Consultation Formats & Pricing</h2>
              <p className={styles.sectionSubtitle}>
                Set your offered session formats, duration options, and session fee in ₹ (INR).
              </p>
            </div>
          </div>
        </div>

        {/* Formats Grid */}
        <div className={styles.formatsGrid}>
          {activeSessionTypes.map((st) => {
            const existingAlias = st.aliases.find(
              (a) => selectedFormats.includes(a) || formatPrices[a] !== undefined,
            );
            const formatKey =
              existingAlias ||
              (st.id === "text" && selectedFormats.includes("written") ? "written" : st.id);
            const fallbackDesc = CONSULTATION_FORMATS.find(
              (f) => f.id === formatKey || f.id === st.id || st.aliases.includes(f.id),
            )?.desc;
            const isEnabled = selectedFormats.includes(formatKey);
            return (
              <div
                key={st.id}
                className={`${styles.formatCard} ${isEnabled ? styles.formatCardActive : ""}`}
              >
                <div className={styles.formatCardTop}>
                  <h4 className={styles.formatTitle}>{st.name}</h4>
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onChange={() => handleToggleFormat(formatKey)}
                    aria-label={`Enable ${st.name}`}
                  />
                </div>
                <p className={styles.formatDesc}>{(st.description || fallbackDesc || "").replace(/\n/g, " ")}</p>

                {isEnabled && (
                  <div className={styles.formatPriceRow}>
                    <div className={styles.formatPriceInputWrap}>
                      <span className={styles.currencyPrefix}>₹</span>
                      <input
                        type="number"
                        value={formatPrices[formatKey] ?? "25"}
                        onChange={(e) => handlePriceChange(formatKey, e.target.value)}
                        className={styles.priceInput}
                        placeholder="0"
                        min="0"
                      />
                    </div>
                    <span className={styles.priceUnit}>/min</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Session Lengths */}
        <div className={styles.fieldGroup} style={{ marginTop: 12 }}>
          <label className={styles.fieldLabel}>Supported Session Lengths</label>
          <div className={styles.chipsGrid}>
            {SESSION_LENGTHS.map((len) => {
              const active = selectedLengths.includes(len.id);
              return (
                <button
                  key={len.id}
                  type="button"
                  onClick={() => handleToggleLength(len.id)}
                  className={`${styles.selectableChip} ${active ? styles.selectableChipActive : ""}`}
                >
                  <Clock size={13} /> {len.label}
                </button>
              );
            })}
          </div>
        </div>

          </>
        );
      case "audience":
        return (
          <>
           {/* Languages Consulted In */}
           <div className={styles.fieldGroup} style={{ marginTop: "24px" }}>
              <div className={styles.sectionHeader} style={{ marginTop: 0, paddingBottom: "8px" }}>
                <div className={styles.sectionHeaderLeft}>
                  <div className={styles.sectionIconBox}>
                    <Languages size={18} />
                  </div>
                  <div>
                    <h2 className={styles.sectionTitle} style={{ fontSize: "var(--type-h3-size)" }}>Languages Consulted In</h2>
                    <p className={styles.sectionSubtitle}>
                      Select the languages you are fluent in and comfortable consulting in.
                    </p>
                  </div>
                </div>
              </div>

              <label htmlFor="audience-languages-select" className={styles.fieldLabel}>
                Add Language
              </label>
              <SmartSearchSelect
                id="audience-languages-select"
                value=""
                options={spokenLanguageOptions}
                onChange={(language) => {
                  if (!profile.languages.some((item) => item.toLowerCase() === language.toLowerCase())) {
                    updateProfile("languages", [...profile.languages, language]);
                  }
                }}
                customValueTransform={(language) => language}
                placeholder="Select or search languages..."
                aria-label="Languages Consulted In"
              />

              {profile.languages.length > 0 && (
                <div className={styles.chipsGrid} style={{ marginTop: "10px" }} aria-label="Selected languages consulted in">
                  {profile.languages.map((language) => (
                    <button
                      key={language}
                      type="button"
                      className={styles.selectableChip}
                      aria-label={`Remove ${language}`}
                      onClick={() =>
                        updateProfile(
                          "languages",
                          profile.languages.filter((item) => item !== language),
                        )
                      }
                    >
                      <span>{language}</span>
                      <X size={14} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.sectionHeader}>
              <div className={styles.sectionHeaderLeft}>
                <div className={styles.sectionIconBox}>
                  <Users size={18} />
                </div>
                <div>
                  <h2 className={styles.sectionTitle}>Target Client Audience</h2>
                  <p className={styles.sectionSubtitle}>
                    Select the types of clients and organizational tiers you specialize in advising.
                  </p>
                </div>
              </div>
            </div>

            <div className={styles.chipsGrid}>
              {AUDIENCE_OPTIONS.map((aud) => {
                const active = selectedAudiences.includes(aud.id);
                return (
                  <button
                    key={aud.id}
                    type="button"
                    onClick={() => handleToggleAudience(aud.id)}
                    className={`${styles.selectableChip} ${active ? styles.selectableChipActive : ""}`}
                  >
                    <CheckCircle2 size={14} />
                    <span>
                      <strong>{aud.label}</strong> — {aud.desc}
                    </span>
                  </button>
                );
              })}
            </div>

           
           
          </>
        );
      case "availability":
        return (
          <WeeklySchedulePanel
            bare
            disabled={isFrozen}
            initialTimezone={timezone}
            initialSlots={availabilitySlots}
            onScheduleChange={(schedule) => {
              setTimezone(schedule.timezone);
              setAvailabilitySlots(schedule.slots);
              setSaved(false);
            }}
            onSaved={() => {
              handleSaveClarificationSection("availability");
            }}
          />
        );
      default:
        return null;
    }
  };

  const renderClarificationAccordion = (
    item: (typeof clarificationSections)[number],
    index: number
  ) => {
    const isOpen = openClarificationId === item.id;

    return (
      <div
        key={item.id}
        id={`clarification-${item.id}`}
        className={`${styles.clarificationCard} ${isOpen ? styles.clarificationCardOpen : ""}`}
      >
        <div
          className={styles.clarificationHeader}
          onClick={() => toggleClarificationSection(item.id)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggleClarificationSection(item.id);
            }
          }}
          aria-expanded={isOpen}
        >
          <div className={styles.clarificationHeaderLeft}>
            <div className={styles.clarificationIndexPill}>
              <span className={styles.markDot} />
              <span>{item.numPill}</span>
            </div>
            <div className={styles.clarificationDashedRule} />
            <div className={styles.clarificationHeaderTitle} title={`${item.displayName}: ${item.note}`}>
              <strong>{item.displayName}:</strong> {item.note}
            </div>
          </div>
          <div className={styles.clarificationHeaderRight}>
            <div
              className={`${styles.clarificationToggleBtn} ${
                isOpen ? styles.clarificationToggleBtnOpen : ""
              }`}
              aria-hidden="true"
            >
              <Plus size={16} />
            </div>
          </div>
        </div>

        <div className={`${styles.clarificationCollapse} ${isOpen ? styles.clarificationCollapseOpen : ""}`}>
          <div className={styles.clarificationCollapseInner}>
            <div className={styles.clarificationBody}>
              {renderSectionContent(item.id, false)}
              <div className={styles.sectionFooterSave}>
                {saveError && activeSavingSectionId === item.id && (
                  <div className={styles.sectionErrorNote}>
                    <AlertCircle size={14} /> {saveError}
                  </div>
                )}
                <button
                  type="button"
                  className={`${styles.sectionSaveBtn} ${
                    savedSectionId === item.id || (saved && !savedSectionId)
                      ? styles.sectionSaveBtnSaved
                      : ""
                  }`}
                  onClick={() => handleSaveClarificationSection(item.id)}
                  disabled={isSaving || !isExpertProfileValid(profile)}
                >
                  {savedSectionId === item.id || (saved && !savedSectionId) ? (
                    <>
                      <Check size={14} /> <span>Saved</span>
                    </>
                  ) : activeSavingSectionId === item.id && isSaving ? (
                    <span>Saving…</span>
                  ) : (
                    <>
                      <Check size={14} /> <span>Save Changes</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderFrozenCard = (item: (typeof ALL_PROFILE_SECTIONS)[number]) => {
    const Icon = item.icon;
    return (
      <div key={item.id} id={`${item.id}-section`} className={styles.frozenSectionCard}>
        <div className={styles.frozenHeader}>
          <div className={styles.frozenHeaderLeft}>
            <div className={styles.frozenIconBox}>
              <Icon size={18} />
            </div>
            <div>
              <h3 className={styles.frozenTitle}>{item.title}</h3>
              <p className={styles.frozenSubtitle}>{item.subtitle}</p>
            </div>
          </div>
        </div>
        <fieldset disabled className={styles.frozenFieldset}>
          {renderSectionContent(item.id, true)}
        </fieldset>
      </div>
    );
  };

  if (credentialsLoading) return <div className={styles.editor} role="status">Loading your profile…</div>;
  if (credentialsError) return <div className={styles.editor} role="alert">{credentialsError}</div>;

  return (
    <div className={styles.editor}>
      {/* ----------------------------------------------------
          TOP ACTION BAR & REVIEW SHORTCUT
      ---------------------------------------------------- */}
      <div className={styles.topActionBar}>
        <div className={styles.topActionMeta}>
          <span className={styles.statusBadge}>
            <ShieldCheck size={14} /> {reviewStatus === "approved" ? "Approved Expert" : `Review status: ${reviewStatus.replaceAll("_", " ")}`}
          </span>
          <span className={styles.appIdBadge}>
            <Award size={13} /> {appId || "Not submitted"}
          </span>
        </div>

        <div className={styles.topButtonsGroup}>
          <span className={styles.lockedPill}>
            <Lock size={13} />
            <span>
              {reviewStatus === "approved"
                ? "Profile Active"
                : isClarificationActive
                ? "Clarification Required"
                : reviewStatus === "rejected"
                ? "Application Rejected"
                : "Profile Locked (In Review)"}
            </span>
          </span>
        </div>
      </div>

      {saveError && (
        <div className={styles.errorNote}>
          <AlertCircle size={15} /> {saveError}
        </div>
      )}

      {/* ----------------------------------------------------
          CLARIFICATION ALERT BANNER (IMAGE 1) OR SUCCESS BANNER
      ---------------------------------------------------- */}
      {isClarificationActive ? (
        <div className={styles.clarificationAlertContainer}>
          <div className={styles.clarificationAlertHeader}>
            <div className={styles.clarificationAlertHeaderLeft}>
              <AlertCircle size={22} className={styles.clarificationAlertIcon} />
              <div className={styles.clarificationAlertContent}>
                <h3 className={styles.clarificationAlertTitle}>Action Required: Review Team Requested Clarification</h3>
                <p className={styles.clarificationAlertDesc}>
                  Please review and update the information for the sections below. Once you click &quot;Save Changes&quot;, the review team will be notified with your updates.
                </p>
              </div>
            </div>

            <div className={styles.updateForReviewWrapper}>
              <button
                type="button"
                className={styles.updateForReviewBtn}
                disabled={!allClarificationsResolved || isSubmittingReview}
                onClick={handleUpdateForReview}
                title={!allClarificationsResolved ? "Save all clarification sections to submit for review" : "Submit all updates to review team"}
              >
                <Sparkles size={16} />
                <span>{isSubmittingReview ? "Submitting…" : "Update for Review"}</span>
              </button>
              {!allClarificationsResolved && (
                <span className={styles.updateForReviewHint}>
                  Save all clarification sections to submit
                </span>
              )}
            </div>
          </div>
          <div className={styles.clarificationAccordionsList}>
            {clarificationSections.map((item, index) => renderClarificationAccordion(item, index))}
          </div>
        </div>
      ) : isSubmittedForReview ? (
        <div className={styles.submittedSuccessBanner}>
          <CheckCircle2 size={18} />
          <span>Your updates have been submitted to the review team. Your profile is currently under review and locked from editing.</span>
        </div>
      ) : null}

      <div className={styles.accordionContainer}>
        {isClarificationActive ? (
          /* Render approved sections below the alert box as frozen cards without edit access (Image 2) */
          approvedSections.map((item) => renderFrozenCard(item))
        ) : (
          /* When there are no sections for clarification, the entire profile page is frozen without edit access */
          ALL_PROFILE_SECTIONS.map((item) => renderFrozenCard(item))
        )}

        <ConfirmModal
        isOpen={Boolean(positionToDelete)}
        onClose={() => setPositionToDelete(null)}
        onConfirm={confirmRemovePosition}
        title="Delete work experience?"
        message={
          positionToDelete
            ? `Remove ${positionToDelete.jobTitle || "this position"}${positionToDelete.company ? ` at ${positionToDelete.company}` : ""} from your profile?`
            : "Remove this position from your profile?"
        }
        confirmText="Delete"
        cancelText="Keep"
        variant="danger"
      />

      <ConfirmModal
        isOpen={Boolean(degreeToDelete)}
        onClose={() => setDegreeToDelete(null)}
        onConfirm={confirmRemoveDegree}
        title="Delete education record?"
        message={
          degreeToDelete
            ? `Remove ${degreeToDelete.degree || "this education record"}${degreeToDelete.institution ? ` from ${degreeToDelete.institution}` : ""} from your profile?`
            : "Remove this education record from your profile?"
        }
        confirmText="Delete"
        cancelText="Keep"
        variant="danger"
      />


      </div>

      {isSampleAnswersEligible && (
        <ExpertSampleAnswersSection onSummaryChange={setSampleAnswersSummary} />
      )}

      {/* ----------------------------------------------------
          BOTTOM ACTIONS
      ---------------------------------------------------- */}
      <div className={styles.actions}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {isClarificationActive && (
            <PrimaryButton
              type="button"
              label={
                saved ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                    <Check size={16} /> Changes Saved
                  </span>
                ) : (
                  "Save Profile Updates"
                )
              }
              variant={saved ? "light" : "orange"}
              disabled={!isExpertProfileValid(profile) || isSaving}
              staticLabel={true}
              onClick={() => handleSaveAll()}
            />
          )}
          {saved && (
            <span className={styles.savedNote}>
              <CheckCircle2 size={16} /> All profile and onboarding changes are published.
            </span>
          )}
          {!isClarificationActive && (
            <span className={styles.savedNote}>
              <CheckCircle2 size={16} /> Profile information is verified and frozen without edit access.
            </span>
          )}
        </div>

        <Link
          href={publicProfileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.viewPublicBtn}
        >
          <ExternalLink size={15} /> View Public Profile
        </Link>
      </div>
    </div>
  );
}
