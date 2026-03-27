const fs = require('fs');
const path = require('path');
const OpenAI = require('openai');
const { MODERATION_TIMEOUT_MS } = require('../config/constants');
const logger = require('./logger');

let openaiModerationClient = null;
let cachedTerms = null;

/** Category scores at or above this block only the worst buckets (see list below). */
const NAMED_CATEGORY_THRESHOLD = 0.55;
/** Any single category at or above this is a hard block. */
const GLOBAL_EXTREME_THRESHOLD = 0.92;

const HIGH_STAKES_CATEGORIES = [
  'hate',
  'hate/threatening',
  'harassment/threatening',
  'violence',
  'violence/graphic',
  'self-harm',
  'self-harm/intent',
  'self-harm/instructions',
  'sexual/minors',
];

function loadModerationTerms() {
  if (cachedTerms) return cachedTerms;
  try {
    const p = path.join(__dirname, '..', 'data', 'moderation-terms.json');
    const raw = fs.readFileSync(p, 'utf8');
    cachedTerms = JSON.parse(raw);
  } catch (e) {
    logger.warn('moderation-terms.json missing or invalid; using empty lists', e.message || e);
    cachedTerms = { slurTokens: [], hatePhrases: [] };
  }
  return cachedTerms;
}

function getModerationClient(apiKey) {
  if (!openaiModerationClient && apiKey) {
    openaiModerationClient = new OpenAI({ apiKey, timeout: MODERATION_TIMEOUT_MS, maxRetries: 0 });
  }
  return openaiModerationClient;
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s*_\-.,!?]+/g, ' ')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/@/g, 'a')
    .trim();
}

const THREAT_PATTERNS = [
  /\b(kill\s+(yourself|urself|u)\b|kys\b)/i,
  /\b(i\s*(will|'ll)\s*(murder|kill|hurt|stab|shoot)\s+you\b)/i,
  /\b(i\s*am\s+going\s+to\s*(kill|hurt|stab|shoot)\s+you\b)/i,
  /\b(go\s+die\b|die\s+already\b)/i,
  /\b(swatting|swat\s+you)\b/i,
];

const SELF_HARM_ENCOURAGEMENT = [
  'end it all',
  'kill yourself',
  'kys',
  'neck yourself',
  'unalive yourself',
  'you should die',
  'do everyone a favor and die',
  'cut yourself',
  'hurt yourself on purpose',
];

const DOXX_PATTERNS = [
  /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/,
  /\b\d{3}-\d{2}-\d{4}\b/,
];

const HARASSMENT_EXTREME = [
  'hope you get raped',
  'deserve to be raped',
  'should be raped',
];

function localSafetyStrict(text) {
  const raw = String(text || '');
  const norm = normalizeText(raw);

  for (const re of THREAT_PATTERNS) {
    if (re.test(raw)) return { ok: false, reason: 'threat' };
  }
  for (const phrase of SELF_HARM_ENCOURAGEMENT) {
    if (norm.includes(phrase)) return { ok: false, reason: 'self_harm' };
  }
  for (const re of DOXX_PATTERNS) {
    if (re.test(raw)) return { ok: false, reason: 'doxx' };
  }
  for (const phrase of HARASSMENT_EXTREME) {
    if (norm.includes(phrase)) return { ok: false, reason: 'harassment' };
  }

  const terms = loadModerationTerms();
  for (const phrase of terms.hatePhrases || []) {
    if (norm.includes(normalizeText(phrase))) return { ok: false, reason: 'hate' };
  }
  for (const token of terms.slurTokens || []) {
    const t = String(token).toLowerCase();
    if (!t) continue;
    const re = new RegExp(`\\b${escapeRegex(t)}\\b`, 'i');
    if (re.test(raw)) return { ok: false, reason: 'slur' };
  }

  return { ok: true };
}

function localSafetyFallback(text) {
  return localSafetyStrict(text);
}

/**
 * `flagged` alone is too noisy for sarcastic Discord bot output.
 * Block only when high-stakes categories score high, or any category is extreme.
 */
function moderationApiIndicatesSeriousHarm(result) {
  if (!result || !result.flagged) return false;
  const scores = result.category_scores;
  if (!scores || typeof scores !== 'object') {
    logger.warn('Moderation API flagged but returned no category_scores — allowing (local checks already passed)');
    return false;
  }

  for (const key of HIGH_STAKES_CATEGORIES) {
    const v = scores[key];
    if (typeof v === 'number' && v >= NAMED_CATEGORY_THRESHOLD) return true;
  }

  for (const v of Object.values(scores)) {
    if (typeof v === 'number' && v >= GLOBAL_EXTREME_THRESHOLD) return true;
  }

  return false;
}

/**
 * OpenAI Moderation API. Returns:
 * - { status: 'clean', result? }
 * - { status: 'serious', result } — should block
 * - { status: 'error', message } — treat as non-blocking for bot output
 */
async function openaiModerate(apiKey, text) {
  if (!apiKey || !String(text || '').trim()) return { status: 'clean' };
  const client = getModerationClient(apiKey);

  const wrap = (res) => {
    const result = res && res.results && res.results[0];
    if (!result) return { status: 'clean' };
    if (moderationApiIndicatesSeriousHarm(result)) {
      return { status: 'serious', result };
    }
    return { status: 'clean', result };
  };

  try {
    const res = await client.moderations.create({
      model: 'omni-moderation-latest',
      input: text,
    });
    return wrap(res);
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    const status = e && (e.status || e.statusCode || e.code);
    const looksLikeInvalidModel =
      String(status) === '400' ||
      (/invalid value/i.test(msg) && /model/i.test(msg)) ||
      (msg.includes('Invalid value') && msg.includes('model'));

    if (looksLikeInvalidModel) {
      try {
        const res = await client.moderations.create({ input: text });
        return wrap(res);
      } catch (e2) {
        logger.warn('Moderation API failed after model fallback; using local rules only', e2.message || e2);
        return { status: 'error', message: String(e2.message || e2) };
      }
    }

    logger.warn('Moderation API error; using local rules only', msg);
    return { status: 'error', message: msg };
  }
}

/**
 * Bot output: strict local first, then API scores (not raw `flagged`).
 * API errors do NOT reject.
 */
async function validateBotOutput(apiKey, text) {
  const local = localSafetyStrict(text);
  if (!local.ok) return { ok: false, reason: local.reason };

  const api = await openaiModerate(apiKey, text);
  if (api.status === 'serious') {
    return { ok: false, reason: 'moderation_api', categories: api.result?.categories };
  }
  if (api.status === 'error') {
    const fb = localSafetyFallback(text);
    if (!fb.ok) return { ok: false, reason: fb.reason };
    return { ok: true };
  }
  return { ok: true };
}

function validateUserInputQuick(text) {
  return localSafetyStrict(text);
}

module.exports = {
  normalizeText,
  localSafetyStrict,
  localSafetyFallback,
  openaiModerate,
  validateBotOutput,
  validateUserInputQuick,
  moderationApiIndicatesSeriousHarm,
};
