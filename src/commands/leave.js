const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const musicService = require('../services/musicService');
const { allowVoiceCommand } = require('../utils/voiceCommandCooldown');
const { canControlPlayback } = require('../utils/voice');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('leave')
    .setDescription('Stop playback, clear the queue, and leave voice'),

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
        content: 'Join my voice channel (or use Manage Server) to make me leave.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    musicService.leave(interaction.guild.id);
    await interaction.reply({ content: 'Left voice and cleared the queue.', flags: MessageFlags.Ephemeral });
  },
};
