'use strict';

const path = require('node:path');
const brand = require('./brand');
const { normalize } = require('./i18n');

const int = (value, def, min, max) => {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
};
const yes = (value) => ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());

/**
 * Reads the configuration from environment variables (and the --dry-run flag).
 * Every value has a default: only DISCORD_TOKEN is needed to go online.
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string[]} [argv]
 */
function readConfig(env = process.env, argv = process.argv) {
  const guildId = String(env.GUILD_ID || '').trim();
  return {
    token: String(env.DISCORD_TOKEN || env.TOKEN || '').trim(),
    guildId: /^\d{15,25}$/.test(guildId) ? guildId : null,
    defaultLanguage: normalize(env.DEFAULT_LANGUAGE) || brand.DEFAULT_LANGUAGE,
    dataDir: path.resolve(env.DATA_DIR || path.join(__dirname, '..', 'data')),
    dryRun: yes(env.DRY_RUN) || argv.includes('--dry-run'),
    autoCloseCheckMinutes: int(env.AUTO_CLOSE_CHECK_MINUTES, 10, 1, 1440),
    transcriptMaxMessages: int(env.TRANSCRIPT_MAX_MESSAGES, 3000, 50, 20000),
    keepClosedTickets: int(env.KEEP_CLOSED_TICKETS, 5000, 100, 100000)
  };
}

module.exports = { readConfig };
