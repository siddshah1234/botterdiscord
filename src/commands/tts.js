const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const moderationService = require('../services/moderationService');
const { synthesizeToTempFile, MAX_TTS_CHARS, removeTempDir } = require('../services/ttsService');
const musicService = require('../services/musicService');
const { allowVoiceCommand } = require('../utils/voiceCommandCooldown');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tts')
    .setDescription('Speak text in your voice channel (OpenAI TTS)')
    .addStringOption((opt) =>
      opt.setName('text').setDescription('What should Bottero say?').setRequired(true).setMaxLength(MAX_TTS_CHARS)
    ),

  async execute(interaction) {
    if (!allowVoiceCommand(interaction.guildId)) {
      await interaction.reply({
        content: 'Slow down — voice commands are rate-limited.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const text = interaction.options.getString('text', true).trim();
    if (!text) {
      await interaction.reply({ content: 'No text to speak.', flags: MessageFlags.Ephemeral });
      return;
    }

    const safety = moderationService.validateUserInputQuick(text);
    if (!safety.ok) {
      await interaction.reply({
        content: 'That text is not allowed for TTS.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let filePath;
    let dir;
    try {
      const out = await synthesizeToTempFile(text);
      filePath = out.filePath;
      dir = out.dir;
    } catch (e) {
      await interaction.editReply('TTS generation failed. Check API key / quota.');
      return;
    }

    const res = await musicService.enqueueTts(interaction, filePath, dir);
    if (res.error) {
      await removeTempDir(dir);
      await interaction.editReply(res.error);
      return;
    }

    await interaction.editReply('Playing in voice — listen up.');
  },
};
