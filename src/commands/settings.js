const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { BOT_NAME } = require('../config/constants');
const settingsService = require('../services/settingsService');
const { formatSettingsEmbedDescription } = require('../utils/formatters');
const { memberIsAdmin } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('settings')
    .setDescription(`Configure ${BOT_NAME} for this server`)
    .addSubcommand((sub) => sub.setName('view').setDescription('Show current settings'))
    .addSubcommand((sub) =>
      sub
        .setName('profanity')
        .setDescription('How spicy language can be')
        .addStringOption((opt) =>
          opt
            .setName('level')
            .setDescription('Profanity level')
            .setRequired(true)
            .addChoices(
              { name: 'off', value: 'off' },
              { name: 'light', value: 'light' },
              { name: 'full', value: 'full' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('roast')
        .setDescription('Default roast intensity when /roast omits intensity')
        .addStringOption((opt) =>
          opt
            .setName('level')
            .setDescription('Roast level')
            .setRequired(true)
            .addChoices(
              { name: 'low', value: 'low' },
              { name: 'medium', value: 'medium' },
              { name: 'high', value: 'high' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('memory')
        .setDescription('Store recent messages for context / catchup / recap')
        .addBooleanOption((opt) =>
          opt.setName('enabled').setDescription('On or off').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('replies')
        .setDescription('Allow limited auto-replies when mentioned / addressed')
        .addBooleanOption((opt) =>
          opt.setName('enabled').setDescription('On or off').setRequired(true)
        )
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'view') {
      const s = settingsService.getSettings(interaction.guildId);
      const embed = new EmbedBuilder()
        .setTitle(`${BOT_NAME} — server settings`)
        .setDescription(formatSettingsEmbedDescription(s))
        .setColor(0x57f287);
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (!memberIsAdmin(interaction.member)) {
      await interaction.reply({
        content: 'Only admins/mods can change settings. You can still `/settings view` though.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'profanity') {
      const level = interaction.options.getString('level', true);
      settingsService.updateSettings(interaction.guildId, { profanity_level: level });
      await interaction.reply({ content: `Profanity set to **${level}**.`, flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === 'roast') {
      const level = interaction.options.getString('level', true);
      settingsService.updateSettings(interaction.guildId, { roast_level: level });
      await interaction.reply({ content: `Default roast level: **${level}**.`, flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === 'memory') {
      const enabled = interaction.options.getBoolean('enabled', true);
      settingsService.updateSettings(interaction.guildId, { memory_enabled: enabled ? 1 : 0 });
      await interaction.reply({
        content: `Message memory **${enabled ? 'enabled' : 'disabled'}**.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'replies') {
      const enabled = interaction.options.getBoolean('enabled', true);
      settingsService.updateSettings(interaction.guildId, { replies_enabled: enabled ? 1 : 0 });
      await interaction.reply({
        content: `Auto-replies **${enabled ? 'enabled' : 'disabled'}**.`,
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};
