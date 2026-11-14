'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readConfig } = require('../src/config');
const brand = require('../src/brand');

test('defaults need nothing but the token', () => {
  const c = readConfig({ DISCORD_TOKEN: ' abc ' }, []);
  assert.equal(c.token, 'abc');
  assert.equal(c.guildId, null);
  assert.equal(c.defaultLanguage, brand.DEFAULT_LANGUAGE);
  assert.equal(c.dryRun, false);
  assert.equal(c.autoCloseCheckMinutes, 10);
  assert.equal(c.transcriptMaxMessages, 3000);
});

test('values are validated and clamped', () => {
  const c = readConfig({ GUILD_ID: 'not-an-id', DEFAULT_LANGUAGE: 'pt-BR', AUTO_CLOSE_CHECK_MINUTES: '0', TRANSCRIPT_MAX_MESSAGES: 'abc', DRY_RUN: 'true' }, []);
  assert.equal(c.guildId, null);
  assert.equal(c.defaultLanguage, 'pt');
  assert.equal(c.autoCloseCheckMinutes, 1);
  assert.equal(c.transcriptMaxMessages, 3000);
  assert.equal(c.dryRun, true);
  assert.equal(readConfig({ GUILD_ID: '123456789012345678' }, []).guildId, '123456789012345678');
  assert.equal(readConfig({ DEFAULT_LANGUAGE: 'xx' }, []).defaultLanguage, brand.DEFAULT_LANGUAGE);
});

test('--dry-run flag enables the dry run', () => {
  assert.equal(readConfig({}, ['node', 'index.js', '--dry-run']).dryRun, true);
});

test('hosting link carries UTM tags for this repository', () => {
  const url = new URL(brand.hostingLink('help'));
  assert.equal(url.searchParams.get('utm_medium'), 'help');
  assert.equal(url.searchParams.get('utm_campaign'), brand.REPO);
  assert.ok(url.pathname.endsWith('/bots'));
});
