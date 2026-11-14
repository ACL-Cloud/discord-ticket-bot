'use strict';

// HTML transcripts: one self-contained file (inline CSS, no script) that opens
// in any browser. renderTranscript() is a pure function so it is fully tested.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapes text for HTML content and attribute values. */
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Only http(s) links are kept; anything else (javascript:, data:) is dropped. */
function safeUrl(value) {
  const url = String(value || '');
  return /^https?:\/\//i.test(url) ? url : null;
}

const pad = (n) => String(n).padStart(2, '0');
/** UTC date so a transcript reads the same for everyone. */
function stamp(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** "1.4 MB" style size. */
function humanSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Converts the Discord markdown subset used in tickets to safe HTML: code
 * blocks, inline code, bold, italic, underline, strikethrough, spoilers,
 * links, mentions and custom emojis. Input is escaped first, so no HTML from a
 * message can reach the page.
 * @param {string} text
 * @param {{users?: Record<string,string>, roles?: Record<string,string>, channels?: Record<string,string>}} [names]
 */
function renderMarkdown(text, names = {}) {
  const chunks = [];
  const keep = (html) => `\u0000${chunks.push(html) - 1}\u0000`;
  let out = String(text || '');

  out = out.replace(/```(?:([\w+-]{1,20})\n)?([\s\S]*?)```/g, (m, lang, code) => keep(`<pre><code>${escapeHtml(code.replace(/^\n|\n$/g, ''))}</code></pre>`));
  out = out.replace(/`([^`\n]+)`/g, (m, code) => keep(`<code>${escapeHtml(code)}</code>`));
  out = out.replace(/<(a?):(\w{2,32}):(\d{15,25})>/g, (m, animated, name, id) =>
    keep(`<img class="emoji" alt=":${escapeHtml(name)}:" src="https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'png'}?size=32">`));
  out = out.replace(/<@!?(\d{15,25})>/g, (m, id) => keep(`<span class="mention">@${escapeHtml(names.users?.[id] || id)}</span>`));
  out = out.replace(/<@&(\d{15,25})>/g, (m, id) => keep(`<span class="mention">@${escapeHtml(names.roles?.[id] || id)}</span>`));
  out = out.replace(/<#(\d{15,25})>/g, (m, id) => keep(`<span class="mention">#${escapeHtml(names.channels?.[id] || id)}</span>`));
  out = out.replace(/<?(https?:\/\/[^\s<>]+[^\s<>.,;:!?)\]'"])>?/g, (m, url) => keep(`<a href="${escapeHtml(url)}" rel="noopener noreferrer nofollow">${escapeHtml(url)}</a>`));

  out = escapeHtml(out)
    .replace(/\*\*(.+?)\*\*/gs, '<strong>$1</strong>')
    .replace(/__(.+?)__/gs, '<u>$1</u>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/gs, '$1<em>$2</em>')
    .replace(/(^|\W)_(?!\s)(.+?)_(?=\W|$)/gs, '$1<em>$2</em>')
    .replace(/~~(.+?)~~/gs, '<s>$1</s>')
    .replace(/\|\|(.+?)\|\|/gs, '<span class="spoiler">$1</span>')
    .replace(/\n/g, '<br>');

  return out.replace(/\u0000(\d+)\u0000/g, (m, i) => chunks[Number(i)]);
}

function renderAttachment(a) {
  const url = safeUrl(a.url);
  if (!url) return '';
  const name = escapeHtml(a.name || 'file');
  if (/^image\//.test(a.contentType || '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || '')) {
    return `<a class="attachment image" href="${escapeHtml(url)}" rel="noopener noreferrer"><img src="${escapeHtml(url)}" alt="${name}" loading="lazy"></a>`;
  }
  return `<a class="attachment file" href="${escapeHtml(url)}" rel="noopener noreferrer">${name} <span>${humanSize(a.size)}</span></a>`;
}

function renderEmbed(e, names) {
  const color = Number.isInteger(e.color) ? `#${e.color.toString(16).padStart(6, '0')}` : '#4f5660';
  const title = e.title ? (safeUrl(e.url)
    ? `<a class="embed-title" href="${escapeHtml(e.url)}" rel="noopener noreferrer">${escapeHtml(e.title)}</a>`
    : `<div class="embed-title">${escapeHtml(e.title)}</div>`) : '';
  const description = e.description ? `<div class="embed-text">${renderMarkdown(e.description, names)}</div>` : '';
  const fields = (e.fields || []).map((f) => `<div class="field"><div class="field-name">${renderMarkdown(f.name, names)}</div><div class="field-value">${renderMarkdown(f.value, names)}</div></div>`).join('');
  if (!title && !description && !fields) return '';
  return `<div class="embed" style="border-left-color:${color}">${title}${description}${fields ? `<div class="fields">${fields}</div>` : ''}</div>`;
}

const STYLE = `
:root{--bg:#ffffff;--fg:#1f2328;--muted:#59636e;--line:#d8dee4;--soft:#f6f8fa;--accent:#1f5fbf;--mention:#dbe6f7}
@media (prefers-color-scheme:dark){:root{--bg:#16181c;--fg:#e6e8eb;--muted:#9aa3ad;--line:#2c3138;--soft:#1e2126;--accent:#7aa7ec;--mention:#26344d}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:920px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:22px;margin:0 0 4px}
.sub{color:var(--muted);margin:0 0 16px}
dl.meta{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0 0 16px;padding:12px 16px;background:var(--soft);border:1px solid var(--line);border-radius:6px}
dl.meta dt{color:var(--muted)}dl.meta dd{margin:0;overflow-wrap:anywhere}
section.block{margin:0 0 16px;padding:12px 16px;border:1px solid var(--line);border-radius:6px}
section.block h2{font-size:15px;margin:0 0 8px}
section.block p{margin:4px 0}
.msg{display:grid;grid-template-columns:40px 1fr;gap:12px;padding:8px 0;border-top:1px solid var(--line)}
.msg img.avatar{width:40px;height:40px;border-radius:50%}
.head{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline}
.name{font-weight:600}
.bot{font-size:11px;font-weight:600;padding:0 4px;border-radius:3px;background:var(--accent);color:var(--bg)}
time{color:var(--muted);font-size:12px}
.content{overflow-wrap:anywhere}
code{font-family:ui-monospace,Consolas,monospace;font-size:13px;background:var(--soft);padding:1px 4px;border-radius:3px}
pre{background:var(--soft);border:1px solid var(--line);padding:8px;border-radius:4px;overflow-x:auto;white-space:pre-wrap}
pre code{background:none;padding:0}
a{color:var(--accent)}
.mention{background:var(--mention);padding:0 2px;border-radius:3px}
.spoiler{background:var(--muted);color:transparent;border-radius:3px}.spoiler:hover{color:var(--bg)}
img.emoji{width:20px;height:20px;vertical-align:-4px}
.attachment{display:inline-block;margin-top:6px}
.attachment.image img{max-width:min(100%,400px);max-height:300px;border-radius:4px;border:1px solid var(--line)}
.attachment.file{padding:6px 10px;border:1px solid var(--line);border-radius:4px;background:var(--soft)}
.attachment.file span{color:var(--muted);font-size:12px}
.embed{margin-top:6px;padding:8px 12px;border:1px solid var(--line);border-left:4px solid;border-radius:4px;background:var(--soft);max-width:520px}
.embed-title{display:block;font-weight:600;margin-bottom:4px}
.fields{display:grid;gap:6px;margin-top:6px}.field-name{font-weight:600;font-size:13px}
.edited{color:var(--muted);font-size:11px}
footer{margin-top:24px;color:var(--muted);font-size:12px}
`;

/**
 * Builds the HTML transcript of a ticket.
 * @param {object} input
 * @param {string} input.lang                 HTML lang attribute
 * @param {Record<string,string>} input.labels already translated words (see LABEL_KEYS)
 * @param {string} input.guildName
 * @param {string} input.channelName
 * @param {object} input.ticket               stored ticket record
 * @param {Array<object>} input.messages      plain messages (see toPlain), oldest first
 * @param {object} [input.names]              id -> name maps for mentions
 * @param {Record<string,string>} [input.people] user id -> display name (owner, staff)
 * @param {boolean} [input.includeNotes]      staff notes are left out of the copy sent to the member
 * @param {number} [input.generatedAt]
 * @param {{text: string, url: string}} [input.footer]
 * @returns {string}
 */
function renderTranscript(input) {
  const { labels: L, ticket, messages = [], names = {}, people = {} } = input;
  const who = (id) => (id ? `${escapeHtml(people[id] || names.users?.[id] || id)}` : escapeHtml(L.none));
  const rows = [
    [L.server, escapeHtml(input.guildName)],
    [L.channel, `#${escapeHtml(input.channelName)}`],
    [L.category, escapeHtml(ticket.categoryName || L.none)],
    [L.owner, who(ticket.ownerId)],
    [L.claimed, who(ticket.claimedBy)],
    [L.opened, stamp(ticket.createdAt)],
    [L.closed, ticket.closedAt ? stamp(ticket.closedAt) : escapeHtml(L.none)],
    [L.closedBy, who(ticket.closedBy)],
    [L.reason, escapeHtml(ticket.closeReason || L.none)],
    [L.messages, String(messages.length)]
  ];
  if (ticket.rating) rows.push([L.rating, `${'★'.repeat(ticket.rating)}${'☆'.repeat(5 - ticket.rating)}`]);

  const answers = (ticket.answers || []).length
    ? `<section class="block"><h2>${escapeHtml(L.answers)}</h2>${ticket.answers.map((a) => `<p><strong>${escapeHtml(a.question)}</strong><br>${renderMarkdown(a.answer, names)}</p>`).join('')}</section>`
    : '';
  const notes = input.includeNotes && (ticket.notes || []).length
    ? `<section class="block"><h2>${escapeHtml(L.notes)}</h2>${ticket.notes.map((n) => `<p><strong>${who(n.by)}</strong> <time>${stamp(n.at)}</time><br>${renderMarkdown(n.text, names)}</p>`).join('')}</section>`
    : '';

  const body = messages.map((m) => {
    const avatar = safeUrl(m.author?.avatar) || 'https://cdn.discordapp.com/embed/avatars/0.png';
    const content = m.content ? `<div class="content">${renderMarkdown(m.content, names)}${m.editedTimestamp ? ` <span class="edited">(${escapeHtml(L.edited)})</span>` : ''}</div>` : '';
    const files = (m.attachments || []).map(renderAttachment).join('');
    const embeds = (m.embeds || []).map((e) => renderEmbed(e, names)).join('');
    return `<article class="msg" id="m${escapeHtml(m.id || '')}"><img class="avatar" src="${escapeHtml(avatar)}" alt="" loading="lazy"><div><div class="head"><span class="name">${escapeHtml(m.author?.name || '?')}</span>${m.author?.bot ? `<span class="bot">${escapeHtml(L.bot)}</span>` : ''}<time>${stamp(m.createdTimestamp)}</time></div>${content}${files}${embeds}</div></article>`;
  }).join('\n');

  const footer = input.footer?.url && safeUrl(input.footer.url)
    ? `<footer>${escapeHtml(L.generated)} ${stamp(input.generatedAt || Date.now())} · <a href="${escapeHtml(input.footer.url)}" rel="noopener">${escapeHtml(input.footer.text)}</a></footer>`
    : `<footer>${escapeHtml(L.generated)} ${stamp(input.generatedAt || Date.now())}</footer>`;

  return `<!doctype html>
<html lang="${escapeHtml(input.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(`${L.title} #${ticket.number} - ${input.guildName}`)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${escapeHtml(`${L.title} #${ticket.number}`)}</h1>
<p class="sub">${escapeHtml(input.guildName)}</p>
<dl class="meta">${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${v}</dd>`).join('')}</dl>
${answers}${notes}
${body || `<p class="sub">${escapeHtml(L.empty)}</p>`}
${footer}
</main>
</body>
</html>
`;
}

/** Keys of the "transcript" locale section passed as labels. */
const LABEL_KEYS = ['title', 'server', 'channel', 'category', 'owner', 'claimed', 'opened', 'closed', 'closedBy', 'reason', 'messages', 'rating', 'answers', 'notes', 'edited', 'bot', 'generated', 'empty', 'none'];

/**
 * Converts a discord.js Message to the plain shape renderTranscript expects.
 * @param {import('discord.js').Message} m
 */
function toPlain(m) {
  return {
    id: m.id,
    createdTimestamp: m.createdTimestamp,
    editedTimestamp: m.editedTimestamp || null,
    author: {
      id: m.author?.id,
      name: m.member?.displayName || m.author?.globalName || m.author?.username || '?',
      avatar: typeof m.author?.displayAvatarURL === 'function' ? m.author.displayAvatarURL({ size: 64, extension: 'png' }) : null,
      bot: Boolean(m.author?.bot)
    },
    content: m.content || '',
    attachments: [...(m.attachments?.values?.() || [])].map((a) => ({ name: a.name, url: a.url, contentType: a.contentType, size: a.size })),
    embeds: (m.embeds || []).map((e) => ({ title: e.title, description: e.description, url: e.url, color: e.color, fields: (e.fields || []).map((f) => ({ name: f.name, value: f.value })) })),
    mentions: {
      users: Object.fromEntries([...(m.mentions?.users?.values?.() || [])].map((u) => [u.id, u.globalName || u.username])),
      roles: Object.fromEntries([...(m.mentions?.roles?.values?.() || [])].map((r) => [r.id, r.name])),
      channels: Object.fromEntries([...(m.mentions?.channels?.values?.() || [])].map((c) => [c.id, c.name]))
    }
  };
}

/** Merges the mention names of all messages into one lookup. */
function collectNames(messages) {
  const names = { users: {}, roles: {}, channels: {} };
  for (const m of messages) {
    if (m.author?.id) names.users[m.author.id] = m.author.name;
    for (const kind of ['users', 'roles', 'channels']) Object.assign(names[kind], m.mentions?.[kind] || {});
  }
  return names;
}

/**
 * Fetches the messages of a channel or thread, oldest first, without filling
 * the message cache (keeps memory flat on long tickets).
 * @param {import('discord.js').TextBasedChannel} channel
 * @param {number} max
 */
async function fetchMessages(channel, max) {
  const out = [];
  let before;
  while (out.length < max) {
    const batch = await channel.messages.fetch({ limit: Math.min(100, max - out.length), before, cache: false });
    if (!batch.size) break;
    for (const m of batch.values()) out.push(toPlain(m));
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  return out.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}

module.exports = { escapeHtml, safeUrl, stamp, humanSize, renderMarkdown, renderTranscript, toPlain, collectNames, fetchMessages, LABEL_KEYS };
