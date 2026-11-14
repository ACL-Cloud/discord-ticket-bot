'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits, PermissionsBitField } = require('discord.js');
const perms = require('../src/tickets/perms');
const { computeStats, formatDuration } = require('../src/tickets/stats');
const { DEFAULT_SETTINGS } = require('../src/tickets/data');

const settings = { ...DEFAULT_SETTINGS, staffRoleIds: ['staff'] };
const cached = (roles, bits = 0n) => ({ roles: { cache: new Map(roles.map((r) => [r, {}])) }, permissions: new PermissionsBitField(bits) });

test('staff detection', () => {
  assert.equal(perms.isStaff(cached(['staff']), settings), true);
  assert.equal(perms.isStaff(cached(['member']), settings), false);
  assert.equal(perms.isStaff(cached([], PermissionFlagsBits.ManageGuild), settings), true);
  assert.equal(perms.isStaff(cached([], PermissionFlagsBits.Administrator), settings), true);
  assert.equal(perms.isStaff({ roles: ['staff'], permissions: '0' }, settings), true, 'raw API member');
  assert.equal(perms.isStaff({ roles: [], permissions: String(PermissionFlagsBits.ManageGuild) }, settings), true);
  assert.equal(perms.isStaff(null, settings), false);
  const category = { staffRoleIds: ['billing'] };
  assert.equal(perms.isStaff(cached(['billing']), settings, category), true);
  assert.equal(perms.isStaff(cached(['other']), settings, category), false);
});

test('invite link asks for the needed permissions', () => {
  const url = new URL(perms.inviteLink('123'));
  assert.equal(url.searchParams.get('client_id'), '123');
  assert.equal(url.searchParams.get('scope'), 'bot applications.commands');
  const bits = new PermissionsBitField(BigInt(url.searchParams.get('permissions')));
  for (const p of ['ManageChannels', 'ManageRoles', 'CreatePrivateThreads', 'AttachFiles']) assert.ok(bits.has(PermissionFlagsBits[p]), p);
  assert.ok(!bits.has(PermissionFlagsBits.Administrator));
});

test('missing bot permissions are listed by name', () => {
  const guild = { members: { me: { permissions: new PermissionsBitField([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]) } } };
  const missing = perms.missingBotPermissions(guild);
  assert.ok(missing.includes('ManageChannels'));
  assert.ok(!missing.includes('SendMessages'));
  assert.deepEqual(perms.missingBotPermissions({ members: {} }), []);
});

test('statistics', () => {
  const now = Date.UTC(2026, 5, 10);
  const day = 24 * 3600 * 1000;
  const tickets = {
    1: { status: 'closed', createdAt: now - 10 * day, closedAt: now - 10 * day + 3600e3, rating: 5, claimedBy: 'a', categoryName: 'Billing' },
    2: { status: 'deleted', createdAt: now - 2 * day, closedAt: now - 2 * day + 7200e3, rating: 2, claimedBy: 'a', categoryName: 'Billing' },
    3: { status: 'open', createdAt: now - day, claimedBy: 'b', categoryName: 'Tech' },
    4: { status: 'open', createdAt: now - 1000 }
  };
  const s = computeStats(tickets, now);
  assert.equal(s.total, 4);
  assert.equal(s.open, 2);
  assert.equal(s.closed, 2);
  assert.equal(s.lastWeek, 3);
  assert.equal(s.avgResolutionMs, 5400e3);
  assert.equal(s.ratingAvg, 3.5);
  assert.equal(s.ratingCount, 2);
  assert.deepEqual(s.topStaff, [{ id: 'a', count: 2 }, { id: 'b', count: 1 }]);
  assert.deepEqual(s.topCategories[0], { name: 'Billing', count: 2 });
  assert.equal(computeStats({}).avgResolutionMs, null);
});

test('durations', () => {
  assert.equal(formatDuration(null), '-');
  assert.equal(formatDuration(8 * 60e3), '8 min');
  assert.equal(formatDuration(3 * 3600e3 + 12 * 60e3), '3 h 12 min');
  assert.equal(formatDuration(52 * 3600e3), '2 d 4 h');
});

test('the bot only grants itself permissions it is invited with', () => {
  const invited = new PermissionsBitField(perms.BOT_PERMISSIONS);
  for (const bit of [...perms.BOT_ALLOW, ...perms.MEMBER_ALLOW]) assert.ok(invited.has(bit), String(bit));
});
