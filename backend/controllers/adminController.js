import { Setting } from '../models/index.js';
import { ADMIN_OTP_PREFIX } from '../utils/adminLoginOtp.js';
import { PASSWORD_RESET_PREFIX } from '../utils/passwordRecovery.js';
import { invalidateAdminIdleConfigCache } from '../services/adminSessionService.js';
import { invalidateExpertIdleConfigCache } from '../services/expertSessionService.js';
import { invalidateSeekerIdleConfigCache } from '../services/seekerSessionService.js';

const SECRET_SETTING_KEYS = new Set([
  'AI_API_KEY',
  'AGORA_APP_CERTIFICATE',
  'AGORA_CUSTOMER_SECRET',
  'AI_FALLBACK_API_KEY',
  'BREVO_API_KEY',
  'DIGILOCKER_CLIENT_SECRET',
  'GEMINI_API_KEY',
  'GOOGLE_CALENDAR_CLIENT_SECRET',
  'LINKEDIN_CLIENT_SECRET',
  'MSG91_AUTH_KEY',
  'MICROSOFT_CALENDAR_CLIENT_SECRET',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'SMS_API_SECRET',
  'SMS_AUTH_TOKEN',
  'SMTP_PASS',
  'TWILIO_AUTH_TOKEN',
]);

export const SECRET_VALUE_MASK = '********';

export const getSettings = async (req, res) => {
  try {
    const dbSettings = await Setting.findAll();
    return res.status(200).json(dbSettings.filter((setting) =>
      !setting.key.startsWith(ADMIN_OTP_PREFIX) && !setting.key.startsWith(PASSWORD_RESET_PREFIX)).map((setting) => {
      const item = setting.toJSON();
      if (SECRET_SETTING_KEYS.has(item.key) && item.value) {
        item.value = SECRET_VALUE_MASK;
      }
      return item;
    }));
  } catch (error) {
    console.error('Get Settings Error:', error);
    return res.status(500).json({ message: 'Server error retrieving settings', error: error.message });
  }
};

export const updateSettings = async (req, res) => {
  const { settings } = req.body;

  if (!settings || typeof settings !== 'object') {
    return res.status(400).json({ message: 'Settings object is required' });
  }

  try {
    if ('ADMIN_IDLE_TIMEOUT_MINUTES' in settings) {
      const parsedTimeout = Number(String(settings.ADMIN_IDLE_TIMEOUT_MINUTES).trim());
      if (!Number.isInteger(parsedTimeout) || parsedTimeout < 0 || parsedTimeout > 1440) {
        return res.status(400).json({
          message: 'ADMIN_IDLE_TIMEOUT_MINUTES must be 0 (Disabled) or a whole number between 1 and 1440.',
        });
      }
    }

    if ('ADMIN_IDLE_WARNING_SECONDS' in settings) {
      const parsedWarning = Number(String(settings.ADMIN_IDLE_WARNING_SECONDS).trim());
      if (!Number.isInteger(parsedWarning) || parsedWarning < 10 || parsedWarning > 300) {
        return res.status(400).json({
          message: 'ADMIN_IDLE_WARNING_SECONDS must be a whole number between 10 and 300.',
        });
      }
    }

    if ('SEEKER_IDLE_TIMEOUT_MINUTES' in settings) {
      const parsedTimeout = Number(String(settings.SEEKER_IDLE_TIMEOUT_MINUTES).trim());
      if (!Number.isInteger(parsedTimeout) || parsedTimeout < 0 || parsedTimeout > 1440) {
        return res.status(400).json({
          message: 'SEEKER_IDLE_TIMEOUT_MINUTES must be 0 (Disabled) or a whole number between 1 and 1440.',
        });
      }
    }

    if ('SEEKER_IDLE_WARNING_SECONDS' in settings) {
      const parsedWarning = Number(String(settings.SEEKER_IDLE_WARNING_SECONDS).trim());
      if (!Number.isInteger(parsedWarning) || parsedWarning < 10 || parsedWarning > 300) {
        return res.status(400).json({
          message: 'SEEKER_IDLE_WARNING_SECONDS must be a whole number between 10 and 300.',
        });
      }
    }

    if ('EXPERT_IDLE_TIMEOUT_MINUTES' in settings) {
      const parsedTimeout = Number(String(settings.EXPERT_IDLE_TIMEOUT_MINUTES).trim());
      if (!Number.isInteger(parsedTimeout) || parsedTimeout < 0 || parsedTimeout > 1440) {
        return res.status(400).json({
          message: 'EXPERT_IDLE_TIMEOUT_MINUTES must be 0 (Disabled) or a whole number between 1 and 1440.',
        });
      }
    }

    if ('EXPERT_IDLE_WARNING_SECONDS' in settings) {
      const parsedWarning = Number(String(settings.EXPERT_IDLE_WARNING_SECONDS).trim());
      if (!Number.isInteger(parsedWarning) || parsedWarning < 10 || parsedWarning > 300) {
        return res.status(400).json({
          message: 'EXPERT_IDLE_WARNING_SECONDS must be a whole number between 10 and 300.',
        });
      }
    }

    const percentPolicyKeys = [
      'BOOKING_CANCELLATION_FREE_REFUND_PERCENT',
      'BOOKING_CANCELLATION_LATE_REFUND_PERCENT',
      'EXPERT_CANCELLATION_SEEKER_REFUND_PERCENT',
    ];
    for (const key of percentPolicyKeys) {
      if (key in settings) {
        const raw = String(settings[key]).trim();
        const parsed = Number(raw);
        if (raw === '' || !Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
          return res.status(400).json({
            message: `${key} must be a number between 0 and 100.`,
          });
        }
      }
    }

    if ('BOOKING_CANCELLATION_FREE_WINDOW_HOURS' in settings) {
      const raw = String(settings.BOOKING_CANCELLATION_FREE_WINDOW_HOURS).trim();
      const parsed = Number(raw);
      if (raw === '' || !Number.isFinite(parsed) || parsed < 1 || parsed > 720) {
        return res.status(400).json({
          message: 'BOOKING_CANCELLATION_FREE_WINDOW_HOURS must be a number between 1 and 720.',
        });
      }
    }

    if ('EXPERT_CANCELLATION_MIN_NOTICE_HOURS' in settings) {
      const raw = String(settings.EXPERT_CANCELLATION_MIN_NOTICE_HOURS).trim();
      const parsed = Number(raw);
      if (raw === '' || !Number.isFinite(parsed) || parsed < 0 || parsed > 720) {
        return res.status(400).json({
          message: 'EXPERT_CANCELLATION_MIN_NOTICE_HOURS must be a number between 0 and 720.',
        });
      }
    }

    const booleanPolicyKeys = [
      'EXPERT_CANCELLATION_ALLOW_INSIDE_JOIN_WINDOW',
      'EXPERT_CANCELLATION_PENALTY_ENABLED',
    ];
    for (const key of booleanPolicyKeys) {
      if (key in settings) {
        const normalized = String(settings[key]).trim().toLowerCase();
        if (normalized !== 'true' && normalized !== 'false') {
          return res.status(400).json({
            message: `${key} must be 'true' or 'false'.`,
          });
        }
      }
    }

    for (const [key, value] of Object.entries(settings)) {
      if (key.startsWith(ADMIN_OTP_PREFIX)) continue;
      if (key.startsWith(PASSWORD_RESET_PREFIX)) continue;
      // A masked value means "keep the existing secret". Empty values are
      // also ignored so saving another settings section cannot erase secrets.
      if (SECRET_SETTING_KEYS.has(key) && (value === SECRET_VALUE_MASK || value === '')) {
        continue;
      }
      await Setting.upsert({
        key,
        value: String(value)
      });
    }

    invalidateAdminIdleConfigCache();
    invalidateExpertIdleConfigCache();
    invalidateSeekerIdleConfigCache();

    return res.status(200).json({ message: 'Settings updated successfully' });
  } catch (error) {
    console.error('Update Settings Error:', error);
    return res.status(500).json({ message: 'Server error updating settings', error: error.message });
  }
};
