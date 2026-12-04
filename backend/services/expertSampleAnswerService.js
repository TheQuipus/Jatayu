import { Op } from 'sequelize';
import { Expert, ExpertSampleAnswer, expertDb } from '../models/index.js';
import { improveExpertSampleAnswer, suggestExpertSampleQuestions } from '../utils/aiService.js';

export const APPROVED_EXPERT_STATUSES = new Set(['approved', 'active']);
export const MAX_PUBLISHED_SAMPLE_ANSWERS = 5;
export const MAX_SAMPLE_QUESTIONS = 7;
export const SAMPLE_ANSWER_MIN_CHARS = 20;
export const SAMPLE_ANSWER_MAX_CHARS = 1000;

export function isExpertEligibleForSampleAnswers(expert) {
  if (!expert || expert.isBlacklisted) return false;
  return APPROVED_EXPERT_STATUSES.has(String(expert.status || '').trim().toLowerCase());
}

function parseJsonObject(value) {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    const numericKeys = Object.keys(value).filter((key) => /^\d+$/.test(key));
    if (numericKeys.length > 0 && numericKeys.length === Object.keys(value).length) {
      const reconstructed = numericKeys
        .sort((a, b) => Number(a) - Number(b))
        .map((key) => value[key])
        .join('');
      return parseJsonObject(reconstructed);
    }
    return value;
  }
  return {};
}

function hasSavedAnswer(row) {
  return typeof row?.answer === 'string' && row.answer.trim().length > 0;
}

export function normalizeSampleAnswerText(value) {
  if (typeof value !== 'string') {
    throw new Error('INVALID_SAMPLE_ANSWER');
  }
  const normalized = value
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (normalized.length < SAMPLE_ANSWER_MIN_CHARS || normalized.length > SAMPLE_ANSWER_MAX_CHARS) {
    throw new Error('INVALID_SAMPLE_ANSWER');
  }
  return normalized;
}

export function buildSampleAnswersSummary(rows = [], eligible = true) {
  if (!eligible) {
    return {
      eligible: false,
      publishedCount: 0,
      draftCount: 0,
      suggestedCount: 0,
      maxPublished: MAX_PUBLISHED_SAMPLE_ANSWERS,
      remainingPublishSlots: 0,
      maxQuestions: MAX_SAMPLE_QUESTIONS,
      completed: false,
    };
  }

  let publishedCount = 0;
  let draftCount = 0;
  let suggestedCount = 0;

  for (const row of rows) {
    if (!row) continue;
    if (hasSavedAnswer(row)) {
      if (row.isPublished === true) {
        publishedCount += 1;
      } else {
        draftCount += 1;
      }
    } else {
      suggestedCount += 1;
    }
  }

  return {
    eligible: true,
    publishedCount,
    draftCount,
    suggestedCount,
    maxPublished: MAX_PUBLISHED_SAMPLE_ANSWERS,
    remainingPublishSlots: Math.max(0, MAX_PUBLISHED_SAMPLE_ANSWERS - publishedCount),
    maxQuestions: MAX_SAMPLE_QUESTIONS,
    completed: publishedCount >= 1,
  };
}

export async function getExpertSampleAnswersSummary(expert) {
  if (!isExpertEligibleForSampleAnswers(expert)) {
    return buildSampleAnswersSummary([], false);
  }

  const rows = await ExpertSampleAnswer.findAll({
    where: { expertId: expert.id },
    attributes: ['id', 'answer', 'isPublished'],
  });
  return buildSampleAnswersSummary(rows, true);
}

function serializeAnswerRow(row) {
  return {
    id: row.id,
    question: row.question,
    answer: row.answer,
    isPublished: Boolean(row.isPublished),
    source: row.source || 'ai',
    sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 0,
    publishedAt: row.publishedAt || null,
    createdAt: row.createdAt || null,
    updatedAt: row.updatedAt || null,
  };
}

function serializeSuggestionRow(row) {
  return {
    id: row.id,
    question: row.question,
    source: row.source || 'ai',
    sortOrder: Number.isFinite(Number(row.sortOrder)) ? Number(row.sortOrder) : 0,
  };
}

function formatWorkspacePayload(rows = []) {
  const answered = [];
  const suggested = [];

  for (const row of rows) {
    if (hasSavedAnswer(row)) {
      answered.push(row);
    } else {
      suggested.push(row);
    }
  }

  answered.sort((a, b) => {
    const pubDiff = Number(Boolean(b.isPublished)) - Number(Boolean(a.isPublished));
    if (pubDiff !== 0) return pubDiff;
    if (a.isPublished && b.isPublished) {
      const aPub = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
      const bPub = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
      if (aPub !== bPub) return aPub - bPub;
    }
    const sortDiff = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    if (sortDiff !== 0) return sortDiff;
    const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return aCreated - bCreated;
  });

  suggested.sort((a, b) => {
    const sortDiff = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    if (sortDiff !== 0) return sortDiff;
    const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return aCreated - bCreated;
  });

  return {
    answers: answered.map(serializeAnswerRow),
    suggestedQuestions: suggested.map(serializeSuggestionRow),
    summary: buildSampleAnswersSummary(rows, true),
  };
}

function assertEligibleExpert(expert) {
  if (!expert) throw new Error('EXPERT_NOT_FOUND');
  if (!isExpertEligibleForSampleAnswers(expert)) throw new Error('EXPERT_NOT_APPROVED');
}

async function lockEligibleExpert(expertId, transaction) {
  const expert = await Expert.findByPk(expertId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  assertEligibleExpert(expert);
  return expert;
}

async function assertPublishQuota(expertId, excludeId, transaction) {
  const otherPublishedCount = await ExpertSampleAnswer.count({
    where: {
      expertId,
      isPublished: true,
      id: { [Op.ne]: excludeId },
    },
    transaction,
  });
  if (otherPublishedCount >= MAX_PUBLISHED_SAMPLE_ANSWERS) {
    throw new Error('SAMPLE_ANSWER_LIMIT_REACHED');
  }
}

export async function getExpertSampleAnswers(expertId) {
  const expert = await Expert.findByPk(expertId);
  assertEligibleExpert(expert);

  let rows = await ExpertSampleAnswer.findAll({
    where: { expertId },
    order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']],
  });

  if (rows.length === 0) {
    const metadata = parseJsonObject(expert.onboardingMetadata);
    const aiResult = await suggestExpertSampleQuestions({
      category: expert.category,
      skills: expert.skills,
      professionalTitle: expert.professionalTitle,
      focusAreas: expert.focusAreas,
      languages: metadata.languages || metadata.selectedLanguages || metadata.spokenLanguages,
      targetAudience: expert.targetAudience,
      bio: expert.bio,
      tagLine: expert.tagLine,
    });

    const source = aiResult?.source === 'fallback' ? 'fallback' : 'ai';
    const questions = Array.isArray(aiResult?.questions) ? aiResult.questions.slice(0, MAX_SAMPLE_QUESTIONS) : [];

    await expertDb.transaction(async (transaction) => {
      await lockEligibleExpert(expertId, transaction);
      const existingCount = await ExpertSampleAnswer.count({
        where: { expertId },
        transaction,
      });
      if (existingCount === 0 && questions.length > 0) {
        await ExpertSampleAnswer.bulkCreate(
          questions.map((question, index) => ({
            expertId,
            question,
            answer: null,
            isPublished: false,
            source,
            sortOrder: index,
            publishedAt: null,
          })),
          { transaction },
        );
      }
    });

    rows = await ExpertSampleAnswer.findAll({
      where: { expertId },
      order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']],
    });
  }

  return formatWorkspacePayload(rows);
}

export async function createExpertSampleAnswer(expertId, payload = {}) {
  const questionId = typeof payload?.questionId === 'string' ? payload.questionId.trim() : '';
  if (!questionId) {
    throw new Error('INVALID_SAMPLE_QUESTION');
  }

  const answer = normalizeSampleAnswerText(payload?.answer);
  const isPublished = payload?.isPublished === undefined ? true : payload.isPublished;
  if (typeof isPublished !== 'boolean') {
    throw new Error('INVALID_PUBLISH_FLAG');
  }

  return expertDb.transaction(async (transaction) => {
    await lockEligibleExpert(expertId, transaction);

    const row = await ExpertSampleAnswer.findOne({
      where: { id: questionId, expertId },
      transaction,
    });
    if (!row) {
      throw new Error('SAMPLE_ANSWER_NOT_FOUND');
    }

    const wasAnswered = hasSavedAnswer(row);

    if (isPublished) {
      await assertPublishQuota(expertId, row.id, transaction);
    }

    row.answer = answer;
    row.isPublished = isPublished;
    row.publishedAt = isPublished ? (row.publishedAt || new Date()) : null;
    await row.save({ transaction });

    const rows = await ExpertSampleAnswer.findAll({
      where: { expertId },
      order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']],
      transaction,
    });

    return {
      created: !wasAnswered,
      sampleAnswer: serializeAnswerRow(row),
      summary: buildSampleAnswersSummary(rows, true),
    };
  });
}

export async function updateExpertSampleAnswer(expertId, sampleAnswerId, payload = {}) {
  const id = typeof sampleAnswerId === 'string' ? sampleAnswerId.trim() : '';
  if (!id) {
    throw new Error('SAMPLE_ANSWER_NOT_FOUND');
  }

  const answer = normalizeSampleAnswerText(payload?.answer);
  if (payload?.isPublished !== undefined && typeof payload.isPublished !== 'boolean') {
    throw new Error('INVALID_PUBLISH_FLAG');
  }

  return expertDb.transaction(async (transaction) => {
    await lockEligibleExpert(expertId, transaction);

    const row = await ExpertSampleAnswer.findOne({
      where: { id, expertId },
      transaction,
    });
    if (!row) {
      throw new Error('SAMPLE_ANSWER_NOT_FOUND');
    }

    const nextPublished = payload?.isPublished !== undefined
      ? payload.isPublished
      : Boolean(row.isPublished);

    if (nextPublished) {
      await assertPublishQuota(expertId, row.id, transaction);
    }

    // Question text remains locked to the generated suggestion row.
    row.answer = answer;
    row.isPublished = nextPublished;
    row.publishedAt = nextPublished ? (row.publishedAt || new Date()) : null;
    await row.save({ transaction });

    const rows = await ExpertSampleAnswer.findAll({
      where: { expertId },
      order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']],
      transaction,
    });

    return {
      sampleAnswer: serializeAnswerRow(row),
      summary: buildSampleAnswersSummary(rows, true),
    };
  });
}

export async function setExpertSampleAnswerPublishStatus(expertId, sampleAnswerId, payload = {}) {
  const id = typeof sampleAnswerId === 'string' ? sampleAnswerId.trim() : '';
  if (!id) {
    throw new Error('SAMPLE_ANSWER_NOT_FOUND');
  }

  if (typeof payload?.isPublished !== 'boolean') {
    throw new Error('INVALID_PUBLISH_FLAG');
  }
  const nextPublished = payload.isPublished;

  return expertDb.transaction(async (transaction) => {
    await lockEligibleExpert(expertId, transaction);

    const row = await ExpertSampleAnswer.findOne({
      where: { id, expertId },
      transaction,
    });
    if (!row) {
      throw new Error('SAMPLE_ANSWER_NOT_FOUND');
    }

    if (nextPublished) {
      if (!hasSavedAnswer(row)) {
        throw new Error('SAMPLE_ANSWER_REQUIRED');
      }
      await assertPublishQuota(expertId, row.id, transaction);
      if (!row.isPublished || !row.publishedAt) {
        row.isPublished = true;
        row.publishedAt = row.publishedAt || new Date();
        await row.save({ transaction });
      }
    } else if (row.isPublished || row.publishedAt) {
      row.isPublished = false;
      row.publishedAt = null;
      await row.save({ transaction });
    }

    const rows = await ExpertSampleAnswer.findAll({
      where: { expertId },
      order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']],
      transaction,
    });

    return {
      sampleAnswer: hasSavedAnswer(row) ? serializeAnswerRow(row) : serializeSuggestionRow(row),
      summary: buildSampleAnswersSummary(rows, true),
    };
  });
}

export async function clearExpertSampleAnswer(expertId, sampleAnswerId) {
  const id = typeof sampleAnswerId === 'string' ? sampleAnswerId.trim() : '';
  if (!id) {
    throw new Error('SAMPLE_ANSWER_NOT_FOUND');
  }

  return expertDb.transaction(async (transaction) => {
    await lockEligibleExpert(expertId, transaction);

    const row = await ExpertSampleAnswer.findOne({
      where: { id, expertId },
      transaction,
    });
    if (!row) {
      throw new Error('SAMPLE_ANSWER_NOT_FOUND');
    }

    row.answer = null;
    row.isPublished = false;
    row.publishedAt = null;
    await row.save({ transaction });

    const rows = await ExpertSampleAnswer.findAll({
      where: { expertId },
      order: [['sortOrder', 'ASC'], ['createdAt', 'ASC']],
      transaction,
    });

    return {
      clearedId: row.id,
      suggestedQuestion: serializeSuggestionRow(row),
      summary: buildSampleAnswersSummary(rows, true),
    };
  });
}

export async function improveExpertSampleAnswerDraft(expertId, payload = {}) {
  const expert = await Expert.findByPk(expertId);
  assertEligibleExpert(expert);

  let question = typeof payload?.question === 'string' ? payload.question.trim() : '';
  const questionId = typeof payload?.questionId === 'string' ? payload.questionId.trim() : '';

  if (questionId) {
    const row = await ExpertSampleAnswer.findOne({
      where: { id: questionId, expertId },
    });
    if (!row) {
      throw new Error('SAMPLE_ANSWER_NOT_FOUND');
    }
    question = row.question || question;
  }

  const metadata = parseJsonObject(expert.onboardingMetadata);

  return improveExpertSampleAnswer({
    question,
    draftAnswer: payload?.draftAnswer,
    tone: payload?.tone,
    expert: {
      category: expert.category,
      professionalTitle: expert.professionalTitle,
      skills: expert.skills,
      focusAreas: expert.focusAreas,
      languages: metadata.languages || metadata.selectedLanguages || metadata.spokenLanguages,
    },
  });
}
