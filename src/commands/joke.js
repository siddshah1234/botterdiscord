const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const settingsService = require('../services/settingsService');
const openaiService = require('../services/openaiService');
const moderationService = require('../services/moderationService');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('joke')
    .setDescription('Get a joke (AI with a local backup if the API flakes)')
    .addStringOption((opt) =>
      opt.setName('topic').setDescription('Optional topic').setMaxLength(200).setRequired(false)
    ),

  async execute(interaction) {
    const topic = interaction.options.getString('topic');
    if (topic) {
      const safety = moderationService.validateUserInputQuick(topic);
      if (!safety.ok) {
        await interaction.reply({
          content: "That topic's not happening. Pick something less cursed.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
    }
    await interaction.deferReply();

    const settings = settingsService.getSettings(interaction.guildId);
    const local = openaiService.localJokeFallback();

    const text = await openaiService.safeGenerate(
      () =>
        openaiService.jokeResponse({
          topic: topic || '',
          profanityLevel: settings.profanity_level,
        }),
      local
    );

    await interaction.editReply(text);
  },
};
