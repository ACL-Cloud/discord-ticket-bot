'use strict';

// Message builders (embeds, buttons, menus, modals). No Discord calls here,
// so every builder is unit tested.

const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');

const COLORS = Object.freeze({ brand: 0x1f5fbf, open: 0x1a7f37, closed: 0xcf222e, warn: 0xbf8700, info: 0x57606a });

/** Custom ids. Every component of the bot starts with "tk:" so other bots' components are ignored. */
const IDS = Object.freeze({
  open: (categoryId) => `tk:open:${categoryId}`,
  select: 'tk:select',
  form: (categoryId) => `tk:form:${categoryId}`,
  close: 'tk:close',
  closeForm: 'tk:closeform',
  claim: 'tk:claim',
  unclaim: 'tk:unclaim',
  reopen: 'tk:reopen',
  delete: 'tk:delete',
  transcript: 'tk:transcript',
  keep: 'tk:keep',
  rate: (guildId, number, stars) => `tk:rate:${guildId}:${number}:${stars}`
});

/** Splits a custom id into its parts; returns null for ids that are not ours. */
function parseId(customId) {
  const parts = String(customId || '').split(':');
  if (parts[0] !== 'tk' || parts.length < 2) return null;
  return { action: parts[1], args: parts.slice(2) };
}

/** Embed with the bot's defaults. */
function embed({ title, description, color = COLORS.brand, fields, footer } = {}) {
  const e = new EmbedBuilder().setColor(color);
  if (title) e.setTitle(String(title).slice(0, 256));
  if (description) e.setDescription(String(description).slice(0, 4096));
  if (fields?.length) e.addFields(fields.slice(0, 25).map((f) => ({ name: String(f.name).slice(0, 256), value: String(f.value || '-').slice(0, 1024), inline: Boolean(f.inline) })));
  if (footer) e.setFooter({ text: String(footer).slice(0, 2048) });
  return e;
}

/** Valid Discord emoji for a component: unicode, <:name:id> or a bare id. */
function componentEmoji(raw) {
  if (!raw) return null;
  const custom = String(raw).match(/^<?(a)?:?(\w{2,32}):(\d{15,25})>?$/);
  if (custom) return { id: custom[3], name: custom[2], animated: Boolean(custom[1]) };
  if (/^\d{15,25}$/.test(raw)) return { id: raw };
  return /^[\p{Extended_Pictographic}\p{Emoji_Component}‍️]{1,12}$/u.test(raw) ? { name: raw } : null;
}

/**
 * Builds a ticket panel.
 * - no category: one "Open a ticket" button;
 * - style "buttons": one button per category (5 per row, 25 max);
 * - style "menu": one select menu with every category.
 * @param {(key: string, vars?: object) => string} tr
 * @param {object[]} categories
 * @param {{style?: string, title?: string, description?: string, footer?: string}} options
 */
function panelMessage(tr, categories, options = {}) {
  const e = embed({
    title: options.title || tr('panel.title'),
    description: options.description || tr(categories.length ? 'panel.descriptionCategories' : 'panel.description'),
    footer: options.footer
  });
  const rows = [];
  const list = categories.slice(0, 25);
  if (!list.length) {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(IDS.open('none')).setStyle(ButtonStyle.Primary).setLabel(tr('panel.button'))
    ));
  } else if (options.style === 'menu') {
    const menu = new StringSelectMenuBuilder().setCustomId(IDS.select).setPlaceholder(tr('panel.placeholder')).setMinValues(1).setMaxValues(1)
      .addOptions(list.map((c) => {
        const opt = { label: c.name.slice(0, 100), value: c.id };
        if (c.description) opt.description = c.description.slice(0, 100);
        const emoji = componentEmoji(c.emoji);
        if (emoji) opt.emoji = emoji;
        return opt;
      }));
    rows.push(new ActionRowBuilder().addComponents(menu));
  } else {
    for (let i = 0; i < list.length; i += 5) {
      rows.push(new ActionRowBuilder().addComponents(list.slice(i, i + 5).map((c) => {
        const b = new ButtonBuilder().setCustomId(IDS.open(c.id)).setStyle(ButtonStyle.Primary).setLabel(c.name.slice(0, 80));
        const emoji = componentEmoji(c.emoji);
        if (emoji) b.setEmoji(emoji);
        return b;
      })));
    }
  }
  return { embeds: [e], components: rows };
}

/** Buttons under the first message of an open ticket. */
function ticketButtons(tr, claimed = false) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(IDS.close).setStyle(ButtonStyle.Danger).setLabel(tr('buttons.close')),
    claimed
      ? new ButtonBuilder().setCustomId(IDS.unclaim).setStyle(ButtonStyle.Secondary).setLabel(tr('buttons.unclaim'))
      : new ButtonBuilder().setCustomId(IDS.claim).setStyle(ButtonStyle.Success).setLabel(tr('buttons.claim'))
  )];
}

/** Buttons under the "ticket closed" message. */
function closedButtons(tr, { canReopen = true } = {}) {
  const row = new ActionRowBuilder();
  if (canReopen) row.addComponents(new ButtonBuilder().setCustomId(IDS.reopen).setStyle(ButtonStyle.Success).setLabel(tr('buttons.reopen')));
  row.addComponents(
    new ButtonBuilder().setCustomId(IDS.transcript).setStyle(ButtonStyle.Secondary).setLabel(tr('buttons.transcript')),
    new ButtonBuilder().setCustomId(IDS.delete).setStyle(ButtonStyle.Danger).setLabel(tr('buttons.delete'))
  );
  return [row];
}

/** 1 to 5 star buttons sent to the member after closing. */
function ratingButtons(guildId, number) {
  return [new ActionRowBuilder().addComponents([1, 2, 3, 4, 5].map((n) =>
    new ButtonBuilder().setCustomId(IDS.rate(guildId, number, n)).setStyle(n >= 4 ? ButtonStyle.Success : ButtonStyle.Secondary).setLabel(`${n} ★`)
  ))];
}

/** "Keep it open" button under the inactivity warning. */
function keepButton(tr) {
  return [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(IDS.keep).setStyle(ButtonStyle.Primary).setLabel(tr('buttons.keep')))];
}

/** Form shown before opening a ticket of a category that has questions. */
function questionsModal(tr, category) {
  const modal = new ModalBuilder().setCustomId(IDS.form(category.id)).setTitle(tr('modal.title', { category: category.name }).slice(0, 45));
  category.questions.slice(0, 5).forEach((q, i) => {
    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(`q${i}`).setLabel(q.slice(0, 45)).setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)
    ));
  });
  return modal;
}

/** Optional reason asked when someone presses "Close". */
function closeModal(tr) {
  return new ModalBuilder().setCustomId(IDS.closeForm).setTitle(tr('modal.closeTitle').slice(0, 45)).addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('reason').setLabel(tr('modal.closeLabel').slice(0, 45)).setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500)
    )
  );
}

/** "★★★☆☆" */
const stars = (n) => `${'★'.repeat(n)}${'☆'.repeat(5 - n)}`;

module.exports = { COLORS, IDS, parseId, embed, componentEmoji, panelMessage, ticketButtons, closedButtons, ratingButtons, keepButton, questionsModal, closeModal, stars };
