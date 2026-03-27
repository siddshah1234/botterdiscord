const { PermissionFlagsBits } = require('discord.js');

/**
 * Guild admin / manager for slash command permission checks.
 */
function memberIsAdmin(member) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return true;
  return false;
}

module.exports = { memberIsAdmin };
