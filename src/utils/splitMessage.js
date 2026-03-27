const { DISCORD_MAX_MESSAGE_LENGTH } = require('../config/constants');

/**
 * Split text into chunks safe for Discord (≤ max length). Prefers newline breaks.
 */
function splitMessage(text, maxLen = DISCORD_MAX_MESSAGE_LENGTH) {
  const s = String(text || '');
  if (s.length <= maxLen) return [s];

  const chunks = [];
  let rest = s;

  while (rest.length > 0) {
    if (rest.length <= maxLen) {
      chunks.push(rest);
      break;
    }
    let slice = rest.slice(0, maxLen);
    const nl = slice.lastIndexOf('\n');
    if (nl > maxLen * 0.5) {
      slice = slice.slice(0, nl);
    } else {
      const sp = slice.lastIndexOf(' ');
      if (sp > maxLen * 0.45) {
        slice = slice.slice(0, sp);
      }
    }
    if (!slice.trim()) {
      slice = rest.slice(0, maxLen);
    }
    chunks.push(slice.trimEnd());
    rest = rest.slice(slice.length).replace(/^\s+/, '');
  }

  return chunks.filter(Boolean);
}

module.exports = { splitMessage };
