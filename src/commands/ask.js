const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const settingsService = require('../services/settingsService');
const memoryService = require('../services/memoryService');
const openaiService = require('../services/openaiService');
const moderationService = require('../services/moderationService');
const { splitMessage } = require('../utils/splitMessage');
const formatters = require('../utils/formatters');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ask')
    .setDescription('Ask a question — AI answer with optional channel context')
    .addStringOption((opt) =>
      opt.setName('prompt').setDescription('What do you want to know?').setRequired(true).setMaxLength(2000)
    ),

  async execute(interaction) {
    const prompt = interaction.options.getString('prompt', true).trim();
    if (!prompt) {
      await interaction.reply({
        content: 'You forgot the actual question. Classic.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const safety = moderationService.validateUserInputQuick(prompt);
    if (!safety.ok) {
      await interaction.reply({
        content: "That prompt's a no from me — keep it non-horrible.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    const settings = settingsService.getSettings(interaction.guildId);
    let context = '';
    if (settings.memory_enabled) {
      const rows = memoryService.getRecentChannelMessages(
        interaction.guildId,
        interaction.channelId,
        40
      );
      context = memoryService.formatContextLines(rows);
    }

    const answer = await openaiService.safeGenerate(
      () =>
        openaiService.askResponse({
          userPrompt: prompt,
          channelContext: context,
          profanityLevel: settings.profanity_level,
        }),
      formatters.fallbackAskError()
    );

    const parts = splitMessage(answer);
    await interaction.editReply(parts[0]);
    for (let i = 1; i < parts.length; i += 1) {
      await interaction.followUp({ content: parts[i] });
    }
  },
};
