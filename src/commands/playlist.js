const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const musicService = require('../services/musicService');
const { allowVoiceCommand } = require('../utils/voiceCommandCooldown');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('playlist')
    .setDescription('Queue a Spotify playlist/album/track into voice playback')
    .addStringOption((opt) =>
      opt
        .setName('url')
        .setDescription('Spotify playlist, album, or track URL')
        .setRequired(true)
        .setMaxLength(250)
    ),

  async execute(interaction) {
    if (!allowVoiceCommand(interaction.guildId)) {
      await interaction.reply({
        content: 'Slow down - voice commands are rate-limited.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const url = interaction.options.getString('url', true).trim();
    if (!url) {
      await interaction.reply({
        content: 'Paste a Spotify link.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    const result = await musicService.enqueueSpotifyPlaylist(interaction, url);
    if (result.error) {
      await interaction.editReply(result.error);
      return;
    }

    const status = result.queued ? 'Queued' : 'Now playing';
    const failedPart = result.failedCount
      ? ` (${result.failedCount} track${result.failedCount === 1 ? '' : 's'} skipped)`
      : '';

    await interaction.editReply(
      `${status} ${result.queuedCount} track${result.queuedCount === 1 ? '' : 's'} from **${result.sourceTitle}**${failedPart}. First up: **${result.firstTitle}**`
    );
  },
};
