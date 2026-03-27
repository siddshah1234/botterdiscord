const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const OpenAI = require('openai');
const { config } = require('../config/env');
const { OPENAI_TIMEOUT_MS } = require('../config/constants');
const logger = require('./logger');

const MAX_TTS_CHARS = 2000;

let speechClient = null;

function getSpeechClient() {
  if (!speechClient) {
    speechClient = new OpenAI({
      apiKey: config.openaiApiKey,
      timeout: OPENAI_TIMEOUT_MS,
      maxRetries: 1,
    });
  }
  return speechClient;
}

/**
 * Generate speech to a temp mp3 file. Caller must delete file/dir after use.
 * @returns {Promise<{ filePath: string, dir: string }>}
 */
async function synthesizeToTempFile(text) {
  const trimmed = String(text || '').trim().slice(0, MAX_TTS_CHARS);
  if (!trimmed) {
    throw new Error('Empty text');
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bottero-tts-'));
  const filePath = path.join(dir, 'speech.mp3');
  const client = getSpeechClient();
  const model = config.openaiTtsModel || 'tts-1';
  const voice = config.openaiTtsVoice || 'alloy';

  const response = await client.audio.speech.create({
    model,
    voice,
    input: trimmed,
    response_format: 'mp3',
  });

  const buf = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(filePath, buf);
  return { filePath, dir };
}

async function removeTempDir(dir) {
  if (!dir) return;
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch (e) {
    logger.warn('TTS temp cleanup failed', e.message || e);
  }
}

module.exports = {
  MAX_TTS_CHARS,
  synthesizeToTempFile,
  removeTempDir,
};
