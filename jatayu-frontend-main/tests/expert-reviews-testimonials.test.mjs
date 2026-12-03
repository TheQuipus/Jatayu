import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

function loadTsModule(file, mocks = {}, globals = {}) {
  const source = fs.readFileSync(path.join(import.meta.dirname, "..", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const loaded = { exports: {} };
  vm.runInNewContext(outputText, {
    module: loaded,
    exports: loaded.exports,
    require: (name) => {
      if (name in mocks) return mocks[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    ...globals,
  });
  return loaded.exports;
}

function readFrontendFile(relPath) {
  return fs.readFileSync(path.join(import.meta.dirname, "..", relPath), "utf8");
}

test("getExpertReviews supports custom limit parameter and resolveReviewAvatarUrl normalizes uploads", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      json: async () => ({
        items: [],
        pagination: { page: 1, limit: 3, total: 0, pages: 0 },
        summary: {
          totalReviews: 0,
          needsReply: 0,
          overallRating: 0,
          responseRatePercent: 0,
          avgReplyTimeHours: 0,
          starDistribution: [],
        },
        trend: [],
      }),
    };
  };

  const reviewApi = loadTsModule(
    "lib/reviewApi.ts",
    {
      "./api": { getToken: () => "jwt-expert" },
      "./expertIdleSession": { handleExpertApiUnauthorized: () => {} },
      "./publicApiBase": { publicApiBase: () => "http://localhost:5000" },
    },
    { fetch: mockFetch },
  );

  await reviewApi.getExpertReviews(1, "all", "recent", 3);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    "http://localhost:5000/api/expert/reviews?page=1&limit=3&filter=all&sort=recent",
  );

  assert.equal(
    reviewApi.resolveReviewAvatarUrl("/uploads/profile-1.png"),
    "http://localhost:5000/uploads/profile-1.png",
  );
  assert.equal(
    reviewApi.resolveReviewAvatarUrl(null),
    "/assets/img/profile-placeholder.svg",
  );
  assert.equal(
    reviewApi.resolveReviewAvatarUrl("https://cdn.example.com/a.png"),
    "https://cdn.example.com/a.png",
  );
});

test("ExpertDashboard renders Recent Reviews, links cards with reviewId, links View All to #client-testimonials, omits empty title, and shows No Feedback Provided", () => {
  const source = readFrontendFile("components/expert/dashboard/ExpertDashboard.tsx");
  const dashboardCss = readFrontendFile("components/expert/dashboard/ExpertDashboard.module.css");
  const chamferSource = readFrontendFile("components/ui/ChamferCardBorder.tsx");

  assert.ok(source.includes('<h2 className={styles.sectionTitle}>Recent Reviews</h2>'));
  assert.equal(source.includes('<h2 className={styles.sectionTitle}>Top Reviews</h2>'), false);
  assert.ok(source.includes('href="/expert/reviews/#client-testimonials"'));
  assert.ok(source.includes('href={`/expert/reviews/?reviewId=${encodeURIComponent(review.id)}#client-testimonials`}'));
  assert.ok(source.includes('getExpertReviews(1, "all", "recent", 3)'));
  assert.ok(source.includes('"No Feedback Provided"'));
  assert.match(source, /clientTitle\s*\?\s*\(\s*<span className=\{styles\.reviewClientRole\}>· \{clientTitle\}<\/span>\s*\)\s*:\s*null/);
  assert.ok(source.includes('<ChamferCardBorder variant="trust" />'));
  assert.ok(source.includes("styles.reviewChamferCard"));
  assert.match(dashboardCss, /\.reviewChamferCard:hover :global\(polygon\[class\*="chamferPolygon"\]\)[\s\S]*fill:\s*var\(--white\);[\s\S]*stroke:\s*var\(--ink\);/);
  assert.ok(
    chamferSource.includes(
      '"0,5.063 1.727,0 68.633,0 70.647,5.063 97.914,5.063 100,18.354 100,84.81 98.489,90.506 95.683,90.823 90.36,100 0,100 0,5.063"',
    ),
  );
});

test("ExpertReviews renders 4-column split master-detail layout with preselected review, inline detail panel, tertiary REPLY no-op, and reviewId deep-link support", () => {
  const source = readFrontendFile("components/expert/reviews/ExpertReviews.tsx");
  const css = readFrontendFile("components/expert/reviews/ExpertReviews.module.css");

  assert.ok(source.includes('id="client-testimonials"'));
  assert.ok(source.includes("styles.testimonialsSplitGrid"));
  assert.ok(source.includes("styles.testimonialsMasterCol"));
  assert.ok(source.includes("styles.testimonialsDetailCol"));
  assert.ok(source.includes("styles.feedbackDetailPanel"));
  assert.ok(source.includes("Reviews ({totalReviewCount})"));
  assert.ok(source.includes("{REVIEWS_SUMMARY.overallRating}"));
  const headerIdx = source.indexOf("styles.testimonialsHeaderGrid");
  const splitIdx = source.indexOf("styles.testimonialsSplitGrid");
  assert.ok(headerIdx > 0 && splitIdx > 0 && headerIdx < splitIdx, "Reviews header must sit above testimonialsSplitGrid so detail panel aligns with first review");

  // Filters, sort dropdown, chamfered testimonial cards, and popup modal removed
  assert.equal(source.includes("All Reviews"), false);
  assert.equal(source.includes("5 Stars"), false);
  assert.equal(source.includes("Sort client testimonials"), false);
  assert.equal(source.includes("feedbackModalOverlay"), false);
  assert.equal(source.includes("ChamferCardBorder"), false);

  // Auto-selection of first review, click selection, and ?reviewId= deep-link
  assert.ok(source.includes("return mapped[0] || null;"));
  assert.ok(source.includes("styles.reviewItemCardSelected"));
  assert.ok(source.includes('params.get("reviewId")'));
  assert.ok(source.includes('getExpertReviews(1, "all", "recent", 100)'));
  assert.ok(source.includes("window.history.replaceState"));

  // Left card content & tertiary REPLY no-op button with rolling label track
  assert.ok(source.includes("No Feedback Provided"));
  assert.match(
    source,
    /onClick=\{\(event\) => \{\s*event\.stopPropagation\(\);\s*\}\}[\s\S]*className=\{styles\.triggerReplyBtn\}[\s\S]*styles\.labelTrack[\s\S]*REPLY/,
  );

  // Right inline detail panel fields
  assert.ok(source.includes("Overall Star Rating"));
  assert.ok(source.includes("Written Review"));
  assert.ok(source.includes("Feedback on Expert Quality"));
  assert.ok(source.includes("How likely are you to recommend this expert?"));
  assert.equal(source.includes("Would you recommend this expert"), false);
  assert.match(source, /<p className=\{styles\.feedbackModalComment\}>\s*&ldquo;\{selectedReview\.comment\}&rdquo;\s*<\/p>/);
  assert.ok(source.includes('<p className={styles.reviewCommentEmpty}>No Feedback Provided</p>'));
  assert.equal(source.includes("<textarea"), false);
  assert.equal(source.includes("<input"), false);

  for (const label of [
    "Expertise",
    "Communication",
    "Punctuality",
    "Value for Money",
    "Clarity of Guidance",
    "Professionalism",
  ]) {
    assert.ok(source.includes(`label: "${label}"`), `Missing quality field ${label}`);
  }

  // CSS layout, 0px corners, no hover state on cards/panel/reply button, and white selected/detail backgrounds
  assert.match(css, /\.card\s*\{[^}]*border-radius:\s*0px;/s);
  assert.match(css, /\.npsCard\s*\{[^}]*border-radius:\s*0px;/s);
  assert.match(css, /\.reviewsCard\s*\{[^}]*scroll-margin-top:\s*96px;[^}]*border-radius:\s*0px;[^}]*background:\s*transparent;[^}]*border:\s*none;/s);
  assert.match(css, /\.testimonialsSplitGrid\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/s);
  assert.match(css, /\.testimonialsMasterCol\s*\{[^}]*grid-column:\s*1\s*\/\s*3;/s);
  assert.match(css, /\.testimonialsDetailCol\s*\{[^}]*grid-column:\s*3\s*\/\s*5;/s);
  assert.match(css, /\.reviewItemCard\s*\{[^}]*border-radius:\s*0px;[^}]*background:\s*transparent;/s);
  assert.match(css, /\.reviewItemCardSelected\s*\{[^}]*background:\s*var\(--white\);/s);
  assert.doesNotMatch(css, /\.reviewItemCard:hover/);
  assert.doesNotMatch(css, /\.feedbackDetailPanel:hover/);
  assert.match(css, /\.feedbackDetailPanel\s*\{[^}]*background:\s*var\(--white\);[^}]*border-radius:\s*0px;[^}]*font-family:\s*var\(--font-body\);/s);
  assert.doesNotMatch(css, /\.feedbackDetailPanel[\s\S]*IBM Plex Mono/);
  assert.match(css, /\.feedbackModalLabel\s*\{[^}]*font-family:\s*var\(--font-body\);/s);
  assert.match(css, /\.feedbackModalScoreBadge\s*\{[^}]*font-family:\s*var\(--font-display\);/s);
  assert.match(css, /\.feedbackModalComment\s*\{[^}]*background:\s*transparent;[^}]*border:\s*none;[^}]*font-family:\s*var\(--font-body\);/s);
  assert.match(css, /\.feedbackQualityName\s*\{[^}]*font-family:\s*var\(--font-body\);/s);
  assert.match(css, /\.feedbackQualityValuePill\s*\{[^}]*font-family:\s*var\(--font-body\);/s);
  assert.match(css, /\.triggerReplyBtn\s*\{[^}]*border:\s*none;[^}]*background:\s*none;[^}]*color:\s*#E53B17;[^}]*text-transform:\s*uppercase;/s);
  assert.match(css, /\.triggerReplyBtn:hover\s+\.labelTrack[\s\S]*translateY\(-50%\)/);
});
