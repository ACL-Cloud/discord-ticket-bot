'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const i18n = require('../src/i18n');

test('every language has every key with the same placeholders', () => {
  assert.deepEqual(i18n.validateLocales(), []);
});

test('validateLocales reports missing keys and placeholder changes', () => {
  const broken = JSON.parse(JSON.stringify(i18n.locales));
  delete broken.fr.common.none;
  broken.de.ticket.title = 'Ticket';
  broken.es.extra = 'x';
  const problems = i18n.validateLocales(broken);
  assert.ok(problems.includes('fr: missing common.none'));
  assert.ok(problems.includes('de: placeholders differ in ticket.title'));
  assert.ok(problems.includes('es: unknown key extra'));
});

test('t() fills placeholders, falls back to English, then to the key', () => {
  assert.equal(i18n.t('en', 'ticket.title', { number: '0007' }), 'Ticket #0007');
  assert.equal(i18n.t('xx', 'ticket.title', { number: 1 }), 'Ticket #1');
  assert.equal(i18n.t('en', 'does.not.exist'), 'does.not.exist');
  assert.equal(i18n.t('en', 'ticket.title'), 'Ticket #{number}');
});

test('normalize() accepts Discord locales', () => {
  assert.equal(i18n.normalize('pt-BR'), 'pt');
  assert.equal(i18n.normalize('en-US'), 'en');
  assert.equal(i18n.normalize('ja'), null);
  assert.equal(i18n.normalize(''), null);
});

test('localizations() maps every language to Discord locale codes', () => {
  const loc = i18n.localizations('commands.help.description');
  for (const code of ['en-US', 'en-GB', 'fr', 'es-ES', 'es-419', 'de', 'pt-BR']) assert.equal(typeof loc[code], 'string', code);
});

test('every literal translation key used in the code exists in en.json', () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) files.push(full);
    }
  };
  walk(path.join(__dirname, '..', 'src'));
  const roots = Object.keys(i18n.locales.en).join('|');
  const re = new RegExp(`['\`]((?:${roots})\\.[A-Za-z0-9_.-]+)['\`]`, 'g');
  const missing = [];
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(re)) {
      if (m[1].endsWith('.')) continue;
      if (typeof i18n.lookup('en', m[1]) !== 'string') missing.push(`${path.basename(file)}: ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('Discord length limits are respected in every language', () => {
  for (const lang of i18n.LANGUAGES) {
    const flat = i18n.flatten(i18n.locales[lang]);
    for (const [key, value] of Object.entries(flat)) {
      if (key.startsWith('commands.') || key.startsWith('choices.')) assert.ok(value.length <= 100, `${lang} ${key}`);
      if (key.startsWith('buttons.')) assert.ok(value.length <= 80, `${lang} ${key}`);
      if (key.startsWith('modal.')) assert.ok(value.replace('{category}', 'Support').length <= 45, `${lang} ${key}`);
    }
  }
});
