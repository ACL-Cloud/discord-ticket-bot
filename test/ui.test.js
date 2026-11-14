'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ui = require('../src/tickets/ui');
const i18n = require('../src/i18n');

const tr = (k, v) => i18n.t('en', k, v);
const json = (msg) => ({ embeds: msg.embeds.map((e) => e.toJSON()), components: msg.components.map((r) => r.toJSON()) });
const cats = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `Cat ${i}`, emoji: i === 0 ? '🛠️' : null, description: i === 1 ? 'Desc' : null }));

test('panel without category: one open button', () => {
  const m = json(ui.panelMessage(tr, []));
  assert.equal(m.components.length, 1);
  assert.equal(m.components[0].components[0].custom_id, 'tk:open:none');
  assert.equal(m.embeds[0].title, 'Support');
});

test('panel with buttons: 5 per row, emoji kept', () => {
  const m = json(ui.panelMessage(tr, cats(7), { style: 'buttons', title: 'Help', footer: 'G' }));
  assert.equal(m.components.length, 2);
  assert.equal(m.components[0].components.length, 5);
  assert.equal(m.components[1].components.length, 2);
  assert.equal(m.components[0].components[0].custom_id, 'tk:open:c0');
  assert.equal(m.components[0].components[0].emoji.name, '🛠️');
  assert.equal(m.embeds[0].title, 'Help');
  assert.equal(m.embeds[0].footer.text, 'G');
});

test('panel with a menu: one option per category, at most 25', () => {
  const m = json(ui.panelMessage(tr, cats(30), { style: 'menu' }));
  const menu = m.components[0].components[0];
  assert.equal(menu.custom_id, 'tk:select');
  assert.equal(menu.options.length, 25);
  assert.equal(menu.options[1].description, 'Desc');
  assert.equal(m.components.length, 1);
});

test('custom ids round trip', () => {
  assert.deepEqual(ui.parseId(ui.IDS.rate('1', 2, 5)), { action: 'rate', args: ['1', '2', '5'] });
  assert.deepEqual(ui.parseId('tk:close'), { action: 'close', args: [] });
  assert.equal(ui.parseId('other:close'), null);
  assert.equal(ui.parseId(undefined), null);
  for (const id of [ui.IDS.open('a'.repeat(32)), ui.IDS.rate('1'.repeat(20), 999999, 5), ui.IDS.form('b'.repeat(32))]) assert.ok(id.length <= 100);
});

test('componentEmoji accepts unicode and custom emojis only', () => {
  assert.deepEqual(ui.componentEmoji('🎫'), { name: '🎫' });
  assert.deepEqual(ui.componentEmoji('<:ticket:123456789012345678>'), { id: '123456789012345678', name: 'ticket', animated: false });
  assert.deepEqual(ui.componentEmoji('<a:spin:123456789012345678>'), { id: '123456789012345678', name: 'spin', animated: true });
  assert.equal(ui.componentEmoji('hello'), null);
  assert.equal(ui.componentEmoji(''), null);
});

test('ticket and closed buttons', () => {
  const open = ui.ticketButtons(tr, false)[0].toJSON().components.map((c) => c.custom_id);
  assert.deepEqual(open, ['tk:close', 'tk:claim']);
  assert.deepEqual(ui.ticketButtons(tr, true)[0].toJSON().components.map((c) => c.custom_id), ['tk:close', 'tk:unclaim']);
  assert.deepEqual(ui.closedButtons(tr)[0].toJSON().components.map((c) => c.custom_id), ['tk:reopen', 'tk:transcript', 'tk:delete']);
  const rates = ui.ratingButtons('5', 9)[0].toJSON().components;
  assert.equal(rates.length, 5);
  assert.equal(rates[4].custom_id, 'tk:rate:5:9:5');
});

test('forms: one field per question, labels within limits', () => {
  const modal = ui.questionsModal(tr, { id: 'billing', name: 'A very long category name for a form', questions: ['Q1', 'Q2', 'Q3'] }).toJSON();
  assert.equal(modal.custom_id, 'tk:form:billing');
  assert.ok(modal.title.length <= 45);
  assert.equal(modal.components.length, 3);
  assert.equal(modal.components[2].components[0].custom_id, 'q2');
  const close = ui.closeModal(tr).toJSON();
  assert.equal(close.components[0].components[0].required, false);
});

test('embed truncates long values', () => {
  const e = ui.embed({ title: 'x'.repeat(300), description: 'y'.repeat(5000), fields: [{ name: 'n', value: '' }] }).toJSON();
  assert.equal(e.title.length, 256);
  assert.equal(e.description.length, 4096);
  assert.equal(e.fields[0].value, '-');
  assert.equal(ui.stars(3), '★★★☆☆');
});
