'use strict';

// Ticket life cycle: open, claim, add/remove people, close (transcript, DM,
// rating), reopen, delete. Functions take a ctx ({client, store, config,
// logger}) and discord.js objects, and throw TicketError for problems the user
// must read (the message key is translated by the caller).

const { ChannelType, ThreadAutoArchiveDuration, AttachmentBuilder, PermissionFlagsBits } = require('discord.js');
const i18n = require('../i18n');
const brand = require('../brand');
const data = require('./data');
const { MEMBER_ALLOW, BOT_ALLOW } = require('./perms');
const ui = require('./ui');
const transcript = require('./transcript');
const { sendLog } = require('./logs');

class TicketError extends Error {
  /** @param {string} key locale key @param {object} [vars] */
  constructor(key, vars = {}) {
    super(key);
    this.name = 'TicketError';
    this.key = key;
    this.vars = vars;
  }
}

/** Language of a server: its own setting, else DEFAULT_LANGUAGE. */
function languageOf(ctx, guildId) {
  return (guildId && data.getSettings(ctx.store, guildId).language) || ctx.config.defaultLanguage;
}

/** Translator bound to a server's language. */
function translator(ctx, guildId) {
  const lang = languageOf(ctx, guildId);
  return (key, vars) => i18n.t(lang, key, vars);
}

const ownerAndGuests = (ticket) => [ticket.ownerId, ...(ticket.participants || [])];

/** Category of a ticket (it may have been removed since). */
function categoryOf(ctx, guildId, ticket) {
  return ticket.categoryId ? data.findCategory(ctx.store, guildId, ticket.categoryId) : null;
}

/**
 * Opens a ticket for a member.
 * @param {object} ctx
 * @param {{guild: import('discord.js').Guild, user: import('discord.js').User, category: object|null, answers?: Array<{question: string, answer: string}>, sourceChannel?: import('discord.js').GuildTextBasedChannel}} input
 */
async function openTicket(ctx, { guild, user, category, answers = [], sourceChannel }) {
  const settings = data.getSettings(ctx.store, guild.id);
  const tr = translator(ctx, guild.id);
  if (data.countOpen(data.getTickets(ctx.store, guild.id), user.id) >= settings.maxOpen) {
    const existing = Object.values(data.getTickets(ctx.store, guild.id)).find((tk) => tk.ownerId === user.id && tk.status === 'open');
    throw new TicketError('errors.maxOpen', { max: settings.maxOpen, channel: existing ? `<#${existing.channelId}>` : '' });
  }

  const mode = category?.mode || settings.mode;
  const staffRoles = data.staffRolesFor(settings, category).filter((id) => !guild.roles?.cache || guild.roles.cache.has(id));
  const number = data.nextNumber(ctx.store, guild.id);
  const name = data.formatChannelName(settings.nameFormat, { number, user: user.username, category: category?.name });
  const auditReason = tr('audit.open', { user: user.username, number });

  let channel;
  if (mode === 'thread') {
    const base = sourceChannel?.isThread?.() ? sourceChannel.parent : sourceChannel;
    if (!base || base.type !== ChannelType.GuildText) throw new TicketError('errors.threadChannel');
    channel = await base.threads.create({ name, type: ChannelType.PrivateThread, invitable: false, autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek, reason: auditReason });
    await channel.members.add(user.id);
  } else {
    const wanted = category?.parentId || settings.parentId;
    const parent = wanted && guild.channels.cache.get(wanted)?.type === ChannelType.GuildCategory ? wanted : undefined;
    channel = await guild.channels.create({
      name,
      type: ChannelType.GuildText,
      parent,
      topic: tr('ticket.topic', { number, user: user.username, category: category?.name || tr('common.none') }).slice(0, 1024),
      reason: auditReason,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: ctx.client.user.id, allow: BOT_ALLOW },
        { id: user.id, allow: MEMBER_ALLOW },
        ...staffRoles.map((id) => ({ id, allow: MEMBER_ALLOW }))
      ]
    });
  }

  const now = Date.now();
  const ticket = {
    number, guildId: guild.id, channelId: channel.id, mode,
    categoryId: category?.id || null, categoryName: category?.name || null,
    ownerId: user.id, status: 'open', createdAt: now, lastActivity: now,
    claimedBy: null, closedAt: null, closedBy: null, closeReason: null, warnedAt: null,
    answers, notes: [], participants: [], rating: null, welcomeMessageId: null
  };
  data.saveTicket(ctx.store, guild.id, ticket);

  // In a private thread, mentioning the staff roles is what gives them access.
  const mentionStaff = mode === 'thread' || settings.pingStaff;
  const welcome = await channel.send({
    content: [`<@${user.id}>`, ...(mentionStaff ? staffRoles.map((id) => `<@&${id}>`) : [])].join(' '),
    allowedMentions: { users: [user.id], roles: mentionStaff ? staffRoles : [] },
    embeds: [ui.embed({
      title: tr('ticket.title', { number: String(number).padStart(4, '0') }),
      description: category?.welcome || tr('ticket.welcome', { user: `<@${user.id}>` }),
      color: ui.COLORS.open,
      fields: answers.map((a) => ({ name: a.question, value: a.answer })),
      footer: category ? tr('ticket.categoryFooter', { category: category.name }) : undefined
    })],
    components: ui.ticketButtons(tr, false)
  });
  data.patchTicket(ctx.store, guild.id, number, { welcomeMessageId: welcome.id });
  data.pruneTickets(ctx.store, guild.id, ctx.config.keepClosedTickets);
  await sendLog(ctx, guild, 'open', { ...ticket, welcomeMessageId: welcome.id }, user);
  return { ticket: data.getTicket(ctx.store, guild.id, number), channel };
}

/**
 * Builds the two transcript files: the full one for staff (with notes) and the
 * member copy (without notes).
 */
async function buildTranscripts(ctx, guild, channel, ticket) {
  const lang = languageOf(ctx, guild.id);
  const labels = Object.fromEntries(transcript.LABEL_KEYS.map((k) => [k, i18n.t(lang, `transcript.${k}`)]));
  const messages = await transcript.fetchMessages(channel, ctx.config.transcriptMaxMessages);
  const names = transcript.collectNames(messages);
  const people = {};
  for (const id of [ticket.ownerId, ticket.claimedBy, ticket.closedBy, ...(ticket.notes || []).map((n) => n.by)]) {
    if (!id || names.users[id]) continue;
    const u = ctx.client.users.cache.get(id);
    if (u) people[id] = u.globalName || u.username;
  }
  const base = {
    lang, labels, guildName: guild.name, channelName: channel.name, ticket, messages, names, people,
    generatedAt: Date.now(), footer: { text: `${brand.NAME} · ACLClouds`, url: brand.hostingLink('transcript') }
  };
  const fileName = `transcript-${String(ticket.number).padStart(4, '0')}.html`;
  const staffHtml = Buffer.from(transcript.renderTranscript({ ...base, includeNotes: true }), 'utf8');
  const memberHtml = Buffer.from(transcript.renderTranscript({ ...base, includeNotes: false }), 'utf8');
  return {
    count: messages.length,
    staff: () => new AttachmentBuilder(staffHtml, { name: fileName }),
    member: () => new AttachmentBuilder(memberHtml, { name: fileName })
  };
}

/** Deletes a ticket channel after a short delay and marks the ticket deleted. */
function scheduleDelete(ctx, guildId, ticket, channel) {
  const run = async () => {
    try { await channel.delete(translator(ctx, guildId)('audit.delete', { number: ticket.number })); } catch (err) {
      if (err?.code !== 10003) ctx.logger.warn(`Could not delete ticket channel ${channel.id}:`, err.message);
    }
    markDeleted(ctx, guildId, channel.id);
  };
  const delay = ctx.deleteDelayMs ?? 5000;
  if (delay <= 0) return run();
  const timer = setTimeout(run, delay);
  if (typeof timer.unref === 'function') timer.unref();
  return null;
}

/**
 * Closes a ticket: saves the state first (so a double click cannot close it
 * twice), then sends the transcript to the logs and to the member, asks for a
 * rating, and locks, archives or deletes the channel.
 * @param {object} ctx
 * @param {{guild: import('discord.js').Guild, ticket: object, channel: any, by: import('discord.js').User, reason?: string|null, forceDelete?: boolean}} input
 */
async function closeTicket(ctx, { guild, ticket, channel, by, reason = null, forceDelete = false }) {
  if (ticket.status !== 'open') throw new TicketError('errors.alreadyClosed');
  const settings = data.getSettings(ctx.store, guild.id);
  const tr = translator(ctx, guild.id);
  const closed = data.patchTicket(ctx.store, guild.id, ticket.number, {
    status: 'closed', closedAt: Date.now(), closedBy: by.id, closeReason: reason ? String(reason).slice(0, 500) : null, warnedAt: null
  });

  let files = null;
  try { files = await buildTranscripts(ctx, guild, channel, closed); } catch (err) {
    ctx.logger.warn(`Transcript of ticket #${closed.number} failed:`, err.message);
  }
  await sendLog(ctx, guild, 'close', closed, by, { reason: closed.closeReason, files: files ? [files.staff()] : [] });

  if (settings.dmTranscript || settings.feedback) {
    const owner = await ctx.client.users.fetch(closed.ownerId).catch(() => null);
    if (owner) {
      await owner.send({
        embeds: [ui.embed({
          title: tr('dm.closedTitle', { number: String(closed.number).padStart(4, '0') }),
          description: [tr('dm.closed', { server: guild.name }), closed.closeReason ? tr('dm.reason', { reason: closed.closeReason }) : null, settings.feedback ? tr('dm.rate') : null].filter(Boolean).join('\n\n'),
          color: ui.COLORS.closed
        })],
        files: settings.dmTranscript && files ? [files.member()] : [],
        components: settings.feedback ? ui.ratingButtons(guild.id, closed.number) : []
      }).catch(() => null);
    }
  }

  const closedEmbed = ui.embed({
    title: tr('ticket.closedTitle'),
    description: [tr('ticket.closedBy', { user: `<@${by.id}>` }), closed.closeReason ? tr('ticket.reason', { reason: closed.closeReason }) : null].filter(Boolean).join('\n'),
    color: ui.COLORS.closed
  });

  if (forceDelete || settings.closeAction === 'delete') {
    await channel.send({ embeds: [closedEmbed.setFooter({ text: tr('ticket.deleting') })] }).catch(() => null);
    await scheduleDelete(ctx, guild.id, closed, channel);
    return closed;
  }
  if (closed.mode === 'thread') {
    await channel.send({ embeds: [closedEmbed], components: ui.closedButtons(tr) }).catch(() => null);
    for (const id of ownerAndGuests(closed)) await channel.members?.remove?.(id).catch(() => null);
    await channel.setLocked?.(true).catch(() => null);
    await channel.setArchived?.(true).catch(() => null);
  } else {
    for (const id of ownerAndGuests(closed)) {
      await channel.permissionOverwrites.edit(id, { SendMessages: false }).catch(() => null);
    }
    await channel.send({ embeds: [closedEmbed], components: ui.closedButtons(tr) }).catch(() => null);
  }
  return closed;
}

/** Reopens a closed ticket (staff only, checked by the caller). */
async function reopenTicket(ctx, { guild, ticket, channel, by }) {
  if (ticket.status !== 'closed') throw new TicketError('errors.notClosed');
  const tr = translator(ctx, guild.id);
  const reopened = data.patchTicket(ctx.store, guild.id, ticket.number, {
    status: 'open', closedAt: null, closedBy: null, closeReason: null, lastActivity: Date.now(), warnedAt: null, rating: null
  });
  if (reopened.mode === 'thread') {
    await channel.setArchived?.(false).catch(() => null);
    await channel.setLocked?.(false).catch(() => null);
    for (const id of ownerAndGuests(reopened)) await channel.members?.add?.(id).catch(() => null);
  } else {
    for (const id of ownerAndGuests(reopened)) {
      await channel.permissionOverwrites.edit(id, { ViewChannel: true, SendMessages: true }).catch(() => null);
    }
  }
  await channel.send({ embeds: [ui.embed({ title: tr('ticket.reopenedTitle'), description: tr('ticket.reopenedBy', { user: `<@${by.id}>` }), color: ui.COLORS.open })], components: ui.ticketButtons(tr, Boolean(reopened.claimedBy)) });
  await sendLog(ctx, guild, 'reopen', reopened, by);
  return reopened;
}

/** Deletes a ticket channel. An open ticket is closed first so its transcript is kept. */
async function deleteTicket(ctx, { guild, ticket, channel, by }) {
  if (ticket.status === 'open') return closeTicket(ctx, { guild, ticket, channel, by, forceDelete: true });
  const tr = translator(ctx, guild.id);
  await sendLog(ctx, guild, 'delete', ticket, by);
  await channel.send({ embeds: [ui.embed({ title: tr('ticket.deleting'), color: ui.COLORS.closed })] }).catch(() => null);
  await scheduleDelete(ctx, guild.id, ticket, channel);
  return ticket;
}

/** Refreshes the Claim/Unclaim button of the first ticket message. */
async function refreshWelcomeButtons(ctx, channel, ticket) {
  if (!ticket.welcomeMessageId) return;
  const tr = translator(ctx, ticket.guildId);
  try {
    const msg = await channel.messages.fetch(ticket.welcomeMessageId);
    await msg.edit({ components: ui.ticketButtons(tr, Boolean(ticket.claimedBy)) });
  } catch { /* the message was deleted: nothing to refresh */ }
}

/** A staff member takes charge of a ticket. */
async function claimTicket(ctx, { guild, ticket, channel, by }) {
  if (ticket.status !== 'open') throw new TicketError('errors.notOpen');
  if (ticket.claimedBy === by.id) throw new TicketError('errors.alreadyYours');
  if (ticket.claimedBy) throw new TicketError('errors.claimedBy', { user: `<@${ticket.claimedBy}>` });
  const tr = translator(ctx, guild.id);
  const claimed = data.patchTicket(ctx.store, guild.id, ticket.number, { claimedBy: by.id, claimedAt: Date.now() });
  await channel.send({ embeds: [ui.embed({ description: tr('ticket.claimed', { user: `<@${by.id}>` }), color: ui.COLORS.info })], allowedMentions: { parse: [] } });
  await refreshWelcomeButtons(ctx, channel, claimed);
  await sendLog(ctx, guild, 'claim', claimed, by);
  return claimed;
}

/** Releases a claimed ticket (the claimer, or a server manager: checked by the caller). */
async function unclaimTicket(ctx, { guild, ticket, channel, by }) {
  if (!ticket.claimedBy) throw new TicketError('errors.notClaimed');
  const tr = translator(ctx, guild.id);
  const released = data.patchTicket(ctx.store, guild.id, ticket.number, { claimedBy: null, claimedAt: null });
  await channel.send({ embeds: [ui.embed({ description: tr('ticket.unclaimed', { user: `<@${by.id}>` }), color: ui.COLORS.info })], allowedMentions: { parse: [] } });
  await refreshWelcomeButtons(ctx, channel, released);
  await sendLog(ctx, guild, 'unclaim', released, by);
  return released;
}

/** Gives someone access to a ticket. */
async function addUser(ctx, { guild, ticket, channel, by, user }) {
  if (user.id === ticket.ownerId || (ticket.participants || []).includes(user.id)) throw new TicketError('errors.alreadyIn');
  const tr = translator(ctx, guild.id);
  if (ticket.mode === 'thread') await channel.members.add(user.id);
  else await channel.permissionOverwrites.edit(user.id, Object.fromEntries(MEMBER_ALLOW.map((bit) => [permissionName(bit), true])));
  const updated = data.patchTicket(ctx.store, guild.id, ticket.number, { participants: [...(ticket.participants || []), user.id] });
  await channel.send({ embeds: [ui.embed({ description: tr('ticket.added', { user: `<@${user.id}>`, by: `<@${by.id}>` }), color: ui.COLORS.info })] });
  await sendLog(ctx, guild, 'add', updated, by, { user });
  return updated;
}

/** Removes someone's access to a ticket (never the owner). */
async function removeUser(ctx, { guild, ticket, channel, by, user }) {
  if (user.id === ticket.ownerId) throw new TicketError('errors.removeOwner');
  if (!(ticket.participants || []).includes(user.id)) throw new TicketError('errors.notIn');
  const tr = translator(ctx, guild.id);
  if (ticket.mode === 'thread') await channel.members.remove(user.id);
  else await channel.permissionOverwrites.delete(user.id);
  const updated = data.patchTicket(ctx.store, guild.id, ticket.number, { participants: ticket.participants.filter((id) => id !== user.id) });
  await channel.send({ embeds: [ui.embed({ description: tr('ticket.removed', { user: `<@${user.id}>`, by: `<@${by.id}>` }), color: ui.COLORS.info })], allowedMentions: { parse: [] } });
  await sendLog(ctx, guild, 'remove', updated, by, { user });
  return updated;
}

/** Private staff note, kept in the staff transcript and the logs. */
async function addNote(ctx, { guild, ticket, by, text }) {
  const note = { by: by.id, text: String(text).slice(0, 1000), at: Date.now() };
  const updated = data.patchTicket(ctx.store, guild.id, ticket.number, { notes: [...(ticket.notes || []), note].slice(-50) });
  await sendLog(ctx, guild, 'note', updated, by, { note: note.text });
  return updated;
}

/**
 * Stores the rating a member gave after closing (once per ticket).
 * @returns {Promise<object>} the updated ticket
 */
async function rateTicket(ctx, { guildId, number, user, stars }) {
  const ticket = data.getTicket(ctx.store, guildId, number);
  const value = Number(stars);
  if (!ticket || ticket.ownerId !== user.id) throw new TicketError('errors.notFound');
  if (!Number.isInteger(value) || value < 1 || value > 5) throw new TicketError('errors.notFound');
  if (ticket.rating) throw new TicketError('errors.alreadyRated');
  const rated = data.patchTicket(ctx.store, guildId, number, { rating: value, ratedAt: Date.now() });
  const guild = ctx.client.guilds.cache.get(guildId);
  if (guild) await sendLog(ctx, guild, 'rate', rated, user, { stars: value });
  return rated;
}

/** Called when a ticket channel or thread is deleted by hand. */
function markDeleted(ctx, guildId, channelId) {
  const ticket = data.findTicketByChannel(ctx.store, guildId, channelId);
  if (!ticket) return null;
  return data.saveTicket(ctx.store, guildId, { ...ticket, status: 'deleted', closedAt: ticket.closedAt || Date.now() });
}

/**
 * Records activity in a ticket (any message from a human). Throttled to one
 * write per minute, but always clears a pending inactivity warning.
 */
function touch(ctx, guildId, channelId, now = Date.now()) {
  const ticket = data.findTicketByChannel(ctx.store, guildId, channelId);
  if (!ticket || ticket.status !== 'open') return null;
  if (!ticket.warnedAt && now - (ticket.lastActivity || 0) < 60_000) return ticket;
  return data.patchTicket(ctx.store, guildId, ticket.number, { lastActivity: now, warnedAt: null });
}

/** "ViewChannel" for PermissionFlagsBits.ViewChannel. */
function permissionName(bit) {
  return Object.keys(PermissionFlagsBits).find((k) => PermissionFlagsBits[k] === bit);
}

module.exports = {
  TicketError, languageOf, translator, categoryOf, openTicket, buildTranscripts, closeTicket, reopenTicket, deleteTicket,
  claimTicket, unclaimTicket, addUser, removeUser, addNote, rateTicket, markDeleted, touch
};
