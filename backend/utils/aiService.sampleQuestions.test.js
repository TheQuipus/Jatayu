import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

let settings = {};

mock.module('./settingsHelper.js', {
  namedExports: {
    getSetting: async (name, fallback) => (
      Object.hasOwn(settings, name) ? settings[name] : fallback
    ),
  },
});

const {
  AI_FALLBACK_NOTICE,
  buildLocalImprovedSampleAnswers,
  buildLocalSampleQuestions,
  improveExpertSampleAnswer,
  sanitizeSampleFocusAreas,
  suggestExpertSampleQuestions,
} = await import('./aiService.js');

function openAiJson(payload) {
  return {
    ok: true,
    json: async () => ({
      choices: [{ message: { content: typeof payload === 'string' ? payload : JSON.stringify(payload) } }],
    }),
  };
}

function geminiJson(payload) {
  return {
    ok: true,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
  };
}

test('sanitizeSampleFocusAreas strips legacy spoken languages from focusAreas', () => {
  const cleaned = sanitizeSampleFocusAreas(
    ['English', 'Hindi', 'ta', 'French', 'System Architecture', 'API Scaling'],
    ['Kannada', 'Spanish'],
  );
  assert.deepEqual(cleaned, ['System Architecture', 'API Scaling']);
});

test('suggestExpertSampleQuestions generates 7 cleaned AI questions and excludes spoken languages from prompt', async (t) => {
  settings = {
    AI_PROVIDER_NAME: 'OpenAI GPT-4o-mini',
    AI_API_KEY: 'test-openai-key',
  };
  const originalFetch = globalThis.fetch;
  let capturedPrompt = '';
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    capturedPrompt = body.messages[1].content;
    return openAiJson({
      questions: [
        '1. "How should I migrate a growing Django monolith safely"',
        'Q2: What database indexing mistakes slow down high-traffic APIs?',
        '- How do I plan a zero-downtime PostgreSQL upgrade?',
        'How should an early engineering team balance tests and velocity?',
        'What caching patterns avoid stale reads in fintech dashboards?',
        'How do I prepare for staff-level architecture design reviews?',
        'When is moving from REST to event-driven queues actually justified?',
      ],
    });
  };

  const result = await suggestExpertSampleQuestions({
    category: 'Software Engineering',
    professionalTitle: 'Principal Backend Architect',
    skills: ['Distributed Systems', 'PostgreSQL', 'Node.js'],
    focusAreas: ['English', 'Hindi', 'API Reliability', 'Cloud Cost Optimization'],
    languages: ['English', 'Hindi'],
  });

  assert.equal(result.source, 'ai');
  assert.equal(result.notice, undefined);
  assert.equal(result.questions.length, 7);
  assert.equal(result.questions[0], 'How should I migrate a growing Django monolith safely?');
  assert.equal(result.questions[1], 'What database indexing mistakes slow down high-traffic APIs?');
  assert.equal(result.questions[2], 'How do I plan a zero-downtime PostgreSQL upgrade?');
  assert.ok(result.questions.every((q) => q.endsWith('?')));
  assert.match(capturedPrompt, /Software Engineering/);
  assert.match(capturedPrompt, /Principal Backend Architect/);
  assert.match(capturedPrompt, /Distributed Systems, PostgreSQL, Node\.js/);
  assert.match(capturedPrompt, /API Reliability, Cloud Cost Optimization/);
  assert.doesNotMatch(capturedPrompt, /Focus Areas:[^\n]*English/);
  assert.doesNotMatch(capturedPrompt, /Focus Areas:[^\n]*Hindi/);
});

test('suggestExpertSampleQuestions falls back to Gemini when primary AI provider fails', async (t) => {
  settings = {
    AI_PROVIDER_NAME: 'OpenAI GPT-4o-mini',
    AI_API_KEY: 'primary-key',
    GEMINI_API_KEY: 'gemini-fallback-key',
    GEMINI_MODEL: 'gemini-2.0-flash',
  };
  const originalFetch = globalThis.fetch;
  const calledUrls = [];
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (url) => {
    calledUrls.push(String(url));
    if (String(url).includes('openai.com')) {
      return { ok: false, status: 500, json: async () => ({ error: { message: 'OpenAI down' } }) };
    }
    return geminiJson({
      questions: [
        'How should I structure GST invoicing as an independent consultant?',
        'What presumptive tax benefits apply under Section 44ADA?',
        'How much cash reserve should I set aside before quarterly advance tax?',
        'Which business expenses require formal GST tax invoices for input credit?',
        'When does incorporating a private limited company beat sole proprietorship?',
        'How do I reconcile foreign client remittances under FEMA and GST export rules?',
        'What common compliance mistakes trigger scrutiny for SaaS founders?',
      ],
    });
  };

  const result = await suggestExpertSampleQuestions({
    category: 'Tax & Finance',
    skills: ['GST Compliance', 'Startup Tax'],
  });

  assert.equal(calledUrls.length, 2);
  assert.match(calledUrls[1], /generativelanguage\.googleapis\.com/);
  assert.equal(result.source, 'ai');
  assert.equal(result.questions.length, 7);
});

test('suggestExpertSampleQuestions tops up partial or duplicate AI output to 7 distinct questions', async (t) => {
  settings = {
    AI_PROVIDER_NAME: 'OpenAI GPT-4o-mini',
    AI_API_KEY: 'test-key',
  };
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () => openAiJson(
    '```json\n{"questions": ["How should I negotiate an ESOP refresh?", "How should I negotiate an ESOP refresh?", "short?", "What equity pitfalls should I check in a seed term sheet?"]}\n```',
  );

  const result = await suggestExpertSampleQuestions({
    category: 'Legal & Compliance',
    skills: ['ESOP Structuring', 'Term Sheets'],
  });

  assert.equal(result.source, 'ai');
  assert.equal(result.questions.length, 7);
  assert.equal(new Set(result.questions.map((q) => q.toLowerCase())).size, 7);
  assert.equal(result.questions[0], 'How should I negotiate an ESOP refresh?');
  assert.equal(result.questions[1], 'What equity pitfalls should I check in a seed term sheet?');
});

test('suggestExpertSampleQuestions uses deterministic templates when AI is unconfigured or throws', async (t) => {
  settings = {};
  const offlineResult = await suggestExpertSampleQuestions({
    category: 'Career & Jobs',
    professionalTitle: 'Staff Engineering Manager',
    skills: ['Salary Negotiation', 'Executive Presence'],
    focusAreas: ['English', 'Tech Leadership'],
    languages: ['English'],
  });

  assert.equal(offlineResult.source, 'fallback');
  assert.equal(offlineResult.notice, AI_FALLBACK_NOTICE);
  assert.equal(offlineResult.questions.length, 7);
  assert.equal(new Set(offlineResult.questions).size, 7);
  assert.ok(offlineResult.questions.some((q) => q.includes('Salary Negotiation')));
  assert.ok(offlineResult.questions.every((q) => !q.includes('English')));

  settings = {
    AI_PROVIDER_NAME: 'OpenAI GPT-4o-mini',
    AI_API_KEY: 'test-key',
  };
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async () => {
    throw new Error('Network unreachable');
  };

  const errorFallback = await suggestExpertSampleQuestions({
    category: 'Unknown Specialty',
    skills: ['Supply Chain'],
  });
  assert.equal(errorFallback.source, 'fallback');
  assert.equal(errorFallback.questions.length, 7);
  assert.deepEqual(
    buildLocalSampleQuestions({ category: 'Unknown Specialty', skills: ['Supply Chain'] }),
    errorFallback.questions,
  );
});

test('improveExpertSampleAnswer validates draftAnswer and returns 3 advisory tones via AI, Gemini fallback, and local templates', async (t) => {
  await assert.rejects(
    () => improveExpertSampleAnswer({ question: 'How do I migrate?', draftAnswer: '   ' }),
    /INVALID_SAMPLE_ANSWER/,
  );
  await assert.rejects(
    () => improveExpertSampleAnswer({ question: 'How do I migrate?', draftAnswer: 'x'.repeat(1001) }),
    /INVALID_SAMPLE_ANSWER/,
  );

  settings = {
    AI_PROVIDER_NAME: 'OpenAI GPT-4o-mini',
    AI_API_KEY: 'test-openai-key',
  };
  const originalFetch = globalThis.fetch;
  let capturedPrompt = '';
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    capturedPrompt = body.messages[1].content;
    return openAiJson({
      casual: 'Great question — I usually audit your hottest read paths before splitting services.',
      professional: `${'In my advisory work, '.repeat(60)}tailored plan.`,
      concise: 'Profile read traffic first, add indexes, and slice one module at a time.',
    });
  };

  const aiResult = await improveExpertSampleAnswer({
    question: 'How should I plan a monolith migration?',
    draftAnswer: 'Start by profiling traffic and isolating the riskiest bounded context.',
    tone: 'casual',
    expert: {
      category: 'Software Engineering',
      professionalTitle: 'Principal Backend Architect',
      skills: ['Distributed Systems', 'PostgreSQL'],
      focusAreas: ['English', 'Zero-downtime Migrations'],
      languages: ['English'],
    },
  });

  assert.equal(aiResult.source, 'ai');
  assert.equal(aiResult.notice, undefined);
  assert.equal(aiResult.improved, aiResult.options.casual);
  assert.ok(aiResult.options.professional.length <= 1000);
  assert.match(capturedPrompt, /FIRST-PERSON EXPERT ADVISORY VOICE/);
  assert.match(capturedPrompt, /Principal Backend Architect/);
  assert.doesNotMatch(capturedPrompt, /Focus Areas:[^\n]*English/);

  settings = {
    AI_PROVIDER_NAME: 'OpenAI GPT-4o-mini',
    AI_API_KEY: 'primary-key',
    GEMINI_API_KEY: 'gemini-fallback-key',
  };
  globalThis.fetch = async (url) => {
    if (String(url).includes('generativelanguage.googleapis.com')) {
      return geminiJson({
        casual: 'Warm Gemini mentor version.',
        professional: 'Structured Gemini advisory version.',
        concise: 'Short Gemini takeaway.',
      });
    }
    return {
      ok: false,
      status: 503,
      text: async () => 'OpenAI overloaded',
    };
  };

  const geminiResult = await improveExpertSampleAnswer({
    question: 'How should I plan a monolith migration?',
    draftAnswer: 'Measure database latency before extracting services.',
    tone: 'concise',
  });
  assert.equal(geminiResult.source, 'ai');
  assert.equal(geminiResult.improved, 'Short Gemini takeaway.');

  settings = {};
  const offlineResult = await improveExpertSampleAnswer({
    question: 'How should I plan a monolith migration?',
    draftAnswer: 'Measure latency first and isolate bounded contexts',
    tone: 'professional',
    expert: { professionalTitle: 'Principal Architect', skills: ['Distributed Systems'] },
  });
  assert.equal(offlineResult.source, 'fallback');
  assert.equal(offlineResult.notice, AI_FALLBACK_NOTICE);
  assert.ok(offlineResult.options.casual.length <= 1000);
  assert.ok(offlineResult.options.professional.length <= 1000);
  assert.ok(offlineResult.options.concise.length <= 1000);
  assert.deepEqual(
    offlineResult.options,
    buildLocalImprovedSampleAnswers({
      question: 'How should I plan a monolith migration?',
      draftAnswer: 'Measure latency first and isolate bounded contexts',
      expert: { professionalTitle: 'Principal Architect', skills: ['Distributed Systems'] },
    }),
  );
});
