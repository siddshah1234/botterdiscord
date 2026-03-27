const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { BOT_NAME } = require('../config/constants');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription(`Check if ${BOT_NAME} is awake and measure latency`),

  async execute(interaction) {
    const sent = await interaction.reply({ content: 'Pinging…', fetchReply: true });
    const latency = sent.createdTimestamp - interaction.createdTimestamp;
    const api = interaction.client.ws.ping;

    const embed = new EmbedBuilder()
      .setTitle(`${BOT_NAME} status`)
      .setColor(0x5865f2)
      .addFields(
        { name: 'Round-trip', value: `${latency} ms`, inline: true },
        { name: 'Gateway', value: `${api} ms`, inline: true }
      )
      .setTimestamp();

    await interaction.editReply({ content: null, embeds: [embed] });
  },
};
