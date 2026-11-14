'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionsBitField, PermissionFlagsBits } = require('discord.js');
const { handleCommand, handleAutocomplete } = require('../src/handlers/commands');
const { handleComponent } = require('../src/handlers/components');
const { commandData } = require('../src/commands');
const data = require('../src/tickets/data');
const { setup } = require('./helpers/fake');

const STAFF = '300000000000000001';

/** Minimal interaction imitation: records replies, modals and updates. */
function interaction(w, { user, staff = false, manager = false, channel, command, sub, options = {}, customId, values, fields = {}, focused } = {}) {
  const bits = manager ? [PermissionFlagsBits.ManageGuild] : [];
  const i = {
    guildId: w.guild.id, guild: w.guild, channel, channelId: channel?.id, user,
    member: { roles: { cache: new Map(staff ? [[STAFF, {}]] : []) }, permissions: new PermissionsBitField(bits) },
    commandName: command, customId, values, deferred: false, replied: false,
    replies: [], modals: [], updates: [],
    inGuild: () => true,
    async reply(p) { i.replied = true; i.replies.push(p); },
    async deferReply(p) { i.deferred = true; i.replies.push({ deferred: true, ...p }); },
    async editReply(p) { i.replies.push(p); },
    async showModal(m) { i.modals.push(m.toJSON()); },
    async update(p) { i.updates.push(p); },
    async respond(list) { i.choices = list; },
    fields: { getTextInputValue: (id) => { if (!(id in fields)) throw new Error('no field'); return fields[id]; } },
    options: {
      getSubcommand: () => sub,
      getFocused: () => focused,
      getString: (n) => options[n] ?? null,
      getInteger: (n) => options[n] ?? null,
      getBoolean: (n) => options[n] ?? null,
      getRole: (n) => options[n] ?? null,
      getChannel: (n) => options[n] ?? null,
      getUser: (n) => options[n] ?? null
    }
  };
  return i;
}

const lastText = (i) => {
  const r = i.replies.at(-1);
  return r?.content || r?.embeds?.[0]?.data?.description || r?.embeds?.[0]?.data?.title || '';
};

function world() {
  const w = setup();
  w.ctx.commands = commandData();
  w.alice = w.addUser('400000000000000001', 'alice');
  w.mod = w.addUser('400000000000000003', 'mod');
  return w;
}

test('/setup then /config and /category, then a panel', async (t) => {
  const w = world();
  t.after(w.cleanup);
  const admin = { manager: true, user: w.mod, channel: w.text };
  await handleCommand(w.ctx, interaction(w, { ...admin, command: 'setup', options: { staff_role: { id: STAFF }, log_channel: w.logs, mode: 'channel' } }));
  let s = data.getSettings(w.store, w.guild.id);
  assert.deepEqual(s.staffRoleIds, [STAFF]);
  assert.equal(s.logChannelId, w.logs.id);

  await handleCommand(w.ctx, interaction(w, { ...admin, command: 'config', sub: 'max-open', options: { value: 3 } }));
  await handleCommand(w.ctx, interaction(w, { ...admin, command: 'config', sub: 'language', options: { value: 'de' } }));
  const bad = interaction(w, { ...admin, command: 'config', sub: 'name-format', options: { value: 'no-number' } });
  await handleCommand(w.ctx, bad);
  s = data.getSettings(w.store, w.guild.id);
  assert.equal(s.maxOpen, 3);
  assert.equal(s.language, 'de');
  assert.equal(s.nameFormat, 'ticket-{number}');
  assert.ok(lastText(bad).includes('{number}'));

  const show = interaction(w, { ...admin, command: 'config', sub: 'show' });
  await handleCommand(w.ctx, show);
  assert.equal(show.replies[0].embeds[0].data.fields[0].value, 'Deutsch');

  await handleCommand(w.ctx, interaction(w, { ...admin, command: 'category', sub: 'add', options: { name: 'Billing', emoji: '💳', questions: 'Order id? | Amount' } }));
  const badEmoji = interaction(w, { ...admin, command: 'category', sub: 'add', options: { name: 'X', emoji: 'not an emoji' } });
  await handleCommand(w.ctx, badEmoji);
  assert.equal(data.getCategories(w.store, w.guild.id).length, 1);
  assert.deepEqual(data.findCategory(w.store, w.guild.id, 'billing').questions, ['Order id?', 'Amount']);

  const ac = interaction(w, { ...admin, focused: 'bil' });
  await handleAutocomplete(w.ctx, ac);
  assert.deepEqual(ac.choices, [{ name: 'Billing', value: 'billing' }]);

  await handleCommand(w.ctx, interaction(w, { ...admin, command: 'panel', options: { channel: w.text } }));
  const panel = w.text.sent.at(-1);
  assert.equal(panel.components[0].toJSON().components[0].custom_id, 'tk:open:billing');
});

test('panel button with a form: modal, then the ticket opens with the answers', async (t) => {
  const w = world();
  t.after(w.cleanup);
  data.updateSettings(w.store, w.guild.id, { staffRoleIds: [STAFF], logChannelId: w.logs.id });
  data.upsertCategory(w.store, w.guild.id, { name: 'Billing', questions: ['Order id?'] });

  const click = interaction(w, { user: w.alice, channel: w.text, customId: 'tk:open:billing' });
  await handleComponent(w.ctx, click);
  assert.equal(click.modals[0].custom_id, 'tk:form:billing');

  const submit = interaction(w, { user: w.alice, channel: w.text, customId: 'tk:form:billing', fields: { q0: 'A-42' } });
  await handleComponent(w.ctx, submit);
  const ticket = data.getTicket(w.store, w.guild.id, 1);
  assert.deepEqual(ticket.answers, [{ question: 'Order id?', answer: 'A-42' }]);
  assert.ok(lastText(submit).includes(`<#${ticket.channelId}>`));

  // A second click is refused before showing the form again.
  const again = interaction(w, { user: w.alice, channel: w.text, customId: 'tk:open:billing' });
  await handleComponent(w.ctx, again);
  assert.equal(again.modals.length, 0);
  assert.ok(lastText(again).includes(`<#${ticket.channelId}>`));
});

test('in-ticket buttons: members cannot claim, staff can; close asks for a reason', async (t) => {
  const w = world();
  t.after(w.cleanup);
  data.updateSettings(w.store, w.guild.id, { staffRoleIds: [STAFF], logChannelId: w.logs.id, feedback: false });
  await handleComponent(w.ctx, interaction(w, { user: w.alice, channel: w.text, customId: 'tk:open:none' }));
  const ticket = data.getTicket(w.store, w.guild.id, 1);
  const channel = w.guild.channels.cache.get(ticket.channelId);

  const memberClaim = interaction(w, { user: w.alice, channel, customId: 'tk:claim' });
  await handleComponent(w.ctx, memberClaim);
  assert.equal(data.getTicket(w.store, w.guild.id, 1).claimedBy, null);
  assert.equal(lastText(memberClaim), 'Only the staff can do that.');

  await handleComponent(w.ctx, interaction(w, { user: w.mod, staff: true, channel, customId: 'tk:claim' }));
  assert.equal(data.getTicket(w.store, w.guild.id, 1).claimedBy, w.mod.id);

  const close = interaction(w, { user: w.alice, channel, customId: 'tk:close' });
  await handleComponent(w.ctx, close);
  assert.equal(close.modals[0].custom_id, 'tk:closeform');
  await handleComponent(w.ctx, interaction(w, { user: w.alice, channel, customId: 'tk:closeform', fields: { reason: '  ' } }));
  const closed = data.getTicket(w.store, w.guild.id, 1);
  assert.equal(closed.status, 'closed');
  assert.equal(closed.closeReason, null);

  const memberReopen = interaction(w, { user: w.alice, channel, customId: 'tk:reopen' });
  await handleComponent(w.ctx, memberReopen);
  assert.equal(data.getTicket(w.store, w.guild.id, 1).status, 'closed');

  const transcript = interaction(w, { user: w.mod, staff: true, channel, customId: 'tk:transcript' });
  await handleComponent(w.ctx, transcript);
  assert.equal(transcript.replies.at(-1).files.length, 1);
});

test('rating button from the DM updates the message once', async (t) => {
  const w = world();
  t.after(w.cleanup);
  data.saveTicket(w.store, w.guild.id, { number: 3, channelId: 'c3', ownerId: w.alice.id, status: 'closed', createdAt: 1, closedAt: 2 });
  const click = interaction(w, { user: w.alice, customId: `tk:rate:${w.guild.id}:3:5` });
  click.inGuild = () => false;
  click.message = { embeds: [] };
  await handleComponent(w.ctx, click);
  assert.equal(data.getTicket(w.store, w.guild.id, 3).rating, 5);
  assert.deepEqual(click.updates[0].components, []);
  const twice = interaction(w, { user: w.alice, customId: `tk:rate:${w.guild.id}:3:1` });
  twice.message = { embeds: [] };
  await handleComponent(w.ctx, twice);
  assert.equal(data.getTicket(w.store, w.guild.id, 3).rating, 5);
  assert.ok(twice.replies[0].content.length > 0);
});

test('/ticket commands outside a ticket, /stats needs staff, /help lists subcommands', async (t) => {
  const w = world();
  t.after(w.cleanup);
  const outside = interaction(w, { user: w.alice, channel: w.text, command: 'ticket', sub: 'close' });
  await handleCommand(w.ctx, outside);
  assert.equal(lastText(outside), 'This command works only inside a ticket.');
  const stats = interaction(w, { user: w.alice, channel: w.text, command: 'stats' });
  await handleCommand(w.ctx, stats);
  assert.equal(lastText(stats), 'Only the staff can do that.');
  const help = interaction(w, { user: w.alice, channel: w.text, command: 'help' });
  await handleCommand(w.ctx, help);
  const text = help.replies[0].embeds[0].data.description;
  assert.ok(text.includes('`/ticket claim`'));
  assert.ok(text.includes('`/help`'));
  assert.ok(help.replies[0].embeds[0].data.fields[0].value.includes('utm_campaign='));
});
