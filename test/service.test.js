'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ChannelType, PermissionFlagsBits } = require('discord.js');
const service = require('../src/tickets/service');
const data = require('../src/tickets/data');
const { setup } = require('./helpers/fake');

const STAFF = '300000000000000001';
const ALICE = '400000000000000001';
const BOB = '400000000000000002';
const MOD = '400000000000000003';

function world(settings = {}) {
  const w = setup();
  w.alice = w.addUser(ALICE, 'alice');
  w.bob = w.addUser(BOB, 'bob');
  w.mod = w.addUser(MOD, 'mod');
  data.updateSettings(w.store, w.guild.id, { staffRoleIds: [STAFF], logChannelId: w.logs.id, ...settings });
  return w;
}

const allowIds = (overwrite) => overwrite.allow.map(String);

test('opening a channel ticket: permissions, welcome message, log', async (t) => {
  const w = world({ parentId: null });
  t.after(w.cleanup);
  data.upsertCategory(w.store, w.guild.id, { name: 'Billing', parentId: w.category.id, welcome: 'Hi billing' });
  const category = data.findCategory(w.store, w.guild.id, 'billing');
  const answers = [{ question: 'Order?', answer: 'A-1' }];
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category, answers, sourceChannel: w.text });

  assert.equal(ticket.number, 1);
  assert.equal(ticket.status, 'open');
  assert.equal(ticket.categoryName, 'Billing');
  assert.equal(channel.name, 'ticket-0001');
  const opts = channel.createOptions;
  assert.equal(opts.type, ChannelType.GuildText);
  assert.equal(opts.parent, w.category.id);
  const ow = Object.fromEntries(opts.permissionOverwrites.map((o) => [o.id, o]));
  assert.deepEqual(ow[w.guild.id].deny, [PermissionFlagsBits.ViewChannel]);
  assert.ok(allowIds(ow[ALICE]).includes(String(PermissionFlagsBits.SendMessages)));
  assert.ok(ow[STAFF], 'staff role can see the ticket');
  assert.ok(ow[w.client.user.id], 'bot has its own overwrite');

  const welcome = channel.sent[0];
  assert.equal(welcome.content, `<@${ALICE}> <@&${STAFF}>`);
  assert.deepEqual(welcome.payload.allowedMentions, { users: [ALICE], roles: [STAFF] });
  assert.equal(welcome.embeds[0].description, 'Hi billing');
  assert.equal(welcome.embeds[0].fields[0].value, 'A-1');
  assert.equal(data.getTicket(w.store, w.guild.id, 1).welcomeMessageId, welcome.id);
  assert.equal(data.findTicketByChannel(w.store, w.guild.id, channel.id).number, 1);
  assert.equal(w.logs.sent.length, 1);
  assert.equal(w.logs.sent[0].embeds[0].title, 'Ticket #0001 opened');
});

test('max open tickets per member', async (t) => {
  const w = world({ maxOpen: 1 });
  t.after(w.cleanup);
  await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  await assert.rejects(service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text }), (err) => err.key === 'errors.maxOpen' && err.vars.max === 1);
  await service.openTicket(w.ctx, { guild: w.guild, user: w.bob, category: null, sourceChannel: w.text });
});

test('ping-staff off: the staff role is not mentioned in channel mode', async (t) => {
  const w = world({ pingStaff: false });
  t.after(w.cleanup);
  const { channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  assert.equal(channel.sent[0].content, `<@${ALICE}>`);
});

test('thread tickets: private thread, owner added, staff mentioned, archived on close', async (t) => {
  const w = world({ mode: 'thread', pingStaff: false, feedback: false, dmTranscript: false });
  t.after(w.cleanup);
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  assert.equal(channel.type, ChannelType.PrivateThread);
  assert.equal(channel.createOptions.invitable, false);
  assert.ok(channel.memberIds.has(ALICE));
  assert.equal(channel.sent[0].content, `<@${ALICE}> <@&${STAFF}>`, 'staff is always mentioned in threads');

  await service.closeTicket(w.ctx, { guild: w.guild, ticket, channel, by: w.mod });
  assert.equal(channel.archived, true);
  assert.equal(channel.locked, true);
  assert.ok(!channel.memberIds.has(ALICE));

  const closed = data.getTicket(w.store, w.guild.id, ticket.number);
  await service.reopenTicket(w.ctx, { guild: w.guild, ticket: closed, channel, by: w.mod });
  assert.equal(channel.archived, false);
  assert.ok(channel.memberIds.has(ALICE));
});

test('thread tickets need a text channel', async (t) => {
  const w = world({ mode: 'thread' });
  t.after(w.cleanup);
  await assert.rejects(service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: null }), { key: 'errors.threadChannel' });
});

test('claim and unclaim update the buttons and the log', async (t) => {
  const w = world();
  t.after(w.cleanup);
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  const claimed = await service.claimTicket(w.ctx, { guild: w.guild, ticket, channel, by: w.mod });
  assert.equal(claimed.claimedBy, MOD);
  const welcome = channel.sent[0];
  assert.equal(welcome.edits.at(-1).components[0].toJSON().components[1].custom_id, 'tk:unclaim');
  await assert.rejects(service.claimTicket(w.ctx, { guild: w.guild, ticket: claimed, channel, by: w.mod }), { key: 'errors.alreadyYours' });
  await assert.rejects(service.claimTicket(w.ctx, { guild: w.guild, ticket: claimed, channel, by: w.bob }), { key: 'errors.claimedBy' });
  const released = await service.unclaimTicket(w.ctx, { guild: w.guild, ticket: claimed, channel, by: w.mod });
  assert.equal(released.claimedBy, null);
  assert.equal(welcome.edits.at(-1).components[0].toJSON().components[1].custom_id, 'tk:claim');
  await assert.rejects(service.unclaimTicket(w.ctx, { guild: w.guild, ticket: released, channel, by: w.mod }), { key: 'errors.notClaimed' });
  assert.deepEqual(w.logs.sent.map((m) => m.embeds[0].title), ['Ticket #0001 opened', 'Ticket #0001 claimed', 'Ticket #0001 released']);
});

test('closing: transcript in logs, DM with transcript and rating, channel locked', async (t) => {
  const w = world();
  t.after(w.cleanup);
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  await service.addUser(w.ctx, { guild: w.guild, ticket, channel, by: w.mod, user: w.bob });
  const withBob = data.getTicket(w.store, w.guild.id, 1);
  await service.addNote(w.ctx, { guild: w.guild, ticket: withBob, by: w.mod, text: 'secret staff note' });
  const before = data.getTicket(w.store, w.guild.id, 1);

  const closed = await service.closeTicket(w.ctx, { guild: w.guild, ticket: before, channel, by: w.mod, reason: 'Solved' });
  assert.equal(closed.status, 'closed');
  assert.equal(closed.closedBy, MOD);
  assert.equal(closed.closeReason, 'Solved');

  const logClose = w.logs.sent.at(-1);
  assert.equal(logClose.embeds[0].title, 'Ticket #0001 closed');
  assert.equal(logClose.files.length, 1);
  const staffHtml = logClose.files[0].attachment.toString();
  assert.ok(staffHtml.includes('secret staff note'));
  assert.ok(staffHtml.includes('Solved'));

  const dm = w.alice.dms[0];
  assert.ok(dm.embeds[0].data.description.includes('Test Server'));
  assert.equal(dm.files.length, 1);
  assert.ok(!dm.files[0].attachment.toString().includes('secret staff note'), 'member copy has no notes');
  assert.equal(dm.components[0].toJSON().components[0].custom_id, `tk:rate:${w.guild.id}:1:1`);

  assert.deepEqual(channel.overwrites.get(ALICE), { SendMessages: false });
  assert.deepEqual(channel.overwrites.get(BOB).SendMessages, false);
  const last = channel.sent.at(-1);
  assert.deepEqual(last.components[0].toJSON().components.map((c) => c.custom_id), ['tk:reopen', 'tk:transcript', 'tk:delete']);
  await assert.rejects(service.closeTicket(w.ctx, { guild: w.guild, ticket: closed, channel, by: w.mod }), { key: 'errors.alreadyClosed' });

  // Reopen gives the right to write back.
  const reopened = await service.reopenTicket(w.ctx, { guild: w.guild, ticket: closed, channel, by: w.mod });
  assert.equal(reopened.status, 'open');
  assert.equal(channel.overwrites.get(ALICE).SendMessages, true);
  await assert.rejects(service.reopenTicket(w.ctx, { guild: w.guild, ticket: reopened, channel, by: w.mod }), { key: 'errors.notClosed' });
});

test('transcript channel gets the file, log channel gets the summary', async (t) => {
  const w = world({ dmTranscript: false, feedback: false });
  t.after(w.cleanup);
  const transcripts = require('./helpers/fake').fakeChannel(w.guild, { name: 'transcripts' });
  data.updateSettings(w.store, w.guild.id, { transcriptChannelId: transcripts.id });
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  await service.closeTicket(w.ctx, { guild: w.guild, ticket, channel, by: w.mod });
  assert.equal(transcripts.sent.length, 1);
  assert.equal(transcripts.sent[0].files.length, 1);
  assert.equal(w.logs.sent.at(-1).files.length, 0);
  assert.equal(w.alice.dms.length, 0, 'no DM when transcript and feedback are off');
});

test('close-action delete removes the channel and marks the ticket deleted', async (t) => {
  const w = world({ closeAction: 'delete' });
  t.after(w.cleanup);
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  await service.closeTicket(w.ctx, { guild: w.guild, ticket, channel, by: w.alice });
  assert.equal(channel.deleted, true);
  assert.equal(data.getTicket(w.store, w.guild.id, 1).status, 'deleted');
  assert.equal(data.findTicketByChannel(w.store, w.guild.id, channel.id), null);
});

test('deleting an open ticket closes it first (transcript kept)', async (t) => {
  const w = world();
  t.after(w.cleanup);
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  await service.deleteTicket(w.ctx, { guild: w.guild, ticket, channel, by: w.mod });
  assert.equal(channel.deleted, true);
  assert.equal(w.logs.sent.at(-1).files.length, 1);
  assert.equal(data.getTicket(w.store, w.guild.id, 1).status, 'deleted');
});

test('add and remove members', async (t) => {
  const w = world();
  t.after(w.cleanup);
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  await assert.rejects(service.addUser(w.ctx, { guild: w.guild, ticket, channel, by: w.mod, user: w.alice }), { key: 'errors.alreadyIn' });
  const added = await service.addUser(w.ctx, { guild: w.guild, ticket, channel, by: w.mod, user: w.bob });
  assert.deepEqual(added.participants, [BOB]);
  assert.equal(channel.overwrites.get(BOB).ViewChannel, true);
  await assert.rejects(service.removeUser(w.ctx, { guild: w.guild, ticket: added, channel, by: w.mod, user: w.alice }), { key: 'errors.removeOwner' });
  const removed = await service.removeUser(w.ctx, { guild: w.guild, ticket: added, channel, by: w.mod, user: w.bob });
  assert.deepEqual(removed.participants, []);
  assert.equal(channel.overwrites.has(BOB), false);
  await assert.rejects(service.removeUser(w.ctx, { guild: w.guild, ticket: removed, channel, by: w.mod, user: w.bob }), { key: 'errors.notIn' });
});

test('ratings: once, by the owner only, 1 to 5', async (t) => {
  const w = world();
  t.after(w.cleanup);
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  await service.closeTicket(w.ctx, { guild: w.guild, ticket, channel, by: w.mod });
  await assert.rejects(service.rateTicket(w.ctx, { guildId: w.guild.id, number: 1, user: w.bob, stars: 5 }), { key: 'errors.notFound' });
  await assert.rejects(service.rateTicket(w.ctx, { guildId: w.guild.id, number: 1, user: w.alice, stars: 9 }), { key: 'errors.notFound' });
  const rated = await service.rateTicket(w.ctx, { guildId: w.guild.id, number: '1', user: w.alice, stars: '4' });
  assert.equal(rated.rating, 4);
  assert.equal(w.logs.sent.at(-1).embeds[0].title, 'Ticket #0001 rated');
  await assert.rejects(service.rateTicket(w.ctx, { guildId: w.guild.id, number: 1, user: w.alice, stars: 5 }), { key: 'errors.alreadyRated' });
});

test('activity tracking and manual deletion', async (t) => {
  const w = world();
  t.after(w.cleanup);
  const { ticket, channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  data.patchTicket(w.store, w.guild.id, 1, { warnedAt: 5, lastActivity: 0 });
  const touched = service.touch(w.ctx, w.guild.id, channel.id, 1000);
  assert.equal(touched.warnedAt, null);
  assert.equal(touched.lastActivity, 1000);
  assert.equal(service.touch(w.ctx, w.guild.id, channel.id, 2000).lastActivity, 1000, 'throttled');
  assert.equal(service.touch(w.ctx, w.guild.id, 'not-a-ticket'), null);
  service.markDeleted(w.ctx, w.guild.id, channel.id);
  assert.equal(data.getTicket(w.store, w.guild.id, ticket.number).status, 'deleted');
});

test('server language is used for ticket messages', async (t) => {
  const w = world({ language: 'fr' });
  t.after(w.cleanup);
  const { channel } = await service.openTicket(w.ctx, { guild: w.guild, user: w.alice, category: null, sourceChannel: w.text });
  const fr = require('../locales/fr.json');
  assert.equal(channel.sent[0].embeds[0].title, fr.ticket.title.replace('{number}', '0001'));
});
