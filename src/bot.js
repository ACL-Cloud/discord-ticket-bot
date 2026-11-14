'use strict';

const { Client, Events, GatewayIntentBits, Options } = require('discord.js');
const { readConfig } = require('./config');
const { createStore } = require('./store');
const logger = require('./logger');
const i18n = require('./i18n');
const brand = require('./brand');
const { commandData } = require('./commands');
const { handleCommand, handleAutocomplete } = require('./handlers/commands');
const { handleComponent } = require('./handlers/components');
const service = require('./tickets/service');
const { runAutoClose } = require('./tickets/autoclose');
const { inviteLink } = require('./tickets/perms');

const log = logger.child('bot');

/**
 * Small caches: the bot reads messages only to build transcripts (fetched
 * without caching), so almost nothing needs to stay in memory.
 */
const CACHE_LIMITS = {
  ...Options.DefaultMakeCacheSettings,
  MessageManager: 0,
  DMMessageManager: 0,
  ThreadMemberManager: 0,
  PresenceManager: 0,
  ReactionManager: 0,
  ReactionUserManager: 0,
  GuildEmojiManager: 0,
  GuildStickerManager: 0,
  GuildBanManager: 0,
  GuildInviteManager: 0,
  GuildScheduledEventManager: 0,
  StageInstanceManager: 0,
  VoiceStateManager: 0,
  AutoModerationRuleManager: 0,
  ApplicationCommandManager: 0,
  GuildMemberManager: { maxSize: 200, keepOverLimit: (m) => m.id === m.client.user?.id },
  UserManager: { maxSize: 500, keepOverLimit: (u) => u.id === u.client.user?.id }
};

const SWEEPERS = {
  ...Options.DefaultSweeperSettings,
  users: { interval: 3600, filter: () => (u) => u.id !== u.client.user?.id },
  guildMembers: { interval: 3600, filter: () => (m) => m.id !== m.client.user?.id }
};

/** Console messages use the default language. */
const ct = (cfg, key, vars) => i18n.t(cfg.defaultLanguage, key, vars);

/**
 * Checks everything that can be checked without Discord: config, locales and
 * the command payloads. Used by --dry-run and at startup.
 * @returns {{commands: object[], config: object}}
 */
function preflight(env = process.env, argv = process.argv) {
  const config = readConfig(env, argv);
  const problems = i18n.validateLocales();
  if (problems.length) throw new Error(`Translation problems:\n${problems.join('\n')}`);
  const commands = commandData();
  return { config, commands };
}

/** Starts the bot (or only the checks with DRY_RUN=1 / --dry-run). */
async function start() {
  const { config, commands } = preflight();
  const subs = commands.reduce((n, c) => n + Math.max(1, (c.options || []).filter((o) => o.type === 1).length), 0);
  log.info(ct(config, 'console.starting', { name: brand.NAME, commands: commands.length, subcommands: subs, language: config.defaultLanguage }));

  if (config.dryRun) {
    log.info(ct(config, 'console.dryRun', { dir: config.dataDir }));
    return null;
  }
  if (!config.token) {
    log.error(ct(config, 'console.noToken'));
    process.exitCode = 1;
    return null;
  }

  const store = createStore({ dir: config.dataDir });
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    makeCache: Options.cacheWithLimits(CACHE_LIMITS),
    sweepers: SWEEPERS,
    allowedMentions: { parse: ['users'], repliedUser: false }
  });
  const ctx = { client, store, config, logger: logger.child('tickets'), commands };

  client.once(Events.ClientReady, async (c) => {
    log.info(ct(config, 'console.ready', { tag: c.user.tag, guilds: c.guilds.cache.size }));
    log.info(ct(config, 'console.invite', { url: inviteLink(c.user.id) }));
    try {
      if (config.guildId) {
        const guild = await c.guilds.fetch(config.guildId);
        await guild.commands.set(commands);
        log.info(ct(config, 'console.commandsGuild', { count: commands.length, guild: guild.name }));
      } else {
        await c.application.commands.set(commands);
        log.info(ct(config, 'console.commandsGlobal', { count: commands.length }));
      }
    } catch (err) {
      log.error(ct(config, 'console.commandsFailed'), err.message);
    }
    const every = config.autoCloseCheckMinutes * 60 * 1000;
    setInterval(() => runAutoClose(ctx).catch((err) => log.error('auto-close:', err)), every).unref();
    setInterval(() => store.trim(100), 15 * 60 * 1000).unref();
  });

  client.on(Events.InteractionCreate, (interaction) => {
    if (!interaction.inGuild() && !interaction.isButton()) return;
    let job;
    if (interaction.isChatInputCommand()) job = handleCommand(ctx, interaction);
    else if (interaction.isAutocomplete()) job = handleAutocomplete(ctx, interaction);
    else if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) job = handleComponent(ctx, interaction);
    Promise.resolve(job).catch((err) => log.error('interaction:', err));
  });

  client.on(Events.MessageCreate, (message) => {
    if (!message.guildId || message.author?.bot) return;
    try { service.touch(ctx, message.guildId, message.channelId); } catch (err) { log.warn('activity:', err.message); }
  });
  const gone = (channel) => { if (channel.guildId) service.markDeleted(ctx, channel.guildId, channel.id); };
  client.on(Events.ChannelDelete, gone);
  client.on(Events.ThreadDelete, gone);
  client.on(Events.Error, (err) => log.error('client:', err.message));

  const shutdown = (signal) => {
    log.info(ct(config, 'console.stopping', { signal }));
    try { store.flush(); } catch (err) { log.error('flush:', err.message); }
    client.destroy().finally(() => process.exit(0));
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  try {
    await client.login(config.token);
  } catch (err) {
    const key = /disallowed intents/i.test(err.message) ? 'console.intents' : /token/i.test(err.message) ? 'console.badToken' : null;
    log.error(key ? ct(config, key) : err.message);
    process.exitCode = 1;
    store.flush();
    await client.destroy();
  }
  return client;
}

module.exports = { start, preflight, CACHE_LIMITS };
