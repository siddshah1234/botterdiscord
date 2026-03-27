module.exports = {
  /** Max characters per Discord message chunk */
  DISCORD_MAX_MESSAGE_LENGTH: 2000,

  /** Default messages to consider for /catchup */
  CATCHUP_DEFAULT_COUNT: 30,
  CATCHUP_MIN: 5,
  CATCHUP_MAX: 50,

  /** Rolling message retention */
  MESSAGE_MAX_ROWS_PER_GUILD: 8000,
  MESSAGE_MAX_AGE_DAYS: 14,

  /** Auto-reply cooldown per channel (ms) */
  AUTO_REPLY_COOLDOWN_MS: 90_000,

  /** Max recent lines injected into AI context */
  MEMORY_CONTEXT_MAX_MESSAGES: 20,

  /** OpenAI request timeout (ms) */
  OPENAI_TIMEOUT_MS: 55_000,

  /** Moderation API timeout (ms) */
  MODERATION_TIMEOUT_MS: 15_000,

  /** /quote list max items shown */
  QUOTE_LIST_LIMIT: 15,

  /** Bot display name for prompts and detection */
  BOT_NAME: 'Bottero',

  /** Min gap between voice-related slash commands per guild (anti-spam) */
  VOICE_CMD_COOLDOWN_MS: 2000,
};
