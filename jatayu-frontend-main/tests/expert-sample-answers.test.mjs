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

test("normalizeExpert preserves explicit empty or populated sampleAnswers without dummy fallback", () => {
  const expertsModule = loadTsModule("lib/experts.ts", {
    "./expertAvatar": {
      buildDefaultAvatarDataUrl: () => "/assets/avatar-placeholder.svg",
      isRemoteOrUploadedPhoto: () => true,
      resolveExpertPhotoSrc: (value) => value || "/assets/avatar-placeholder.svg",
    },
  });

  const basePayload = {
    id: "exp-1",
    fullName: "Aarav Mehta",
    category: "Career & Jobs",
    skills: ["System Design"],
  };

  const withEmptyExplicit = expertsModule.normalizeExpert({
    ...basePayload,
    sampleAnswers: [],
  });
  assert.deepEqual(withEmptyExplicit.sampleAnswers, []);

  const fivePublished = [1, 2, 3, 4, 5].map((i) => ({
    id: `sa-${i}`,
    question: `Question ${i}?`,
    answer: `Detailed answer number ${i} from the verified expert.`,
  }));
  const withPublished = expertsModule.normalizeExpert({
    ...basePayload,
    sampleAnswers: fivePublished,
  });
  assert.equal(withPublished.sampleAnswers.length, 5);
  assert.equal(withPublished.sampleAnswers[0].question, "Question 1?");
});

test("sample answers API helpers call backend endpoints and getPublicExpert uses cache no-store", async () => {
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url, init });
    return {
      ok: true,
      headers: { get: () => "application/json" },
      json: async () => ({
        answers: [],
        suggestedQuestions: [],
        summary: {
          eligible: true,
          publishedCount: 0,
          draftCount: 0,
          suggestedCount: 7,
          maxPublished: 5,
          remainingPublishSlots: 5,
          maxQuestions: 7,
          completed: false,
        },
        improved: "Polished answer.",
        options: {
          casual: "Casual answer.",
          professional: "Polished answer.",
          concise: "Concise answer.",
        },
        source: "ai",
      }),
    };
  };

  const apiModule = loadTsModule(
    "lib/api.ts",
    {
      "@/lib/experts": {
        expertSlug: (s) => String(s || "").toLowerCase().replace(/\s+/g, "-"),
        getExpertById: () => undefined,
        getTopMatchesByCategory: () => [],
        normalizeExpert: (x) => x,
      },
      "@/lib/publicApiBase": {
        publicApiBase: () => "http://localhost:5000",
      },
      "@/lib/dateTimeUtils": {
        parseUtcDate: () => new Date(),
        formatUtcToLocalDate: () => "",
        formatUtcToLocalTime: () => "",
        formatUtcRelativeTime: () => "",
      },
      "@/lib/adminIdleSession": {
        handleAdminApiUnauthorized: () => {},
      },
      "@/lib/expertIdleSession": {
        handleExpertApiUnauthorized: () => {},
        isExpertIdleExemptPath: () => false,
        isExpertOnboardingPath: () => false,
        isExpertPortalPath: () => false,
      },
      "@/lib/seekerIdleSession": {
        handleSeekerApiUnauthorized: () => {},
        isSeekerIdleExemptPath: () => false,
      },
    },
    {
      fetch: mockFetch,
      FormData: globalThis.FormData,
      window: undefined,
      localStorage: { getItem: () => "expert-jwt", setItem: () => {}, removeItem: () => {} },
    },
  );

  await apiModule.getExpertSampleAnswers();
  await apiModule.createExpertSampleAnswer({ questionId: "q-1", answer: "A".repeat(25), isPublished: false });
  await apiModule.updateExpertSampleAnswer("q-1", { answer: "B".repeat(25), isPublished: true });
  await apiModule.setExpertSampleAnswerPublishStatus("q-1", false);
  await apiModule.deleteExpertSampleAnswer("q-1");
  await apiModule.improveExpertSampleAnswer({ questionId: "q-1", draftAnswer: "Short draft.", tone: "concise" });
  await apiModule.getPublicExpert("exp-123");

  assert.equal(calls[0].url, "http://localhost:5000/api/expert/sample-answers");
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[1].url, "http://localhost:5000/api/expert/sample-answers");
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[2].url, "http://localhost:5000/api/expert/sample-answers/q-1");
  assert.equal(calls[2].init.method, "PUT");
  assert.equal(calls[3].url, "http://localhost:5000/api/expert/sample-answers/q-1/publish");
  assert.equal(calls[3].init.method, "PATCH");
  assert.equal(calls[4].url, "http://localhost:5000/api/expert/sample-answers/q-1");
  assert.equal(calls[4].init.method, "DELETE");
  assert.equal(calls[5].url, "http://localhost:5000/api/expert/sample-answers/ai-improve");
  assert.equal(calls[5].init.method, "POST");
  assert.equal(calls[6].url, "http://localhost:5000/api/public/experts/exp-123");
  assert.equal(calls[6].init.cache, "no-store");
});

test("buildExpertProfileCompletion gates 10th Sample Answers item on approval", () => {
  const expertProfileApi = loadTsModule("lib/expertProfileApi.ts", {
    "@/lib/api": { getDigilockerKycStatus: async () => null, getProfile: async () => ({}), updateProfile: async () => ({}) },
    "@/lib/expertStore": { saveExpertProfile: () => {} },
    "@/components/expert/onboarding/preferencesData": { areRequiredSessionPreferencesValid: () => true },
    "@/lib/expertEmployment": { hasValidSavedEmploymentPosition: () => true },
    "@/lib/expertAudience": { getPreferredExpertSelectionValues: () => ["founders"] },
    "@/lib/expertAvailability": {},
    "@/lib/expertProfile": {},
  });

  const completeProfile = {
    name: "Dr. Rao",
    role: "Principal Engineer",
    tagLine: "Systems & Scaling Advisor",
    bio: "15 years scaling fintech backends.",
    category: "Software Engineering",
    skills: ["Distributed Systems"],
  };

  const baseExpert = {
    credentials: [{ position: "Staff Engineer" }],
    selectedFormats: ["video"],
    formatPrices: { video: "499" },
    targetAudience: ["Startup Founders"],
    timezone: "Asia/Kolkata",
    availabilities: [{ id: "1", days: ["Mon"], fromTime: "10:00", toTime: "12:00" }],
    status: "pending_review",
    submittedAt: "2026-01-01T00:00:00Z",
    sampleAnswersSummary: {
      eligible: false,
      publishedCount: 0,
      draftCount: 0,
      suggestedCount: 0,
      maxPublished: 5,
      remainingPublishSlots: 0,
      maxQuestions: 7,
      completed: false,
    },
  };

  const preApproval = expertProfileApi.buildExpertProfileCompletion(baseExpert, completeProfile, true);
  assert.equal(preApproval.checklist.length, 8);
  assert.equal(preApproval.percentage, 100);
  assert.ok(preApproval.checklist.every((item) => item.id !== "sample-answers" && item.id !== "review"));

  const approvedIncomplete = expertProfileApi.buildExpertProfileCompletion(
    {
      ...baseExpert,
      status: "approved",
      sampleAnswersSummary: {
        eligible: true,
        publishedCount: 0,
        draftCount: 1,
        suggestedCount: 6,
        maxPublished: 5,
        remainingPublishSlots: 5,
        maxQuestions: 7,
        completed: false,
      },
    },
    completeProfile,
    true,
  );
  assert.equal(approvedIncomplete.checklist.length, 9);
  assert.equal(approvedIncomplete.percentage, 89);
  assert.equal(approvedIncomplete.checklist[8].id, "sample-answers");
  assert.equal(approvedIncomplete.checklist[8].status, "pending");

  const approvedDone = expertProfileApi.buildExpertProfileCompletion(
    {
      ...baseExpert,
      status: "approved",
      sampleAnswersSummary: {
        eligible: true,
        publishedCount: 1,
        draftCount: 0,
        suggestedCount: 6,
        maxPublished: 5,
        remainingPublishSlots: 4,
        maxQuestions: 7,
        completed: true,
      },
    },
    completeProfile,
    true,
  );
  assert.equal(approvedDone.checklist.length, 9);
  assert.equal(approvedDone.percentage, 100);
  assert.equal(approvedDone.checklist[8].status, "done");
});

test("ExpertSampleAnswersSection enforces 20-char AI threshold, single focus border, JDS Light Studio pills, and no green banners", () => {
  const source = readFrontendFile("components/expert/profile/ExpertSampleAnswersSection.tsx");
  const cssSource = readFrontendFile("components/expert/profile/ExpertSampleAnswersSection.module.css");
  const cleanSource = source
    .replace(/^"use client";\s*/m, "")
    .replace(/import[\s\S]*?from\s+["'][^"']+["'];\s*/g, "");
  const compiled = ts.transpileModule(cleanSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;

  // Verify the source enforces updated UI polish rules
  assert.ok(source.includes('id="sample-answers"'));
  assert.ok(!source.includes("Editable Post-Approval"));
  assert.ok(!source.includes("inlineSuccess"));
  assert.ok(!source.includes("Draft saved."));
  assert.ok(!source.includes("Answer cleared back to suggested question."));
  assert.ok(source.includes("const canUseAiAssist = trimmedLen >= MIN_ANSWER_CHARS;"));
  assert.ok(source.includes('color="#E53B17"'));
  assert.ok(source.includes("Improve with JATAYU AI"));
  assert.ok(source.includes("Casual"));
  assert.ok(source.includes("Professional"));
  assert.ok(source.includes("Concise"));
  assert.ok(source.includes("slotStatusDot"));
  assert.ok(source.includes("maxLength={MAX_ANSWER_CHARS}"));
  assert.ok(source.includes("{draft.length} / {MAX_ANSWER_CHARS}"));
  assert.ok(source.includes("expert-profile-updated"));
  assert.ok(source.includes("orderedSlots[0]?.id ? new Set([orderedSlots[0].id]) : new Set()"));
  assert.ok(compiled.includes("buildUnifiedSampleAnswerSlots"));
  assert.ok(!source.includes("syncTextareaHeight"));
  assert.ok(!source.includes("textareaRefs"));
  assert.ok(!source.includes("useLayoutEffect"));
  assert.ok(source.includes("ContinueButton"));
  assert.ok(source.includes("SecondaryCTA"));
  assert.ok(source.includes("showArrow={false}"));
  assert.ok(cssSource.includes("border-color: var(--pomegranate);"));
  assert.ok(cssSource.includes("outline: none !important;"));
  assert.ok(cssSource.includes("resize: none;"));
  assert.ok(cssSource.includes("height: 96px;"));
  assert.ok(cssSource.includes("min-height: 96px;"));
  assert.ok(cssSource.includes("max-height: 96px;"));
  assert.ok(cssSource.includes("overflow-y: auto !important;"));
  assert.ok(cssSource.includes("border-radius: 999px;"));
  assert.ok(cssSource.includes(".isOpen .cardInner"));
});

test("Dashboard, ProfileEditor, ChamferCardBorder, and ExpertDetail wire JAT-158 requirements", () => {
  const borderSrc = readFrontendFile("components/ui/ChamferCardBorder.tsx");
  assert.ok(borderSrc.includes('"trust"'));

  const dashboardSrc = readFrontendFile("components/expert/dashboard/ExpertDashboard.tsx");
  assert.ok(dashboardSrc.includes('item.id === "sample-answers"'));
  assert.ok(dashboardSrc.includes('href="/expert/profile/#sample-answers"'));
  assert.ok(dashboardSrc.includes("needsSampleAnswersOnly"));

  const profileEditorSrc = readFrontendFile("components/expert/profile/ExpertProfileEditor.tsx");
  assert.ok(profileEditorSrc.includes("isSampleAnswersEligible"));
  assert.ok(profileEditorSrc.includes("<ExpertSampleAnswersSection"));
  assert.ok(profileEditorSrc.includes('window.location.hash !== "#sample-answers"'));

  const detailSrc = readFrontendFile("components/expert/ExpertDetail.tsx");
  const detailCss = readFrontendFile("components/expert/ExpertDetail.module.css");
  assert.ok(detailSrc.includes(".slice(0, 5)"));
  assert.ok(detailSrc.includes("index: 0"));
  assert.ok(detailSrc.includes("sampleState.expertKey === expertKey ? sampleState.index : 0"));
  assert.ok(detailSrc.includes('variant="trust"'));
  assert.ok(detailSrc.includes('/assets/plusicon.svg'));
  assert.ok(!detailSrc.includes('/assets/box.svg'));
  assert.ok(!detailSrc.includes("sampleAnswerTop"));
  assert.ok(!detailSrc.includes("sampleAnswerNum"));
  assert.ok(!detailSrc.includes("sampleAnswerDots"));
  assert.ok(detailCss.includes(".detailSeeker .sampleAnswersSection"));
  assert.ok(detailCss.includes("grid-column: 1 / span 2;"));
  assert.ok(detailCss.includes("grid-template-columns: repeat(4, minmax(0, 1fr));"));
  assert.ok(!detailCss.includes("minmax(0, 1.7fr)"));
  assert.ok(detailCss.includes("overflow-wrap: anywhere;"));
  assert.ok(detailCss.includes("word-break: break-word;"));
  assert.ok(detailCss.includes("align-self: start;"));
  assert.ok(!detailCss.includes("align-self: stretch;\n}\n\n.rightColInner"));
});
