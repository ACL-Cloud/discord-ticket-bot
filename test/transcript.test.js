'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const tr = require('../src/tickets/transcript');
const i18n = require('../src/i18n');

const labels = Object.fromEntries(tr.LABEL_KEYS.map((k) => [k, i18n.t('en', `transcript.${k}`)]));
const ticket = {
  number: 42, ownerId: '111111111111111111', claimedBy: '222222222222222222', closedBy: '222222222222222222',
  categoryName: 'Billing', createdAt: Date.UTC(2026, 0, 2, 3, 4), closedAt: Date.UTC(2026, 0, 2, 5, 6),
  closeReason: 'Solved <b>', rating: 4,
  answers: [{ question: 'Order id?', answer: '**A-12**' }],
  notes: [{ by: '222222222222222222', text: 'Refund done', at: Date.UTC(2026, 0, 2, 4, 0) }]
};
const messages = [
  { id: '1', createdTimestamp: Date.UTC(2026, 0, 2, 3, 5), author: { id: '111111111111111111', name: 'Alice', avatar: 'https://cdn.discordapp.com/a.png' }, content: 'Hi <script>alert(1)</script> see https://example.com/a?b=1&c=2.', attachments: [{ name: 'shot.png', url: 'https://cdn.discordapp.com/x/shot.png', contentType: 'image/png', size: 2048 }], embeds: [] },
  { id: '2', createdTimestamp: Date.UTC(2026, 0, 2, 3, 6), editedTimestamp: 1, author: { id: '222222222222222222', name: 'Bob', bot: true }, content: '<@111111111111111111> `code <x>`', attachments: [{ name: 'log.txt', url: 'javascript:alert(1)', size: 5 }], embeds: [{ title: 'Embed', url: 'javascript:bad', description: '*it*', color: 0xff0000, fields: [{ name: 'F', value: 'V' }] }] }
];

const render = (extra = {}) => tr.renderTranscript({ lang: 'en', labels, guildName: 'Guild & Co', channelName: 'ticket-0042', ticket, messages, names: tr.collectNames(messages), generatedAt: Date.UTC(2026, 0, 3), footer: { text: 'Bot', url: 'https://aclclouds.com/en/bots' }, ...extra });

test('transcript is a complete, escaped HTML page', () => {
  const html = render();
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>Ticket #42 - Guild &amp; Co<\/title>/);
  assert.ok(!html.includes('<script>'), 'no script tag from message content');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('Solved &lt;b&gt;'));
  assert.ok(!html.includes('javascript:'), 'unsafe links are dropped');
});

test('transcript shows metadata, answers, messages, files and embeds', () => {
  const html = render();
  assert.ok(html.includes('2026-01-02 03:04 UTC'));
  assert.ok(html.includes('Billing'));
  assert.ok(html.includes('★★★★☆'));
  assert.ok(html.includes('<strong>Order id?</strong><br><strong>A-12</strong>'));
  assert.ok(html.includes('<a href="https://example.com/a?b=1&amp;c=2"'), 'link without the trailing dot');
  assert.ok(html.includes('<img src="https://cdn.discordapp.com/x/shot.png"'));
  assert.ok(html.includes('<span class="mention">@Alice</span>'));
  assert.ok(html.includes('<code>code &lt;x&gt;</code>'));
  assert.ok(html.includes('<div class="embed-title">Embed</div>'));
  assert.ok(html.includes('border-left-color:#ff0000'));
  assert.ok(html.includes('<em>it</em>'));
  assert.ok(html.includes('(edited)'));
  assert.ok(html.includes('class="bot"'));
  assert.ok(html.includes('href="https://aclclouds.com/en/bots"'));
});

test('staff notes are only in the staff copy', () => {
  assert.ok(render({ includeNotes: true }).includes('Refund done'));
  assert.ok(!render({ includeNotes: false }).includes('Refund done'));
});

test('empty ticket renders the empty message', () => {
  const html = tr.renderTranscript({ lang: 'fr', labels, guildName: 'G', channelName: 'c', ticket: { number: 1, ownerId: '1', createdAt: 0 }, messages: [] });
  assert.ok(html.includes(labels.empty));
  assert.ok(html.includes('<html lang="fr">'));
});

test('markdown subset', () => {
  assert.equal(tr.renderMarkdown('**b** __u__ ~~s~~ ||sp||'), '<strong>b</strong> <u>u</u> <s>s</s> <span class="spoiler">sp</span>');
  assert.equal(tr.renderMarkdown('```js\nconst a = "<b>";\n```'), '<pre><code>const a = &quot;&lt;b&gt;&quot;;</code></pre>');
  assert.equal(tr.renderMarkdown('a\nb'), 'a<br>b');
  assert.equal(tr.renderMarkdown('<#123456789012345678>', { channels: { '123456789012345678': 'general' } }), '<span class="mention">#general</span>');
  assert.match(tr.renderMarkdown('<:wave:123456789012345678>'), /emojis\/123456789012345678\.png/);
  assert.equal(tr.renderMarkdown('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
});

test('toPlain and collectNames read discord.js-like messages', () => {
  const { Collection } = require('discord.js');
  const plain = tr.toPlain({
    id: '9', createdTimestamp: 5, content: 'x',
    author: { id: '1', username: 'al', globalName: 'Alice', bot: false, displayAvatarURL: () => 'https://cdn/a.png' },
    member: { displayName: 'Ali' },
    attachments: new Collection([['a', { name: 'f.txt', url: 'https://cdn/f.txt', contentType: 'text/plain', size: 3 }]]),
    embeds: [{ title: 'T', fields: [{ name: 'n', value: 'v' }] }],
    mentions: { users: new Collection([['2', { id: '2', username: 'bob' }]]), roles: new Collection(), channels: new Collection() }
  });
  assert.equal(plain.author.name, 'Ali');
  assert.equal(plain.attachments[0].name, 'f.txt');
  assert.deepEqual(plain.embeds[0].fields, [{ name: 'n', value: 'v' }]);
  assert.deepEqual(tr.collectNames([plain]).users, { 1: 'Ali', 2: 'bob' });
});

test('fetchMessages pages through history and sorts oldest first', async () => {
  const { Collection } = require('discord.js');
  const all = Array.from({ length: 230 }, (_, i) => ({ id: String(1000 + i), createdTimestamp: i, author: { id: '1', username: 'u' }, content: `m${i}` }));
  const calls = [];
  const channel = {
    messages: {
      async fetch({ limit, before, cache }) {
        calls.push({ limit, before, cache });
        const older = all.filter((m) => !before || Number(m.id) < Number(before)).reverse().slice(0, limit);
        return new Collection(older.map((m) => [m.id, m]));
      }
    }
  };
  const out = await tr.fetchMessages(channel, 250);
  assert.equal(out.length, 230);
  assert.equal(out[0].content, 'm0');
  assert.equal(out.at(-1).content, 'm229');
  assert.equal(calls[0].cache, false);
  assert.equal(calls.length, 3);
  assert.equal((await tr.fetchMessages(channel, 50)).length, 50);
});

test('helpers', () => {
  assert.equal(tr.humanSize(10), '10 B');
  assert.equal(tr.humanSize(2048), '2.0 KB');
  assert.equal(tr.humanSize(3 * 1024 * 1024), '3.0 MB');
  assert.equal(tr.safeUrl('data:text/html,x'), null);
  assert.equal(tr.escapeHtml(`<a href="x">'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&lt;/a&gt;');
});
