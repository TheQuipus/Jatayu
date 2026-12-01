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

test("submitBookingReview forwards categoryRatings and recommendationScore when provided", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      json: async () => ({
        review: { id: "rev-1", bookingId: "bk-1", rating: 5, comment: "Great" },
        creditsAwarded: 15,
      }),
    };
  };

  const reviewApi = loadTsModule(
    "lib/reviewApi.ts",
    {
      "./api": { getToken: () => "jwt-token" },
      "./publicApiBase": { publicApiBase: () => "http://localhost:5000" },
    },
    { fetch: mockFetch },
  );

  await reviewApi.submitBookingReview("bk-1", 5, "Great", {
    categoryRatings: { expertise: "Excellent", communication: "Good" },
    recommendationScore: 10,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://localhost:5000/api/seeker/bookings/bk-1/review");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    rating: 5,
    comment: "Great",
    categoryRatings: { expertise: "Excellent", communication: "Good" },
    recommendationScore: 10,
  });

  await reviewApi.submitBookingReview("bk-2", 4, "");
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    rating: 4,
    comment: "",
  });
});

test("ReviewScreen renders updated header, expert name position, section headings, and questions", () => {
  const source = readFrontendFile("components/seeker/bookings/ReviewScreen.tsx");

  assert.ok(source.includes("Rate your session &amp; earn 15 credits"));
  assert.equal(source.includes("Session Feedback"), false);
  assert.equal(source.includes('className={styles.headingLineOne}'), false);
  assert.equal(
    source.includes("Your feedback is vital to help other seekers choose the right expert."),
    false,
  );

  assert.ok(source.includes("Give ratings &amp; earn 5 credits"));
  assert.ok(source.includes("Provide a review &amp; earn 5 credits"));
  assert.ok(source.includes("Feedback on Expert Quality &amp; earn 5 credits"));

  const nameIdx = source.indexOf('<h3 className={styles.expertNameTitle}>');
  const avatarIdx = source.indexOf('<div className={styles.avatarRow}>');
  assert.ok(nameIdx > 0 && avatarIdx > 0 && nameIdx < avatarIdx, "Expert name should appear above avatarRow");

  const expectedOrder = [
    '{ key: "expertise", label: "Expertise" }',
    '{ key: "communication", label: "Communication" }',
    '{ key: "punctuality", label: "Punctuality" }',
    '{ key: "valueForMoney", label: "Value for Money" }',
    '{ key: "clarityOfGuidance", label: "Clarity of Guidance" }',
    '{ key: "professionalism", label: "Professionalism" }',
  ];
  let prevIdx = -1;
  for (const entry of expectedOrder) {
    const idx = source.indexOf(entry);
    assert.ok(idx > prevIdx, `Expected ${entry} in order`);
    prevIdx = idx;
  }

  for (const opt of ['"Poor"', '"Average"', '"Good"', '"Excellent"']) {
    assert.ok(source.includes(opt), `Missing quality option ${opt}`);
  }

  assert.ok(source.includes("How likely are you to recommend this expert?"));
  assert.equal(source.includes("Would you recommend this expert"), false);
  assert.ok(source.includes("[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]"));
  assert.match(source, /disabled=\{rating === 0 \|\| saving\}/);

  assert.match(source, /maxLength=\{160\}/);
  assert.match(source, /e\.target\.value\.slice\(0,\s*160\)/);
  assert.ok(source.includes("{comment.length}/160"));
  assert.ok(source.includes('className={styles.textareaWrap}'));
  assert.ok(source.includes('className={styles.starsBlock}'));
  assert.equal(source.includes('<p className={styles.sectionPromptWithCoin}>'), false);

  const npsSection = source.slice(source.indexOf("RECOMMENDATION_SCORES.map"));
  assert.equal(npsSection.includes("pillRadioCircle"), false, "NPS 0-10 pills should not render radio circles");

  assert.ok(source.includes('<ul className={styles.submittedDesc}>'));
  assert.ok(source.includes('Thank you for sharing your experience with <strong>{booking.expert.name}</strong>.'));
  assert.ok(source.includes('You have earned ${creditsAwarded} credits for your feedback!'));
});

test("BookingDetail and BookingDetailInfo forward ReviewFeedbackDetails", () => {
  const detail = readFrontendFile("components/seeker/bookings/BookingDetail.tsx");
  const info = readFrontendFile("components/seeker/bookings/BookingDetailInfo.tsx");

  assert.match(detail, /submitBookingReview\(booking\.id,\s*rating,\s*comment,\s*details\)/);
  assert.match(info, /onSubmitReview:\s*\(rating:\s*number,\s*comment:\s*string,\s*details\?:\s*ReviewFeedbackDetails\)/);
});

test("Modal dimensions and JDS #E53B17 pill radio styles are configured", () => {
  const detailCss = readFrontendFile("components/seeker/bookings/BookingDetailInfo.module.css");
  const reviewCss = readFrontendFile("components/seeker/bookings/ReviewScreen.module.css");

  assert.match(detailCss, /max-width:\s*660px/);
  assert.match(detailCss, /max-height:\s*92vh/);
  assert.match(reviewCss, /\.pillRadioOptionActive[\s\S]*border-color:\s*#E53B17/);
  assert.match(reviewCss, /\.pillRadioCircle::after[\s\S]*background:\s*#E53B17/);
  assert.match(reviewCss, /\.starsBlock[\s\S]*width:\s*fit-content[\s\S]*margin:\s*0 auto/);
  assert.match(reviewCss, /\.sectionPromptWithCoin[\s\S]*justify-content:\s*flex-start[\s\S]*IBM Plex Mono/);
  assert.match(reviewCss, /\.reviewCard[\s\S]*IBM Plex Mono/);
  assert.match(reviewCss, /\.expertNameTitle[\s\S]*IBM Plex Mono/);
  assert.match(reviewCss, /\.textareaWrap[\s\S]*position:\s*relative/);
  assert.match(reviewCss, /\.commentTextarea[\s\S]*padding:\s*14px 14px 28px[\s\S]*IBM Plex Mono/);
  assert.match(reviewCss, /\.charCounter[\s\S]*position:\s*absolute[\s\S]*right:\s*12px[\s\S]*bottom:\s*10px[\s\S]*IBM Plex Mono/);
  assert.match(reviewCss, /\.questionLabel[\s\S]*IBM Plex Mono[\s\S]*font-size:\s*16px/);
  assert.match(reviewCss, /\.submittedTitle[\s\S]*IBM Plex Mono/);
  assert.match(reviewCss, /\.submittedDesc[\s\S]*list-style:\s*disc[\s\S]*text-align:\s*left[\s\S]*padding-left:\s*20px[\s\S]*width:\s*fit-content[\s\S]*max-width:\s*100%[\s\S]*margin:\s*0 auto 20px/);
  assert.match(reviewCss, /\.npsPillRow[\s\S]*grid-template-columns:\s*repeat\(11,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(reviewCss, /\.npsPillOption\.pillRadioOptionActive[\s\S]*color:\s*#E53B17/);
});
