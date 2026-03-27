const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const musicService = require('../services/musicService');
const { allowVoiceCommand } = require('../utils/voiceCommandCooldown');
const { canControlPlayback } = require('../utils/voice');

module.exports = {
  data: new SlashCommandBuilder().setName('resume').setDescription('Resume music playback'),

  async execute(interaction) {
    if (!allowVoiceCommand(interaction.guildId)) {
      await interaction.reply({
        content: 'Slow down — voice commands are rate-limited.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!canControlPlayback(interaction.member)) {
      await interaction.reply({
        content: 'Join my voice channel (or use Manage Server) to control playback.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const res = musicService.resume(interaction.guild.id);
    if (res.error) {
      await interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.reply({ content: 'Resumed.', flags: MessageFlags.Ephemeral });
  },
};
