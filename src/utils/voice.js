const { PermissionFlagsBits, ChannelType } = require('discord.js');

/**
 * Guild voice channel the member is in, or null.
 */
function getMemberVoiceChannel(member) {
  const ch = member?.voice?.channel;
  if (!ch) return null;
  if (ch.type !== ChannelType.GuildVoice && ch.type !== ChannelType.GuildStageVoice) return null;
  return ch;
}

/**
 * Whether the bot can connect and speak in a voice channel.
 */
function botCanUseVoice(channel, me) {
  if (!channel || !me) return false;
  const perms = channel.permissionsFor(me);
  return perms.has(PermissionFlagsBits.Connect) && perms.has(PermissionFlagsBits.Speak);
}

/** User is in the same voice channel as the bot (if bot is connected). */
function userSharesBotVoice(member) {
  if (!member?.guild) return false;
  const botCh = member.guild.members.me?.voice?.channelId;
  const userCh = member.voice?.channelId;
  if (!botCh || !userCh) return false;
  return botCh === userCh;
}

/** Control playback: same VC as bot, or Manage Guild. */
function canControlPlayback(member) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  return userSharesBotVoice(member);
}

module.exports = {
  getMemberVoiceChannel,
  botCanUseVoice,
  userSharesBotVoice,
  canControlPlayback,
};
