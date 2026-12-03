import {
  clearExpertSampleAnswer,
  createExpertSampleAnswer,
  getExpertSampleAnswers,
  improveExpertSampleAnswerDraft,
  setExpertSampleAnswerPublishStatus,
  updateExpertSampleAnswer,
} from '../services/expertSampleAnswerService.js';

const ERROR_RESPONSES = {
  EXPERT_NOT_FOUND: [404, 'Expert not found'],
  EXPERT_NOT_APPROVED: [403, 'Sample answers can only be managed after your expert profile is approved.'],
  SAMPLE_ANSWER_NOT_FOUND: [404, 'Sample answer not found'],
  INVALID_SAMPLE_QUESTION: [422, 'A valid suggested questionId is required.'],
  INVALID_SAMPLE_ANSWER: [422, 'Answer must be between 20 and 1000 characters.'],
  SAMPLE_ANSWER_REQUIRED: [422, 'Write an answer before publishing this sample question.'],
  INVALID_PUBLISH_FLAG: [422, 'isPublished must be a boolean.'],
  SAMPLE_ANSWER_LIMIT_REACHED: [409, 'You can publish up to 5 sample answers. Unpublish an existing answer to publish another.'],
};

function handleError(error, res, operation) {
  const [status, message] = ERROR_RESPONSES[error.message] || [500, `Unable to ${operation}`];
  if (status === 500) {
    console.error(`Expert Sample Answer ${operation} Error:`, error);
  }
  return res.status(status).json({ message, code: error.message });
}

export async function getSampleAnswers(req, res) {
  try {
    const result = await getExpertSampleAnswers(req.user.id);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(error, res, 'load sample answers');
  }
}

export async function createSampleAnswer(req, res) {
  try {
    const result = await createExpertSampleAnswer(req.user.id, req.body || {});
    return res.status(result.created ? 201 : 200).json({
      message: 'Sample answer saved successfully',
      sampleAnswer: result.sampleAnswer,
      summary: result.summary,
    });
  } catch (error) {
    return handleError(error, res, 'save sample answer');
  }
}

export async function updateSampleAnswer(req, res) {
  try {
    const result = await updateExpertSampleAnswer(
      req.user.id,
      req.params.sampleAnswerId,
      req.body || {},
    );
    return res.status(200).json({
      message: 'Sample answer updated successfully',
      sampleAnswer: result.sampleAnswer,
      summary: result.summary,
    });
  } catch (error) {
    return handleError(error, res, 'update sample answer');
  }
}

export async function setSampleAnswerPublishStatus(req, res) {
  try {
    const result = await setExpertSampleAnswerPublishStatus(
      req.user.id,
      req.params.sampleAnswerId,
      req.body || {},
    );
    return res.status(200).json({
      message: result.sampleAnswer.isPublished
        ? 'Sample answer published'
        : 'Sample answer unpublished',
      sampleAnswer: result.sampleAnswer,
      summary: result.summary,
    });
  } catch (error) {
    return handleError(error, res, 'update sample answer publish status');
  }
}

export async function deleteSampleAnswer(req, res) {
  try {
    const result = await clearExpertSampleAnswer(req.user.id, req.params.sampleAnswerId);
    return res.status(200).json({
      message: 'Sample answer cleared',
      clearedId: result.clearedId,
      suggestedQuestion: result.suggestedQuestion,
      summary: result.summary,
    });
  } catch (error) {
    return handleError(error, res, 'clear sample answer');
  }
}

export async function improveSampleAnswer(req, res) {
  try {
    const result = await improveExpertSampleAnswerDraft(req.user.id, req.body || {});
    return res.status(200).json(result);
  } catch (error) {
    if (error.message === 'INVALID_SAMPLE_ANSWER') {
      return res.status(422).json({
        message: 'Draft answer must be between 1 and 1000 characters.',
        code: error.message,
      });
    }
    return handleError(error, res, 'improve sample answer');
  }
}
