import { getSetting } from './settingsHelper.js';
import { normalizeCategoryKey, normalizeLanguageKey } from './expertCategory.js';

const TAGLINE_MAX = 160;
const BIO_MAX = 160;
const TITLE_MAX = 80;

function hasPlaceholderCredential(value) {
  if (!value) return true;
  const normalized = String(value).toLowerCase().trim();
  return (
    normalized.includes('your_') ||
    normalized.includes('change_me') ||
    normalized.includes('placeholder') ||
    normalized === 'sk-...' ||
    normalized.startsWith('sk-xxxx')
  );
}

function clip(value, max) {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= max) return normalized;

  const sliced = normalized.slice(0, max);
  const lastSpace = sliced.lastIndexOf(' ');
  if (lastSpace > max * 0.5) {
    const trimmedPart = sliced.slice(0, lastSpace).replace(/[,;:\-\s.]+$/, '');
    return trimmedPart + '.';
  }
  return sliced;
}

function asStringList(value, limit = 12) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => clip(item, 80))
    .filter(Boolean)
    .slice(0, limit);
}

export class AiNotConfiguredError extends Error {
  constructor(message = 'AI is not configured. Ask an admin to add an API key in Settings → AI Config.') {
    super(message);
    this.name = 'AiNotConfiguredError';
    this.code = 'AI_NOT_CONFIGURED';
  }
}

export class AiProviderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AiProviderError';
    this.code = 'AI_PROVIDER_ERROR';
  }
}

export async function readAiSettings() {
  const providerName = await getSetting('AI_PROVIDER_NAME', 'OpenAI GPT-4');
  const apiKey = await getSetting('AI_API_KEY');
  const modelOverride = await getSetting('AI_MODEL');
  const baseUrl = await getSetting('AI_API_BASE_URL');

  // Fallback AI provider settings (e.g. Gemini)
  const fallbackProviderName = await getSetting('AI_FALLBACK_PROVIDER_NAME', 'Google Gemini');
  const fallbackApiKey = (await getSetting('GEMINI_API_KEY')) || (await getSetting('AI_FALLBACK_API_KEY'));
  const fallbackModel = (await getSetting('GEMINI_MODEL')) || (await getSetting('AI_FALLBACK_MODEL', 'gemini-2.0-flash'));

  const primaryConfigured = Boolean(apiKey && !hasPlaceholderCredential(apiKey));
  const fallbackConfigured = Boolean(fallbackApiKey && !hasPlaceholderCredential(fallbackApiKey));
  const configured = primaryConfigured || fallbackConfigured;

  return {
    providerName,
    apiKey,
    modelOverride,
    baseUrl,
    fallbackProviderName,
    fallbackApiKey,
    fallbackModel,
    configured,
  };
}

export async function isAiConfigured() {
  const { configured } = await readAiSettings();
  return configured;
}

function extractModelToken(name) {
  const match = String(name || '').match(
    /\b(gpt-4o-mini|gpt-4o|gpt-4-turbo|gpt-4|gpt-3\.5-turbo|claude-[\w.-]+|gemini-[\w.-]+|llama[\w.-]*)\b/i,
  );
  return match ? match[1] : '';
}

/** Map admin display names like "OpenAI GPT-4" / "GPT-4" to a real API model id. */
function mapFriendlyModel(raw) {
  const value = String(raw || '').trim();
  const lower = value.toLowerCase();
  if (!lower) return '';
  if (lower.includes('gpt-4o-mini') || (lower.includes('mini') && lower.includes('gpt'))) {
    return 'gpt-4o-mini';
  }
  if (lower === 'gpt-4o' || lower === 'gpt4o') return 'gpt-4o';
  if (lower.includes('gpt-4-turbo') || lower.includes('gpt-4 turbo')) return 'gpt-4-turbo';
  if (lower === 'gpt-4' || lower === 'gpt4' || lower === 'openai gpt-4' || /^gpt-4$/.test(lower)) {
    return 'gpt-4o';
  }
  if (lower.includes('gpt-3.5')) return 'gpt-3.5-turbo';
  if (/^(gpt-4o|gpt-4o-mini|gpt-4-turbo|gpt-3\.5-turbo|claude-[\w.-]+|gemini-[\w.-]+|llama[\w.-]*)/i.test(value)) return value;
  if (lower.startsWith('gpt-')) return 'gpt-4o-mini';
  return value;
}

function resolveAiTarget(providerName, modelOverride) {
  const name = String(providerName || '').trim();
  const lower = name.toLowerCase();
  const namedModel = mapFriendlyModel(extractModelToken(name) || name);
  const override = mapFriendlyModel(modelOverride);

  if (lower.includes('claude') || lower.includes('anthropic')) {
    return {
      vendor: 'anthropic',
      model: override || namedModel || 'claude-3-5-sonnet-latest',
    };
  }

  if (lower.includes('gemini') || (lower.includes('google') && lower.includes('gemini'))) {
    return {
      vendor: 'gemini',
      model: override || namedModel || 'gemini-2.0-flash',
    };
  }

  if (lower.includes('groq')) {
    return {
      vendor: 'groq',
      model: override || namedModel || 'llama-3.3-70b-versatile',
    };
  }

  let model = override || namedModel;
  if (!model) {
    if (lower.includes('gpt-3.5')) model = 'gpt-3.5-turbo';
    else if (lower.includes('mini')) model = 'gpt-4o-mini';
    else if (lower.includes('gpt-4')) model = 'gpt-4o';
    else model = 'gpt-4o-mini';
  }

  return { vendor: 'openai', model };
}

function parseJsonObject(text) {
  const trimmed = String(text || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(raw);
  } catch {
    const objStart = raw.indexOf('{');
    const objEnd = raw.lastIndexOf('}');
    if (objStart >= 0 && objEnd > objStart) {
      try {
        return JSON.parse(raw.slice(objStart, objEnd + 1));
      } catch {}
    }
    const arrStart = raw.indexOf('[');
    const arrEnd = raw.lastIndexOf(']');
    if (arrStart >= 0 && arrEnd > arrStart) {
      try {
        return JSON.parse(raw.slice(arrStart, arrEnd + 1));
      } catch {}
    }

    // Enhanced auto-repair for truncated JSON output (e.g., cut off inside a string literal)
    if (objStart >= 0) {
      let snippet = raw.slice(objStart).trim();
      const unescapedQuotes = (snippet.match(/(?<!\\)"/g) || []).length;
      if (unescapedQuotes % 2 !== 0) {
        snippet += '"'; // Close open string
      }
      snippet = snippet.replace(/,\s*$/, '');
      const openBrackets = Math.max(0, (snippet.match(/\[/g) || []).length - (snippet.match(/\]/g) || []).length);
      const openBraces = Math.max(0, (snippet.match(/\{/g) || []).length - (snippet.match(/\}/g) || []).length);
      for (let i = 0; i < openBrackets; i++) snippet += ']';
      for (let i = 0; i < openBraces; i++) snippet += '}';
      try {
        const repaired = JSON.parse(snippet);
        return repaired;
      } catch (repairErr) {
        console.warn('[AI Auto-Repair Failed]:', repairErr.message);
      }
    }

    throw new AiProviderError(`AI returned an invalid JSON response: ${trimmed.slice(0, 200)}`);
  }
}

async function fetchWithTimeout(url, options, ms = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new AiProviderError('AI request timed out. Please try again.');
    }
    throw new AiProviderError('Could not reach the AI provider.');
  } finally {
    clearTimeout(timer);
  }
}

async function completeOpenAiCompatible({ apiKey, model, baseUrl, prompt }) {
  const endpoint = `${String(baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`;
  const payload = {
    model,
    temperature: 0.7,
    max_tokens: 1500,
    messages: [
      {
        role: 'system',
        content:
          'You write concise expert-marketplace profile copy. Reply with JSON only.',
      },
      { role: 'user', content: prompt },
    ],
  };

  async function send(body) {
    return fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  let response = await send({ ...payload, response_format: { type: 'json_object' } });
  let data = await response.json().catch(() => ({}));

  if (!response.ok && String(data?.error?.message || '').toLowerCase().includes('response_format')) {
    response = await send(payload);
    data = await response.json().catch(() => ({}));
  }

  if (!response.ok) {
    const detail = data?.error?.message || data?.message || `HTTP ${response.status}`;
    console.error(`[OpenAI Error ${response.status}]:`, detail);
    throw new AiProviderError(`AI provider error: ${detail}`);
  }

  const resultText = data?.choices?.[0]?.message?.content || '';
  return resultText;
}

async function completeAnthropic({ apiKey, model, prompt }) {
  const response = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1500,
      temperature: 0.7,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.error?.message || data?.message || `HTTP ${response.status}`;
    console.error(`[Anthropic Error ${response.status}]:`, detail);
    throw new AiProviderError(`AI provider error: ${detail}`);
  }

  const blocks = Array.isArray(data?.content) ? data.content : [];
  const resultText = blocks.map((block) => block?.text || '').join('\n');
  return resultText;
}

async function completeGemini({ apiKey, model, prompt }) {
  const modelName = model || 'gemini-2.0-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  
  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `${prompt}\n\nIMPORTANT: Respond strictly with valid JSON.`
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.5,
      maxOutputTokens: 1500,
      responseMimeType: 'application/json',
    },
  };

  let response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  let data = await response.json().catch(() => ({}));

  if (!response.ok && String(data?.error?.message || '').toLowerCase().includes('responsemimetype')) {
    delete payload.generationConfig.responseMimeType;
    response = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    data = await response.json().catch(() => ({}));
  }

  if (!response.ok) {
    const detail = data?.error?.message || data?.message || `HTTP ${response.status}`;
    console.error(`[Gemini Error ${response.status}]:`, detail);
    throw new AiProviderError(`Gemini error: ${detail}`);
  }

  const resultText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return resultText;
}

async function completeChat({ settings, prompt }) {
  const hasPrimary = Boolean(settings.apiKey && !hasPlaceholderCredential(settings.apiKey));
  const hasFallback = Boolean(settings.fallbackApiKey && !hasPlaceholderCredential(settings.fallbackApiKey));

  if (!hasPrimary && hasFallback) {
    const fallbackTarget = resolveAiTarget(
      settings.fallbackProviderName || 'Google Gemini',
      settings.fallbackModel || 'gemini-2.0-flash'
    );
    return await completeGemini({
      apiKey: settings.fallbackApiKey,
      model: fallbackTarget.model,
      prompt,
    });
  }

  const primaryTarget = resolveAiTarget(settings.providerName, settings.modelOverride);

  try {
    if (primaryTarget.vendor === 'anthropic') {
      return await completeAnthropic({ apiKey: settings.apiKey, model: primaryTarget.model, prompt });
    }
    if (primaryTarget.vendor === 'gemini') {
      return await completeGemini({ apiKey: settings.apiKey, model: primaryTarget.model, prompt });
    }
    if (primaryTarget.vendor === 'groq') {
      return await completeOpenAiCompatible({
        apiKey: settings.apiKey,
        model: primaryTarget.model,
        baseUrl: settings.baseUrl || 'https://api.groq.com/openai/v1',
        prompt,
      });
    }

    return await completeOpenAiCompatible({
      apiKey: settings.apiKey,
      model: primaryTarget.model,
      baseUrl: settings.baseUrl || 'https://api.openai.com/v1',
      prompt,
    });
  } catch (primaryError) {
    if (hasFallback) {
      console.warn(
        `Primary AI provider (${primaryTarget.vendor}/${primaryTarget.model}) failed: ${primaryError.message}. Falling back to Gemini...`
      );
      const fallbackTarget = resolveAiTarget(
        settings.fallbackProviderName || 'Google Gemini',
        settings.fallbackModel || 'gemini-2.0-flash'
      );
      return await completeGemini({
        apiKey: settings.fallbackApiKey,
        model: fallbackTarget.model,
        prompt,
      });
    }
    throw primaryError;
  }
}

function formatEmployment(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 6)
    .map((item) => {
      const title = clip(item?.jobTitle || item?.title, 80);
      const company = clip(item?.company || item?.institution, 80);
      const responsibilities = clip(item?.responsibilities || item?.description, 180);
      if (!title && !company) return '';
      return [title && company ? `${title} at ${company}` : title || company, responsibilities]
        .filter(Boolean)
        .join(' — ');
    })
    .filter(Boolean);
}

function formatEducation(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 4)
    .map((item) => {
      const degree = clip(item?.degree || item?.title, 80);
      const field = clip(item?.fieldOfStudy, 80);
      const institution = clip(item?.institution, 80);
      return [degree, field, institution].filter(Boolean).join(' · ');
    })
    .filter(Boolean);
}

function buildPrompt(context) {
  const skills = asStringList(context.skills);
  const languages = asStringList(context.languages);
  const employment = formatEmployment(context.employment);
  const education = formatEducation(context.education);
  const tone = ['professional', 'casual', 'concise'].includes(String(context.tone || '').toLowerCase())
    ? String(context.tone).toLowerCase()
    : '';
  const field = context.field === 'bio'
    ? 'bio'
    : context.field === 'tagLine'
      ? 'tagLine'
      : context.field === 'professionalTitle'
        ? 'professionalTitle'
        : '';
  const intent = context.intent === 'improve' || context.intent === 'regenerate'
    ? context.intent
    : 'suggest';
  const toneInstructions = {
    professional: 'Use polished, confident language appropriate for an expert profile. Avoid unnecessary jargon.',
    casual: 'Use natural, friendly, conversational language. Be approachable without sounding robotic or overly informal.',
    concise: 'Use short, direct, impactful language. Keep only the most useful detail.',
  };
  const variationDirections = [
    'Emphasize a practical client outcome.',
    'Lead with the expert’s strongest relevant specialty.',
    'Focus on the kind of challenge the expert can help solve.',
    'Highlight a clear, useful next step for a client.',
    'Describe the expert’s approach without adding unsupported claims.',
    'Choose a distinct angle from the current wording.',
    'Focus on the value of the expert’s relevant experience.',
    'Use a fresh sentence structure and emphasize a specific skill.',
  ];
  const variantIndex = Number.isFinite(context.variantIndex)
    ? Math.abs(Math.trunc(context.variantIndex))
    : 0;

  const fieldLabel = field === 'bio'
    ? 'brief introduction'
    : field === 'tagLine'
      ? 'tag line'
      : field === 'professionalTitle'
        ? 'professional title'
        : 'tag line and brief introduction';
  const intentInstructions = {
    suggest: `Write a fresh ${fieldLabel} from the context.`,
    regenerate:
      `Rewrite the ${fieldLabel} with a clearly different angle and wording. Do not reuse sentences or distinctive phrases from the current copy. Keep the same facts.`,
    improve:
      `Polish and tighten the current ${fieldLabel}. Keep the same meaning and facts. Make it more specific and confident. Do not repeat the current wording verbatim.`,
  };

  const jsonKeys = field === 'bio'
    ? 'Return JSON with key bio only.'
    : field === 'tagLine'
      ? 'Return JSON with key tagLine only.'
      : field === 'professionalTitle'
        ? 'Return JSON with key professionalTitle only.'
        : 'Return JSON with keys tagLine and bio only.';

  return [
    `Write an expert profile ${fieldLabel} for a consultation marketplace.`,
    jsonKeys,
    field === 'tagLine' || field === '' ? `tagLine: one line, max ${TAGLINE_MAX} characters, no quotation marks around the whole line.` : '',
    field === 'bio' || field === '' ? `bio: one short paragraph, max ${BIO_MAX} characters, first person, concrete, no hype.` : '',
    field === 'professionalTitle' ? `professionalTitle: a concise title, max ${TITLE_MAX} characters, no quotes, no extra descriptors.` : '',
    'Do not invent employers, degrees, or skills that are not in the context.',
    'Do not include internal experience level labels like "emerging" or "established" in the text.',
    field ? `Only generate the ${fieldLabel}. Do not change the other fields.` : '',
    tone ? `Tone: ${tone}. ${toneInstructions[tone]}` : '',
    tone ? `Variation direction: ${variationDirections[variantIndex % variationDirections.length]}` : '',
    intentInstructions[intent],
    '',
    'Context:',
    `- Name: ${clip(context.fullName, 80) || 'Expert'}`,
    `- Category: ${clip(context.category, 80) || 'Not specified'}`,
    `- Professional title: ${clip(context.professionalTitle, 80) || 'Not specified'}`,
    `- Skills: ${skills.join(', ') || 'Not specified'}`,
    `- Languages: ${languages.join(', ') || 'Not specified'}`,
    `- Experience: ${employment.join('; ') || 'Not specified'}`,
    `- Education: ${education.join('; ') || 'Not specified'}`,
    `- Task: ${intent}`,
    field ? `- Field: ${field}` : '',
    tone ? `- Tone: ${tone}` : '',
    context.currentTagLine ? `- Current tag line: ${clip(context.currentTagLine, TAGLINE_MAX)}` : '',
    context.currentBio ? `- Current introduction: ${clip(context.currentBio, BIO_MAX)}` : '',
    context.currentProfessionalTitle ? `- Current professional title: ${clip(context.currentProfessionalTitle, TITLE_MAX)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export const AI_FALLBACK_NOTICE =
  'Suggested from your profile details. Live AI is temporarily unavailable.';

function normalizeCopy(value) {
  return clip(value, 400).toLowerCase();
}

function identityTemplates(context) {
  const name = clip(context.fullName, 40);
  const category = clip(context.category, 40);
  const title = clip(context.professionalTitle, 70);
  const skills = asStringList(context.skills, 4);
  const role = (title || (category ? `${category} expert` : 'consultant')).replace(/\.+$/, '');
  const roleLower = role.toLowerCase();
  const skillPhrase = skills.length > 0 ? skills.slice(0, 3).join(', ') : category || 'practical, clear advice';
  const who = name || 'I';
  const introName = who === 'I' ? "I'm" : `I'm ${who},`;

  return [
    {
      tagLine: `I help people with ${skillPhrase} — practical ${roleLower} guidance that moves work forward.`,
      bio: `${introName} a ${role}. I focus on ${skillPhrase} and help clients make confident decisions.`,
    },
    {
      tagLine: `${role} focused on ${skillPhrase}. Clear next steps, not generic advice.`,
      bio: `I work as a ${role}, with a focus on ${skillPhrase}. I keep recommendations concrete so you can act quickly.`,
    },
    {
      tagLine: `Hands-on ${roleLower} support for ${skillPhrase}.`,
      bio: `${who === 'I' ? 'I help' : `${who} helps`} clients with ${skillPhrase}. Expect practical ${roleLower} guidance you can use right away.`,
    },
    {
      tagLine: `I bring clarity to ${skillPhrase} so you can decide and ship with confidence.`,
      bio: `As a ${role}, I turn ${skillPhrase} into a simple plan you can follow this week.`,
    },
    {
      tagLine: `Specialist ${roleLower} for ${skillPhrase} — specific advice, no fluff.`,
      bio: `I specialise in ${skillPhrase}. Sessions stay on your situation, not a generic playbook.`,
    },
    {
      tagLine: `A thinking partner for ${skillPhrase}, from the first question to a usable next step.`,
      bio: `You get a ${roleLower} who listens first, then maps ${skillPhrase} to actions you can take immediately.`,
    },
  ].map((pair) => ({
    tagLine: clip(pair.tagLine, TAGLINE_MAX),
    bio: clip(pair.bio, BIO_MAX),
  }));
}

function isSameCopy(candidate, avoidTag, avoidBio) {
  return (
    (avoidTag && normalizeCopy(candidate.tagLine) === normalizeCopy(avoidTag)) ||
    (avoidBio && normalizeCopy(candidate.bio) === normalizeCopy(avoidBio))
  );
}

function forceRevise(pair, avoidTag, avoidBio) {
  let tagLine = pair.tagLine;
  let bio = pair.bio;
  if (avoidTag && normalizeCopy(tagLine) === normalizeCopy(avoidTag)) {
    tagLine = clip(`Revised: ${tagLine.replace(/^Revised:\s*/i, '')}`, TAGLINE_MAX);
    if (normalizeCopy(tagLine) === normalizeCopy(avoidTag)) {
      tagLine = clip(`${tagLine} Different angle, same expertise.`, TAGLINE_MAX);
    }
  }
  if (avoidBio && normalizeCopy(bio) === normalizeCopy(avoidBio)) {
    bio = clip(`In short: ${bio.replace(/^In short:\s*/i, '')}`, BIO_MAX);
    if (normalizeCopy(bio) === normalizeCopy(avoidBio)) {
      bio = clip(`${bio} Sharper, more specific, and ready to use.`, BIO_MAX);
    }
  }
  return { tagLine, bio };
}

function polishLine(text, max) {
  const original = clip(text, max);
  if (!original) return '';

  const replacements = [
    [/I help people with /i, 'I work with clients on '],
    [/I help clients with /i, 'I partner with people on '],
    [/^Hands-on /i, 'Practical '],
    [/ focused on /i, ' specialising in '],
    [/ that moves work forward\.?$/i, '.'],
    [/, not generic advice\.?$/i, ', grounded in real delivery.'],
    [/confident decisions\.?$/i, 'clear, timely decisions.'],
    [/you can use right away\.?$/i, 'you can apply in the next conversation.'],
    [/^Expect practical /i, 'You’ll get practical '],
    [/^I'm a /i, 'As a '],
    [/^I work as a /i, "I'm a "],
    [/^As a /i, 'I work as a '],
    [/no fluff\.?$/i, 'straight to the point.'],
    [/immediately\.?$/i, 'in the same session.'],
  ];

  for (const [from, to] of replacements) {
    if (from.test(original)) {
      const next = clip(original.replace(from, to), max);
      if (normalizeCopy(next) !== normalizeCopy(original)) return next;
    }
  }

  if (original.endsWith('.')) {
    return clip(`${original.slice(0, -1)} — clearer, more specific, and easier to act on.`, max);
  }
  return clip(`${original}. Sharper wording, same expertise.`, max);
}

function pickUnusedTemplate(templates, avoidTag, avoidBio, startIndex) {
  const start = ((startIndex % templates.length) + templates.length) % templates.length;
  for (let i = 0; i < templates.length; i += 1) {
    const candidate = templates[(start + i) % templates.length];
    if (!isSameCopy(candidate, avoidTag, avoidBio)) return candidate;
  }
  return forceRevise(templates[start], avoidTag, avoidBio);
}

function withFieldLock(pair, field, avoidTag, avoidBio) {
  if (field === 'tagLine') return { tagLine: pair.tagLine, bio: avoidBio || pair.bio };
  if (field === 'bio') return { tagLine: avoidTag || pair.tagLine, bio: pair.bio };
  return pair;
}

export function buildLocalTitleSuggestion(context = {}) {
  const category = clip(context.category, 60);
  const currentTitle = clip(context.currentProfessionalTitle || context.professionalTitle || '', TITLE_MAX);
  const skills = asStringList(context.skills, 3);
  const skillPhrase = skills.length > 0 ? skills[0] : category || 'Consulting';
  const role = currentTitle || (category ? `${category} Expert` : 'Consultant');
  const variants = [
    role,
    `${skillPhrase} Specialist`,
    `${category || 'Expert'} Consultant`,
    `Senior ${role}`,
    `${role} • ${skillPhrase}`,
    `${skillPhrase} Expert`,
  ];
  const requested = Number.isFinite(context.variantIndex) ? Number(context.variantIndex) : 0;
  const chosen = variants[Math.abs(Math.trunc(requested)) % variants.length] || role;
  return clip(chosen, TITLE_MAX);
}

function buildLocalIdentityCopy(context = {}) {
  const templates = identityTemplates(context);
  const avoidTag = clip(context.currentTagLine, TAGLINE_MAX);
  const avoidBio = clip(context.currentBio, BIO_MAX);
  const field = context.field === 'bio' || context.field === 'tagLine' ? context.field : '';
  const intent = context.intent === 'improve' || context.intent === 'regenerate'
    ? context.intent
    : avoidTag || avoidBio
      ? 'regenerate'
      : 'suggest';

  if (intent === 'improve' && (avoidTag || avoidBio)) {
    const polished = {
      tagLine: field === 'bio' ? avoidTag : avoidTag ? polishLine(avoidTag, TAGLINE_MAX) : templates[0].tagLine,
      bio: field === 'tagLine' ? avoidBio : avoidBio ? polishLine(avoidBio, BIO_MAX) : templates[0].bio,
    };
    if (!isSameCopy(polished, avoidTag, avoidBio)) {
      return withFieldLock(polished, field, avoidTag, avoidBio);
    }
    const matchIndex = templates.findIndex((pair) => isSameCopy(pair, avoidTag, avoidBio));
    return withFieldLock(
      pickUnusedTemplate(templates, avoidTag, avoidBio, matchIndex >= 0 ? matchIndex + 1 : 1),
      field,
      avoidTag,
      avoidBio,
    );
  }

  const matched = templates.findIndex((pair) => isSameCopy(pair, avoidTag, avoidBio));
  const requested = Number.isFinite(context.variantIndex) ? Number(context.variantIndex) : null;

  let startIndex = 0;
  if (intent === 'suggest' && !avoidTag && !avoidBio) {
    startIndex = requested ?? 0;
  } else if (requested != null) {
    startIndex = requested;
  } else if (matched >= 0) {
    startIndex = matched + 1;
  } else {
    startIndex = 1;
  }

  return withFieldLock(
    pickUnusedTemplate(templates, avoidTag, avoidBio, startIndex),
    field,
    avoidTag,
    avoidBio,
  );
}
function buildMultiTonePrompt(context) {
  const skills = asStringList(context.skills);
  const languages = asStringList(context.languages);
  const employment = formatEmployment(context.employment);
  const education = formatEducation(context.education);

  return [
    'Write expert profile tagline and brief introduction suggestions for a consultation marketplace in 3 distinct tones: "professional", "casual", and "concise".',
    'Return JSON strictly in this structure: {"professional": {"tagLine": "...", "bio": "..."}, "casual": {"tagLine": "...", "bio": "..."}, "concise": {"tagLine": "...", "bio": "..."}}',
    'Each tone object MUST contain "tagLine" (one line, max 160 characters, no quotes) and "bio" (one short paragraph, max 160 characters, first person, concrete, no hype).',
    'Tones guidelines:',
    '- professional: polished, authoritative, corporate tone.',
    '- casual: warm, friendly, approachable tone.',
    '- concise: short, punchy, direct tone.',
    'Do not invent employers, degrees, or skills not in the context.',
    'DO NOT include internal experience level labels like "emerging" or "established" in the tagline or bio text.',
    '',
    'Context:',
    `- Name: ${clip(context.fullName, 80) || 'Expert'}`,
    `- Category: ${clip(context.category, 80) || 'Not specified'}`,
    `- Professional title: ${clip(context.professionalTitle, 80) || 'Not specified'}`,
    `- Skills: ${skills.join(', ') || 'Not specified'}`,
    `- Languages: ${languages.join(', ') || 'Not specified'}`,
    `- Experience: ${employment.join('; ') || 'Not specified'}`,
    `- Education: ${education.join('; ') || 'Not specified'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function suggestExpertIdentityCopy(context = {}) {
  const requestedField = context.field === 'bio' || context.field === 'tagLine' || context.field === 'professionalTitle'
    ? context.field
    : '';
  const requestedTone = ['professional', 'casual', 'concise'].includes(String(context.tone || '').toLowerCase())
    ? String(context.tone).toLowerCase()
    : 'professional';
  const localProf = buildLocalIdentityCopy({ ...context, variantIndex: 0 });
  const localCasual = buildLocalIdentityCopy({ ...context, variantIndex: 2 });
  const localConcise = buildLocalIdentityCopy({ ...context, variantIndex: 4 });

  const fallbackAll = {
    professional: { tagLine: localProf.tagLine, bio: localProf.bio },
    casual: { tagLine: localCasual.tagLine, bio: localCasual.bio },
    concise: { tagLine: localConcise.tagLine, bio: localConcise.bio },
  };

  const localRequested = requestedField
    ? requestedField === 'professionalTitle'
      ? buildLocalTitleSuggestion({ ...context, tone: requestedTone, variantIndex: Number.isFinite(context.variantIndex) ? Number(context.variantIndex) : 0 })
      : buildLocalIdentityCopy({
        ...context,
        field: requestedField,
        tone: requestedTone,
        variantIndex: Number.isFinite(context.variantIndex)
          ? Number(context.variantIndex) + { professional: 0, casual: 2, concise: 4 }[requestedTone]
          : { professional: 0, casual: 2, concise: 4 }[requestedTone],
      })
    : null;
  const selectedFallback = fallbackAll[requestedTone] || fallbackAll.professional;
  const fallbackText = requestedField
    ? (requestedField === 'professionalTitle' ? localRequested : localRequested[requestedField])
    : undefined;
  const fallbackResult = requestedField
    ? { [requestedField]: fallbackText, source: 'fallback', notice: AI_FALLBACK_NOTICE }
    : {
      tagLine: selectedFallback.tagLine,
      bio: selectedFallback.bio,
      options: fallbackAll,
      suggestions: fallbackAll,
      source: 'fallback',
      notice: AI_FALLBACK_NOTICE,
    };

  const settings = await readAiSettings();

  if (!settings.configured) {
    return fallbackResult;
  }

  try {
    const raw = await completeChat({
      settings,
      prompt: requestedField
        ? buildPrompt({ ...context, field: requestedField, tone: requestedTone })
        : buildMultiTonePrompt(context),
    });
    const parsed = parseJsonObject(raw);

    if (requestedField) {
      const currentCopy = requestedField === 'tagLine'
        ? context.currentTagLine
        : requestedField === 'bio'
          ? context.currentBio
          : context.currentProfessionalTitle || context.professionalTitle;
      const generated = clip(
        parsed[requestedField] ||
          (requestedField === 'bio' ? parsed.briefIntroduction : requestedField === 'professionalTitle' ? (parsed.title || parsed.professionalTitle) : parsed.tagline),
        requestedField === 'tagLine' ? TAGLINE_MAX : requestedField === 'bio' ? BIO_MAX : TITLE_MAX,
      );
      if (!generated) {
        throw new AiProviderError(`AI returned no ${requestedField} suggestion.`);
      }
      if (currentCopy && normalizeCopy(generated) === normalizeCopy(currentCopy)) {
        return {
          ...fallbackResult,
          notice: 'The AI repeated your current text; showing an alternative profile-based suggestion.',
        };
      }
      return { [requestedField]: generated, source: 'ai' };
    }

    const profTag = clip(parsed.professional?.tagLine || parsed.professional?.tagline || localProf.tagLine, TAGLINE_MAX);
    const profBio = clip(parsed.professional?.bio || parsed.professional?.briefIntroduction || localProf.bio, BIO_MAX);

    const casTag = clip(parsed.casual?.tagLine || parsed.casual?.tagline || localCasual.tagLine, TAGLINE_MAX);
    const casBio = clip(parsed.casual?.bio || parsed.casual?.briefIntroduction || localCasual.bio, BIO_MAX);

    const conTag = clip(parsed.concise?.tagLine || parsed.concise?.tagline || localConcise.tagLine, TAGLINE_MAX);
    const conBio = clip(parsed.concise?.bio || parsed.concise?.briefIntroduction || localConcise.bio, BIO_MAX);

    const options = {
      professional: { tagLine: profTag, bio: profBio },
      casual: { tagLine: casTag, bio: casBio },
      concise: { tagLine: conTag, bio: conBio },
    };

    const selected = options[requestedTone] || options.professional;

    return {
      tagLine: selected.tagLine,
      bio: selected.bio,
      options,
      suggestions: options,
      source: 'ai',
    };
  } catch {
    return fallbackResult;
  }
}

export async function recommendExpertSkills(context = {}) {
  const settings = await readAiSettings();

  if (!settings.configured) {
    return { skills: [], source: 'ai' };
  }

  try {
    const prompt = `Suggest EXACTLY 10 highly relevant, real-world professional skills directly for an expert with the following profile:
Category: ${context.category || 'Professional Services'}
Title: ${context.professionalTitle || 'Expert'}
Experience Level: ${context.experienceLevel || 'Senior'}
Existing Skills: ${(context.skills || context.existingSkills || []).join(', ') || 'None'}

Return a JSON object strictly in this format:
{
  "skills": ["Skill 1", "Skill 2", "Skill 3", "Skill 4", "Skill 5", "Skill 6", "Skill 7", "Skill 8", "Skill 9", "Skill 10"]
}`;

    const raw = await completeChat({ settings, prompt });
    const parsed = parseJsonObject(raw);
    const skillsList = Array.isArray(parsed.skills) ? parsed.skills : Array.isArray(parsed) ? parsed : [];

    const cleanedSkills = skillsList
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .slice(0, 10);

    return { skills: cleanedSkills, source: 'ai' };
  } catch (error) {
    return { skills: [], source: 'ai' };
  }
}

export async function recommendExpertMatches(context = {}) {
  const candidates = Array.isArray(context.candidates) ? context.candidates : [];

  let settings;
  try {
    settings = await readAiSettings();
  } catch {
    return { matches: [], source: 'fallback' };
  }

  if (!settings.configured || candidates.length === 0) {
    return { matches: [], source: 'fallback' };
  }

  const seekerCategory = String(context.seeker?.category || '').trim();
  const seekerTopics = Array.isArray(context.seeker?.topics) ? context.seeker.topics : [];
  const seekerSummary = String(context.seeker?.needsText || context.seeker?.summary || '').trim();

  const prompt = [
    'You are ranking approved expert candidates for a seeker consultation marketplace.',
    'Return valid JSON only.',
    'Return a top-level object with a "matches" array.',
    'Each match must include: expertId, relevanceReason, confidence.',
    'confidence must be a number between 0 and 1.',
    'Use only expert IDs that are present in the candidate list below.',
    'Do not invent or guess IDs.',
    'If no candidate is a plausible fit, return an empty matches array.',
    '',
    `Seeker primary skill/category: ${seekerCategory || 'Not specified'}`,
    `Seeker topics: ${seekerTopics.join(', ') || 'Not specified'}`,
    `Seeker summary: ${seekerSummary || 'Not specified'}`,
    '',
    'Candidate list:',
    JSON.stringify(candidates.slice(0, 20), null, 2),
    '',
    'Return JSON in this exact shape:',
    '{"matches":[{"expertId":"EXPERT_ID","relevanceReason":"short reason why this expert is relevant","confidence":0.82}]}'
  ].join('\n');

  try {
    const raw = await completeChat({ settings, prompt });
    const parsed = parseJsonObject(raw);
    const candidateIds = new Set(candidates.map((candidate) => String(candidate.id || candidate.expertId || '').trim()).filter(Boolean));
    const entries = Array.isArray(parsed.matches) ? parsed.matches : [];
    const matches = entries
      .map((entry) => ({
        expertId: String(entry?.expertId || entry?.id || '').trim(),
        relevanceReason: String(entry?.relevanceReason || entry?.reason || '').trim(),
        confidence: Number(entry?.confidence ?? entry?.score ?? 0),
      }))
      .filter((entry) => candidateIds.has(entry.expertId))
      .filter((entry) => Number.isFinite(entry.confidence) && entry.confidence > 0)
      .filter((entry, index, all) => all.findIndex((other) => other.expertId === entry.expertId) === index)
      .sort((left, right) => right.confidence - left.confidence)
      .slice(0, 5);

    return { matches, source: 'ai' };
  } catch {
    return { matches: [], source: 'fallback' };
  }
}

export const SEEKER_GOAL_OPTIONS = [
  'Clarity & Direction',
  'Actionable Plan',
  'Deep Knowledge',
  'Help & Support',
  'Specific Solution',
];

function autoSelectSeekerGoals(text = '', subject = '') {
  const combined = `${subject} ${text}`.toLowerCase();
  const selected = new Set();

  if (/\b(plan|action|step|roadmap|strategy|how to|milestone)\b/i.test(combined)) {
    selected.add('Actionable Plan');
  }
  if (/\b(fix|bug|issue|solution|solve|code|error|debug|implement)\b/i.test(combined)) {
    selected.add('Specific Solution');
  }
  if (/\b(learn|understand|deep|knowledge|concept|architecture|explain|insight)\b/i.test(combined)) {
    selected.add('Deep Knowledge');
  }
  if (/\b(help|support|assist|guidance|mentor|review|advice)\b/i.test(combined)) {
    selected.add('Help & Support');
  }
  if (/\b(clarity|direction|choose|decision|path|where to|career|confused)\b/i.test(combined)) {
    selected.add('Clarity & Direction');
  }

  if (selected.size === 0) {
    selected.add('Clarity & Direction');
    selected.add('Actionable Plan');
  }

  return Array.from(selected);
}

function normalizeSeekerGoals(inputGoals, userText, subject) {
  const rawList = Array.isArray(inputGoals) ? inputGoals : typeof inputGoals === 'string' ? [inputGoals] : [];
  const validMap = new Map(SEEKER_GOAL_OPTIONS.map((g) => [g.toLowerCase(), g]));
  
  const matched = rawList
    .map((item) => validMap.get(String(item || '').trim().toLowerCase()))
    .filter(Boolean);

  const unique = [...new Set(matched)];
  if (unique.length > 0) {
    return { goals: unique, autoSelected: false };
  }

  return {
    goals: autoSelectSeekerGoals(userText, subject),
    autoSelected: true,
  };
}

export function buildLocalSeekerNeedsCopy(context = {}) {
  const subject = clip(context.subject, 100);
  const text = clip(context.userText || context.needsText || context.text, 500);
  const goalsInfo = normalizeSeekerGoals(context.selectedGoals || context.selectedNeedChips || context.goals, text, subject);
  const goalsStr = goalsInfo.goals.join(' & ');

  let rawDetail = String(text || '').trim();
  let detail = rawDetail;

  if (!detail) {
    detail = subject ? `I need guidance regarding ${subject}.` : 'I need assistance from an expert.';
  } else {
    // Trim trailing prepositions or conjunctions if user input is incomplete (e.g. "I want clarity on")
    detail = detail.replace(/\s+(on|about|for|with|to|in|of|regarding|at|from|and|or)\s*$/i, '');
    
    // Check if the fragment ends after removing preposition
    if (/^(i want|i need|help with|seeking)\s*$/i.test(detail)) {
      detail = subject ? `I need guidance on ${subject}` : 'I need expert assistance';
    } else if (/\b(clarity|guidance|advice|direction|help|support|plan|solution)$/i.test(detail)) {
      detail = `${detail} on my current goals and next steps`;
    }

    if (!/[.!?]$/.test(detail)) {
      detail = `${detail}.`;
    }
  }

  const goalPhrase = goalsStr ? `Looking for ${goalsStr.toLowerCase()}` : 'Looking for expert guidance';

  // Professional tone: Formal, natural spoken/written request without labels like "Subject:"
  const profDetail = detail.replace(/^(i need|i want|help with)\s+/i, 'I am seeking expertise for ');
  const professional = clip(
    subject
      ? `I am seeking professional guidance in ${subject}. ${goalPhrase}. ${profDetail}`
      : `I am seeking expert consultation. ${goalPhrase}. ${profDetail}`,
    600,
  );

  // Casual tone: Warm, friendly spoken language
  const casual = clip(
    `${subject ? `Hey! I need help with ${subject}` : 'Hey! I need some expert help'}. ${goalPhrase}. ${detail}`,
    600,
  );

  // Concise tone: Direct statement without metadata labels
  const concise = clip(
    `${subject ? `In ${subject}: ` : ''}${goalsStr}. ${detail}`,
    600,
  );

  const options = { professional, casual, concise };
  return {
    subject,
    selectedGoals: goalsInfo.goals,
    autoSelected: goalsInfo.autoSelected,
    options,
    suggestions: options,
  };
}

function buildSeekerNeedsPrompt(context = {}, goalsInfo = {}) {
  const subject = clip(context.subject, 120);
  const text = clip(context.userText || context.needsText || context.text, 800);
  const goals = goalsInfo.goals;

  return [
    'You are an expert consultation request copywriter for a consultation marketplace.',
    'A client (seeker) wants expert guidance. Rewrite and improve their request based on the subject and selected goal(s).',
    '',
    `Selected Goal(s): ${goals.join(', ')} (${goalsInfo.autoSelected ? 'auto-selected' : 'chosen by user'})`,
    subject ? `Subject/Topic: ${subject}` : 'Subject/Topic: Not specified',
    text ? `User Original Input: "${text}"` : 'User Original Input: Not specified',
    '',
    'Task:',
    'Write improved versions of the consultation request in 3 distinct tones: "professional", "casual", and "concise".',
    'Rules:',
    '- Keep each tone description focused, natural, and concise (under 250 characters per tone).',
    '- Incorporate the subject and selected goals naturally into human spoken/written text.',
    '- DO NOT include metadata labels like "Subject:", "Topic:", "Goal:", or bracketed tags. Write natural sentences as a real person would say or write them when requesting a consultation.',
    '- IMPORTANT: If the user input is partial, incomplete, or ends with a trailing phrase/preposition (e.g. "I want clarity on"), complete and expand it into full, natural, grammatically correct sentences for each tone.',
    '',
    'Return JSON strictly in this structure:',
    `{"selectedGoals": ${JSON.stringify(goals)}, "professional": "...", "casual": "...", "concise": "..."}`,
  ].join('\n');
}


export async function improveSeekerNeedsCopy(context = {}) {
  const subject = clip(context.subject, 120);
  const userText = clip(context.userText || context.needsText || context.text, 800);
  const goalsInfo = normalizeSeekerGoals(
    context.selectedGoals || context.selectedNeedChips || context.goals,
    userText,
    subject,
  );

  const fallback = buildLocalSeekerNeedsCopy({
    subject,
    userText,
    selectedGoals: goalsInfo.goals,
  });

  const settings = await readAiSettings();

  if (!settings.configured) {
    return {
      subject,
      selectedGoals: goalsInfo.goals,
      autoSelected: goalsInfo.autoSelected,
      options: fallback.options,
      suggestions: fallback.suggestions,
      source: 'fallback',
      notice: AI_FALLBACK_NOTICE,
    };
  }

  try {
    const prompt = buildSeekerNeedsPrompt(
      { subject, userText },
      goalsInfo,
    );

    const raw = await completeChat({ settings, prompt });
    const parsed = parseJsonObject(raw);

    const prof = clip(parsed.professional || parsed.prof || fallback.options.professional, 700);
    const cas = clip(parsed.casual || parsed.cas || fallback.options.casual, 700);
    const con = clip(parsed.concise || parsed.con || fallback.options.concise, 700);

    const activeGoals = Array.isArray(parsed.selectedGoals) && parsed.selectedGoals.length > 0
      ? parsed.selectedGoals
      : goalsInfo.goals;

    const options = {
      professional: prof,
      casual: cas,
      concise: con,
    };

    return {
      subject,
      selectedGoals: activeGoals,
      autoSelected: goalsInfo.autoSelected,
      options,
      suggestions: options,
      source: 'ai',
    };
  } catch (error) {
    return {
      subject,
      selectedGoals: goalsInfo.goals,
      autoSelected: goalsInfo.autoSelected,
      options: fallback.options,
      suggestions: fallback.suggestions,
      source: 'fallback',
      notice: AI_FALLBACK_NOTICE,
    };
  }
}

const SAMPLE_QUESTION_COUNT = 7;
const SAMPLE_QUESTION_MIN_CHARS = 10;
const SAMPLE_QUESTION_MAX_CHARS = 240;

const KNOWN_SPOKEN_LANGUAGES = new Set([
  'english', 'hindi', 'bengali', 'telugu', 'marathi', 'tamil', 'urdu',
  'gujarati', 'kannada', 'malayalam', 'odia', 'oriya', 'punjabi', 'assamese',
  'konkani', 'kashmiri', 'sindhi', 'nepali', 'maithili', 'santali', 'bodo',
  'dogri', 'manipuri', 'sanskrit', 'arabic', 'french', 'german', 'mandarin',
  'chinese', 'portuguese', 'spanish', 'japanese', 'korean', 'italian', 'russian',
  'en', 'hi', 'bn', 'te', 'mr', 'ta', 'ur', 'gu', 'kn', 'ml', 'or', 'pa', 'as',
]);

function asFlexibleStringList(value, limit = 16) {
  let list = value;
  if (typeof list === 'string') {
    const trimmed = list.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      list = Array.isArray(parsed) ? parsed : trimmed.split(',');
    } catch {
      list = trimmed.split(',');
    }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => clip(item, 80))
    .filter(Boolean)
    .slice(0, limit);
}

export function sanitizeSampleFocusAreas(focusAreas, languages = []) {
  const rawFocusAreas = asFlexibleStringList(focusAreas, 16);
  const rawLanguages = asFlexibleStringList(languages, 20);
  const languageTokens = new Set(KNOWN_SPOKEN_LANGUAGES);

  for (const lang of rawLanguages) {
    const lower = lang.toLowerCase().trim();
    if (lower) languageTokens.add(lower);
    const normalized = normalizeLanguageKey(lang);
    if (normalized) languageTokens.add(normalized);
  }

  return rawFocusAreas.filter((item) => {
    const lower = item.toLowerCase().trim();
    const normalized = normalizeLanguageKey(item);
    return !languageTokens.has(lower) && !languageTokens.has(normalized);
  });
}

function normalizeSampleQuestionKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanSampleQuestion(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  let text = String(raw)
    .replace(/^\s*(?:Q?\d{1,2}[\).:\-]\s*|[-•*]\s*)/i, '')
    .trim();
  text = text.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  text = clip(text, SAMPLE_QUESTION_MAX_CHARS - 1);
  if (!text || text.length < SAMPLE_QUESTION_MIN_CHARS) return '';

  if (!text.endsWith('?')) {
    text = `${text.replace(/[.!]+$/, '').trim()}?`;
  }
  if (text.length < SAMPLE_QUESTION_MIN_CHARS || text.length > SAMPLE_QUESTION_MAX_CHARS) {
    return text.slice(0, SAMPLE_QUESTION_MAX_CHARS).trim();
  }
  return text;
}

const SAMPLE_QUESTIONS_BY_CATEGORY = {
  software: [
    'How should I decide between scaling my current monolith versus extracting microservices?',
    'What are the biggest performance or reliability bottlenecks you look for in a system architecture review?',
    'How do I prepare effectively for senior software engineering system design interviews?',
    'What should a small engineering team prioritize when paying down technical debt without halting delivery?',
    'How should we structure API contracts, caching, and database indexing before traffic spikes?',
    'What trade-offs matter most when choosing between managed cloud services and self-hosted infrastructure?',
    'How can I transition from an individual contributor role into a technical lead or staff engineer path?',
  ],
  design: [
    'How should I audit an existing user onboarding flow to quickly reduce drop-offs?',
    'What separates a portfolio case study that gets callbacks from one that feels too surface-level?',
    'When should an early product team invest in a formal design system versus moving fast with lightweight patterns?',
    'How do I align UX research findings with tight engineering and business timelines?',
    'What usability heuristics should I check first before shipping a major dashboard redesign?',
    'How should I price and scope freelance or advisory product design engagements?',
    'What is the best way to present design trade-offs and measurable impact to leadership stakeholders?',
  ],
  business: [
    'When is the right time to start fundraising for an early-stage startup versus bootstrapping longer?',
    'What metrics and customer proof points do investors scrutinize most in a seed or pre-Series A pitch?',
    'How should I diagnose why B2B sales cycles are stalling after initial discovery calls?',
    'What is the cleanest way to validate pricing and packaging before scaling go-to-market spend?',
    'How should an SMB prioritize operational bottlenecks when revenue is growing faster than team capacity?',
    'What unit economics benchmarks should we fix before expanding into a second market or product line?',
    'How do I structure an actionable 90-day strategic roadmap when everything feels urgent?',
  ],
  marketing: [
    'When should a growing brand shift budget from organic channels into paid acquisition?',
    'How do I diagnose high customer acquisition costs and improve landing-page conversion rates?',
    'What positioning framework works best when entering a crowded category with established competitors?',
    'How should we structure creative testing and attribution across Meta, Google, and retention channels?',
    'What content and distribution flywheel builds compounding inbound leads on a lean budget?',
    'How can a founder or creator turn audience attention into predictable, high-intent pipeline?',
    'Which retention and lifecycle metrics should we fix before pouring more spend into top-of-funnel?',
  ],
  finance: [
    'How should I structure GST compliance, invoicing, and advance tax planning as a solo consultant or creator?',
    'What tax-saving and cash-flow mistakes do early-stage founders and freelancers most commonly make?',
    'How do I build a realistic 18-month financial runway and burn-rate model for my business?',
    'What key financial controls and MIS reports should a growing company put in place before fundraising?',
    'How should I evaluate debt versus equity or working-capital financing for business expansion?',
    'What deductions and presumptive tax options under Indian tax rules should independent professionals review?',
    'How can I balance personal wealth allocation, emergency reserves, and business reinvestment?',
  ],
  health: [
    'How do I build a sustainable daily nutrition and recovery routine around a demanding work schedule?',
    'What warning signs of burnout or chronic stress should I address early before they escalate?',
    'How can I set realistic, evidence-based fitness milestones without falling into all-or-nothing habits?',
    'What foundational sleep and lifestyle habits deliver the fastest improvement in daytime energy?',
    'How should I evaluate conflicting wellness advice and create a plan tailored to my routine?',
    'What practical adjustments help maintain metabolic health and mobility with a desk-heavy job?',
    'How do I track progress consistently without getting overwhelmed by metrics?',
  ],
  legal: [
    'What essential clauses should every founder agreement and equity vesting schedule cover before launch?',
    'When do we need a formal ESOP pool, and how does it affect our pre-money cap table?',
    'What IP assignment, confidentiality, and non-compete terms matter most when hiring contractors or agencies?',
    'How should an Indian startup prepare its legal and compliance data room before investor due diligence?',
    'What terms in a commercial SaaS or enterprise client contract carry the highest hidden liability?',
    'How do I choose the right entity structure and regulatory registrations for a new venture?',
    'What steps should I take to protect trademarks and resolve co-founder or vendor disputes early?',
  ],
  product: [
    'How do I prioritize a crowded product roadmap when enterprise requests conflict with core user needs?',
    'What is the best way to transition into product management from engineering, design, or operations?',
    'How should I define North Star metrics and retention cohorts for a newly launched product?',
    'What discovery interviews and validation experiments prevent building features nobody uses?',
    'How do I write crisp product requirement specs that align engineering, design, and leadership?',
    'How should we diagnose activation drop-offs in the first seven days of a user journey?',
    'What makes a compelling product strategy narrative during senior PM interviews or leadership reviews?',
  ],
  data: [
    'How should a growing company set up a reliable analytics warehouse and event-tracking schema from scratch?',
    'When does a business problem genuinely need machine learning versus a simple heuristic or BI dashboard?',
    'How do I design clean A/B experiments when sample sizes or traffic volumes are limited?',
    'What data quality checks and governance practices prevent conflicting metrics across teams?',
    'How should I structure my portfolio projects to break into senior data science or analytics roles?',
    'What model evaluation and monitoring metrics matter most after deploying ML into production?',
    'How can I translate complex analytical findings into clear decisions for non-technical stakeholders?',
  ],
  'career-work': [
    'How should I negotiate a higher compensation package without jeopardizing an existing offer?',
    'What is the smartest way to position my experience when pivoting into a new role or industry?',
    'How do I build an impactful resume and interview story around measurable outcomes rather than tasks?',
    'When is the right time to switch jobs versus pushing for a scope expansion or promotion internally?',
    'How should I prepare for leadership or behavioral rounds when stepping into a people-management role?',
    'What signals help evaluate company culture, growth trajectory, and manager fit before accepting an offer?',
    'How do I regain momentum after a career break or unexpected layoff?',
  ],
  'personal-growth': [
    'How do I break out of decision paralysis when weighing a major career or life transition?',
    'What daily reflection and prioritization systems actually stick during high-pressure quarters?',
    'How can I communicate with greater confidence and executive presence in high-stakes meetings?',
    'What practical habits help build deep focus when my calendar is fragmented by constant requests?',
    'How do I set clear personal and professional boundaries without feeling like I am letting people down?',
    'What framework helps clarify long-term direction when multiple opportunities look equally attractive?',
    'How can I turn recurring feedback into concrete behavioral change over the next 60 days?',
  ],
  education: [
    'What should my Statement of Purpose focus on to stand out in competitive university applications?',
    'How should I shortlist target programs and scholarships based on my academic profile and career goals?',
    'How early should I start preparing test scores, recommendations, and financial documentation?',
    'What mistakes weaken strong candidates during admissions interviews and scholarship essays?',
    'How do I evaluate ROI across domestic versus international postgraduate programs?',
    'How can I strengthen an application if my undergraduate GPA or test score is slightly below average?',
    'What is the best way to frame non-traditional work experience in graduate admissions?',
  ],
  creator: [
    'How do I pitch brands and negotiate fair retainers when my audience is niche or under 50k followers?',
    'What content format and posting cadence build durable audience trust rather than one-off viral spikes?',
    'How should I diversify creator revenue across sponsorships, digital products, and paid advisory?',
    'What belongs in a high-converting media kit and rate card for brand partnerships?',
    'How do I handle licensing, usage rights, and exclusivity clauses in brand contracts?',
    'How can I avoid creative burnout while staying consistent across multiple platforms?',
    'What analytics actually signal strong audience intent and long-term channel health?',
  ],
  default: [
    'How should I prepare before our session so we can solve my core challenge in one call?',
    'What are the most common mistakes people make in this area, and how can I avoid them?',
    'How should I build a practical 30-day action plan when starting from limited clarity?',
    'What key trade-offs should I weigh before committing time or budget to my next step?',
    'How do I know whether my current approach needs small refinements or a complete reset?',
    'What signals or benchmarks indicate I am ready to move to the next stage?',
    'How do you tailor your guidance when someone is balancing competing priorities?',
  ],
};

function resolveLocalSampleCategoryKey(rawCategory) {
  const rawLower = String(rawCategory || '').toLowerCase();
  if (rawLower.includes('education') || rawLower.includes('admission') || rawLower.includes('study')) {
    return 'education';
  }
  if (rawLower.includes('creator') || rawLower.includes('influencer') || rawLower.includes('content')) {
    return 'creator';
  }
  const canonical = normalizeCategoryKey(rawCategory);
  if (canonical && SAMPLE_QUESTIONS_BY_CATEGORY[canonical]) {
    return canonical;
  }
  return 'default';
}

export function buildLocalSampleQuestions(context = {}) {
  const category = clip(context.category, 80);
  const title = clip(context.professionalTitle, 80);
  const skills = asFlexibleStringList(context.skills, 6);
  const focusAreas = sanitizeSampleFocusAreas(context.focusAreas, context.languages);
  const topics = [...new Set([...skills, ...focusAreas])].slice(0, 4);
  const catKey = resolveLocalSampleCategoryKey(category);

  const skillTailored = [];
  if (topics[0]) {
    skillTailored.push(
      `What are the most common pitfalls you see with ${topics[0]}, and how should I avoid them?`,
      `How should I structure a practical 30-day roadmap for ${topics[0]} with limited time and budget?`,
    );
  }
  if (topics[1]) {
    skillTailored.push(
      `When evaluating trade-offs in ${topics[1]}, which decisions matter most in the beginning?`,
    );
  }
  if (topics[2]) {
    skillTailored.push(
      `How do I assess whether my current approach to ${topics[2]} is working or needs a reset?`,
    );
  }
  if (title) {
    skillTailored.push(
      `In your experience as a ${title}, what separates quick wins from durable long-term results?`,
    );
  } else if (category) {
    skillTailored.push(
      `What should I prepare before a ${category} consultation to get the most actionable takeaways?`,
    );
  }

  const categoryPool = SAMPLE_QUESTIONS_BY_CATEGORY[catKey] || SAMPLE_QUESTIONS_BY_CATEGORY.default;
  const combined = [...skillTailored, ...categoryPool, ...SAMPLE_QUESTIONS_BY_CATEGORY.default];

  const seen = new Set();
  const questions = [];
  for (const candidate of combined) {
    const cleaned = cleanSampleQuestion(candidate);
    if (!cleaned) continue;
    const key = normalizeSampleQuestionKey(cleaned);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    questions.push(cleaned);
    if (questions.length >= SAMPLE_QUESTION_COUNT) break;
  }

  return questions;
}

function buildSampleQuestionsPrompt(context) {
  const category = clip(context.category, 80) || 'Not specified';
  const title = clip(context.professionalTitle, 80) || 'Not specified';
  const skills = asFlexibleStringList(context.skills, 10);
  const focusAreas = sanitizeSampleFocusAreas(context.focusAreas, context.languages);
  const targetAudience = clip(
    Array.isArray(context.targetAudience) ? context.targetAudience.join(', ') : context.targetAudience,
    160,
  );
  const bio = clip(context.bio || context.tagLine, 200);

  return [
    'You generate realistic client consultation questions for an expert profile on Jatayu Connect (an Indian 1:1 expert consultation marketplace).',
    'Return valid JSON only in this exact structure:',
    '{"questions": ["Question 1?", "Question 2?", "Question 3?", "Question 4?", "Question 5?", "Question 6?", "Question 7?"]}',
    '',
    'Rules:',
    `- Generate EXACTLY ${SAMPLE_QUESTION_COUNT} distinct first-person questions a prospective client (seeker) would ask this expert to evaluate their expertise before booking a session.`,
    '- Tailor every question specifically to the expert’s category, skills, professional title, and focus areas.',
    '- Cover diverse consultation angles across the 7 questions: (1) strategic decision-making, (2) first steps / roadmap, (3) common mistakes to avoid, (4) practical execution / trade-offs, (5) growth or scaling, (6) career or business transition edge case, and (7) high-impact review or audit.',
    '- Each question MUST be a single natural sentence ending with "?", between 25 and 160 characters, with no numbering prefixes ("1.", "Q1:") and no surrounding quotation marks.',
    '- Do NOT invent employers, degrees, certifications, or specialties not present in the context.',
    '',
    'Expert Context:',
    `- Category: ${category}`,
    `- Professional Title: ${title}`,
    `- Skills: ${skills.join(', ') || 'Not specified'}`,
    `- Focus Areas: ${focusAreas.join(', ') || 'Not specified'}`,
    targetAudience ? `- Target Audience: ${targetAudience}` : '',
    bio ? `- Profile Summary: ${bio}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function suggestExpertSampleQuestions(context = {}) {
  const sanitizedFocusAreas = sanitizeSampleFocusAreas(context.focusAreas, context.languages);
  const normalizedContext = {
    ...context,
    skills: asFlexibleStringList(context.skills, 10),
    focusAreas: sanitizedFocusAreas,
  };
  const fallbackQuestions = buildLocalSampleQuestions(normalizedContext);

  let settings;
  try {
    settings = await readAiSettings();
  } catch {
    return {
      questions: fallbackQuestions,
      source: 'fallback',
      notice: AI_FALLBACK_NOTICE,
    };
  }

  if (!settings.configured) {
    return {
      questions: fallbackQuestions,
      source: 'fallback',
      notice: AI_FALLBACK_NOTICE,
    };
  }

  try {
    const raw = await completeChat({
      settings,
      prompt: buildSampleQuestionsPrompt(normalizedContext),
    });
    const parsed = parseJsonObject(raw);
    const rawList = Array.isArray(parsed?.questions)
      ? parsed.questions
      : Array.isArray(parsed)
        ? parsed
        : [];

    const seen = new Set();
    const cleaned = [];
    for (const item of rawList) {
      const question = cleanSampleQuestion(item);
      if (!question) continue;
      const key = normalizeSampleQuestionKey(question);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      cleaned.push(question);
      if (cleaned.length >= SAMPLE_QUESTION_COUNT) break;
    }

    if (cleaned.length === 0) {
      return {
        questions: fallbackQuestions,
        source: 'fallback',
        notice: AI_FALLBACK_NOTICE,
      };
    }

    for (const fallbackQuestion of fallbackQuestions) {
      if (cleaned.length >= SAMPLE_QUESTION_COUNT) break;
      const key = normalizeSampleQuestionKey(fallbackQuestion);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      cleaned.push(fallbackQuestion);
    }

    return {
      questions: cleaned.slice(0, SAMPLE_QUESTION_COUNT),
      source: 'ai',
    };
  } catch {
    return {
      questions: fallbackQuestions,
      source: 'fallback',
      notice: AI_FALLBACK_NOTICE,
    };
  }
}

const SAMPLE_ANSWER_IMPROVE_MAX_CHARS = 1000;
const SAMPLE_ANSWER_TONES = new Set(['casual', 'professional', 'concise']);

function normalizeSampleAnswerTone(tone) {
  const normalized = String(tone || '').trim().toLowerCase();
  return SAMPLE_ANSWER_TONES.has(normalized) ? normalized : 'professional';
}

function normalizeSampleDraftInput(value) {
  if (typeof value !== 'string') {
    throw new Error('INVALID_SAMPLE_ANSWER');
  }
  const normalized = value
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (normalized.length < 1 || normalized.length > SAMPLE_ANSWER_IMPROVE_MAX_CHARS) {
    throw new Error('INVALID_SAMPLE_ANSWER');
  }
  return normalized;
}

function ensureSentenceEnding(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) return '';
  return /[.!?]$/.test(cleaned) ? cleaned : `${cleaned}.`;
}

function cleanImprovedAnswerVariant(value, fallbackValue) {
  const candidate = typeof value === 'string'
    ? value.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    : '';
  if (!candidate) {
    return clip(fallbackValue, SAMPLE_ANSWER_IMPROVE_MAX_CHARS);
  }
  return clip(candidate, SAMPLE_ANSWER_IMPROVE_MAX_CHARS);
}

export function buildLocalImprovedSampleAnswers({ question, draftAnswer, expert = {} } = {}) {
  const draft = ensureSentenceEnding(clip(draftAnswer, 820));
  const title = clip(expert?.professionalTitle || expert?.category || 'advisor', 80);
  const skills = asFlexibleStringList(expert?.skills, 4);
  const skillHighlight = skills[0] || '';
  const hasQuestion = typeof question === 'string' && question.trim().length > 0;

  const professionalLead = skillHighlight
    ? `As a ${title} working closely with ${skillHighlight}, I recommend starting with clear priorities before committing to execution.`
    : `From my experience advising clients on this, the strongest results come from aligning your constraints and measurable milestones early.`;
  const professional = clip(
    `${professionalLead} ${draft} In a consultation, we would map out the immediate trade-offs and a practical action plan tailored to your situation.`,
    SAMPLE_ANSWER_IMPROVE_MAX_CHARS,
  );

  const casualLead = hasQuestion
    ? 'Great question — here is how I usually walk clients through this:'
    : 'Here is how I usually walk clients through this:';
  const casual = clip(
    `${casualLead} ${draft} Happy to dig into your specific setup and help you decide the smartest next move together.`,
    SAMPLE_ANSWER_IMPROVE_MAX_CHARS,
  );

  const concise = clip(
    `${draft} Focus first on the highest-leverage bottleneck, validate assumptions early, and execute in clear, measurable steps.`,
    SAMPLE_ANSWER_IMPROVE_MAX_CHARS,
  );

  return { casual, professional, concise };
}

function buildSampleAnswerImprovePrompt({ question, draftAnswer, tone, expert = {} }) {
  const title = clip(expert?.professionalTitle, 100);
  const category = clip(expert?.category, 80);
  const skills = asFlexibleStringList(expert?.skills, 8);
  const focusAreas = sanitizeSampleFocusAreas(expert?.focusAreas, expert?.languages);

  return [
    'You are an editorial writing assistant helping an approved domain expert on a paid consultation marketplace polish a public sample answer.',
    'Write strictly in the FIRST-PERSON EXPERT ADVISORY VOICE answering a prospective seeker\'s question. NEVER write from the seeker\'s perspective asking for help.',
    '',
    question ? `Sample Question Being Answered: "${clip(question, 300)}"` : 'Sample Question Being Answered: General domain advice',
    category ? `Expert Category: ${category}` : '',
    title ? `Expert Title: ${title}` : '',
    skills.length > 0 ? `Expert Skills: ${skills.join(', ')}` : '',
    focusAreas.length > 0 ? `Focus Areas: ${focusAreas.join(', ')}` : '',
    `Preferred Default Tone: ${tone}`,
    `Expert's Draft Answer: "${draftAnswer}"`,
    '',
    'Requirements:',
    '- Preserve the expert\'s core insights, specifics, and intent while improving clarity, structure, credibility, and readability.',
    '- Write three distinct versions: "casual" (warm, approachable mentor tone), "professional" (polished, authoritative advisory tone), and "concise" (crisp, high-signal takeaway).',
    '- Each version MUST be natural first-person expert prose with NO headings, NO markdown bullets, and NO metadata labels.',
    '- Keep each version between 40 and 950 characters (strictly <= 1000 characters).',
    '- Return strictly a JSON object with keys "casual", "professional", and "concise".',
  ].filter(Boolean).join('\n');
}

/**
 * Improves an expert's sample-answer draft across casual, professional, and concise tones.
 * Throws INVALID_SAMPLE_ANSWER if draftAnswer is empty or > 1000 characters.
 * Falls back safely to deterministic advisory templates when AI is unconfigured or unavailable.
 */
export async function improveExpertSampleAnswer({
  question = '',
  draftAnswer,
  tone = 'professional',
  expert = {},
} = {}) {
  const normalizedDraft = normalizeSampleDraftInput(draftAnswer);
  const normalizedTone = normalizeSampleAnswerTone(tone);
  const cleanQuestion = clip(question, 300);
  const fallbackOptions = buildLocalImprovedSampleAnswers({
    question: cleanQuestion,
    draftAnswer: normalizedDraft,
    expert,
  });

  const buildFallbackResult = () => ({
    improved: fallbackOptions[normalizedTone] || fallbackOptions.professional,
    options: fallbackOptions,
    source: 'fallback',
    notice: AI_FALLBACK_NOTICE,
  });

  let settings;
  try {
    settings = await readAiSettings();
  } catch {
    return buildFallbackResult();
  }

  if (!settings?.configured) {
    return buildFallbackResult();
  }

  try {
    const raw = await completeChat({
      settings,
      prompt: buildSampleAnswerImprovePrompt({
        question: cleanQuestion,
        draftAnswer: normalizedDraft,
        tone: normalizedTone,
        expert,
      }),
    });
    const parsed = parseJsonObject(raw);
    const hasAiOption = Boolean(
      (typeof parsed?.casual === 'string' && parsed.casual.trim())
      || (typeof parsed?.professional === 'string' && parsed.professional.trim())
      || (typeof parsed?.concise === 'string' && parsed.concise.trim()),
    );

    if (!hasAiOption) {
      return buildFallbackResult();
    }

    const options = {
      casual: cleanImprovedAnswerVariant(parsed?.casual, fallbackOptions.casual),
      professional: cleanImprovedAnswerVariant(parsed?.professional || parsed?.prof, fallbackOptions.professional),
      concise: cleanImprovedAnswerVariant(parsed?.concise || parsed?.con, fallbackOptions.concise),
    };

    return {
      improved: options[normalizedTone] || options.professional,
      options,
      source: 'ai',
    };
  } catch {
    return buildFallbackResult();
  }
}
