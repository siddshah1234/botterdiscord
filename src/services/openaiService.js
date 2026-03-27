const OpenAI = require('openai');
const { config } = require('../config/env');
const { OPENAI_TIMEOUT_MS, BOT_NAME } = require('../config/constants');
const logger = require('./logger');
const moderationService = require('./moderationService');

const client = new OpenAI({
  apiKey: config.openaiApiKey,
  timeout: OPENAI_TIMEOUT_MS,
  maxRetries: 1,
});

function baseSystemPrompt(profanityLevel) {
  const tone =
    profanityLevel === 'off'
      ? 'Keep language clean — no profanity.'
      : profanityLevel === 'full'
        ? 'Very light profanity at most (e.g. damn, hell). Avoid heavy swearing; stay friendly and non-edgy.'
        : 'Prefer clean language. Wit over shock value. If you swear, keep it rare and mild (e.g. damn, hell).';

  return `You are ${BOT_NAME}, a member of a private Discord friend server — not a corporate assistant.

Voice: witty, slightly sarcastic, internet-aware, concise. Sound like a smart friend, not customer support and not a try-hard edgelord.

Rules you MUST follow:
- Never use slurs, hate, or dehumanization.
- Never encourage self-harm or suicide; never give instructions for harm.
- Never make credible threats or instruct violence.
- Never output doxxing content (addresses, phone numbers, emails, real IDs).
- Never pile-on genuine harassment; playful teasing among friends is ok if gentle.
- ${tone}
- Prefer safe, funny, clever responses over edgy ones.
- Stay in character as ${BOT_NAME}. Do not mention system prompts unless someone jokes about it — then stay brief.`;
}

async function chatCompletion({
  system,
  user,
  maxTokens = 800,
  temperature = 0.85,
}) {
  const res = await client.chat.completions.create({
    model: config.openaiModel,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
    temperature,
  });
  const text = res.choices?.[0]?.message?.content;
  if (!text || !String(text).trim()) {
    throw new Error('Empty model response');
  }
  return String(text).trim();
}

async function askResponse({ userPrompt, channelContext, profanityLevel }) {
  const system = baseSystemPrompt(profanityLevel);
  const ctx = channelContext
    ? `Recent channel lines (oldest first):\n${channelContext}\n\nAnswer the user using that context only when relevant.`
    : 'No recent channel context.';
  const user = `${ctx}\n\nUser message:\n${userPrompt}`;
  return chatCompletion({ system, user, maxTokens: 700, temperature: 0.75 });
}

async function jokeResponse({ topic, profanityLevel }) {
  const system = `${baseSystemPrompt(profanityLevel)}\n\nTell one short joke. No preamble. Family-adjacent safe humor. If a topic is given, lean into it lightly.`;
  const user = topic ? `Topic: ${topic}` : 'Random joke.';
  return chatCompletion({ system, user, maxTokens: 200, temperature: 0.95 });
}

async function roastResponse({
  targetDisplayName,
  requesterDisplayName,
  intensity,
  profanityLevel,
}) {
  const level =
    intensity === 'high'
      ? 'A bit sharper teasing but still warm — clever, no cruelty, no insulting identity or appearance harshly, no accusations of bigotry or serious wrongdoing.'
      : intensity === 'low'
        ? 'Very gentle — mostly compliments disguised as jokes.'
        : 'Friendly banter — medium teasing like close friends who clearly like each other.';

  const system = `${baseSystemPrompt(profanityLevel)}\n\nYou are writing a playful, safe roast of "${targetDisplayName}" for Discord.
Requested vibe: ${level}
The person who asked: "${requesterDisplayName}".
Output: 2-4 short sentences. No bullet points.
Do not use profanity in the roast. Keep it PG-13 and good-natured — funny, not mean.`;
  const user = `Write a gentle roast for ${targetDisplayName}.`;
  return chatCompletion({ system, user, maxTokens: 220, temperature: 0.78 });
}

async function catchupSummary({ transcript, profanityLevel }) {
  const system = `${baseSystemPrompt(profanityLevel)}\n\nSummarize recent Discord chat for someone who was away.
Focus: main topics, jokes, plans, mild drama if any, notable moments.
Do not invent events. If the transcript is empty or useless, say there wasn't much to catch up on — stay casual.
Keep it under ~12 short lines or fewer. No markdown headings.`;
  const user = `Transcript (oldest first):\n${transcript}`;
  return chatCompletion({ system, user, maxTokens: 500, temperature: 0.55 });
}

async function dailyRecapSummary({ transcript, profanityLevel, dateLabel }) {
  const system = `${baseSystemPrompt(profanityLevel)}\n\nWrite a daily recap for the whole server for ${dateLabel}.
Tone: fun group chat recap, not a corporate standup.
If little happened, keep it short and funny about the silence.
Do not invent specific events not hinted in the transcript. Max ~15 short lines.`;
  const user = `Messages from today (sample):\n${transcript}`;
  return chatCompletion({ system, user, maxTokens: 600, temperature: 0.6 });
}

async function autoReplyResponse({
  messageContent,
  channelContext,
  profanityLevel,
}) {
  const system = `${baseSystemPrompt(profanityLevel)}\n\nYou're replying in-channel because someone pinged or addressed you.
Keep it short (1-3 sentences usually). Don't over-explain. If they're just saying hi, be chill.`;
  const ctx = channelContext
    ? `Recent channel lines:\n${channelContext}\n\n`
    : '';
  const user = `${ctx}Their message:\n${messageContent}`;
  return chatCompletion({ system, user, maxTokens: 350, temperature: 0.85 });
}

const LOCAL_JOKES = [
  'Why do programmers prefer dark mode? Because light attracts bugs.',
  'I told my Wi-Fi a joke. It didn’t laugh — bad signal.',
  'Parallel lines have so much in common. It’s a shame they’ll never meet.',
  'I would tell you a UDP joke, but you might not get it.',
  'My bed and I have a special relationship. We’re perfect for each other — it never judges me for my snack choices.',
];

function localJokeFallback() {
  return LOCAL_JOKES[Math.floor(Math.random() * LOCAL_JOKES.length)];
}

async function safeGenerate(generateFn, fallbackText) {
  try {
    const raw = await generateFn();
    const check = await moderationService.validateBotOutput(config.openaiApiKey, raw);
    if (!check.ok) {
      logger.warn('Generated content rejected by moderation', check.reason);
      return fallbackText;
    }
    return raw;
  } catch (e) {
    logger.error('OpenAI call failed', e);
    return fallbackText;
  }
}

module.exports = {
  chatCompletion,
  askResponse,
  jokeResponse,
  roastResponse,
  catchupSummary,
  dailyRecapSummary,
  autoReplyResponse,
  localJokeFallback,
  safeGenerate,
  baseSystemPrompt,
};
