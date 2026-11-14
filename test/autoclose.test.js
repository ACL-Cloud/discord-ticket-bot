'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { decide, runAutoClose, GRACE_MS } = require('../src/tickets/autoclose');
const service = require('../src/tickets/service');
const data = require('../src/tickets/data');
const { setup } = require('./helpers/fake');

const H = 3600 * 1000;

test('decide: off, too early, warn, wait, close', () => {
  const t0 = 1_000_000_000;
  const open = { status: 'open', createdAt: t0, lastActivity: t0 };
  assert.equal(decide(open, 0, t0 + 100 * H), null);
  assert.equal(decide(open, 24, t0 + 23 * H), null);
  assert.equal(decide(open, 24, t0 + 24 * H), 'warn');
  assert.equal(decide({ ...open, warnedAt: t0 + 24 * H }, 24, t0 + 24 * H + GRACE_MS - 1), null);
  assert.equal(decide({ ...open, warnedAt: t0 + 24 * H }, 24, t0 + 24 * H + GRACE_MS), 'close');
  assert.equal(decide({ ...open, status: 'closed' }, 24, t0 + 100 * H), null);
});

test('runAutoClose warns, then closes, and skips servers with it off', async (t) => {
  const w = setup();
  t.after(w.cleanup);
  const alice = w.addUser('400000000000000001', 'alice');
  data.updateSettings(w.store, w.guild.id, { autoCloseHours: 2, logChannelId: w.logs.id, feedback: false, dmTranscript: false });
  const { channel } = await service.openTicket(w.ctx, { guild: w.guild, user: alice, category: null, sourceChannel: w.text });
  const start = data.getTicket(w.store, w.guild.id, 1).lastActivity;

  assert.deepEqual(await runAutoClose(w.ctx, start + H), { warned: 0, closed: 0 });
  assert.deepEqual(await runAutoClose(w.ctx, start + 2 * H), { warned: 1, closed: 0 });
  const warning = channel.sent.at(-1);
  assert.equal(warning.components[0].toJSON().components[0].custom_id, 'tk:keep');
  assert.deepEqual(await runAutoClose(w.ctx, start + 2 * H + 10), { warned: 0, closed: 0 });
  assert.deepEqual(await runAutoClose(w.ctx, start + 3 * H + 10), { warned: 0, closed: 1 });
  const closed = data.getTicket(w.store, w.guild.id, 1);
  assert.equal(closed.status, 'closed');
  assert.equal(closed.closedBy, w.client.user.id);
  assert.equal(closed.closeReason, 'Closed automatically after inactivity');

  data.updateSettings(w.store, w.guild.id, { autoCloseHours: 0 });
  assert.deepEqual(await runAutoClose(w.ctx, start + 100 * H), { warned: 0, closed: 0 });
});

test('runAutoClose marks tickets whose channel vanished as deleted', async (t) => {
  const w = setup();
  t.after(w.cleanup);
  data.updateSettings(w.store, w.guild.id, { autoCloseHours: 1 });
  data.saveTicket(w.store, w.guild.id, { number: 1, channelId: '123', ownerId: 'x', status: 'open', createdAt: 0, lastActivity: 0 });
  await runAutoClose(w.ctx, 10 * H);
  assert.equal(data.getTicket(w.store, w.guild.id, 1).status, 'deleted');
});
