'use strict';

// Slash command definitions. Names are the same in every language; the
// descriptions and choice names come from locales/<lang>.json (key
// "commands.<command>...") and are shown in the language of each Discord client.

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, InteractionContextType } = require('discord.js');
const { t, localizations, LANGUAGES, LANGUAGE_NAMES } = require('./i18n');

/** Sets an English description plus its translations. */
function describe(builder, key) {
  return builder.setDescription(t('en', key).slice(0, 100)).setDescriptionLocalizations(localizations(key));
}

/** Choice with translated names. */
const choice = (key, value) => ({ name: t('en', key).slice(0, 100), name_localizations: localizations(key), value });

const MODE_CHOICES = [choice('choices.channel', 'channel'), choice('choices.thread', 'thread')];
const TEXT_CHANNELS = [ChannelType.GuildText];

/** Every command, in /help order. */
function buildCommands() {
  const help = describe(new SlashCommandBuilder().setName('help'), 'commands.help.description');

  const setup = describe(new SlashCommandBuilder().setName('setup'), 'commands.setup.description')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addRoleOption((o) => describe(o.setName('staff_role').setRequired(true), 'commands.setup.options.staff_role'))
    .addChannelOption((o) => describe(o.setName('log_channel').setRequired(true).addChannelTypes(...TEXT_CHANNELS), 'commands.setup.options.log_channel'))
    .addChannelOption((o) => describe(o.setName('category').addChannelTypes(ChannelType.GuildCategory), 'commands.setup.options.category'))
    .addStringOption((o) => describe(o.setName('mode').addChoices(...MODE_CHOICES), 'commands.setup.options.mode'));

  const sub = (b, name, fn) => b.addSubcommand((s) => {
    describe(s.setName(name), `commands.${b.name}.sub.${name}.description`);
    if (fn) fn(s, (opt) => `commands.${b.name}.sub.${name}.options.${opt}`);
    return s;
  });

  const config = describe(new SlashCommandBuilder().setName('config'), 'commands.config.description')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  sub(config, 'show');
  sub(config, 'language', (s, k) => s.addStringOption((o) => describe(o.setName('value').setRequired(true)
    .addChoices(...LANGUAGES.map((l) => ({ name: LANGUAGE_NAMES[l], value: l }))), k('value'))));
  sub(config, 'staff-add', (s, k) => s.addRoleOption((o) => describe(o.setName('role').setRequired(true), k('role'))));
  sub(config, 'staff-remove', (s, k) => s.addRoleOption((o) => describe(o.setName('role').setRequired(true), k('role'))));
  sub(config, 'logs', (s, k) => s.addChannelOption((o) => describe(o.setName('channel').addChannelTypes(...TEXT_CHANNELS), k('channel'))));
  sub(config, 'transcripts', (s, k) => s.addChannelOption((o) => describe(o.setName('channel').addChannelTypes(...TEXT_CHANNELS), k('channel'))));
  sub(config, 'parent', (s, k) => s.addChannelOption((o) => describe(o.setName('category').addChannelTypes(ChannelType.GuildCategory), k('category'))));
  sub(config, 'mode', (s, k) => s.addStringOption((o) => describe(o.setName('value').setRequired(true).addChoices(...MODE_CHOICES), k('value'))));
  sub(config, 'max-open', (s, k) => s.addIntegerOption((o) => describe(o.setName('value').setRequired(true).setMinValue(1).setMaxValue(10), k('value'))));
  sub(config, 'auto-close', (s, k) => s.addIntegerOption((o) => describe(o.setName('hours').setRequired(true).setMinValue(0).setMaxValue(720), k('hours'))));
  sub(config, 'feedback', (s, k) => s.addBooleanOption((o) => describe(o.setName('enabled').setRequired(true), k('enabled'))));
  sub(config, 'dm-transcript', (s, k) => s.addBooleanOption((o) => describe(o.setName('enabled').setRequired(true), k('enabled'))));
  sub(config, 'ping-staff', (s, k) => s.addBooleanOption((o) => describe(o.setName('enabled').setRequired(true), k('enabled'))));
  sub(config, 'close-action', (s, k) => s.addStringOption((o) => describe(o.setName('value').setRequired(true)
    .addChoices(choice('choices.keep', 'keep'), choice('choices.delete', 'delete')), k('value'))));
  sub(config, 'name-format', (s, k) => s.addStringOption((o) => describe(o.setName('value').setRequired(true).setMaxLength(60), k('value'))));

  const category = describe(new SlashCommandBuilder().setName('category'), 'commands.category.description')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  sub(category, 'add', (s, k) => s
    .addStringOption((o) => describe(o.setName('name').setRequired(true).setMaxLength(50), k('name')))
    .addStringOption((o) => describe(o.setName('emoji').setMaxLength(64), k('emoji')))
    .addStringOption((o) => describe(o.setName('description').setMaxLength(100), k('description')))
    .addRoleOption((o) => describe(o.setName('staff_role'), k('staff_role')))
    .addChannelOption((o) => describe(o.setName('parent').addChannelTypes(ChannelType.GuildCategory), k('parent')))
    .addStringOption((o) => describe(o.setName('mode').addChoices(...MODE_CHOICES), k('mode')))
    .addStringOption((o) => describe(o.setName('questions').setMaxLength(400), k('questions')))
    .addStringOption((o) => describe(o.setName('welcome').setMaxLength(1500), k('welcome'))));
  sub(category, 'remove', (s, k) => s.addStringOption((o) => describe(o.setName('name').setRequired(true).setAutocomplete(true), k('name'))));
  sub(category, 'list');

  const panel = describe(new SlashCommandBuilder().setName('panel'), 'commands.panel.description')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption((o) => describe(o.setName('channel').addChannelTypes(...TEXT_CHANNELS), 'commands.panel.options.channel'))
    .addStringOption((o) => describe(o.setName('style').addChoices(choice('choices.buttons', 'buttons'), choice('choices.menu', 'menu')), 'commands.panel.options.style'))
    .addStringOption((o) => describe(o.setName('title').setMaxLength(256), 'commands.panel.options.title'))
    .addStringOption((o) => describe(o.setName('description').setMaxLength(2000), 'commands.panel.options.description'))
    .addStringOption((o) => describe(o.setName('categories').setMaxLength(500), 'commands.panel.options.categories'));

  const ticket = describe(new SlashCommandBuilder().setName('ticket'), 'commands.ticket.description');
  sub(ticket, 'open', (s, k) => s.addStringOption((o) => describe(o.setName('category').setAutocomplete(true), k('category'))));
  sub(ticket, 'close', (s, k) => s.addStringOption((o) => describe(o.setName('reason').setMaxLength(500), k('reason'))));
  sub(ticket, 'claim');
  sub(ticket, 'unclaim');
  sub(ticket, 'reopen');
  sub(ticket, 'add', (s, k) => s.addUserOption((o) => describe(o.setName('user').setRequired(true), k('user'))));
  sub(ticket, 'remove', (s, k) => s.addUserOption((o) => describe(o.setName('user').setRequired(true), k('user'))));
  sub(ticket, 'rename', (s, k) => s.addStringOption((o) => describe(o.setName('name').setRequired(true).setMaxLength(90), k('name'))));
  sub(ticket, 'note', (s, k) => s.addStringOption((o) => describe(o.setName('text').setRequired(true).setMaxLength(1000), k('text'))));
  sub(ticket, 'transcript');
  sub(ticket, 'delete');

  const stats = describe(new SlashCommandBuilder().setName('stats'), 'commands.stats.description');

  const all = [help, setup, config, category, panel, ticket, stats];
  for (const c of all) c.setContexts(InteractionContextType.Guild);
  return all;
}

/** JSON payloads sent to Discord. */
const commandData = () => buildCommands().map((c) => c.toJSON());

module.exports = { buildCommands, commandData };
