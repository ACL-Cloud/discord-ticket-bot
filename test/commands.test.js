'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { commandData } = require('../src/commands');
const { preflight } = require('../src/bot');

const NAME_RE = /^[-_\p{Ll}\p{N}]{1,32}$/u;
const LOCALES = ['en-US', 'en-GB', 'fr', 'es-ES', 'es-419', 'de', 'pt-BR'];

function walk(options, visit, trail) {
  for (const o of options || []) {
    visit(o, `${trail} ${o.name}`);
    walk(o.options, visit, `${trail} ${o.name}`);
  }
}

function size(node, code) {
  const desc = (code && node.description_localizations?.[code]) || node.description || '';
  let n = node.name.length + desc.length;
  for (const ch of node.choices || []) n += ((code && ch.name_localizations?.[code]) || ch.name).length + String(ch.value).length;
  for (const o of node.options || []) n += size(o, code);
  return n;
}

test('command payloads are valid for Discord', () => {
  const cmds = commandData();
  assert.deepEqual(cmds.map((c) => c.name), ['help', 'setup', 'config', 'category', 'panel', 'ticket', 'stats']);
  let total = 0;
  for (const c of cmds) {
    assert.match(c.name, NAME_RE);
    assert.ok(c.description.length >= 1 && c.description.length <= 100, c.name);
    assert.deepEqual(c.contexts, [0], `${c.name} is guild only`);
    assert.ok((c.options || []).length <= 25);
    for (const code of LOCALES) assert.ok(c.description_localizations[code], `${c.name} ${code}`);
    walk(c.options, (o, path) => {
      total++;
      assert.match(o.name, NAME_RE, path);
      assert.ok(o.description.length <= 100, path);
      for (const code of LOCALES) assert.ok(o.description_localizations?.[code], `${path} ${code}`);
      for (const ch of o.choices || []) assert.ok(ch.name.length <= 100, path);
    }, `/${c.name}`);
    // Discord: at most 4000 characters of names, descriptions and choices per command, in each locale.
    for (const code of [null, ...LOCALES]) assert.ok(size(c, code) <= 4000, `${c.name} ${code} size ${size(c, code)}`);
  }
  assert.ok(total > 50);
});

test('setup commands are reserved to server managers by default', () => {
  const byName = Object.fromEntries(commandData().map((c) => [c.name, c]));
  for (const name of ['setup', 'config', 'category', 'panel']) assert.equal(byName[name].default_member_permissions, '32', name);
  for (const name of ['help', 'ticket', 'stats']) assert.equal(byName[name].default_member_permissions, undefined, name);
});

test('required options come before optional ones', () => {
  for (const c of commandData()) {
    const check = (opts, path) => {
      let optional = false;
      for (const o of opts || []) {
        if (o.type === 1 || o.type === 2) { check(o.options, `${path} ${o.name}`); continue; }
        if (!o.required) optional = true;
        else assert.ok(!optional, `${path} ${o.name}`);
      }
    };
    check(c.options, `/${c.name}`);
  }
});

test('preflight (dry run) passes without a token', () => {
  const { config, commands } = preflight({ DRY_RUN: '1' }, []);
  assert.equal(config.dryRun, true);
  assert.equal(config.token, '');
  assert.equal(commands.length, 7);
});
