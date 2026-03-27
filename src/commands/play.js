const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const musicService = require('../services/musicService');
const { allowVoiceCommand } = require('../utils/voiceCommandCooldown');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play audio from YouTube in your voice channel')
    .addStringOption((opt) =>
      opt.setName('query').setDescription('Search text or YouTube URL').setRequired(true).setMaxLength(200)
    ),

  async execute(interaction) {
    if (!allowVoiceCommand(interaction.guildId)) {
      await interaction.reply({
        content: 'Slow down — voice commands are rate-limited.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const query = interaction.options.getString('query', true).trim();
    if (!query) {
      await interaction.reply({ content: 'Give me something to search.', flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply();

    const result = await musicService.enqueueYoutube(interaction, query);
    if (result.error) {
      await interaction.editReply(result.error);
      return;
    }

    const line = result.queued
      ? `Queued: **${result.title}**`
      : `Now playing: **${result.title}**`;
    await interaction.editReply(line);
  },
};
