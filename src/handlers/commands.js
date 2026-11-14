'use strict';

const { MessageFlags, ChannelType, PermissionFlagsBits } = require('discord.js');
const brand = require('../brand');
const { LANGUAGE_NAMES } = require('../i18n');
const data = require('../tickets/data');
const service = require('../tickets/service');
const perms = require('../tickets/perms');
const ui = require('../tickets/ui');
const { computeStats, formatDuration } = require('../tickets/stats');
const { trFor, reply, ok, fail, handleError, currentTicket } = require('./common');
const { beginOpen } = require('./open');

const mention = (kind, id) => (id ? `${kind}${id}>` : null);
const roleList = (ids) => (ids?.length ? ids.map((id) => `<@&${id}>`).join(' ') : null);

/** /help: every command with its description in the server language. */
async function help(ctx, interaction) {
  const tr = trFor(ctx, interaction);
  const lines = ctx.commands.flatMap((cmd) => {
    const subs = (cmd.options || []).filter((o) => o.type === 1);
    if (!subs.length) return [`\`/${cmd.name}\` ${tr(`commands.${cmd.name}.description`)}`];
    return subs.map((s) => `\`/${cmd.name} ${s.name}\` ${tr(`commands.${cmd.name}.sub.${s.name}.description`)}`);
  });
  const e = ui.embed({
    title: tr('help.title', { name: brand.NAME }),
    description: `${tr('help.intro')}\n\n${lines.join('\n')}`.slice(0, 4000),
    fields: [{ name: tr('help.linksTitle'), value: tr('help.links', { repo: brand.REPO_URL, hosting: brand.hostingLink('help') }) }]
  });
  return reply(interaction, { embeds: [e] });
}

/** /setup: the four settings needed to start, in one command. */
async function setup(ctx, interaction) {
  const o = interaction.options;
  const role = o.getRole('staff_role', true);
  const logs = o.getChannel('log_channel', true);
  const parent = o.getChannel('category');
  const mode = o.getString('mode');
  const patch = { staffRoleIds: [role.id], logChannelId: logs.id };
  if (parent) patch.parentId = parent.id;
  if (mode) patch.mode = mode;
  data.updateSettings(ctx.store, interaction.guildId, patch);
  const missing = perms.missingBotPermissions(interaction.guild);
  const tr = trFor(ctx, interaction);
  const text = [tr('setup.done', { role: `<@&${role.id}>`, channel: `<#${logs.id}>` }), missing.length ? tr('setup.missing', { perms: missing.join(', ') }) : null].filter(Boolean).join('\n\n');
  return reply(interaction, { embeds: [ui.embed({ title: tr('setup.title'), description: text, color: ui.COLORS.open })], allowedMentions: { parse: [] } });
}

/** Embed of the current settings. */
function settingsEmbed(ctx, guildId) {
  const s = data.getSettings(ctx.store, guildId);
  const tr = service.translator(ctx, guildId);
  const none = tr('common.none');
  const yesNo = (v) => tr(v ? 'common.yes' : 'common.no');
  const lang = s.language || ctx.config.defaultLanguage;
  return ui.embed({
    title: tr('config.title'),
    fields: [
      { name: tr('config.fields.language'), value: `${LANGUAGE_NAMES[lang]}${s.language ? '' : ` (${tr('config.default')})`}`, inline: true },
      { name: tr('config.fields.mode'), value: tr(`choices.${s.mode}`), inline: true },
      { name: tr('config.fields.maxOpen'), value: String(s.maxOpen), inline: true },
      { name: tr('config.fields.staff'), value: roleList(s.staffRoleIds) || none },
      { name: tr('config.fields.logs'), value: mention('<#', s.logChannelId) || none, inline: true },
      { name: tr('config.fields.transcripts'), value: mention('<#', s.transcriptChannelId) || tr('config.sameAsLogs'), inline: true },
      { name: tr('config.fields.parent'), value: mention('<#', s.parentId) || none, inline: true },
      { name: tr('config.fields.autoClose'), value: s.autoCloseHours ? tr('config.hours', { hours: s.autoCloseHours }) : tr('common.off'), inline: true },
      { name: tr('config.fields.feedback'), value: yesNo(s.feedback), inline: true },
      { name: tr('config.fields.dmTranscript'), value: yesNo(s.dmTranscript), inline: true },
      { name: tr('config.fields.pingStaff'), value: yesNo(s.pingStaff), inline: true },
      { name: tr('config.fields.closeAction'), value: tr(`choices.${s.closeAction}`), inline: true },
      { name: tr('config.fields.nameFormat'), value: `\`${s.nameFormat}\``, inline: true }
    ]
  });
}

/** /config <setting> */
async function config(ctx, interaction) {
  const o = interaction.options;
  const gid = interaction.guildId;
  const sub = o.getSubcommand();
  const s = data.getSettings(ctx.store, gid);
  const set = (patch) => data.updateSettings(ctx.store, gid, patch);
  switch (sub) {
    case 'show': return reply(interaction, { embeds: [settingsEmbed(ctx, gid)], allowedMentions: { parse: [] } });
    case 'language': set({ language: o.getString('value', true) }); break;
    case 'staff-add': {
      const role = o.getRole('role', true);
      if (role.id === interaction.guild.roles.everyone.id) return fail(ctx, interaction, 'errors.everyoneRole');
      set({ staffRoleIds: [...new Set([...s.staffRoleIds, role.id])].slice(0, 10) });
      break;
    }
    case 'staff-remove': set({ staffRoleIds: s.staffRoleIds.filter((id) => id !== o.getRole('role', true).id) }); break;
    case 'logs': set({ logChannelId: o.getChannel('channel')?.id || null }); break;
    case 'transcripts': set({ transcriptChannelId: o.getChannel('channel')?.id || null }); break;
    case 'parent': set({ parentId: o.getChannel('category')?.id || null }); break;
    case 'mode': set({ mode: o.getString('value', true) }); break;
    case 'max-open': set({ maxOpen: o.getInteger('value', true) }); break;
    case 'auto-close': set({ autoCloseHours: o.getInteger('hours', true) }); break;
    case 'feedback': set({ feedback: o.getBoolean('enabled', true) }); break;
    case 'dm-transcript': set({ dmTranscript: o.getBoolean('enabled', true) }); break;
    case 'ping-staff': set({ pingStaff: o.getBoolean('enabled', true) }); break;
    case 'close-action': set({ closeAction: o.getString('value', true) }); break;
    case 'name-format': {
      const value = o.getString('value', true).trim();
      if (!/\{number\}/.test(value)) return fail(ctx, interaction, 'errors.nameFormat');
      set({ nameFormat: value });
      break;
    }
    default: return fail(ctx, interaction, 'errors.unexpected');
  }
  return reply(interaction, { content: trFor(ctx, interaction)('config.saved'), embeds: [settingsEmbed(ctx, gid)], allowedMentions: { parse: [] } });
}

/** /category add | remove | list */
async function category(ctx, interaction) {
  const o = interaction.options;
  const gid = interaction.guildId;
  const tr = trFor(ctx, interaction);
  const sub = o.getSubcommand();
  if (sub === 'list') {
    const list = data.getCategories(ctx.store, gid);
    if (!list.length) return ok(ctx, interaction, 'category.empty');
    return reply(interaction, {
      embeds: [ui.embed({
        title: tr('category.listTitle'),
        fields: list.map((c) => ({
          name: `${c.emoji ? `${c.emoji} ` : ''}${c.name}`,
          value: [
            c.description,
            `${tr('category.staff')}: ${roleList(c.staffRoleIds) || tr('category.serverStaff')}`,
            `${tr('category.mode')}: ${tr(`choices.${c.mode || 'inherit'}`)}`,
            c.parentId ? `${tr('category.parent')}: <#${c.parentId}>` : null,
            c.questions.length ? `${tr('category.questions')}: ${c.questions.join(' | ')}` : null
          ].filter(Boolean).join('\n')
        }))
      })],
      allowedMentions: { parse: [] }
    });
  }
  if (sub === 'remove') {
    const removed = data.removeCategory(ctx.store, gid, o.getString('name', true));
    return removed ? ok(ctx, interaction, 'category.removed', { name: removed.name }) : fail(ctx, interaction, 'errors.categoryGone');
  }
  const emoji = o.getString('emoji');
  if (emoji && !ui.componentEmoji(emoji.trim())) return fail(ctx, interaction, 'errors.emoji');
  const input = { name: o.getString('name', true) };
  if (emoji) input.emoji = emoji.trim();
  if (o.getString('description') !== null) input.description = o.getString('description');
  if (o.getRole('staff_role')) input.staffRoleIds = [o.getRole('staff_role').id];
  if (o.getChannel('parent')) input.parentId = o.getChannel('parent').id;
  if (o.getString('mode')) input.mode = o.getString('mode');
  if (o.getString('questions') !== null) input.questions = data.parseQuestions(o.getString('questions'));
  if (o.getString('welcome') !== null) input.welcome = o.getString('welcome').replace(/\\n/g, '\n');
  try {
    const { category: c, created } = data.upsertCategory(ctx.store, gid, input);
    return ok(ctx, interaction, created ? 'category.created' : 'category.updated', { name: c.name });
  } catch (err) {
    if (err.code === 'TOO_MANY_CATEGORIES') return fail(ctx, interaction, 'errors.tooManyCategories', { max: data.MAX_CATEGORIES });
    throw err;
  }
}

/** /panel: posts a ticket panel. */
async function panel(ctx, interaction) {
  const o = interaction.options;
  const gid = interaction.guildId;
  const tr = trFor(ctx, interaction);
  const channel = o.getChannel('channel') || interaction.channel;
  let categories = data.getCategories(ctx.store, gid);
  const wanted = o.getString('categories');
  if (wanted) {
    const keys = wanted.split(/[,|]/).map((k) => k.trim()).filter(Boolean);
    categories = keys.map((k) => data.findCategory(ctx.store, gid, k)).filter(Boolean);
    if (!categories.length) return fail(ctx, interaction, 'errors.categoryGone');
  }
  const missing = perms.missingBotPermissions(interaction.guild, channel, [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks]);
  if (missing.length) return fail(ctx, interaction, 'errors.botMissing', { perms: missing.join(', ') });
  const message = ui.panelMessage(tr, categories, {
    style: o.getString('style') || (categories.length > 5 ? 'menu' : 'buttons'),
    title: o.getString('title'),
    description: o.getString('description')?.replace(/\\n/g, '\n'),
    footer: interaction.guild.name
  });
  await channel.send(message);
  return ok(ctx, interaction, 'panel.sent', { channel: `<#${channel.id}>` });
}

/** /ticket <action> */
async function ticket(ctx, interaction) {
  const sub = interaction.options.getSubcommand();
  if (sub === 'open') return beginOpen(ctx, interaction, interaction.options.getString('category'));

  const cur = currentTicket(ctx, interaction);
  const staff = perms.isStaff(interaction.member, cur.settings, cur.category);
  const owner = cur.ticket.ownerId === interaction.user.id;
  if (sub === 'close' ? !(staff || owner) : !staff) throw new service.TicketError('errors.staffOnly');

  if (sub === 'transcript') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const files = await service.buildTranscripts(ctx, cur.guild, cur.channel, cur.ticket);
    return interaction.editReply({ content: trFor(ctx, interaction)('ticket.transcriptReady', { count: files.count }), files: [files.staff()] });
  }
  if (sub === 'note') {
    await service.addNote(ctx, { ...cur, text: interaction.options.getString('text', true) });
    return ok(ctx, interaction, 'ticket.noteSaved');
  }
  if (sub === 'unclaim' && cur.ticket.claimedBy && cur.ticket.claimedBy !== interaction.user.id && !perms.isManager(interaction.member)) {
    throw new service.TicketError('errors.claimedBy', { user: `<@${cur.ticket.claimedBy}>` });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  switch (sub) {
    case 'close': await service.closeTicket(ctx, { ...cur, reason: interaction.options.getString('reason') }); return ok(ctx, interaction, 'ticket.closeDone');
    case 'claim': await service.claimTicket(ctx, cur); return ok(ctx, interaction, 'ticket.claimDone');
    case 'unclaim': await service.unclaimTicket(ctx, cur); return ok(ctx, interaction, 'ticket.unclaimDone');
    case 'reopen': await service.reopenTicket(ctx, cur); return ok(ctx, interaction, 'ticket.reopenDone');
    case 'delete': await service.deleteTicket(ctx, cur); return ok(ctx, interaction, 'ticket.deleteDone');
    case 'add': {
      const user = interaction.options.getUser('user', true);
      await service.addUser(ctx, { ...cur, user });
      return ok(ctx, interaction, 'ticket.addDone', { user: `<@${user.id}>` });
    }
    case 'remove': {
      const user = interaction.options.getUser('user', true);
      await service.removeUser(ctx, { ...cur, user });
      return ok(ctx, interaction, 'ticket.removeDone', { user: `<@${user.id}>` });
    }
    case 'rename': {
      const raw = interaction.options.getString('name', true);
      const name = cur.channel.type === ChannelType.PrivateThread ? raw.slice(0, 90) : data.slugify(raw, 90);
      if (!name) return fail(ctx, interaction, 'errors.nameInvalid');
      await cur.channel.setName(name);
      return ok(ctx, interaction, 'ticket.renameDone', { name });
    }
    default: return fail(ctx, interaction, 'errors.unexpected');
  }
}

/** /stats */
async function stats(ctx, interaction) {
  const settings = data.getSettings(ctx.store, interaction.guildId);
  if (!perms.isStaff(interaction.member, settings)) throw new service.TicketError('errors.staffOnly');
  const tr = trFor(ctx, interaction);
  const st = computeStats(data.getTickets(ctx.store, interaction.guildId));
  const none = tr('common.none');
  return reply(interaction, {
    embeds: [ui.embed({
      title: tr('stats.title'),
      fields: [
        { name: tr('stats.open'), value: String(st.open), inline: true },
        { name: tr('stats.closed'), value: String(st.closed), inline: true },
        { name: tr('stats.lastWeek'), value: String(st.lastWeek), inline: true },
        { name: tr('stats.resolution'), value: formatDuration(st.avgResolutionMs), inline: true },
        { name: tr('stats.rating'), value: st.ratingAvg ? `${st.ratingAvg} / 5 (${st.ratingCount})` : none, inline: true },
        { name: tr('stats.staff'), value: st.topStaff.map((x) => `<@${x.id}>: ${x.count}`).join('\n') || none },
        { name: tr('stats.categories'), value: st.topCategories.map((x) => `${x.name}: ${x.count}`).join('\n') || none }
      ]
    })],
    allowedMentions: { parse: [] }
  });
}

const HANDLERS = { help, setup, config, category, panel, ticket, stats };

/** Routes a slash command. */
async function handleCommand(ctx, interaction) {
  const fn = HANDLERS[interaction.commandName];
  if (!fn) return null;
  try {
    return await fn(ctx, interaction);
  } catch (err) {
    return handleError(ctx, interaction, err);
  }
}

/** Autocomplete of category names. */
async function handleAutocomplete(ctx, interaction) {
  const focused = String(interaction.options.getFocused() || '').toLowerCase();
  const list = data.getCategories(ctx.store, interaction.guildId)
    .filter((c) => !focused || c.name.toLowerCase().includes(focused))
    .slice(0, 25)
    .map((c) => ({ name: c.name.slice(0, 100), value: c.id }));
  return interaction.respond(list).catch(() => null);
}

module.exports = { handleCommand, handleAutocomplete, settingsEmbed, HANDLERS };
