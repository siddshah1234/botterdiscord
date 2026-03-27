const memoryService = require('./memoryService');
const openaiService = require('./openaiService');
const { BOT_NAME } = require('../config/constants');

/**
 * Start of "today" in local server time (process timezone / TZ env).
 */
function startOfTodayIso() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function formatRecapTranscript(rows) {
  if (!rows || !rows.length) return '';
  const lines = rows.map((r) => {
    const short = String(r.content || '').replace(/\s+/g, ' ').trim().slice(0, 220);
    return `#${r.channel_id.slice(-4)} ${r.author_name}: ${short}`;
  });
  return lines.join('\n');
}

async function buildDailyRecapForGuild(guildId, settings) {
  const since = startOfTodayIso();
  const rows = memoryService.getGuildMessagesSince(guildId, since);
  const transcript = formatRecapTranscript(rows);
  const dateLabel = new Date().toDateString();
  const profanity = settings.profanity_level || 'light';

  const fallback =
    rows.length === 0
      ? `**Daily recap** — ${dateLabel}\nPretty quiet today. Either everyone touched grass or the chat is in another castle.`
      : `**Daily recap** — ${dateLabel}\nLots of typing happened; my brain buffer overflowed summarizing it. Highlights: vibes were had.`;

  const text = await openaiService.safeGenerate(
    () =>
      openaiService.dailyRecapSummary({
        transcript: transcript || '(no stored messages today)',
        profanityLevel: profanity,
        dateLabel,
      }),
    fallback
  );

  return `**${BOT_NAME} — daily recap (${dateLabel})**\n${text}`;
}

module.exports = {
  startOfTodayIso,
  buildDailyRecapForGuild,
  formatRecapTranscript,
};
