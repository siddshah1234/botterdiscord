const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const quoteService = require('../services/quoteService');
const moderationService = require('../services/moderationService');
const { memberIsAdmin } = require('../utils/permissions');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('quote')
    .setDescription('Save and recall funny lines')
    .addSubcommand((sub) =>
      sub
        .setName('add')
        .setDescription('Save a quote')
        .addStringOption((opt) =>
          opt.setName('text').setDescription('The quote').setRequired(true).setMaxLength(2000)
        )
    )
    .addSubcommand((sub) => sub.setName('random').setDescription('Pull a random quote'))
    .addSubcommand((sub) => sub.setName('list').setDescription('Recent quotes (short list)'))
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a quote by id (admin only)')
        .addIntegerOption((opt) =>
          opt.setName('id').setDescription('Quote id from /quote list').setRequired(true).setMinValue(1)
        )
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    if (sub === 'add') {
      const text = interaction.options.getString('text', true).trim();
      if (!text) {
        await interaction.reply({
          content: "There's nothing there. Bold quote strategy.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const safety = moderationService.validateUserInputQuick(text);
      if (!safety.ok) {
        await interaction.reply({
          content: "Not saving that quote. Let's keep the hall of fame non-horrible.",
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const id = quoteService.addQuote({
        guildId,
        channelId: interaction.channelId,
        addedById: interaction.user.id,
        addedByName: interaction.member?.displayName || interaction.user.username,
        text,
      });
      await interaction.reply(`Saved as quote **#${id}**. History will remember this… probably.`);
      return;
    }

    if (sub === 'random') {
      const q = quoteService.randomQuote(guildId);
      if (!q) {
        await interaction.reply('No quotes yet. The server is too serious or too sober.');
        return;
      }
      await interaction.reply(`**#${q.id}** — "${q.quote_text}"\n— *${q.added_by_name}*, circa existence`);
      return;
    }

    if (sub === 'list') {
      const rows = quoteService.listQuotes(guildId);
      if (!rows.length) {
        await interaction.reply('Quote list is empty. Feed me material.');
        return;
      }
      const body = rows
        .map((r) => `**#${r.id}** "${r.quote_text.slice(0, 120)}${r.quote_text.length > 120 ? '…' : ''}" — ${r.added_by_name}`)
        .join('\n');
      await interaction.reply({ content: body.slice(0, 1900) });
      return;
    }

    if (sub === 'remove') {
      if (!memberIsAdmin(interaction.member)) {
        await interaction.reply({
          content: 'Admin only. Nice try, chaos goblin.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const id = interaction.options.getInteger('id', true);
      const ok = quoteService.removeQuote(guildId, id);
      if (!ok) {
        await interaction.reply({
          content: `No quote **#${id}** here.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.reply(`Quote **#${id}** yeeted into the sun.`);
    }
  },
};
