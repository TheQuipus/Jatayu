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

  assert.ok(source.includes('<h2 className={styles.sectionTitle}>Recent Reviews</h2>'));
  assert.equal(source.includes('<h2 className={styles.sectionTitle}>Top Reviews</h2>'), false);
  assert.ok(source.includes('href="/expert/reviews/#client-testimonials"'));
  assert.ok(source.includes('href={`/expert/reviews/?reviewId=${encodeURIComponent(review.id)}#client-testimonials`}'));
  assert.ok(source.includes('getExpertReviews(1, "all", "recent", 3)'));
  assert.ok(source.includes('"No Feedback Provided"'));
  assert.match(source, /clientTitle\s*\?\s*\(\s*<span className=\{styles\.reviewClientRole\}>· \{clientTitle\}<\/span>\s*\)\s*:\s*null/);
});

test("ExpertReviews removes Needs Reply filter tab, keeps Write a Response as a no-op, and opens feedback detail modal (including via reviewId query param)", () => {
  const source = readFrontendFile("components/expert/reviews/ExpertReviews.tsx");
  const css = readFrontendFile("components/expert/reviews/ExpertReviews.module.css");

  assert.ok(source.includes('id="client-testimonials"'));
  assert.equal(source.includes('setActiveTab("needsReply")'), false);
  assert.ok(source.includes("No Feedback Provided"));
  assert.ok(source.includes("Write a Response"));
  assert.match(source, /onClick=\{\(event\) => \{\s*event\.stopPropagation\(\);\s*\}\}/);
  assert.ok(source.includes('params.get("reviewId")'));
  assert.ok(source.includes('getExpertReviews(1, "all", "recent", 100)'));
  assert.ok(source.includes("window.history.replaceState"));
  assert.ok(source.includes("Client Feedback Details"));
  assert.ok(source.includes("Overall Star Rating"));
  assert.ok(source.includes("Written Review"));
  assert.ok(source.includes("Feedback on Expert Quality"));
  assert.ok(source.includes("Would you recommend this expert"));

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

  assert.match(css, /\.reviewsCard[\s\S]*scroll-margin-top:\s*96px/);
  assert.match(css, /\.feedbackModalCard[\s\S]*IBM Plex Mono/);
});
