'use strict';

const createChatbotSettingsRepository = ({ db }) => {
  if (!db || typeof db.query !== 'function') throw new TypeError('A PostgreSQL query executor is required.');
  return Object.freeze({
    async getPublicSettings() {
      const result = await db.query(
        `SELECT enabled, display_name, launcher_text, subtitle,
                welcome_message, suggested_questions, fallback_message,
                sign_in_guidance, support_contact, row_version
           FROM public.chatbot_settings WHERE singleton_id = 1 LIMIT 1`
      );
      return result.rows[0] || null;
    },
    async initializeSettings({ settings, actorId }) {
      const result = await db.query(
        `INSERT INTO public.chatbot_settings
          (singleton_id, enabled, display_name, launcher_text, subtitle, welcome_message, suggested_questions, fallback_message,
           sign_in_guidance, support_contact, updated_by)
         VALUES (1, $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9::jsonb, $10)
         ON CONFLICT (singleton_id) DO NOTHING
         RETURNING enabled, display_name, launcher_text, subtitle, welcome_message, suggested_questions, fallback_message,
                   sign_in_guidance, support_contact, row_version`,
        [settings.enabled, settings.displayName, settings.launcherText, settings.subtitle, settings.welcomeMessage,
          JSON.stringify(settings.suggestedQuestions), settings.fallbackMessage, settings.signInGuidance,
          JSON.stringify(settings.supportContact), actorId]
      );
      return result.rows[0] || null;
    },
    async updateSettings({ expectedVersion, settings, actorId }) {
      const result = await db.query(
        `UPDATE public.chatbot_settings
            SET enabled = $1, display_name = $2, launcher_text = $3, subtitle = $4,
                welcome_message = $5, suggested_questions = $6::jsonb,
                fallback_message = $7, sign_in_guidance = $8, support_contact = $9::jsonb,
                row_version = row_version + 1, updated_by = $10, updated_at = now()
          WHERE singleton_id = 1 AND row_version = $11
          RETURNING enabled, display_name, launcher_text, subtitle, welcome_message, suggested_questions, fallback_message,
                    sign_in_guidance, support_contact, row_version`,
        [settings.enabled, settings.displayName, settings.launcherText, settings.subtitle, settings.welcomeMessage,
          JSON.stringify(settings.suggestedQuestions), settings.fallbackMessage, settings.signInGuidance,
          JSON.stringify(settings.supportContact), actorId, expectedVersion]
      );
      return result.rows[0] || null;
    },
  });
};

module.exports = { createChatbotSettingsRepository };
