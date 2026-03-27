const { SlashCommandBuilder } = require('discord.js');
const settingsService = require('../services/settingsService');
const memoryService = require('../services/memoryService');
const openaiService = require('../services/openaiService');
const { splitMessage } = require('../utils/splitMessage');
const {
  CATCHUP_DEFAULT_COUNT,
  CATCHUP_MIN,
  CATCHUP_MAX,
} = require('../config/constants');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('catchup')
    .setDescription('TL;DR of recent chatter in this channel')
    .addIntegerOption((opt) =>
      opt
        .setName('count')
        .setDescription(`How many recent lines to consider (${CATCHUP_MIN}-${CATCHUP_MAX})`)
        .setMinValue(CATCHUP_MIN)
        .setMaxValue(CATCHUP_MAX)
        .setRequired(false)
    ),

  async execute(interaction) {
    const count =
      interaction.options.getInteger('count') !== null
        ? interaction.options.getInteger('count')
        : CATCHUP_DEFAULT_COUNT;

    await interaction.deferReply();

    const settings = settingsService.getSettings(interaction.guildId);
    if (!settings.memory_enabled) {
      await interaction.editReply(
        'Memory is off for this server, so I have nothing to summarize. A mod can flip it with `/settings`.'
      );
      return;
    }

    const rows = memoryService.getRecentChannelMessages(
      interaction.guildId,
      interaction.channelId,
      count
    );
    if (!rows.length) {
      await interaction.editReply(
        "Nothing in the buffer yet. Either the channel's been quiet or I'm legally ignoring you."
      );
      return;
    }

    const transcript = rows
      .map((r) => `${r.author_name}: ${String(r.content).replace(/\s+/g, ' ').trim()}`)
      .join('\n');

    const summary = await openaiService.safeGenerate(
      () =>
        openaiService.catchupSummary({
          transcript,
          profanityLevel: settings.profanity_level,
        }),
      "Couldn't spin a summary — chat was probably fine, or the API took a nap."
    );

    const header = '**Catch-up** — here’s the gist:\n';
    const parts = splitMessage(header + summary);
    await interaction.editReply(parts[0]);
    for (let i = 1; i < parts.length; i += 1) {
      await interaction.followUp({ content: parts[i] });
    }
  },
};
