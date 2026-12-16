"use client";

import Link from "next/link";
import { Bookmark, ChevronDown, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import ExpertCard from "../ui/ExpertCard";
import HeroLines from "../ui/HeroLines";
import ExpertFilterSection from "./ExpertFilterSection";
import PriceFilterSection from "./PriceFilterSection";

export type ExpertFilterKey =
  | "topic"
  | "sessionType"
  | "language"
  | "rating"
  | "price"
  | "availability";
import Breadcrumbs from "@/components/ui/Breadcrumbs";
import {
  getPublicExperts,
  getSeekerDiscoverExperts,
  getSeekerToken,
  type PublicExpertsQueryParams,
} from "@/lib/api";
import {
  SEEKER_PRESET_LANGUAGES,
  getSeekerCategoryLabel,
} from "@/lib/seekerCategories";
import { fetchActiveCategories, type CategoryRecord } from "@/lib/categoriesApi";
import { fetchActiveSessionTypes, type SessionTypeRecord } from "@/lib/sessionTypesApi";
import {
  DISCOVER_ABSOLUTE_MAX_PRICE,
  DISCOVER_ABSOLUTE_MIN_PRICE,
  areFiltersEqualToPreselect,
  deriveSeekerDiscoverPreselect,
  type SeekerDiscoverPreselect,
} from "@/lib/seekerDiscoverPreselect";
import { fetchSeekerProfileData } from "@/lib/seekerProfileApi";
import {
  availabilityFilters,
  expertiseTags,
  featuredExperts,
  getAvailableLanguages,
  matchesAvailabilityFilter,
  matchesRatingFilter,
  ratingFilters,
  type AvailabilityFilterId,
  type Expert as ExpertType,
  type ExpertiseTag,
  type RatingFilterId,
} from "@/lib/experts";
import { useBookmarks } from "@/lib/useBookmarks";
import styles from "./Expert.module.css";

const ABSOLUTE_MIN_PRICE = DISCOVER_ABSOLUTE_MIN_PRICE;
const ABSOLUTE_MAX_PRICE = DISCOVER_ABSOLUTE_MAX_PRICE;

const publicTopicOptions = expertiseTags.map((tag) => ({ value: tag, label: tag }));
const ratingOptions = ratingFilters.map((filter) => ({
  value: filter.id,
  label: filter.label,
}));
const availabilityOptions = availabilityFilters.map((filter) => ({
  value: filter.id,
  label: filter.label,
}));

type AppliedFilter = {
  key: ExpertFilterKey;
  value: string;
  label: string;
};

function toggleSelection<T extends string>(values: T[], value: T): T[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}

function getOptionLabel(key: ExpertFilterKey, value: string, seeker = false): string {
  switch (key) {
    case "topic":
      return seeker ? getSeekerCategoryLabel(value) : value;
    case "language":
      return value;
    case "rating":
      return ratingFilters.find((filter) => filter.id === value)?.label ?? value;
    case "availability":
      return availabilityFilters.find((filter) => filter.id === value)?.label ?? value;
    default:
      return value;
  }
}

export type SortOption =
  | "popularity"
  | "price-asc"
  | "price-desc"
  | "alphabetical"
  | "saving-desc";

const sortOptions: { value: SortOption; label: string }[] = [
  { value: "popularity", label: "Popularity" },
  { value: "price-asc", label: "Price (Low to High)" },
  { value: "price-desc", label: "Price (High to Low)" },
  { value: "alphabetical", label: "Alphabetical" },
  { value: "saving-desc", label: "Saving (High to Low)" },
];

const matchScore = (text: string, query: string): number => {
  const t = text.toLowerCase();
  const q = query.toLowerCase();
  if (t.startsWith(q)) return 2; // prefix match
  if (t.includes(q)) return 1; // substring match
  return 0; // no match
};

function renderHighlightedText(text: string, highlight: string) {
  if (!highlight.trim()) return <span>{text}</span>;
  const parts = text.split(
    new RegExp(`(${highlight.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, "\\$&")})`, "gi")
  );
  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === highlight.trim().toLowerCase() ? (
          <strong key={index} style={{ fontWeight: 700, color: "var(--ink)" }}>
            {part}
          </strong>
        ) : (
          <span key={index}>{part}</span>
        )
      )}
    </>
  );
}

export default function Expert({
  seeker = false,
  showBreadcrumb = false,
}: {
  seeker?: boolean;
  showBreadcrumb?: boolean;
}) {
  const [shouldShowBreadcrumb, setShouldShowBreadcrumb] = useState(showBreadcrumb);
  const { bookmarkedExperts, toggleBookmark } = useBookmarks();
  const [selectedTopics, setSelectedTopics] = useState<ExpertiseTag[]>([]);
  const [selectedSessionTypes, setSelectedSessionTypes] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    const raw = new URLSearchParams(window.location.search).get("sessionType") || "";
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  });
  const [activeSessionTypes, setActiveSessionTypes] = useState<SessionTypeRecord[] | null>(null);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  const [selectedRatings, setSelectedRatings] = useState<RatingFilterId[]>([]);
  const [priceRange, setPriceRange] = useState<[number, number]>([
    ABSOLUTE_MIN_PRICE,
    ABSOLUTE_MAX_PRICE,
  ]);
  const [selectedAvailabilities, setSelectedAvailabilities] = useState<AvailabilityFilterId[]>(
    []
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("popularity");
  const [isSortOpen, setIsSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const searchFieldRef = useRef<HTMLDivElement>(null);

  // Click outside listener for SortSelect dropdown
  useEffect(() => {
    if (!isSortOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (sortRef.current && !sortRef.current.contains(event.target as Node)) {
        setIsSortOpen(false);
      }
    };
    document.addEventListener("click", handleOutsideClick);
    return () => document.removeEventListener("click", handleOutsideClick);
  }, [isSortOpen]);

  // Click outside listener for Search suggestions dropdown
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        searchFieldRef.current &&
        !searchFieldRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const normalizedSearchQuery = searchQuery.trim().toLowerCase();

  const [isPreselectReady, setIsPreselectReady] = useState(!seeker);
  const [isPreselectBannerActive, setIsPreselectBannerActive] = useState(false);
  const [isUsingFallbackList, setIsUsingFallbackList] = useState(false);
  const [apiLanguages, setApiLanguages] = useState<string[]>([]);
  const [activeCategories, setActiveCategories] = useState<CategoryRecord[] | null>(null);
  const activeCategoriesRef = useRef<CategoryRecord[] | null>(null);
  const preselectRef = useRef<SeekerDiscoverPreselect | null>(null);

  useEffect(() => {
    let active = true;
    fetchActiveCategories().then((cats) => {
      if (!active) return;
      activeCategoriesRef.current = cats;
      setActiveCategories(cats);
      if (seeker) {
        setSelectedTopics((prev) => {
          if (prev.length === 0) return prev;
          const next = prev
            .map((val) => {
              const lower = String(val).trim().toLowerCase();
              const match = cats.find(
                (c) => c.id.toLowerCase() === lower || c.name.toLowerCase() === lower,
              );
              return match ? (match.id as ExpertiseTag) : null;
            })
            .filter((v): v is ExpertiseTag => Boolean(v));
          const deduped = [...new Set(next)];
          return deduped.length === prev.length && deduped.every((v, i) => v === prev[i])
            ? prev
            : deduped;
        });
      }
    });
    fetchActiveSessionTypes({ onlySupported: true })
      .then((types) => {
        if (!active) return;
        setActiveSessionTypes(types);
        setSelectedSessionTypes((prev) => {
          if (prev.length === 0) return prev;
          const next = prev
            .map((val) => {
              const lower = String(val).trim().toLowerCase();
              const match = types.find(
                (t) =>
                  t.id.toLowerCase() === lower ||
                  t.name.toLowerCase() === lower ||
                  t.aliases.some((a) => a.toLowerCase() === lower),
              );
              return match ? match.id : null;
            })
            .filter((v): v is string => Boolean(v));
          return Array.from(new Set(next));
        });
      })
      .catch(() => {
        if (active) setActiveSessionTypes([]);
      });
    return () => {
      active = false;
    };
  }, [seeker]);

  const effectiveSelectedTopics = useMemo(() => {
    if (!seeker || !activeCategories) return selectedTopics;
    const next = selectedTopics
      .map((val) => {
        const lower = String(val).trim().toLowerCase();
        const match = activeCategories.find(
          (c) => c.id.toLowerCase() === lower || c.name.toLowerCase() === lower,
        );
        return match ? (match.id as ExpertiseTag) : null;
      })
      .filter((v): v is ExpertiseTag => Boolean(v));
    return [...new Set(next)];
  }, [seeker, activeCategories, selectedTopics]);

  const staticLanguages = useMemo(
    () => getAvailableLanguages(featuredExperts),
    [],
  );

  const availableLanguages = useMemo(() => {
    if (!seeker) return staticLanguages;
    const merged = new Map<string, string>();
    for (const lang of [...staticLanguages, ...SEEKER_PRESET_LANGUAGES, ...apiLanguages]) {
      const trimmed = String(lang || "").trim();
      if (trimmed && !merged.has(trimmed.toLowerCase())) {
        merged.set(trimmed.toLowerCase(), trimmed);
      }
    }
    return [...merged.values()].sort((a, b) => a.localeCompare(b));
  }, [seeker, staticLanguages, apiLanguages]);

  const seekerTopicOptions = useMemo(() => {
    if (!activeCategories) return [];
    return activeCategories.map((cat) => ({
      value: cat.id,
      label: cat.name,
    }));
  }, [activeCategories]);

  const effectiveSelectedSessionTypes = useMemo(() => {
    if (!activeSessionTypes) return selectedSessionTypes;
    const activeIds = new Set(activeSessionTypes.map((st) => st.id));
    return selectedSessionTypes.filter((id) => activeIds.has(id));
  }, [activeSessionTypes, selectedSessionTypes]);

  const sessionTypeOptions = useMemo(() => {
    if (!activeSessionTypes) return [];
    return activeSessionTypes.map((st) => ({
      value: st.id,
      label: st.name,
    }));
  }, [activeSessionTypes]);

  const topicOptions = seeker ? seekerTopicOptions : publicTopicOptions;

  const languageOptions = useMemo(
    () => availableLanguages.map((language) => ({ value: language, label: language })),
    [availableLanguages]
  );

  const suggestions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return [];

    const results: { type: "name" | "category" | "language"; text: string; score: number }[] = [];

    // Names
    featuredExperts.forEach((expert) => {
      const score = matchScore(expert.name, query);
      if (score > 0) {
        results.push({ type: "name", text: expert.name, score });
      }
    });

    // Categories
    const categorySuggestionLabels = activeCategories
      ? activeCategories.map((c) => c.name)
      : expertiseTags;
    categorySuggestionLabels.forEach((topic) => {
      const score = matchScore(topic, query);
      if (score > 0) {
        results.push({ type: "category", text: topic, score });
      }
    });

    // Languages
    availableLanguages.forEach((lang) => {
      const score = matchScore(lang, query);
      if (score > 0) {
        results.push({ type: "language", text: lang, score });
      }
    });

    // Sort by score desc, then alphabetically by text
    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.text.localeCompare(b.text);
    });

    return results.slice(0, 8).map((r) => ({
      ...r,
      key: `${r.type}-${r.text}`,
    }));
  }, [searchQuery, availableLanguages, activeCategories]);

  const selectSuggestion = (suggestion: { text: string }) => {
    clearPreselectBanner();
    setSearchQuery(suggestion.text);
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || suggestions.length === 0) return;

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1 >= suggestions.length ? 0 : prev + 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 < 0 ? suggestions.length - 1 : prev - 1));
        break;
      case "Enter":
        if (activeIndex >= 0 && activeIndex < suggestions.length) {
          event.preventDefault();
          selectSuggestion(suggestions[activeIndex]);
        }
        break;
      case "Escape":
        event.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
        break;
    }
  };

  const appliedFilters = useMemo(() => {
    const items: AppliedFilter[] = [];

    effectiveSelectedTopics.forEach((value) => {
      const activeMatch = activeCategories?.find(
        (c) => c.id === value || c.name.toLowerCase() === value.toLowerCase(),
      );
      items.push({
        key: "topic",
        value,
        label: activeMatch ? activeMatch.name : getOptionLabel("topic", value, seeker),
      });
    });
    effectiveSelectedSessionTypes.forEach((value) => {
      const activeMatch = activeSessionTypes?.find((st) => st.id === value);
      items.push({
        key: "sessionType",
        value,
        label: activeMatch ? activeMatch.name : value,
      });
    });
    selectedLanguages.forEach((value) => {
      items.push({ key: "language", value, label: getOptionLabel("language", value, seeker) });
    });
    selectedRatings.forEach((value) => {
      items.push({ key: "rating", value, label: getOptionLabel("rating", value, seeker) });
    });
    if (priceRange[0] > ABSOLUTE_MIN_PRICE || priceRange[1] < ABSOLUTE_MAX_PRICE) {
      items.push({
        key: "price",
        value: `${priceRange[0]}-${priceRange[1]}`,
        label: `₹${priceRange[0].toLocaleString("en-IN")} – ₹${priceRange[1].toLocaleString("en-IN")}`,
      });
    }
    selectedAvailabilities.forEach((value) => {
      items.push({ key: "availability", value, label: getOptionLabel("availability", value, seeker) });
    });

    return items;
  }, [
    effectiveSelectedTopics,
    effectiveSelectedSessionTypes,
    selectedLanguages,
    selectedRatings,
    priceRange,
    selectedAvailabilities,
    seeker,
    activeCategories,
    activeSessionTypes,
  ]);

  const filteredExperts = useMemo(() => {
    const matchesFilters = (expert: (typeof featuredExperts)[number]) => {
      if (normalizedSearchQuery) {
        const searchableText = [
          expert.name,
          expert.role,
          expert.desc,
          expert.bio,
          expert.category,
          ...expert.topics,
          ...expert.languages,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        if (!searchableText.includes(normalizedSearchQuery)) {
          return false;
        }
      }

      if (
        effectiveSelectedTopics.length > 0 &&
        !effectiveSelectedTopics.some((topic) => expert.topics.includes(topic))
      ) {
        return false;
      }

      if (
        selectedLanguages.length > 0 &&
        !selectedLanguages.some((language) => expert.languages.includes(language))
      ) {
        return false;
      }

      if (
        selectedRatings.length > 0 &&
        !selectedRatings.some((rating) => matchesRatingFilter(expert, rating))
      ) {
        return false;
      }

      if (expert.price < priceRange[0] || expert.price > priceRange[1]) {
        return false;
      }

      if (
        selectedAvailabilities.length > 0 &&
        !selectedAvailabilities.some((availability) =>
          matchesAvailabilityFilter(expert, availability)
        )
      ) {
        return false;
      }

      return true;
    };

    const results = featuredExperts.filter(
      (expert) => bookmarkedExperts.has(expert.name) || matchesFilters(expert)
    );

    return [...results].sort((a, b) => {
      switch (sortBy) {
        case "price-asc":
          return a.price - b.price;
        case "price-desc":
          return b.price - a.price;
        case "alphabetical":
          return a.name.localeCompare(b.name);
        case "saving-desc":
          return a.price - b.price;
        case "popularity":
        default:
          if (b.rating !== a.rating) {
            return b.rating - a.rating;
          }
          return (b.reviewsCount || 0) - (a.reviewsCount || 0);
      }
    });
  }, [
    normalizedSearchQuery,
    effectiveSelectedTopics,
    selectedLanguages,
    selectedRatings,
    priceRange,
    selectedAvailabilities,
    bookmarkedExperts,
    sortBy,
  ]);

  // API & Infinite Scroll state
  const [apiExperts, setApiExperts] = useState<ExpertType[]>([]);
  const [fallbackSuggestions, setFallbackSuggestions] = useState<ExpertType[]>([]);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [usingApi, setUsingApi] = useState(true);
  const observerTargetRef = useRef<HTMLDivElement>(null);

  // Reset page & list when filters or search change
  useEffect(() => {
    setPage(1);
    setApiExperts([]);
    setHasNextPage(true);
  }, [
    searchQuery,
    effectiveSelectedTopics,
    effectiveSelectedSessionTypes,
    selectedLanguages,
    selectedRatings,
    priceRange,
    selectedAvailabilities,
    sortBy,
  ]);

  // Preselect onboarding filters for logged-in seekers before first fetch
  useEffect(() => {
    if (!seeker) return;

    let cancelled = false;
    const urlParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
    const urlCategory = urlParams?.get("category")?.trim() || "";

    const baseLangPool = [
      ...getAvailableLanguages(featuredExperts),
      ...SEEKER_PRESET_LANGUAGES,
    ];

    const token = getSeekerToken();
    const profilePromise = token
      ? Promise.race([
          fetchSeekerProfileData(),
          new Promise<null>((resolve) => {
            setTimeout(() => resolve(null), 3000);
          }),
        ])
      : Promise.resolve(null);

    void profilePromise
      .then((profile) => {
        if (cancelled || !profile) return;

        const preselect = deriveSeekerDiscoverPreselect(
          {
            category: urlCategory ? undefined : profile.category,
            selectedLanguages: profile.selectedLanguages,
            selectedBudget: profile.selectedBudget,
          },
          baseLangPool,
        );

        const hasAnyPreselect =
          preselect.categories.length > 0 ||
          preselect.languages.length > 0 ||
          preselect.priceRange[1] < ABSOLUTE_MAX_PRICE;

        if (hasAnyPreselect) {
          preselectRef.current = preselect;
          if (preselect.categories.length > 0) {
            setSelectedTopics(() => {
              const incoming = preselect.categories as ExpertiseTag[];
              const currentActive = activeCategoriesRef.current;
              if (!currentActive) return incoming;
              const valid = incoming
                .map((val) => {
                  const lower = String(val).trim().toLowerCase();
                  const match = currentActive.find(
                    (c) => c.id.toLowerCase() === lower || c.name.toLowerCase() === lower,
                  );
                  return match ? (match.id as ExpertiseTag) : null;
                })
                .filter((v): v is ExpertiseTag => Boolean(v));
              return [...new Set(valid)];
            });
          }
          if (preselect.languages.length > 0) {
            setSelectedLanguages(preselect.languages);
          }
          if (preselect.priceRange[1] < ABSOLUTE_MAX_PRICE) {
            setPriceRange(preselect.priceRange);
          }
          setIsPreselectBannerActive(true);
        }
      })
      .catch(() => {
        // Proceed unfiltered on profile fetch failure
      })
      .finally(() => {
        if (!cancelled) {
          setIsPreselectReady(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [seeker]);

  // Fetch data from API (/api/public/experts or /api/seeker/discover)
  useEffect(() => {
    if (!isPreselectReady || (seeker && activeCategories === null)) return;
    let isCancelled = false;

    async function fetchExpertsData() {
      if (page === 1) {
        setIsLoading(true);
        setFallbackSuggestions([]);
        setIsUsingFallbackList(false);
      } else {
        setIsLoadingMore(true);
      }

      try {
        const queryParams: PublicExpertsQueryParams = {
          page,
          limit: 12,
          search: searchQuery.trim() || undefined,
          category: effectiveSelectedTopics.length > 0 ? effectiveSelectedTopics.join(",") : undefined,
          sessionType: effectiveSelectedSessionTypes.length > 0 ? effectiveSelectedSessionTypes.join(",") : undefined,
          topics: effectiveSelectedTopics.length > 0 ? effectiveSelectedTopics : undefined,
          languages: selectedLanguages.length > 0 ? selectedLanguages : undefined,
          ratings: selectedRatings.length > 0 ? selectedRatings : undefined,
          minPrice: priceRange[0] > ABSOLUTE_MIN_PRICE ? priceRange[0] : undefined,
          maxPrice: priceRange[1] < ABSOLUTE_MAX_PRICE ? priceRange[1] : undefined,
          availability: selectedAvailabilities.length > 0 ? selectedAvailabilities.join(",") : undefined,
          sortBy,
        };

        const res = seeker
          ? await getSeekerDiscoverExperts(queryParams)
          : await getPublicExperts(queryParams);
        if (isCancelled) return;

        setUsingApi(true);
        if (seeker && Array.isArray(res.filters?.languages) && res.filters.languages.length > 0) {
          setApiLanguages(res.filters.languages);
        }

        if (res.experts && res.experts.length > 0) {
          setFallbackSuggestions([]);
          setIsUsingFallbackList(false);
          setApiExperts((prev) => {
            if (page === 1) return res.experts;
            const existingIds = new Set(prev.map((item) => item.id || item.name));
            const newItems = res.experts.filter((item) => !existingIds.has(item.id || item.name));
            return [...prev, ...newItems];
          });
          setHasNextPage(res.pagination.hasNextPage);
        } else if (
          seeker &&
          page === 1 &&
          preselectRef.current !== null &&
          areFiltersEqualToPreselect(
            {
              selectedTopics: effectiveSelectedTopics,
              selectedLanguages,
              selectedRatings,
              priceRange,
              selectedAvailabilities,
              searchQuery,
            },
            preselectRef.current,
          )
        ) {
          const fallbackRes = await getSeekerDiscoverExperts({
            page: 1,
            limit: 12,
            sortBy,
          });
          if (isCancelled) return;
          setApiExperts(fallbackRes.experts || []);
          setHasNextPage(Boolean(fallbackRes.pagination?.hasNextPage));
          setIsUsingFallbackList(true);
          setFallbackSuggestions([]);
        } else {
          if (page === 1) {
            setApiExperts([]);
            setFallbackSuggestions(!seeker ? (res.suggestions || []) : []);
          }
          setIsUsingFallbackList(false);
          setHasNextPage(false);
        }
      } catch (err) {
        if (isCancelled) return;
        setUsingApi(false);
        if (page === 1) {
          setFallbackSuggestions([]);
          setIsUsingFallbackList(false);
          setApiExperts(filteredExperts);
        }
        setHasNextPage(false);
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    }

    fetchExpertsData();

    return () => {
      isCancelled = true;
    };
  }, [
    isPreselectReady,
    activeCategories,
    seeker,
    page,
    searchQuery,
    effectiveSelectedTopics,
    selectedLanguages,
    selectedRatings,
    priceRange,
    selectedAvailabilities,
    sortBy,
    filteredExperts,
  ]);

  // Infinite Scroll Trigger via IntersectionObserver
  useEffect(() => {
    const sentinel = observerTargetRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasNextPage && !isLoading && !isLoadingMore) {
          setPage((prevPage) => prevPage + 1);
        }
      },
      { threshold: 0.1, rootMargin: "200px" }
    );

    observer.observe(sentinel);
    return () => {
      observer.unobserve(sentinel);
    };
  }, [hasNextPage, isLoading, isLoadingMore]);

  const displayedExpertsList = usingApi ? apiExperts : filteredExperts;
  const displayedFallbackSuggestions = !seeker && usingApi ? fallbackSuggestions : [];

  const clearPreselectBanner = () => {
    setIsPreselectBannerActive(false);
    setIsUsingFallbackList(false);
  };

  const removeAppliedFilter = (key: ExpertFilterKey, value: string) => {
    clearPreselectBanner();
    switch (key) {
      case "topic":
        setSelectedTopics((current) => current.filter((item) => item !== value));
        break;
      case "language":
        setSelectedLanguages((current) => current.filter((item) => item !== value));
        break;
      case "rating":
        setSelectedRatings((current) => current.filter((item) => item !== value));
        break;
      case "sessionType":
        setSelectedSessionTypes((current) => current.filter((item) => item !== value));
        break;
      case "price":
        setPriceRange([ABSOLUTE_MIN_PRICE, ABSOLUTE_MAX_PRICE]);
        break;
      case "availability":
        setSelectedAvailabilities((current) => current.filter((item) => item !== value));
        break;
    }
  };

  const clearAllFilters = () => {
    clearPreselectBanner();
    setSelectedTopics([]);
    setSelectedSessionTypes([]);
    setSelectedLanguages([]);
    setSelectedRatings([]);
    setPriceRange([ABSOLUTE_MIN_PRICE, ABSOLUTE_MAX_PRICE]);
    setSelectedAvailabilities([]);
    setSearchQuery("");
    setSortBy("popularity");
  };

  useEffect(() => {
    const normalizedPath = window.location.pathname.replace(/\/$/, "");
    if (seeker || normalizedPath !== "/expert") return;

    if (window.location.hash === "#from-home") {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      const frame = window.requestAnimationFrame(() => {
        window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      });
      setTimeout(() => {
        setShouldShowBreadcrumb(true);
      }, 0);
      window.history.replaceState(null, "", window.location.pathname);
      return () => window.cancelAnimationFrame(frame);
    }
  }, [seeker]);


  return (
    <>
      <section className={`${styles.services} ${seeker ? styles.servicesSeeker : ""}`}>
        <div className={`container ${styles.servicesInner}`}>
          {shouldShowBreadcrumb && !seeker ? (
            <div className={styles.breadcrumbWrap}>
              <Breadcrumbs
                items={[
                  { label: "Home", href: "/" },
                  { label: "Experts" },
                ]}
              />
            </div>
          ) : null}

          <div className={`${styles.speaks} ${styles.speaksFirst} ${seeker ? styles.speaksSeeker : ""}`}>
            <div className={styles.speaksTop}>
              <h2 className={`display ${styles.speaksTitle}`}>
                <span className={`t-dark ${styles.keepTogether}`}>Find the right expert</span>
                <br />
                <span className={styles.keepTogether}>
                  <span className="t-dark">for </span>
                  <span className="t-muted">your decision</span>
                </span>
              </h2>
              <div className={styles.filterBookmarkRow}>
                {seeker ? (
                  <Link href="/seeker/dashboard/" className={styles.dashboardLink}>
                    Go to Dashboard
                  </Link>
                ) : null}
                <Link
                  href={seeker ? "/seeker/bookmark" : "/bookmark"}
                  className={styles.bookmarkBadge}
                  aria-label={`${bookmarkedExperts.size} bookmarked experts`}
                >
                  <Bookmark className={styles.bookmarkIcon} />
                  <span className={styles.bookmarkCount}>
                    {bookmarkedExperts.size}
                  </span>
                </Link>
              </div>
              <span className={styles.speaksRule} aria-hidden="true"></span>
              <p className={styles.speaksDesc}>
                Guidance that feels human. Have a closer look at expertise before you book.
              </p>
            </div>

            <aside className={styles.sidebar}>
              <div className={styles.sidebarHeader}>
                <h3 className={styles.sidebarTitle}>Filters</h3>
                {appliedFilters.length > 0 && (
                  <button
                    type="button"
                    className={styles.clearAllBtn}
                    onClick={clearAllFilters}
                  >
                    Clear all
                  </button>
                )}
              </div>

              {appliedFilters.length > 0 && (
                <div className={styles.appliedFilterChipsGroup}>
                  {appliedFilters.map((filter) => (
                    <button
                      key={`${filter.key}-${filter.value}`}
                      type="button"
                      className={styles.appliedFilterChip}
                      onClick={() => removeAppliedFilter(filter.key, filter.value)}
                      aria-label={`Remove ${filter.label} filter`}
                    >
                      <span>{filter.label}</span>
                      <X size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}

              <div className={styles.filterSectionsGroup}>
                <ExpertFilterSection
                  filterKey="topic"
                  placeholder="Categories"
                  options={topicOptions}
                  selectedValues={effectiveSelectedTopics}
                  onToggleValue={(value) => {
                    clearPreselectBanner();
                    setSelectedTopics((current) =>
                      toggleSelection(current, value as ExpertiseTag)
                    );
                  }}
                  onClear={() => {
                    clearPreselectBanner();
                    setSelectedTopics([]);
                  }}
                  defaultOpen={true}
                />
                {sessionTypeOptions.length > 0 && (
                  <ExpertFilterSection
                    filterKey="sessionType"
                    placeholder="Session Types"
                    options={sessionTypeOptions}
                    selectedValues={effectiveSelectedSessionTypes}
                    onToggleValue={(value) => {
                      clearPreselectBanner();
                      setSelectedSessionTypes((current) => toggleSelection(current, value));
                    }}
                    onClear={() => {
                      clearPreselectBanner();
                      setSelectedSessionTypes([]);
                    }}
                  />
                )}
                <ExpertFilterSection
                  filterKey="language"
                  placeholder="Languages"
                  options={languageOptions}
                  selectedValues={selectedLanguages}
                  onToggleValue={(value) => {
                    clearPreselectBanner();
                    setSelectedLanguages((current) => toggleSelection(current, value));
                  }}
                  onClear={() => {
                    clearPreselectBanner();
                    setSelectedLanguages([]);
                  }}
                />
                <ExpertFilterSection
                  filterKey="rating"
                  placeholder="Ratings"
                  options={ratingOptions}
                  selectedValues={selectedRatings}
                  onToggleValue={(value) => {
                    clearPreselectBanner();
                    setSelectedRatings((current) =>
                      toggleSelection(current, value as RatingFilterId)
                    );
                  }}
                  onClear={() => {
                    clearPreselectBanner();
                    setSelectedRatings([]);
                  }}
                />
                <PriceFilterSection
                  minPrice={priceRange[0]}
                  maxPrice={priceRange[1]}
                  absoluteMin={ABSOLUTE_MIN_PRICE}
                  absoluteMax={ABSOLUTE_MAX_PRICE}
                  onChange={(min, max) => {
                    clearPreselectBanner();
                    setPriceRange([min, max]);
                  }}
                  defaultOpen={true}
                />
                <ExpertFilterSection
                  filterKey="availability"
                  placeholder="Availability"
                  options={availabilityOptions}
                  selectedValues={selectedAvailabilities}
                  onToggleValue={(value) => {
                    clearPreselectBanner();
                    setSelectedAvailabilities((current) =>
                      toggleSelection(current, value as AvailabilityFilterId)
                    );
                  }}
                  onClear={() => {
                    clearPreselectBanner();
                    setSelectedAvailabilities([]);
                  }}
                />
              </div>
            </aside>

            <div className={styles.contentArea}>
              <div className={styles.topBar}>
                <span className={styles.topBarLine1} aria-hidden="true" />
                <span className={styles.topBarLine2} aria-hidden="true" />
                <div className={styles.searchFieldContainer} ref={searchFieldRef}>
                  <label className={styles.searchField}>
                    <Search
                      size={16}
                      strokeWidth={2}
                      className={styles.searchIcon}
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      className={styles.searchInput}
                      placeholder="Search..."
                      value={searchQuery}
                      onChange={(event) => {
                        clearPreselectBanner();
                        setSearchQuery(event.target.value);
                        setIsOpen(true);
                        setActiveIndex(-1);
                      }}
                      onFocus={() => {
                        setIsOpen(true);
                        setActiveIndex(-1);
                      }}
                      onKeyDown={handleKeyDown}
                      aria-label="Search experts"
                      role="combobox"
                      aria-expanded={isOpen && suggestions.length > 0}
                      aria-autocomplete="list"
                      aria-controls="search-suggestions"
                    />
                  </label>
                  {isOpen && suggestions.length > 0 && (
                    <ul
                      id="search-suggestions"
                      className={styles.suggestionsList}
                      role="listbox"
                    >
                      {suggestions.map((suggestion, index) => {
                        const isSelected = index === activeIndex;
                        return (
                          <li key={suggestion.key} role="presentation">
                            <button
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              className={`${styles.suggestionItem} ${
                                isSelected ? styles.suggestionItemActive : ""
                              }`}
                              onClick={() => selectSuggestion(suggestion)}
                            >
                              <div className={styles.suggestionLeft}>
                                <span className={styles.suggestionText}>
                                  {renderHighlightedText(suggestion.text, searchQuery)}
                                </span>
                              </div>
                              <span className={styles.suggestionType}>
                                {suggestion.type === "name" && "Expert"}
                                {suggestion.type === "category" && "Category"}
                                {suggestion.type === "language" && "Language"}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className={styles.sortWrapper} ref={sortRef}>
                  <span className={styles.sortLabel}>
                    Sort by:
                  </span>
                  <div className={styles.customSelectContainer}>
                    <button
                      type="button"
                      className={styles.customSelectTrigger}
                      onClick={() => setIsSortOpen(!isSortOpen)}
                      aria-haspopup="listbox"
                      aria-expanded={isSortOpen}
                    >
                      <span>{sortOptions.find((o) => o.value === sortBy)?.label}</span>
                      <ChevronDown
                        size={14}
                        strokeWidth={2}
                        className={styles.customSelectChevron}
                        aria-hidden="true"
                      />
                    </button>
                    {isSortOpen && (
                      <ul className={styles.customSelectList} role="listbox">
                        {sortOptions.map((option) => {
                          const isSelected = option.value === sortBy;
                          return (
                            <li key={option.value} role="presentation">
                              <button
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                className={`${styles.customSelectItem} ${
                                  isSelected ? styles.customSelectItemActive : ""
                                }`}
                                onClick={() => {
                                  setSortBy(option.value);
                                  setIsSortOpen(false);
                                }}
                              >
                                {option.label}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              </div>

              <div className={styles.speaksCards}>
                {seeker && isPreselectBannerActive && !isLoading && displayedExpertsList.length > 0 ? (
                  <div className={styles.recommendedBanner} role="status">
                    <div className={styles.recommendedBannerHeader}>
                      <span className={styles.recommendedBannerDot} aria-hidden="true" />
                      <strong className={styles.recommendedBannerTitle}>Recommended profiles</strong>
                    </div>
                    <span className={styles.recommendedBannerSubline}>
                      {isUsingFallbackList
                        ? "Nothing matches all your preferences exactly, so here are the closest experts. Adjust the filters anytime."
                        : "Picked for you based on your preferences. Adjust the filters anytime."}
                    </span>
                  </div>
                ) : null}
                {!seeker && displayedFallbackSuggestions.length > 0 ? (
                  <div className={styles.recommendedBanner} role="status">
                    <div className={styles.recommendedBannerHeader}>
                      <span className={styles.recommendedBannerDot} aria-hidden="true" />
                      <strong className={styles.recommendedBannerTitle}>Recommended profiles</strong>
                    </div>
                    <span className={styles.recommendedBannerSubline}>
                      These related experts may still be a good fit.
                    </span>
                  </div>
                ) : null}
                {isLoading && page === 1 ? (
                  <div className={styles.infiniteScrollContainer}>
                    <div className={styles.spinner} role="status" aria-label="Loading experts..." />
                  </div>
                ) : displayedFallbackSuggestions.length > 0 ? (
                  displayedFallbackSuggestions.map((expert, index) => {
                    const isBookmarked = bookmarkedExperts.has(expert.name);

                    return (
                      <ExpertCard
                        key={`${expert.id || expert.name}-${index}`}
                        expert={expert}
                        isBookmarked={isBookmarked}
                        onBookmarkToggle={() => toggleBookmark(expert.name)}
                        priority={index < 2}
                        seeker={seeker}
                      />
                    );
                  })
                ) : displayedExpertsList.length === 0 ? (
                  <p className={styles.noResults}>No experts match your filters yet.</p>
                ) : (
                  displayedExpertsList.map((expert, index) => {
                    const isBookmarked = bookmarkedExperts.has(expert.name);

                    return (
                      <ExpertCard
                        key={`${expert.id || expert.name}-${index}`}
                        expert={expert}
                        isBookmarked={isBookmarked}
                        onBookmarkToggle={() => toggleBookmark(expert.name)}
                        priority={index < 2}
                        seeker={seeker}
                      />
                    );
                  })
                )}
              </div>

              <div ref={observerTargetRef} className={styles.infiniteScrollContainer}>
                {isLoadingMore && (
                  <div className={styles.spinner} role="status" aria-label="Loading more experts..." />
                )}
                {!hasNextPage && displayedExpertsList.length > 0 && !isLoading && (
                  <p className={styles.endOfListText}>You&apos;ve reached the end of the experts list.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
      {!seeker && <HeroLines rotate180 color="#D63614" />}
    </>
  );
}
