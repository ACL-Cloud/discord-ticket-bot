'use strict';

const { MessageFlags } = require('discord.js');
const service = require('../tickets/service');
const data = require('../tickets/data');
const ui = require('../tickets/ui');

/** Translator for the server of an interaction (DMs use the default language). */
const trFor = (ctx, interaction) => service.translator(ctx, interaction.guildId);

/**
 * Replies privately, or edits the deferred reply.
 * @param {import('discord.js').RepliableInteraction} interaction
 * @param {object} payload
 */
async function reply(interaction, payload) {
  try {
    if (interaction.deferred || interaction.replied) return await interaction.editReply(payload);
    return await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
  } catch {
    return null;
  }
}

/** Private success message. */
const ok = (ctx, interaction, key, vars) => reply(interaction, { embeds: [ui.embed({ description: trFor(ctx, interaction)(key, vars), color: ui.COLORS.open })], allowedMentions: { parse: [] } });

/** Private error message. */
const fail = (ctx, interaction, key, vars) => reply(interaction, { embeds: [ui.embed({ description: trFor(ctx, interaction)(key, vars), color: ui.COLORS.closed })], allowedMentions: { parse: [] } });

/**
 * Turns any error into a message for the user. TicketError keys are shown as
 * is; Discord permission errors get a clear explanation; anything else is logged.
 */
function handleError(ctx, interaction, err) {
  if (err instanceof service.TicketError) return fail(ctx, interaction, err.key, err.vars);
  if (err?.code === 50013 || err?.code === 50001) return fail(ctx, interaction, 'errors.botPermission');
  ctx.logger.error('Interaction failed:', err);
  return fail(ctx, interaction, 'errors.unexpected');
}

/**
 * Ticket of the channel where the interaction happened, plus the context
 * needed by the services. Throws TicketError when it is not a ticket.
 */
function currentTicket(ctx, interaction) {
  const ticket = data.findTicketByChannel(ctx.store, interaction.guildId, interaction.channelId);
  if (!ticket || ticket.status === 'deleted') throw new service.TicketError('errors.notTicket');
  const settings = data.getSettings(ctx.store, interaction.guildId);
  const category = service.categoryOf(ctx, interaction.guildId, ticket);
  return { ticket, settings, category, guild: interaction.guild, channel: interaction.channel, by: interaction.user };
}

module.exports = { trFor, reply, ok, fail, handleError, currentTicket };
