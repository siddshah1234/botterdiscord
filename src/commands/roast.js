const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const settingsService = require('../services/settingsService');
const openaiService = require('../services/openaiService');
const moderationService = require('../services/moderationService');
const formatters = require('../utils/formatters');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('roast')
    .setDescription('Playful roast — friend energy, not a felony')
    .addUserOption((opt) =>
      opt.setName('user').setDescription('Who is getting the gentle heat?').setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('intensity')
        .setDescription('How spicy (defaults to server roast level)')
        .setRequired(false)
        .addChoices(
          { name: 'low', value: 'low' },
          { name: 'medium', value: 'medium' },
          { name: 'high', value: 'high' }
        )
    ),

  async execute(interaction) {
    const target = interaction.options.getUser('user', true);
    const guildSettings = settingsService.getSettings(interaction.guildId);
    const intensityOpt = interaction.options.getString('intensity');
    const intensity = intensityOpt || guildSettings.roast_level || 'medium';

    if (target.id === interaction.client.user.id) {
      await interaction.reply({
        content: "Roasting myself is called journaling. Hard pass.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (target.bot) {
      await interaction.reply({
        content: "That's a bot. It runs on electricity and spite, not ego. Pick a human.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    const targetName = member?.displayName || target.username;
    const requester = interaction.member?.displayName || interaction.user.username;

    const quickCheck = moderationService.validateUserInputQuick(
      `${targetName} ${requester} ${intensity}`
    );
    if (!quickCheck.ok) {
      await interaction.editReply(formatters.fallbackRoastRejected());
      return;
    }

    const text = await openaiService.safeGenerate(
      () =>
        openaiService.roastResponse({
          targetDisplayName: targetName,
          requesterDisplayName: requester,
          intensity,
          profanityLevel: guildSettings.profanity_level,
        }),
      formatters.fallbackRoastRejected()
    );

    await interaction.editReply(text);
  },
};
