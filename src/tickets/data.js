'use strict';

// Everything the bot stores for a server lives in data/guild-<id>.json:
//   settings    server settings (merged with DEFAULT_SETTINGS on read)
//   categories  ticket categories shown on panels
//   counter     last ticket number
//   tickets     ticket records by number
//   channels    ticket channel / thread id -> ticket number (fast lookup)

const DEFAULT_SETTINGS = Object.freeze({
  language: null,
  staffRoleIds: [],
  logChannelId: null,
  transcriptChannelId: null,
  parentId: null,
  mode: 'channel',
  maxOpen: 1,
  autoCloseHours: 0,
  feedback: true,
  dmTranscript: true,
  closeAction: 'keep',
  nameFormat: 'ticket-{number}',
  pingStaff: true
});

const MODES = ['channel', 'thread'];
const CLOSE_ACTIONS = ['keep', 'delete'];
const MAX_CATEGORIES = 25;
const MAX_QUESTIONS = 5;

/** @param {object} store @param {string} guildId */
function getSettings(store, guildId) {
  return { ...DEFAULT_SETTINGS, ...store.guild(guildId).get('settings', {}) };
}

/**
 * Merges a patch into the stored settings and returns the full result.
 * @param {object} store
 * @param {string} guildId
 * @param {Partial<typeof DEFAULT_SETTINGS>} patch
 */
function updateSettings(store, guildId, patch) {
  const next = store.guild(guildId).update('settings', (cur) => ({ ...(cur || {}), ...patch }), {});
  return { ...DEFAULT_SETTINGS, ...next };
}

/** Lowercase ASCII id built from a name ("Support Tech" -> "support-tech"). */
function slugify(value, max = 32) {
  const slug = String(value || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return slug;
}

/**
 * Splits "Your username | What happened?" into at most 5 modal questions.
 * Discord limits text input labels to 45 characters.
 * @param {string} raw
 * @returns {string[]}
 */
function parseQuestions(raw) {
  return String(raw || '')
    .split(/\||\n/)
    .map((q) => q.trim().replace(/\s+/g, ' ').slice(0, 45))
    .filter(Boolean)
    .slice(0, MAX_QUESTIONS);
}

/** @returns {Array<{id: string, name: string, emoji?: string|null, description?: string|null, staffRoleIds: string[], parentId?: string|null, mode?: string|null, questions: string[], welcome?: string|null}>} */
function getCategories(store, guildId) {
  return store.guild(guildId).get('categories', []);
}

/**
 * Finds a category by id or by name (case-insensitive).
 * @param {object} store
 * @param {string} guildId
 * @param {string} key
 */
function findCategory(store, guildId, key) {
  if (!key) return null;
  const wanted = String(key).trim().toLowerCase();
  return getCategories(store, guildId).find((c) => c.id === wanted || c.name.toLowerCase() === wanted) || null;
}

/**
 * Creates a category, or updates the one with the same name. Only the fields
 * given in `input` are changed on update.
 * @returns {{category: object, created: boolean}}
 */
function upsertCategory(store, guildId, input) {
  const list = [...getCategories(store, guildId)];
  const existing = list.findIndex((c) => c.name.toLowerCase() === String(input.name).trim().toLowerCase());
  if (existing === -1 && list.length >= MAX_CATEGORIES) {
    const err = new Error('too many categories');
    err.code = 'TOO_MANY_CATEGORIES';
    throw err;
  }
  const defined = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  let category;
  if (existing === -1) {
    let id = slugify(input.name) || 'category';
    const taken = new Set(list.map((c) => c.id));
    for (let n = 2; taken.has(id); n++) id = `${slugify(input.name, 28) || 'category'}-${n}`;
    category = { id, staffRoleIds: [], questions: [], emoji: null, description: null, parentId: null, mode: null, welcome: null, ...defined, name: String(input.name).trim() };
    list.push(category);
  } else {
    category = { ...list[existing], ...defined, name: list[existing].name };
    list[existing] = category;
  }
  store.guild(guildId).set('categories', list);
  return { category, created: existing === -1 };
}

/** Removes a category by id or name. Returns the removed category or null. */
function removeCategory(store, guildId, key) {
  const found = findCategory(store, guildId, key);
  if (!found) return null;
  store.guild(guildId).set('categories', getCategories(store, guildId).filter((c) => c.id !== found.id));
  return found;
}

/** Increments and returns the next ticket number of a server. */
function nextNumber(store, guildId) {
  return store.guild(guildId).update('counter', (n) => (Number(n) || 0) + 1, 0);
}

/** @returns {Record<string, object>} */
function getTickets(store, guildId) {
  return store.guild(guildId).get('tickets', {});
}

function getTicket(store, guildId, number) {
  return store.guild(guildId).get(['tickets', String(number)], null);
}

/** Ticket attached to a channel or thread id, or null. */
function findTicketByChannel(store, guildId, channelId) {
  if (!guildId || !channelId) return null;
  const number = store.guild(guildId).get(['channels', String(channelId)], null);
  return number === null ? null : getTicket(store, guildId, number);
}

/** Saves a ticket record and keeps the channel index in sync. */
function saveTicket(store, guildId, ticket) {
  const g = store.guild(guildId);
  g.set(['tickets', String(ticket.number)], ticket);
  if (ticket.channelId) {
    if (ticket.status === 'deleted') g.delete(['channels', ticket.channelId]);
    else g.set(['channels', ticket.channelId], ticket.number);
  }
  return ticket;
}

/** Changes some fields of a ticket and saves it. */
function patchTicket(store, guildId, number, patch) {
  const current = getTicket(store, guildId, number);
  if (!current) return null;
  return saveTicket(store, guildId, { ...current, ...patch });
}

/** Open tickets of one user. */
function countOpen(tickets, userId) {
  return Object.values(tickets || {}).filter((tk) => tk.ownerId === userId && tk.status === 'open').length;
}

/**
 * Drops the oldest closed or deleted tickets above `keep` so a busy server's
 * file does not grow forever. Open tickets are never dropped.
 * @returns {number} How many records were removed.
 */
function pruneTickets(store, guildId, keep) {
  const g = store.guild(guildId);
  const tickets = getTickets(store, guildId);
  const all = Object.values(tickets);
  if (all.length <= keep) return 0;
  const removable = all.filter((tk) => tk.status !== 'open').sort((a, b) => (a.closedAt || a.createdAt) - (b.closedAt || b.createdAt));
  const drop = removable.slice(0, all.length - keep);
  for (const tk of drop) {
    g.delete(['tickets', String(tk.number)]);
    if (tk.channelId && g.get(['channels', tk.channelId]) === tk.number) g.delete(['channels', tk.channelId]);
  }
  return drop.length;
}

/**
 * Builds a valid channel name from the configured format.
 * Discord lowercases text channel names and forbids spaces, so the result is
 * normalised here to keep the stored name equal to the real one.
 * @param {string} format e.g. "ticket-{number}" or "{category}-{user}"
 * @param {{number: number, user?: string, category?: string}} vars
 */
function formatChannelName(format, vars) {
  const filled = String(format || DEFAULT_SETTINGS.nameFormat)
    .replace(/\{number\}/g, String(vars.number).padStart(4, '0'))
    .replace(/\{user\}/g, vars.user || 'user')
    .replace(/\{category\}/g, vars.category || 'ticket');
  return slugify(filled, 90) || `ticket-${String(vars.number).padStart(4, '0')}`;
}

/** Staff roles that apply to a ticket: the category ones if any, else the server ones. */
function staffRolesFor(settings, category) {
  const own = category?.staffRoleIds || [];
  return [...new Set(own.length ? own : settings.staffRoleIds || [])];
}

module.exports = {
  DEFAULT_SETTINGS, MODES, CLOSE_ACTIONS, MAX_CATEGORIES, MAX_QUESTIONS,
  getSettings, updateSettings, slugify, parseQuestions,
  getCategories, findCategory, upsertCategory, removeCategory,
  nextNumber, getTickets, getTicket, findTicketByChannel, saveTicket, patchTicket, countOpen, pruneTickets,
  formatChannelName, staffRolesFor
};
