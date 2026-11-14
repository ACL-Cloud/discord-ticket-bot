'use strict';

// Opening a ticket, from a panel (button, menu), from its form, or from /ticket open.

const { MessageFlags } = require('discord.js');
const data = require('../tickets/data');
const service = require('../tickets/service');
const ui = require('../tickets/ui');
const { trFor, ok, fail, handleError } = require('./common');

/**
 * First step: checks the limit, shows the form when the category has
 * questions, otherwise opens the ticket right away.
 * @param {object} ctx
 * @param {import('discord.js').RepliableInteraction} interaction
 * @param {string|null} categoryId "none" for a panel without categories, null for /ticket open without option
 */
async function beginOpen(ctx, interaction, categoryId) {
  const tr = trFor(ctx, interaction);
  const gid = interaction.guildId;
  const categories = data.getCategories(ctx.store, gid);
  let category = null;
  if (categoryId && categoryId !== 'none') {
    category = data.findCategory(ctx.store, gid, categoryId);
    if (!category) return fail(ctx, interaction, 'errors.categoryGone');
  } else if (!categoryId && categories.length === 1) {
    category = categories[0];
  } else if (!categoryId && categories.length > 1) {
    // /ticket open without a category: show a private menu to pick one.
    const panel = ui.panelMessage(tr, categories, { style: 'menu', title: tr('panel.pickTitle'), description: tr('panel.pick') });
    return interaction.reply({ ...panel, flags: MessageFlags.Ephemeral });
  }

  const settings = data.getSettings(ctx.store, gid);
  const open = Object.values(data.getTickets(ctx.store, gid)).filter((tk) => tk.ownerId === interaction.user.id && tk.status === 'open');
  if (open.length >= settings.maxOpen) {
    return fail(ctx, interaction, 'errors.maxOpen', { max: settings.maxOpen, channel: `<#${open[0].channelId}>` });
  }
  if (category?.questions?.length) return interaction.showModal(ui.questionsModal(tr, category));
  return finishOpen(ctx, interaction, category, []);
}

/** Creates the ticket and answers with a link to it. */
async function finishOpen(ctx, interaction, category, answers) {
  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const { channel } = await service.openTicket(ctx, {
      guild: interaction.guild, user: interaction.user, category, answers, sourceChannel: interaction.channel
    });
    return ok(ctx, interaction, 'ticket.opened', { channel: `<#${channel.id}>` });
  } catch (err) {
    return handleError(ctx, interaction, err);
  }
}

/** Form submitted: reads the answers and opens the ticket. */
async function submitForm(ctx, interaction, categoryId) {
  const category = data.findCategory(ctx.store, interaction.guildId, categoryId);
  if (!category) return fail(ctx, interaction, 'errors.categoryGone');
  const answers = category.questions.slice(0, 5).map((question, i) => {
    let answer = '';
    try { answer = interaction.fields.getTextInputValue(`q${i}`); } catch { /* question added after the form was shown */ }
    return { question, answer: String(answer || '').slice(0, 1000) };
  }).filter((a) => a.answer);
  return finishOpen(ctx, interaction, category, answers);
}

module.exports = { beginOpen, finishOpen, submitForm };
