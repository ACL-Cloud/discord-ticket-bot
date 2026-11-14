'use strict';

// Buttons, select menus and forms. Custom ids carry everything needed, so
// panels and buttons keep working after a restart.

const { MessageFlags } = require('discord.js');
const data = require('../tickets/data');
const service = require('../tickets/service');
const perms = require('../tickets/perms');
const ui = require('../tickets/ui');
const { trFor, ok, fail, handleError, currentTicket } = require('./common');
const { beginOpen, submitForm } = require('./open');

/** Throws unless the member is staff (or, when allowed, the ticket owner). */
function requireStaff(interaction, cur, { ownerToo = false } = {}) {
  const staff = perms.isStaff(interaction.member, cur.settings, cur.category);
  if (staff || (ownerToo && cur.ticket.ownerId === interaction.user.id)) return;
  throw new service.TicketError('errors.staffOnly');
}

/** Rating from the DM sent after closing. */
async function rate(ctx, interaction, [guildId, number, stars]) {
  const tr = service.translator(ctx, guildId);
  try {
    const rated = await service.rateTicket(ctx, { guildId, number, user: interaction.user, stars });
    return interaction.update({
      embeds: [...interaction.message.embeds, ui.embed({ description: tr('dm.thanks', { stars: ui.stars(rated.rating) }), color: ui.COLORS.open })],
      components: []
    });
  } catch (err) {
    if (err instanceof service.TicketError) {
      return interaction.reply({ content: tr(err.key, err.vars), flags: MessageFlags.Ephemeral }).catch(() => null);
    }
    ctx.logger.error('Rating failed:', err);
    return null;
  }
}

/** Routes buttons, select menus and modal submits whose id starts with "tk:". */
async function handleComponent(ctx, interaction) {
  const parsed = ui.parseId(interaction.customId);
  if (!parsed) return null;
  const { action, args } = parsed;
  if (action === 'rate') return rate(ctx, interaction, args);
  if (!interaction.inGuild()) return null;

  try {
    switch (action) {
      case 'open': return await beginOpen(ctx, interaction, args[0] || 'none');
      case 'select': {
        const value = interaction.values?.[0];
        // Reset the menu so the same option can be picked again later.
        if (interaction.message && !interaction.message.flags?.has?.(MessageFlags.Ephemeral)) {
          interaction.message.edit({ components: interaction.message.components }).catch(() => null);
        }
        return await beginOpen(ctx, interaction, value);
      }
      case 'form': return await submitForm(ctx, interaction, args[0]);
    }

    const cur = currentTicket(ctx, interaction);
    const tr = trFor(ctx, interaction);
    switch (action) {
      case 'close':
        requireStaff(interaction, cur, { ownerToo: true });
        if (cur.ticket.status !== 'open') throw new service.TicketError('errors.alreadyClosed');
        return await interaction.showModal(ui.closeModal(tr));
      case 'closeform': {
        requireStaff(interaction, cur, { ownerToo: true });
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const reason = interaction.fields.getTextInputValue('reason')?.trim() || null;
        await service.closeTicket(ctx, { ...cur, reason });
        return await ok(ctx, interaction, 'ticket.closeDone');
      }
      case 'claim':
        requireStaff(interaction, cur);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await service.claimTicket(ctx, cur);
        return await ok(ctx, interaction, 'ticket.claimDone');
      case 'unclaim':
        requireStaff(interaction, cur);
        if (cur.ticket.claimedBy && cur.ticket.claimedBy !== interaction.user.id && !perms.isManager(interaction.member)) {
          throw new service.TicketError('errors.claimedBy', { user: `<@${cur.ticket.claimedBy}>` });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await service.unclaimTicket(ctx, cur);
        return await ok(ctx, interaction, 'ticket.unclaimDone');
      case 'reopen':
        requireStaff(interaction, cur);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await service.reopenTicket(ctx, cur);
        return await ok(ctx, interaction, 'ticket.reopenDone');
      case 'delete':
        requireStaff(interaction, cur);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await service.deleteTicket(ctx, cur);
        return await ok(ctx, interaction, 'ticket.deleteDone');
      case 'transcript': {
        requireStaff(interaction, cur);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const files = await service.buildTranscripts(ctx, cur.guild, cur.channel, cur.ticket);
        return await interaction.editReply({ content: tr('ticket.transcriptReady', { count: files.count }), files: [files.staff()] });
      }
      case 'keep':
        requireStaff(interaction, cur, { ownerToo: true });
        data.patchTicket(ctx.store, interaction.guildId, cur.ticket.number, { lastActivity: Date.now(), warnedAt: null });
        return await interaction.update({ embeds: [ui.embed({ description: tr('autoclose.kept', { user: `<@${interaction.user.id}>` }), color: ui.COLORS.open })], components: [], content: '' });
      default:
        return await fail(ctx, interaction, 'errors.unexpected');
    }
  } catch (err) {
    return handleError(ctx, interaction, err);
  }
}

module.exports = { handleComponent };
