'use strict';

const fs = require('node:fs');
const path = require('node:path');

const LANGUAGES = ['en', 'fr', 'es', 'de', 'pt'];
const FALLBACK = 'en';
const LANGUAGE_NAMES = { en: 'English', fr: 'Français', es: 'Español', de: 'Deutsch', pt: 'Português' };

// Discord locale codes used for the *_localizations of slash commands.
const DISCORD_LOCALES = {
  en: ['en-US', 'en-GB'],
  fr: ['fr'],
  es: ['es-ES', 'es-419'],
  de: ['de'],
  pt: ['pt-BR']
};

/**
 * Normalises "fr", "pt-BR", "en-US"... to one of LANGUAGES, or null.
 * @param {unknown} value
 * @returns {string|null}
 */
function normalize(value) {
  if (!value) return null;
  const short = String(value).trim().toLowerCase().slice(0, 2);
  return LANGUAGES.includes(short) ? short : null;
}

/** Reads locales/<lang>.json for every language. */
function loadLocales(dir = path.join(__dirname, '..', 'locales')) {
  const out = {};
  for (const lang of LANGUAGES) out[lang] = JSON.parse(fs.readFileSync(path.join(dir, `${lang}.json`), 'utf8'));
  return out;
}

const locales = loadLocales();

/** Raw value at a dotted key, or undefined. */
function lookup(lang, key) {
  return String(key).split('.').reduce((cur, k) => (cur && typeof cur === 'object' ? cur[k] : undefined), locales[lang]);
}

/**
 * Translates a key, falling back to English, then to the key itself.
 * Placeholders look like {name}.
 * @param {string} lang
 * @param {string} key
 * @param {Record<string, unknown>} [vars]
 */
function t(lang, key, vars = {}) {
  let text = lookup(normalize(lang) || FALLBACK, key);
  if (typeof text !== 'string') text = lookup(FALLBACK, key);
  if (typeof text !== 'string') return key;
  return text.replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined || vars[name] === null ? match : String(vars[name])));
}

/**
 * Discord *_localizations object for a key, e.g. { fr: '...', 'en-US': '...' }.
 * @param {string} key
 * @param {number} [max] Discord limit for the field (100 for descriptions and choice names).
 */
function localizations(key, max = 100) {
  const out = {};
  for (const lang of LANGUAGES) {
    const text = lookup(lang, key);
    if (typeof text === 'string') for (const code of DISCORD_LOCALES[lang]) out[code] = text.slice(0, max);
  }
  return out;
}

/** Flattens nested locale objects into "a.b.c" keys. */
function flatten(obj, prefix = '') {
  const out = {};
  for (const [key, value] of Object.entries(obj || {})) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) Object.assign(out, flatten(value, full));
    else out[full] = value;
  }
  return out;
}

const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

/**
 * Compares every language with English: missing keys, extra keys, and
 * placeholders that differ. Returns a list of problems (empty = all good).
 * @param {Record<string, object>} [all]
 */
function validateLocales(all = locales) {
  const problems = [];
  const ref = flatten(all[FALLBACK]);
  for (const lang of LANGUAGES) {
    const cur = flatten(all[lang]);
    for (const key of Object.keys(ref)) {
      if (typeof cur[key] !== 'string' || !cur[key].trim()) problems.push(`${lang}: missing ${key}`);
      else if (placeholders(cur[key]) !== placeholders(ref[key])) problems.push(`${lang}: placeholders differ in ${key}`);
    }
    for (const key of Object.keys(cur)) if (!(key in ref)) problems.push(`${lang}: unknown key ${key}`);
  }
  return problems;
}

module.exports = { flatten, validateLocales, LANGUAGES, FALLBACK, LANGUAGE_NAMES, DISCORD_LOCALES, normalize, loadLocales, lookup, t, localizations, locales };
