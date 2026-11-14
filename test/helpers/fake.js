'use strict';

// A tiny in-memory imitation of the discord.js objects the services use.
// Only the methods the bot calls are implemented; every call is recorded.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Collection, ChannelType } = require('discord.js');
const { createStore } = require('../../src/store');
const { readConfig } = require('../../src/config');

let seq = 100000000000000000n;
const nextId = () => String(seq++);

const silent = { debug() {}, info() {}, warn() {}, error() {}, child() { return silent; } };

function fakeMessage(channel, payload, author) {
  const msg = {
    id: nextId(),
    channelId: channel.id,
    createdTimestamp: Date.now(),
    editedTimestamp: null,
    author,
    content: payload.content || '',
    embeds: (payload.embeds || []).map((e) => (e.data ? { ...e.data } : e)),
    components: payload.components || [],
    files: payload.files || [],
    attachments: new Collection(),
    mentions: { users: new Collection(), roles: new Collection(), channels: new Collection() },
    payload,
    edits: [],
    async edit(next) { msg.edits.push(next); return msg; }
  };
  return msg;
}

function fakeChannel(guild, { name = 'general', type = ChannelType.GuildText, parent = null } = {}) {
  const ch = {
    id: nextId(), name, type, guild, guildId: guild.id, parent, deleted: false,
    sent: [], overwrites: new Map(), archived: false, locked: false,
    isThread: () => type === ChannelType.PrivateThread || type === ChannelType.PublicThread,
    async send(payload) {
      const msg = fakeMessage(ch, typeof payload === 'string' ? { content: payload } : payload, guild.client.user);
      ch.sent.push(msg);
      return msg;
    },
    messages: {
      async fetch(arg) {
        if (typeof arg === 'string') {
          const found = ch.sent.find((m) => m.id === arg);
          if (!found) throw Object.assign(new Error('Unknown Message'), { code: 10008 });
          return found;
        }
        if (arg?.before) return new Collection();
        // Newest first, like Discord.
        return new Collection([...ch.sent].reverse().map((m) => [m.id, m]));
      }
    },
    permissionOverwrites: {
      async edit(id, perms) { ch.overwrites.set(id, { ...(ch.overwrites.get(id) || {}), ...perms }); },
      async delete(id) { ch.overwrites.delete(id); }
    },
    async delete() { ch.deleted = true; guild.channels.cache.delete(ch.id); },
    async setName(n) { ch.name = n; return ch; },
    permissionsFor() { return { has: () => true }; }
  };
  if (ch.isThread()) {
    ch.memberIds = new Set();
    ch.members = {
      async add(id) { ch.memberIds.add(id); },
      async remove(id) { ch.memberIds.delete(id); }
    };
    ch.setLocked = async (v) => { ch.locked = v; };
    ch.setArchived = async (v) => { ch.archived = v; };
  } else {
    ch.threads = {
      async create(opts) {
        const thread = fakeChannel(guild, { name: opts.name, type: opts.type, parent: ch });
        thread.createOptions = opts;
        guild.channels.cache.set(thread.id, thread);
        return thread;
      }
    };
  }
  guild.channels.cache.set(ch.id, ch);
  return ch;
}

function fakeUser(id, username) {
  const user = { id, username, globalName: null, bot: false, tag: username, dms: [], displayAvatarURL: () => `https://cdn.discordapp.com/avatars/${id}/x.png` };
  user.send = async (payload) => { user.dms.push(payload); return payload; };
  return user;
}

/** Builds a client, a guild with a text channel, and a ctx with a temporary store. */
function setup({ roles = ['300000000000000001'] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ticket-bot-test-'));
  const users = new Map();
  const botUser = { id: '999999999999999999', username: 'TicketBot', tag: 'TicketBot#0001', bot: true, displayAvatarURL: () => null };
  const client = {
    user: botUser,
    users: { cache: users, async fetch(id) { const u = users.get(id); if (!u) throw new Error('Unknown User'); return u; } },
    guilds: { cache: new Map() }
  };
  const guild = {
    id: '200000000000000001', name: 'Test Server', client,
    roles: { everyone: { id: '200000000000000001' }, cache: new Map(roles.map((id) => [id, { id }])) },
    channels: {
      cache: new Map(),
      async create(opts) {
        const ch = fakeChannel(guild, { name: opts.name, type: opts.type });
        ch.createOptions = opts;
        return ch;
      },
      async fetch(id) { const c = guild.channels.cache.get(id); if (!c) throw new Error('Unknown Channel'); return c; }
    },
    members: { me: null }
  };
  client.guilds.cache.set(guild.id, guild);
  const text = fakeChannel(guild, { name: 'support' });
  const logs = fakeChannel(guild, { name: 'logs' });
  const category = { id: nextId(), type: ChannelType.GuildCategory, name: 'Tickets' };
  guild.channels.cache.set(category.id, category);
  const store = createStore({ dir, debounceMs: 60000 });
  const config = { ...readConfig({}, []), dataDir: dir, defaultLanguage: 'en' };
  const ctx = { client, store, config, logger: silent, deleteDelayMs: 0 };
  const addUser = (id, name) => { const u = fakeUser(id, name); users.set(id, u); return u; };
  return { ctx, client, guild, text, logs, category, store, dir, addUser, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

module.exports = { setup, fakeChannel, fakeUser, fakeMessage, silent, nextId };
