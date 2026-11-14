'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../src/tickets/data');
const { setup } = require('./helpers/fake');

test('settings merge with defaults', (t) => {
  const { store, guild, cleanup } = setup();
  t.after(cleanup);
  assert.deepEqual(data.getSettings(store, guild.id), { ...data.DEFAULT_SETTINGS });
  const next = data.updateSettings(store, guild.id, { maxOpen: 3, mode: 'thread' });
  assert.equal(next.maxOpen, 3);
  assert.equal(next.feedback, true);
  assert.equal(data.getSettings(store, guild.id).mode, 'thread');
});

test('settings survive a restart (flush + new cache)', (t) => {
  const { store, guild, cleanup } = setup();
  t.after(cleanup);
  data.updateSettings(store, guild.id, { autoCloseHours: 12 });
  store.flush();
  store.clearCache();
  assert.equal(data.getSettings(store, guild.id).autoCloseHours, 12);
});

test('slugify and channel names', () => {
  assert.equal(data.slugify('Support Technique é!'), 'support-technique-e');
  assert.equal(data.slugify('***'), '');
  assert.equal(data.formatChannelName('ticket-{number}', { number: 7 }), 'ticket-0007');
  assert.equal(data.formatChannelName('{category}-{user}-{number}', { number: 12, user: 'Zoé_42', category: 'Billing Help' }), 'billing-help-zoe-42-0012');
  assert.equal(data.formatChannelName('🎫', { number: 3 }), 'ticket-0003');
  assert.ok(data.formatChannelName('{user}'.repeat(40), { number: 1, user: 'abcdef' }).length <= 90);
});

test('parseQuestions keeps up to 5 short questions', () => {
  assert.deepEqual(data.parseQuestions(' Your name |  What happened?  | | x'), ['Your name', 'What happened?', 'x']);
  assert.equal(data.parseQuestions('a|b|c|d|e|f|g').length, 5);
  assert.equal(data.parseQuestions('q'.repeat(80))[0].length, 45);
  assert.deepEqual(data.parseQuestions(''), []);
});

test('categories: create, update by name, unique ids, remove, limit', (t) => {
  const { store, guild, cleanup } = setup();
  t.after(cleanup);
  const a = data.upsertCategory(store, guild.id, { name: 'Support', emoji: '🛠️', questions: ['Why?'] });
  assert.equal(a.created, true);
  assert.equal(a.category.id, 'support');
  const b = data.upsertCategory(store, guild.id, { name: 'support', description: 'Help' });
  assert.equal(b.created, false);
  assert.equal(b.category.name, 'Support');
  assert.equal(b.category.emoji, '🛠️');
  assert.equal(b.category.description, 'Help');
  assert.deepEqual(b.category.questions, ['Why?']);
  const c = data.upsertCategory(store, guild.id, { name: 'Support!' });
  assert.equal(c.category.id, 'support-2');
  assert.equal(data.findCategory(store, guild.id, 'SUPPORT').id, 'support');
  assert.equal(data.findCategory(store, guild.id, 'support-2').name, 'Support!');
  assert.equal(data.removeCategory(store, guild.id, 'support').id, 'support');
  assert.equal(data.getCategories(store, guild.id).length, 1);
  assert.equal(data.removeCategory(store, guild.id, 'nope'), null);
  for (let i = 0; i < 24; i++) data.upsertCategory(store, guild.id, { name: `C${i}` });
  assert.throws(() => data.upsertCategory(store, guild.id, { name: 'One too many' }), { code: 'TOO_MANY_CATEGORIES' });
});

test('tickets: numbering, channel index, prune keeps open tickets', (t) => {
  const { store, guild, cleanup } = setup();
  t.after(cleanup);
  assert.equal(data.nextNumber(store, guild.id), 1);
  assert.equal(data.nextNumber(store, guild.id), 2);
  for (let n = 1; n <= 6; n++) {
    data.saveTicket(store, guild.id, { number: n, channelId: `c${n}`, ownerId: 'u', status: n <= 4 ? 'closed' : 'open', createdAt: n, closedAt: n <= 4 ? n + 10 : null });
  }
  assert.equal(data.findTicketByChannel(store, guild.id, 'c5').number, 5);
  assert.equal(data.countOpen(data.getTickets(store, guild.id), 'u'), 2);
  assert.equal(data.pruneTickets(store, guild.id, 3), 3);
  const left = Object.keys(data.getTickets(store, guild.id)).sort();
  assert.deepEqual(left, ['4', '5', '6']);
  assert.equal(data.findTicketByChannel(store, guild.id, 'c1'), null);
  data.saveTicket(store, guild.id, { ...data.getTicket(store, guild.id, 5), status: 'deleted' });
  assert.equal(data.findTicketByChannel(store, guild.id, 'c5'), null);
});

test('staff roles: category roles replace the server ones', () => {
  const settings = { ...data.DEFAULT_SETTINGS, staffRoleIds: ['a', 'b'] };
  assert.deepEqual(data.staffRolesFor(settings, null), ['a', 'b']);
  assert.deepEqual(data.staffRolesFor(settings, { staffRoleIds: [] }), ['a', 'b']);
  assert.deepEqual(data.staffRolesFor(settings, { staffRoleIds: ['c'] }), ['c']);
});
