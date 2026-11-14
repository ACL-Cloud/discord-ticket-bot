'use strict';

// Auto-close of inactive tickets: after `autoCloseHours` without a message
// from a human, the bot posts a warning; one hour later (if still silent) it
// closes the ticket. Any message or the "Keep it open" button resets it.

const data = require('./data');
const ui = require('./ui');
const service = require('./service');

const GRACE_MS = 60 * 60 * 1000;

/**
 * What to do with a ticket now. Pure function.
 * @param {object} ticket
 * @param {number} hours 0 = auto-close off
 * @param {number} now
 * @returns {'warn'|'close'|null}
 */
function decide(ticket, hours, now) {
  if (!hours || ticket.status !== 'open') return null;
  if (ticket.warnedAt) return now - ticket.warnedAt >= GRACE_MS ? 'close' : null;
  const idle = now - (ticket.lastActivity ?? ticket.createdAt ?? now);
  return idle >= hours * 3600 * 1000 ? 'warn' : null;
}

/**
 * Checks every open ticket of every server once.
 * @param {object} ctx
 * @param {number} [now]
 * @returns {Promise<{warned: number, closed: number}>}
 */
async function runAutoClose(ctx, now = Date.now()) {
  const result = { warned: 0, closed: 0 };
  for (const guild of ctx.client.guilds.cache.values()) {
    const settings = data.getSettings(ctx.store, guild.id);
    if (!settings.autoCloseHours) continue;
    const tr = service.translator(ctx, guild.id);
    for (const ticket of Object.values(data.getTickets(ctx.store, guild.id))) {
      const action = decide(ticket, settings.autoCloseHours, now);
      if (!action) continue;
      const channel = guild.channels.cache.get(ticket.channelId) || await guild.channels.fetch(ticket.channelId).catch(() => null);
      if (!channel) { service.markDeleted(ctx, guild.id, ticket.channelId); continue; }
      try {
        if (action === 'warn') {
          await channel.send({
            content: `<@${ticket.ownerId}>`,
            embeds: [ui.embed({ title: tr('autoclose.warnTitle'), description: tr('autoclose.warn', { hours: settings.autoCloseHours }), color: ui.COLORS.warn })],
            components: ui.keepButton(tr)
          });
          data.patchTicket(ctx.store, guild.id, ticket.number, { warnedAt: now });
          result.warned++;
        } else {
          const by = ctx.client.user;
          await service.closeTicket(ctx, { guild, ticket, channel, by, reason: tr('autoclose.reason') });
          result.closed++;
        }
      } catch (err) {
        ctx.logger.warn(`Auto-close of ticket #${ticket.number} in ${guild.id} failed:`, err.message);
      }
    }
  }
  return result;
}

module.exports = { GRACE_MS, decide, runAutoClose };
