'use strict';

// Log messages sent to the log channel (and transcripts to the transcript
// channel, which defaults to the log channel).

const i18n = require('../i18n');
const data = require('./data');
const ui = require('./ui');

const ACTION_COLORS = {
  open: ui.COLORS.open, close: ui.COLORS.closed, delete: ui.COLORS.closed, reopen: ui.COLORS.open,
  claim: ui.COLORS.info, unclaim: ui.COLORS.info, add: ui.COLORS.info, remove: ui.COLORS.info,
  note: ui.COLORS.warn, rate: ui.COLORS.brand
};

/**
 * Builds the log embed of an action. Pure, so it is unit tested.
 * @param {(key: string, vars?: object) => string} tr
 * @param {string} action
 * @param {object} ticket
 * @param {{id: string}} by
 * @param {{reason?: string|null, user?: {id: string}, note?: string, stars?: number}} [extra]
 */
function logEmbed(tr, action, ticket, by, extra = {}) {
  const number = String(ticket.number).padStart(4, '0');
  const fields = [
    { name: tr('log.ticket'), value: ticket.status === 'deleted' ? `#${number}` : `#${number} (<#${ticket.channelId}>)`, inline: true },
    { name: tr('log.owner'), value: `<@${ticket.ownerId}>`, inline: true },
    { name: tr('log.by'), value: `<@${by.id}>`, inline: true }
  ];
  if (ticket.categoryName) fields.push({ name: tr('log.category'), value: ticket.categoryName, inline: true });
  if (ticket.claimedBy && action !== 'claim') fields.push({ name: tr('log.claimed'), value: `<@${ticket.claimedBy}>`, inline: true });
  if (extra.user) fields.push({ name: tr('log.user'), value: `<@${extra.user.id}>`, inline: true });
  if (extra.reason) fields.push({ name: tr('log.reason'), value: extra.reason });
  if (extra.note) fields.push({ name: tr('log.note'), value: extra.note });
  if (extra.stars) fields.push({ name: tr('log.rating'), value: ui.stars(extra.stars), inline: true });
  return ui.embed({ title: tr(`log.actions.${action}`, { number }), color: ACTION_COLORS[action] || ui.COLORS.info, fields });
}

/** Resolves a text channel id of the guild, or null. */
function channelOf(guild, id) {
  if (!id) return null;
  const ch = guild.channels?.cache?.get(id);
  return ch && typeof ch.send === 'function' ? ch : null;
}

/**
 * Sends a log entry. Never throws: a missing or forbidden log channel must not
 * break the ticket action itself.
 * @param {object} ctx
 * @param {import('discord.js').Guild} guild
 * @param {string} action
 * @param {object} ticket
 * @param {{id: string}} by
 * @param {{reason?: string|null, user?: object, note?: string, stars?: number, files?: import('discord.js').AttachmentBuilder[]}} [extra]
 */
async function sendLog(ctx, guild, action, ticket, by, extra = {}) {
  const settings = data.getSettings(ctx.store, guild.id);
  const lang = settings.language || ctx.config.defaultLanguage;
  const tr = (key, vars) => i18n.t(lang, key, vars);
  const logChannel = channelOf(guild, settings.logChannelId);
  const transcriptChannel = channelOf(guild, settings.transcriptChannelId) || logChannel;
  const files = extra.files || [];
  const payload = (withFiles) => ({ embeds: [logEmbed(tr, action, ticket, by, extra)], files: withFiles ? files : [], allowedMentions: { parse: [] } });
  const sends = [];
  if (files.length && transcriptChannel) {
    sends.push(transcriptChannel.send(payload(true)));
    if (logChannel && logChannel !== transcriptChannel) sends.push(logChannel.send(payload(false)));
  } else if (logChannel) {
    sends.push(logChannel.send(payload(false)));
  }
  const results = await Promise.allSettled(sends);
  for (const r of results) if (r.status === 'rejected') ctx.logger.warn(`Log message (${action}) failed in ${guild.id}:`, r.reason?.message);
}

module.exports = { logEmbed, sendLog };
