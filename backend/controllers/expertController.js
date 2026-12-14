import { Op } from 'sequelize';
import { Expert, Credential, Availability, Admin, Booking, Seeker, sequelize } from '../models/index.js';
import { generateApplicationNumber } from '../utils/applicationNumber.js';
import { expertTimeOffSlots, validateTimeOff } from '../utils/expertTimeOff.js';
import { normalizeExpertBookingPreferences } from '../config/expertBookingPreferences.js';
import { isValidPortfolioUrl } from '../utils/portfolioUrl.js';
import { validatePortfolioSamples } from '../utils/portfolioSamples.js';
import { validateExpertCertificates } from '../utils/expertCertificates.js';
import {
  AiNotConfiguredError,
  suggestExpertIdentityCopy,
  recommendExpertSkills,
} from '../utils/aiService.js';
import { triggerNotification } from '../utils/templateNotificationService.js';
import { sendNotification } from '../services/notificationService.js';
import { appendSectionAuditEvent } from '../utils/applicationAuditLog.js';
import defaultCategoryService, { CategoryError } from '../services/admin/categoryService.js';
import defaultSessionTypeService, { SessionTypeError } from '../services/admin/sessionTypeService.js';
import { recordExpertLifecycleEvent } from '../services/expert/expertTimelineService.js';
import {
  getExpertSampleAnswersSummary,
  isExpertEligibleForSampleAnswers,
} from '../services/expertSampleAnswerService.js';

function publicExpert(expert, categoryLookup = null) {
  const data = expert?.toJSON ? expert.toJSON() : { ...expert };
  delete data.password;
  if (data.onboardingMetadata) {
    if (typeof data.onboardingMetadata === 'string') {
      try {
        data.onboardingMetadata = JSON.parse(data.onboardingMetadata);
      } catch {}
    }
    if (data.onboardingMetadata && typeof data.onboardingMetadata === 'object') {
      const { pendingOtp, ...safeMetadata } = data.onboardingMetadata;
      data.onboardingMetadata = safeMetadata;
    }
  }
  if (categoryLookup && data.category) {
    const matched = categoryLookup.findCategory(data.category);
    if (matched) {
      data.categoryId = matched.id;
      data.category = matched.name;
    }
  }
  return data;
}

/**
 * Get current expert's full profile
 */
export const getProfile = async (req, res) => {
  const expertId = req.user.id;

  try {
    const expert = await Expert.findByPk(expertId, {
      include: [
        { model: Credential, as: 'credentials' },
        { model: Availability, as: 'availabilities' }
      ]
    });

    if (!expert) {
      return res.status(404).json({ message: 'Expert not found' });
    }

    const [sampleAnswersSummary, categoryLookup] = await Promise.all([
      getExpertSampleAnswersSummary(expert),
      defaultCategoryService.buildCategoryLookup().catch(() => null),
    ]);

    return res.status(200).json({
      ...publicExpert(expert, categoryLookup),
      onboardingComplete: isExpertEligibleForSampleAnswers(expert) || expert.onboardingStep === 'success',
      sampleAnswersSummary,
    });
  } catch (error) {
    console.error('Get Profile Error:', error);
    return res.status(500).json({ message: 'Server error retrieving profile', error: error.message });
  }
};

/**
 * Update expert profile data for onboarding steps
 */
function parseJsonField(value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

const MAX_ONBOARDING_METADATA_BYTES = 30 * 1024 * 1024;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function decodeCharacterMap(value) {
  if (!isPlainObject(value)) return value;
  const keys = Object.keys(value);
  if (keys.length === 0 || !keys.every((key, index) => key === String(index))) return value;
  if (!keys.every((key) => typeof value[key] === 'string')) return value;
  return keys.map((key) => value[key]).join('');
}

function normalizeOnboardingMetadata(value) {
  if (value === undefined || value === null || value === '') return undefined;

  let normalized = value;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    normalized = decodeCharacterMap(normalized);
    if (typeof normalized !== 'string') break;
    try {
      normalized = JSON.parse(normalized);
    } catch {
      throw new TypeError('onboardingMetadata must contain valid JSON');
    }
  }

  if (!isPlainObject(normalized)) {
    throw new TypeError('onboardingMetadata must be a JSON object');
  }
  if (Buffer.byteLength(JSON.stringify(normalized), 'utf8') > MAX_ONBOARDING_METADATA_BYTES) {
    throw new RangeError('onboardingMetadata must not exceed 30 MB');
  }
  return normalized;
}

async function findTimeOffBookingConflicts(expertId, timeOff, requestedTimezone) {
  if (!timeOff?.length) return [];
  const expert = await Expert.findByPk(expertId, { attributes: ['id', 'timezone'] });
  if (!expert) return null;
  const ranges = expertTimeOffSlots({
    timezone: requestedTimezone || expert.timezone || 'Asia/Kolkata',
    onboardingMetadata: { timeOff },
  });
  return Booking.findAll({
    where: {
      expertId,
      status: 'confirmed',
      [Op.or]: ranges.map((range) => ({
        scheduledStartAt: { [Op.lt]: new Date(range.endAt) },
        scheduledEndAt: { [Op.gt]: new Date(range.startAt) },
      })),
    },
    include: [{ model: Seeker, as: 'seeker', attributes: ['id', 'fullName'] }],
    order: [['scheduledStartAt', 'ASC']],
  });
}

export const updateProfile = async (req, res) => {
  const expertId = req.user.id;
  const body = req.body;
  const {
    step, // 'category', 'skills', 'experience', 'identity', 'credentials', 'preferences', 'audience', 'availability'
    fullName,
    category,
    experienceLevel,
    professionalTitle,
    tagLine,
    bio,
    timezone,
  } = body;

  const skills = parseJsonField(body.skills);
  const credentials = parseJsonField(body.credentials);
  const selectedFormats = parseJsonField(body.selectedFormats);
  const selectedLengths = parseJsonField(body.selectedLengths);
  const formatPrices = parseJsonField(body.formatPrices);
  const targetAudience = parseJsonField(body.targetAudience);
  const focusAreas = parseJsonField(body.focusAreas);
  const availabilitySlots = parseJsonField(body.availabilitySlots);
  let onboardingMetadata;
  try {
    onboardingMetadata = normalizeOnboardingMetadata(body.onboardingMetadata);
    if (onboardingMetadata && Object.hasOwn(onboardingMetadata, 'portfolio')) {
      const portfolio = onboardingMetadata.portfolio;
      if (portfolio !== null && portfolio !== undefined && String(portfolio).trim() !== '' &&
        (typeof portfolio !== 'string' || !isValidPortfolioUrl(portfolio))) {
        throw new TypeError('Portfolio URL must be a valid absolute HTTP or HTTPS URL');
      }
    }
    if (onboardingMetadata && Object.hasOwn(onboardingMetadata, 'portfolioSamples')) {
      onboardingMetadata.portfolioSamples = validatePortfolioSamples(onboardingMetadata.portfolioSamples);
    }
    if (onboardingMetadata && Object.hasOwn(onboardingMetadata, 'certificates')) {
      onboardingMetadata.certificates = validateExpertCertificates(onboardingMetadata.certificates);
    }
    if (onboardingMetadata && Object.hasOwn(onboardingMetadata, 'timeOff')) {
      onboardingMetadata.timeOff = validateTimeOff(onboardingMetadata.timeOff);
    }
    if (onboardingMetadata && Object.hasOwn(onboardingMetadata, 'bookingPreferences')) {
      onboardingMetadata.bookingPreferences = normalizeExpertBookingPreferences(
        onboardingMetadata.bookingPreferences,
      );
    }
  } catch (error) {
    return res.status(422).json({ message: error.message });
  }

  try {
    if (onboardingMetadata && Object.hasOwn(onboardingMetadata, 'timeOff')) {
      const conflicts = await findTimeOffBookingConflicts(
        expertId,
        onboardingMetadata.timeOff,
        timezone,
      );
      if (conflicts === null) return res.status(404).json({ message: 'Expert not found' });
      if (conflicts.length > 0) {
        return res.status(409).json({
          message: 'Time off overlaps an active or scheduled session',
          code: 'TIME_OFF_BOOKING_CONFLICT',
          conflicts: conflicts.map((booking) => ({
            bookingId: booking.id,
            seekerName: booking.seeker?.fullName || 'Seeker',
            subject: booking.subject,
            scheduledStartAt: booking.scheduledStartAt,
            scheduledEndAt: booking.scheduledEndAt,
          })),
        });
      }
    }

    const expertExists = await sequelize.transaction(async (transaction) => {
      const expert = await Expert.findByPk(expertId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!expert) return false;

      // Check if any sections are approved and locked while application is on hold/unapproved
      let currentMetadata = {};
      try {
        currentMetadata = normalizeOnboardingMetadata(expert.onboardingMetadata) || {};
      } catch {
        currentMetadata = {};
      }

      const clarifications = currentMetadata.sectionClarifications || {};
      const sectionDecisions = currentMetadata.sectionDecisions || {};
      const isUnapprovedOrOnHold = expert.status === 'on_hold' || expert.status === 'in_review' || expert.status === 'pending_review' || expert.status === 'pending';
      const isSectionApproved = (secKey) => isUnapprovedOrOnHold && sectionDecisions[secKey]?.decision === 'approve';

      // Update fields based on which onboarding step/data is sent (preserving locked approved sections)
      if (!isSectionApproved('profile')) {
        if (fullName !== undefined) {
          const normalizedName = String(fullName).trim();
          if (!normalizedName) throw new TypeError('fullName cannot be empty');
          expert.fullName = normalizedName;
        }
        if (professionalTitle !== undefined) expert.professionalTitle = professionalTitle;
        if (tagLine !== undefined) expert.tagLine = tagLine;
        if (bio !== undefined) expert.bio = bio;
        if (req.file) {
          expert.profilePhotoSrc = `/uploads/${req.file.filename}`;
        } else if (req.body.profilePhotoSrc !== undefined) {
          expert.profilePhotoSrc = req.body.profilePhotoSrc;
        }
      }

      if (!isSectionApproved('category')) {
        if (category !== undefined) {
          const nextCat = String(category ?? '').trim();
          const currentCat = String(expert.category ?? '').trim();
          let assignedCategory = category;
          if (nextCat && nextCat !== currentCat) {
            try {
              const validation = await defaultCategoryService.validateAssignableCategory(nextCat);
              if (validation?.category?.id) {
                assignedCategory = validation.category.id;
              }
            } catch (catErr) {
              if (catErr instanceof CategoryError) throw catErr;
            }
          }
          expert.category = assignedCategory;
        }
        if (skills !== undefined) expert.skills = skills;
        if (experienceLevel !== undefined) expert.experienceLevel = experienceLevel;
      }

      if (!isSectionApproved('audience')) {
        if (targetAudience !== undefined) {
          expert.targetAudience = Array.isArray(targetAudience)
            ? JSON.stringify(targetAudience)
            : targetAudience;
        }
        if (focusAreas !== undefined) expert.focusAreas = focusAreas;
      }

      if (!isSectionApproved('availability')) {
        if (timezone !== undefined) expert.timezone = timezone;
      }

      if (!isSectionApproved('preferences')) {
        if (selectedFormats !== undefined) {
          const nextFormats = Array.isArray(selectedFormats) ? selectedFormats : [];
          const existingFormats = Array.isArray(expert.selectedFormats)
            ? expert.selectedFormats
            : (parseJsonField(expert.selectedFormats) || []);
          const stLookup = await defaultSessionTypeService.buildSessionTypeLookup({ includeInactive: true }).catch(() => null);
          const existingCanonicalIds = new Set(
            existingFormats.map((f) => stLookup?.findSessionType(f)?.id || String(f || '').trim().toLowerCase()),
          );
          for (const fmt of nextFormats) {
            const canonicalId = stLookup?.findSessionType(fmt)?.id || String(fmt || '').trim().toLowerCase();
            if (canonicalId && !existingCanonicalIds.has(canonicalId)) {
              await defaultSessionTypeService.validateAssignableSessionType(fmt);
            }
          }
          expert.selectedFormats = selectedFormats;
        }
        if (selectedLengths !== undefined) expert.selectedLengths = selectedLengths;
        if (formatPrices !== undefined) expert.formatPrices = formatPrices;
      }

      if (onboardingMetadata !== undefined) {
        let storedMetadata = {};
        try {
          storedMetadata = normalizeOnboardingMetadata(expert.onboardingMetadata) || {};
        } catch (error) {
          console.warn(`Resetting invalid onboardingMetadata for expert ${expertId}: ${error.message}`);
        }

        // Filter metadata to prevent overwriting approved section metadata
        const filteredIncomingMeta = { ...onboardingMetadata };
        if (isSectionApproved('experience')) {
          delete filteredIncomingMeta.portfolio;
          delete filteredIncomingMeta.linkedin;
        }
        if (isSectionApproved('credentials')) {
          delete filteredIncomingMeta.governmentId;
          delete filteredIncomingMeta.kycPhotos;
          delete filteredIncomingMeta.kycVideoUrl;
          delete filteredIncomingMeta.certificates;
          delete filteredIncomingMeta.portfolioSamples;
        }
        if (isSectionApproved('preferences')) {
          delete filteredIncomingMeta.acceptCustomRequests;
        }
        if (isSectionApproved('audience')) {
          delete filteredIncomingMeta.audiences;
          delete filteredIncomingMeta.languages;
        }

        expert.onboardingMetadata = {
          ...storedMetadata,
          ...filteredIncomingMeta,
          ...(storedMetadata.isBlacklisted !== undefined ? { isBlacklisted: storedMetadata.isBlacklisted } : {}),
          ...(storedMetadata.blacklistedAt !== undefined ? { blacklistedAt: storedMetadata.blacklistedAt } : {}),
        };
      }

      // Check which unapproved sections were updated
      let clarificationsUpdated = false;
      const updatedSections = new Set();
      if (!isSectionApproved('category') && (category !== undefined || skills !== undefined || experienceLevel !== undefined)) {
        updatedSections.add('category');
      }
      if (!isSectionApproved('experience') && (credentials !== undefined || (onboardingMetadata && (onboardingMetadata.portfolio !== undefined || onboardingMetadata.linkedin !== undefined)))) {
        updatedSections.add('experience');
      }
      if (!isSectionApproved('profile') && (fullName !== undefined || professionalTitle !== undefined || tagLine !== undefined || bio !== undefined || req.file)) {
        updatedSections.add('profile');
      }
      if (!isSectionApproved('credentials') && onboardingMetadata && (onboardingMetadata.governmentId !== undefined || onboardingMetadata.kycVideoUrl !== undefined || onboardingMetadata.certificates !== undefined || onboardingMetadata.portfolioSamples !== undefined || onboardingMetadata.kycPhotos !== undefined)) {
        updatedSections.add('credentials');
      }
      if (!isSectionApproved('preferences') && (selectedFormats !== undefined || selectedLengths !== undefined || formatPrices !== undefined || (onboardingMetadata && onboardingMetadata.acceptCustomRequests !== undefined))) {
        updatedSections.add('preferences');
      }
      if (!isSectionApproved('audience') && (targetAudience !== undefined || focusAreas !== undefined || (onboardingMetadata && (onboardingMetadata.audiences !== undefined || onboardingMetadata.languages !== undefined)))) {
        updatedSections.add('audience');
      }
      if (!isSectionApproved('availability') && (availabilitySlots !== undefined || timezone !== undefined)) {
        updatedSections.add('availability');
      }

      // Check which unapproved sections were updated or submitted for review
      let currentAuditLogs = currentMetadata.sectionAuditLogs || [];
      const isReviewSubmit = Boolean(onboardingMetadata && onboardingMetadata.clarificationsAllSubmitted);
      for (const [secKey, clar] of Object.entries(clarifications)) {
        if (clar && clar.status === 'waiting') {
          if (updatedSections.has(secKey) || isReviewSubmit) {
            clar.status = 'received';
            clar.receivedAt = new Date().toISOString();
            clarificationsUpdated = true;
            if (sectionDecisions[secKey]) {
              sectionDecisions[secKey].clarificationStatus = 'received';
              sectionDecisions[secKey].clarificationReceivedAt = new Date().toISOString();
            }
            currentAuditLogs = appendSectionAuditEvent(currentAuditLogs, {
              sectionId: secKey,
              action: 'clarification_response',
              badgeLabel: 'RESPONSE RECEIVED',
              note: 'Expert updated profile details in response to clarification request.',
            }, { id: expert.id, fullName: expert.fullName, role: 'Expert' });
          }
        }
      }

      if (clarificationsUpdated) {
        currentMetadata.sectionClarifications = clarifications;
        currentMetadata.sectionDecisions = sectionDecisions;
        currentMetadata.sectionAuditLogs = currentAuditLogs;
        expert.onboardingMetadata = currentMetadata;
      }

      if (clarificationsUpdated || onboardingMetadata !== undefined) {
        expert.changed('onboardingMetadata', true);
      }

      if (step) expert.onboardingStep = step;
      await expert.save({ transaction });

      if (!isSectionApproved('experience') && credentials !== undefined && Array.isArray(credentials)) {
        await Credential.destroy({ where: { expertId }, transaction });
        const credentialsToCreate = credentials.map(cred => ({
          expertId,
          type: cred.type,
          title: cred.title,
          institution: cred.institution,
          startYear: cred.startYear,
          endYear: cred.endYear ?? null,
          description: cred.description || null
        }));
        if (credentialsToCreate.length > 0) {
          await Credential.bulkCreate(credentialsToCreate, { transaction });
        }
      }

      if (!isSectionApproved('availability') && availabilitySlots !== undefined && Array.isArray(availabilitySlots)) {
        await Availability.destroy({ where: { expertId }, transaction });
        const slotsToCreate = availabilitySlots.map(slot => ({
          expertId,
          days: slot.days,
          fromTime: slot.from,
          toTime: slot.to
        }));
        if (slotsToCreate.length > 0) {
          await Availability.bulkCreate(slotsToCreate, { transaction });
        }
      }

      return true;
    });

    if (!expertExists) {
      return res.status(404).json({ message: 'Expert not found' });
    }

    // Fetch refreshed profile to return
    const updatedProfile = await Expert.findByPk(expertId, {
      include: [
        { model: Credential, as: 'credentials' },
        { model: Availability, as: 'availabilities' }
      ]
    });

    if (updatedProfile && ['approved', 'active'].includes(updatedProfile.status)) {
      const minuteBucket = Math.floor(Date.now() / 60000);
      const pricingChanged = formatPrices !== undefined || selectedFormats !== undefined || selectedLengths !== undefined;
      const availabilityChanged = availabilitySlots !== undefined || timezone !== undefined || Boolean(onboardingMetadata && Object.hasOwn(onboardingMetadata, 'timeOff'));
      const profileChanged = fullName !== undefined || professionalTitle !== undefined || tagLine !== undefined || bio !== undefined || Boolean(req.file);

      if (pricingChanged) {
        void recordExpertLifecycleEvent({
          expertId: updatedProfile.id,
          category: 'profile',
          eventType: 'pricing_updated',
          title: 'Pricing & Formats Updated',
          badgeLabel: 'PRICING UPDATED',
          description: 'Expert updated consultation formats or pricing.',
          actorType: 'expert',
          actorId: updatedProfile.id,
          actorName: updatedProfile.fullName,
          actorRole: 'Expert',
          dedupeKey: `pricing:${updatedProfile.id}:${minuteBucket}`,
        });
      }
      if (availabilityChanged) {
        void recordExpertLifecycleEvent({
          expertId: updatedProfile.id,
          category: 'profile',
          eventType: 'availability_updated',
          title: 'Availability Updated',
          badgeLabel: 'SCHEDULE UPDATED',
          description: 'Expert updated weekly availability, timezone, or time off.',
          actorType: 'expert',
          actorId: updatedProfile.id,
          actorName: updatedProfile.fullName,
          actorRole: 'Expert',
          dedupeKey: `availability:${updatedProfile.id}:${minuteBucket}`,
        });
      }
      if (profileChanged && !pricingChanged && !availabilityChanged) {
        void recordExpertLifecycleEvent({
          expertId: updatedProfile.id,
          category: 'profile',
          eventType: 'profile_updated',
          title: 'Profile Details Updated',
          badgeLabel: 'PROFILE UPDATED',
          description: 'Expert updated public profile details.',
          actorType: 'expert',
          actorId: updatedProfile.id,
          actorName: updatedProfile.fullName,
          actorRole: 'Expert',
          dedupeKey: `profile:${updatedProfile.id}:${minuteBucket}`,
        });
      }
    }

    const categoryLookup = await defaultCategoryService.buildCategoryLookup().catch(() => null);
    return res.status(200).json({
      message: 'Profile updated successfully',
      expert: publicExpert(updatedProfile, categoryLookup)
    });
  } catch (error) {
    // Do not log the complete Sequelize error: it may contain the full SQL payload.
    console.error('Update Profile Error:', {
      name: error.name,
      message: error.message,
      code: error.parent?.code || error.code,
    });
    if (error instanceof CategoryError || error instanceof SessionTypeError) {
      return res.status(error.status).json({ message: error.message, code: error.code });
    }
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    const databaseUnavailable = error.name === 'SequelizeConnectionError'
      || error.name === 'SequelizeConnectionAcquireTimeoutError'
      || error.parent?.fatal === true
      || ['PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'ECONNREFUSED'].includes(error.parent?.code || error.code);
    return res.status(databaseUnavailable ? 503 : 500).json({
      message: databaseUnavailable
        ? 'Database connection was interrupted. Please retry.'
        : 'Server error updating profile',
      error: error.message,
    });
  }
};

/**
 * Submit onboarding details for final review
 */
export const submitOnboarding = async (req, res) => {
  const expertId = req.user.id;

  try {
    const expert = await Expert.findByPk(expertId);
    if (!expert) {
      return res.status(404).json({ message: 'Expert not found' });
    }

    // Set status to pending review and mark onboarding as complete
    if (!expert.applicationNumber) {
      expert.applicationNumber = await generateApplicationNumber();
    }
    expert.submittedAt = new Date();
    expert.status = 'pending_review';
    expert.onboardingStep = 'success';
    await expert.save();

    triggerNotification('EXPERT_ONBOARDING_UNDER_REVIEW', {
      email: expert.email,
      phone: expert.phone,
      name: expert.fullName,
      data: {
        application_number: expert.applicationNumber,
      },
    }).catch((err) => console.error('[Notification Trigger Warning] Expert under review email failed:', err.message));

    const admins = await Admin.findAll({ attributes: ['id'] });
    await Promise.all(admins.map((admin) => sendNotification({ recipientType: 'admin', recipientId: admin.id,
      eventType: 'expert.onboarding_submitted', dedupeKey: `expert.onboarding_submitted:${expert.id}:${admin.id}`,
      title: 'New expert application', body: `${expert.fullName} submitted an application for review.`,
      href: `/admin/review/${expert.applicationNumber}/`, data: { expertId: expert.id, applicationNumber: expert.applicationNumber } })));

    const categoryLookup = await defaultCategoryService.buildCategoryLookup().catch(() => null);
    return res.status(200).json({
      message: 'Onboarding completed and submitted for review successfully',
      expert: publicExpert(expert, categoryLookup)
    });
  } catch (error) {
    console.error('Submit Onboarding Error:', error);
    return res.status(500).json({ message: 'Server error during submission', error: error.message });
  }
};

function asList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function credentialsToContext(credentials = []) {
  const employment = [];
  const education = [];

  for (const cred of credentials) {
    if (!cred) continue;
    if (cred.type === 'education') {
      education.push({
        degree: cred.title,
        institution: cred.institution,
        fieldOfStudy: cred.description,
      });
    } else {
      employment.push({
        jobTitle: cred.title,
        company: cred.institution,
        responsibilities: cred.description,
      });
    }
  }

  return { employment, education };
}

/**
 * Suggest tag line + brief introduction from prior onboarding selections.
 */
export const suggestOnboardingIdentity = async (req, res) => {
  const expertId = req.user.id;
  const body = req.body || {};

  try {
    const expert = await Expert.findByPk(expertId, {
      include: [{ model: Credential, as: 'credentials' }],
    });

    if (!expert) {
      return res.status(404).json({ message: 'Expert not found' });
    }

    const fromDb = credentialsToContext(expert.credentials || []);
    const metadata = expert.onboardingMetadata || {};
    const skills = body.skills ?? expert.skills;
    const languages = body.languages ?? metadata.languages ?? expert.focusAreas;

    const suggestion = await suggestExpertIdentityCopy({
      fullName: body.fullName || expert.fullName,
      category: body.category || expert.category,
      skills: asList(skills),
      experienceLevel: body.experienceLevel || expert.experienceLevel,
      professionalTitle: body.professionalTitle || expert.professionalTitle,
      languages: asList(languages),
      employment: Array.isArray(body.employment) && body.employment.length > 0
        ? body.employment
        : fromDb.employment,
      education: Array.isArray(body.education) && body.education.length > 0
        ? body.education
        : fromDb.education,
      currentTagLine: body.currentTagLine || body.tagLine,
      currentBio: body.currentBio || body.bio || body.briefIntroduction,
      currentProfessionalTitle: body.currentProfessionalTitle || body.professionalTitle,
      tone: body.tone,
      intent: body.intent,
      variantIndex: body.variantIndex,
      field: body.field === 'bio' || body.field === 'tagLine' || body.field === 'professionalTitle'
        ? body.field
        : undefined,
    });

    const responsePayload = {
      tagLine: suggestion.tagLine,
      bio: suggestion.bio,
      professionalTitle: suggestion.professionalTitle,
      briefIntroduction: suggestion.bio,
      options: suggestion.options || suggestion.suggestions,
      suggestions: suggestion.suggestions || suggestion.options,
      source: suggestion.source || 'ai',
      notice: suggestion.notice || undefined,
    };

    return res.status(200).json(responsePayload);
  } catch (error) {
    if (error instanceof AiNotConfiguredError || error?.code === 'AI_NOT_CONFIGURED') {
      return res.status(503).json({
        message: error.message,
        code: 'AI_NOT_CONFIGURED',
      });
    }

    console.error('Onboarding AI suggest error:', error.message);
    return res.status(502).json({
      message: error.message || 'Could not generate suggestions. You can write these yourself.',
      code: error.code || 'AI_PROVIDER_ERROR',
    });
  }
};

/**
 * Recommend skills for expert onboarding based on category/title/existing selections.
 */
export const recommendOnboardingSkills = async (req, res) => {
  const expertId = req.user?.id;
  const body = req.body || {};

  try {
    let expert = null;
    if (expertId) {
      expert = await Expert.findByPk(expertId);
    }

    const rawCategory = body.category || expert?.category;
    const categoryLookup = await defaultCategoryService.buildCategoryLookup().catch(() => null);
    const resolvedCategoryForSkills = categoryLookup && rawCategory
      ? (categoryLookup.findCategory(rawCategory)?.id || rawCategory)
      : rawCategory;

    const skillsResult = await recommendExpertSkills({
      category: resolvedCategoryForSkills,
      professionalTitle: body.professionalTitle || expert?.professionalTitle,
      experienceLevel: body.experienceLevel || expert?.experienceLevel,
      skills: body.skills || body.existingSkills || expert?.skills,
    });

    return res.status(200).json({
      skills: skillsResult.skills,
      source: skillsResult.source,
    });
  } catch (error) {
    console.error('Recommend skills error:', error.message);
    return res.status(200).json({
      skills: [],
      source: 'ai',
    });
  }
};
