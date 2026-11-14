'use strict';

const { PermissionFlagsBits, PermissionsBitField } = require('discord.js');
const { staffRolesFor } = require('./data');

/** Permissions the bot needs on the server. Used for the invite link and for checks. */
const BOT_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.SendMessagesInThreads,
  PermissionFlagsBits.CreatePrivateThreads,
  PermissionFlagsBits.ManageThreads,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.MentionEveryone
];

/** Permissions given to people who belong in a ticket channel (owner, added users, staff). */
const MEMBER_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.EmbedLinks
];

/** The bot's own overwrite in ticket channels. */
// Only permissions the bot is invited with: Discord refuses overwrites that grant more.
const BOT_ALLOW = [...MEMBER_ALLOW, PermissionFlagsBits.ManageChannels];

/** Role ids of a member, from a cached GuildMember or a raw API member. */
function roleIds(member) {
  if (!member) return [];
  if (member.roles?.cache) return [...member.roles.cache.keys()];
  return Array.isArray(member.roles) ? member.roles : [];
}

/** Permission bit field of a member, from a cached GuildMember or a raw API member. */
function permissionsOf(member) {
  if (!member?.permissions) return new PermissionsBitField(0n);
  if (typeof member.permissions.has === 'function') return member.permissions;
  try { return new PermissionsBitField(BigInt(member.permissions)); } catch { return new PermissionsBitField(0n); }
}

/** Server managers (Manage Server or Administrator) can always run the setup commands. */
function isManager(member) {
  return permissionsOf(member).has(PermissionFlagsBits.ManageGuild);
}

/**
 * Staff = server manager, or a member with one of the staff roles that apply
 * (the category's roles if it has some, otherwise the server's).
 * @param {object} member
 * @param {object} settings
 * @param {object|null} [category]
 */
function isStaff(member, settings, category = null) {
  if (!member) return false;
  if (isManager(member)) return true;
  const allowed = new Set(staffRolesFor(settings, category));
  if (category) for (const id of settings.staffRoleIds || []) allowed.add(id);
  return roleIds(member).some((id) => allowed.has(id));
}

/**
 * Names of the bot permissions missing on a server (or in a channel).
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').GuildChannel} [channel]
 * @param {bigint[]} [needed]
 * @returns {string[]}
 */
function missingBotPermissions(guild, channel, needed = BOT_PERMISSIONS) {
  const me = guild?.members?.me;
  if (!me) return [];
  const perms = channel ? channel.permissionsFor(me) : me.permissions;
  if (!perms) return [];
  return new PermissionsBitField(needed).toArray().filter((name) => !perms.has(PermissionFlagsBits[name]));
}

/** OAuth2 invite link with the permissions the bot needs. */
function inviteLink(clientId) {
  const bits = new PermissionsBitField(BOT_PERMISSIONS).bitfield.toString();
  return `https://discord.com/oauth2/authorize?client_id=${clientId}&scope=bot%20applications.commands&permissions=${bits}`;
}

module.exports = { BOT_PERMISSIONS, MEMBER_ALLOW, BOT_ALLOW, roleIds, permissionsOf, isManager, isStaff, missingBotPermissions, inviteLink };
