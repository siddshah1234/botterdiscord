const { SlashCommandBuilder, ChannelType, MessageFlags } = require('discord.js');
const settingsService = require('../services/settingsService');
const recapService = require('../services/recapService');
const { splitMessage } = require('../utils/splitMessage');
const { memberIsAdmin } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('recap')
    .setDescription('Daily server recap — preview or configure')
    .addSubcommand((sub) => sub.setName('now').setDescription('Generate today’s recap preview here'))
    .addSubcommand((sub) =>
      sub
        .setName('setchannel')
        .setDescription('Set the channel for automated daily recaps')
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Text channel')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) => sub.setName('on').setDescription('Enable scheduled daily recaps'))
    .addSubcommand((sub) => sub.setName('off').setDescription('Disable scheduled daily recaps')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'now') {
      await interaction.deferReply();
      const settings = settingsService.getSettings(interaction.guildId);
      const text = await recapService.buildDailyRecapForGuild(interaction.guildId, settings);
      const parts = splitMessage(text);
      await interaction.editReply(parts[0]);
      for (let i = 1; i < parts.length; i += 1) {
        await interaction.followUp({ content: parts[i] });
      }
      return;
    }

    if (!memberIsAdmin(interaction.member)) {
      await interaction.reply({
        content: 'That’s an admin thing. Go bother someone with a fancy role.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'setchannel') {
      const ch = interaction.options.getChannel('channel', true);
      if (!ch.isTextBased()) {
        await interaction.reply({
          content: 'Pick a text channel. Voice is for cowards.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      settingsService.updateSettings(interaction.guildId, { recap_channel_id: ch.id });
      await interaction.reply(`Recap channel set to ${ch}. Don’t forget \`/recap on\` if you want it automatic.`);
      return;
    }

    if (sub === 'on') {
      const current = settingsService.getSettings(interaction.guildId);
      if (!current.recap_channel_id) {
        await interaction.reply({
          content: 'Set a channel first with `/recap setchannel`, unless you want me shouting into the void.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      settingsService.updateSettings(interaction.guildId, { recap_enabled: 1 });
      await interaction.reply('Daily recaps **on**. I’ll post when the cron fires (server `TZ` / host time — see README).');
      return;
    }

    if (sub === 'off') {
      settingsService.updateSettings(interaction.guildId, { recap_enabled: 0 });
      await interaction.reply('Daily recaps **off**. The timeline can stay mysterious.');
    }
  },
};
