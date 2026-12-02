import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import harness from './harness.cjs';
import HOST_TOKENS from './tokens.cjs';

// Every test stops after 15 s: a hang turns red instead of holding up the whole run.
const it = (name, fn) => test(name, { timeout: 15000 }, fn);

const { createEnv, CLIENT_SOURCE, NS } = harness;
const ROOT = path.join(import.meta.dirname, '..', '..');

// The JS the components run: the source without the two data blocks (dictionary and stylesheet).
const dictsStart = CLIENT_SOURCE.indexOf('const DICTS = {');
const cssStart = CLIENT_SOURCE.indexOf('const CSS = `');
const cssEnd = CLIENT_SOURCE.indexOf('`;', cssStart);
const JS = CLIENT_SOURCE.slice(0, dictsStart) + CLIENT_SOURCE.slice(cssEnd + 2);
const CSS = CLIENT_SOURCE.slice(cssStart, cssEnd);

let env; // the env of the test currently running
let dictEnv; // a never-mounted env, read only for the dictionaries apply() registers
// Every mounted env is torn down after its test: a page left mounted keeps its 30 s clock and its
// 5 s run-history poll alive, and with them the whole test process.
afterEach(async () => { if (env) { const current = env; env = undefined; await current.dispose(); } });
after(async () => { if (dictEnv) await dictEnv.dispose(); });
const dictionaries = () => { if (!dictEnv) dictEnv = createEnv(); return dictEnv.dictionaries[NS]; };

it('zh and en dictionaries carry exactly the same keys, all non-empty templates', () => {
  const dicts = dictionaries();
  const zh = Object.keys(dicts.zh).sort();
  const en = Object.keys(dicts.en).sort();
  assert.deepEqual(en, zh);
  assert.ok(zh.length > 100, 'the page has a full dictionary');
  for (const locale of ['zh', 'en']) {
    for (const [key, value] of Object.entries(dicts[locale])) {
      assert.equal(typeof value, 'string', locale + '.' + key + ' is a string');
      assert.ok(value.trim().length > 0, locale + '.' + key + ' is not empty');
      assert.ok(!/[\u200b\ufeff]/u.test(value), locale + '.' + key + ' has no zero-width space or BOM');
      // Named placeholders match between the two languages.
      assert.deepEqual([...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), [...dicts[locale === 'zh' ? 'en' : 'zh'][key].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), 'placeholders of ' + key);
    }
  }
});

it('every key the code asks for exists in both dictionaries, and every dictionary key is used', () => {
  const dicts = dictionaries();
  const keys = new Set(Object.keys(dicts.zh));
  const used = new Set();
  // Dotted literals that are not copy: slot names, a Remote namespace service and similar identifiers.
  const NOT_KEYS = new Set(['sidebar.panellist', 'shell.overlay', 'schedule.manager', 'conversation.chat.node', 'remote.subagents']);
  // Keys reached through a variable are named as literals where the maps hold them, so every
  // dotted literal outside the dictionary must be a key; that catches a typo before a user does.
  for (const match of JS.matchAll(/'([a-z]+(?:\.[A-Za-z-]+)+)'/g)) {
    const literal = match[1];
    if (NOT_KEYS.has(literal)) continue;
    assert.ok(keys.has(literal), "dotted literal '" + literal + "' is a dictionary key");
    used.add(literal);
  }
  // Single-word keys: read straight off the t() calls.
  for (const match of JS.matchAll(/\bt\('([a-z]+)'/g)) used.add(match[1]);
  const missing = [...used].filter((key) => !keys.has(key));
  assert.deepEqual(missing, [], 't() references that exist in no dictionary');
  const unused = [...keys].filter((key) => !used.has(key));
  assert.deepEqual(unused, [], 'dictionary keys the code never asks for');
});

it('the locale JSON files carry only meta.title and meta.description for the plugin manager', () => {
  const metas = {};
  for (const locale of ['zh', 'en']) {
    const file = path.join(ROOT, 'locale', locale + '.json');
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(Object.keys(parsed), ['meta'], locale + '.json top-level keys');
    assert.deepEqual(Object.keys(parsed.meta).sort(), ['description', 'title'], locale + '.json meta keys');
    for (const field of ['title', 'description']) {
      assert.equal(typeof parsed.meta[field], 'string');
      assert.ok(parsed.meta[field].trim().length > 0, locale + ' meta.' + field);
    }
    metas[locale] = parsed.meta;
  }
  assert.equal(metas.zh.title, metas.en.title, 'the product name is the same in both languages');
  assert.notEqual(metas.zh.description, metas.en.description);
  // The package must export what the Host reads: locale/*.json and the icon.
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dsh-workflows');
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.equal(pkg.exports['./icon'], './icon.svg');
  assert.deepEqual(pkg.dsh.client.inject, ['@deepseek-ai/dsh-client-ui-layout']);
  assert.equal(pkg.dsh.client.platform, 'web');
});

it('icon.svg is a 16x16 monochrome glyph that follows currentColor', () => {
  const svg = fs.readFileSync(path.join(ROOT, 'icon.svg'), 'utf8');
  assert.match(svg, /viewBox="0 0 16 16"/);
  assert.match(svg, /stroke="currentColor"/);
  assert.doesNotMatch(svg, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, 'no literal colours');
  assert.doesNotMatch(svg, /<script|<foreignObject|on[a-z]+="/i, 'no active content');
});

it('client.js requires nothing beyond the platform module table and no Harness Client package', () => {
  assert.doesNotMatch(CLIENT_SOURCE, /@deepseek-ai\//);
  const required = [...CLIENT_SOURCE.matchAll(/\brequire\('([^']+)'\)/g)].map((match) => match[1]);
  assert.deepEqual(required, ['react', 'react-dom']);
  assert.match(CLIENT_SOURCE, /const PLUGIN_ID = 'dsh-workflows';/);
  assert.match(CLIENT_SOURCE, /window\.__ModuleLoader__\.load\(\{\s*id: PLUGIN_ID,/);
});

it('the stylesheet uses only Host theme tokens and no literal colours', () => {
  assert.doesNotMatch(CSS, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, 'no colour literals');
  const NON_COLOUR = new Set(['--dsw-radius-xs', '--dsw-radius-sm', '--dsw-radius-md', '--dsw-radius-lg', '--dsw-font-family', '--dsw-focus-ring-color', '--ds-font-family-code', '--dsh-frame-top-clearance', '--dwf-gutter']);
  const used = new Set([...CSS.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]));
  const unknown = [...used].filter((name) => !NON_COLOUR.has(name) && !HOST_TOKENS.includes(name));
  assert.deepEqual(unknown, [], 'every variable is a shipped --dsw-alias-* token or a known non-colour token');
  const tokens = [...used].filter((name) => name.startsWith('--dsw-alias-'));
  assert.ok(tokens.length >= 25, 'the page is painted with the theme: ' + tokens.length + ' alias tokens');
  // Dark and light come from the tokens alone: the stylesheet never branches on a theme attribute.
  assert.doesNotMatch(CSS, /data-ds-dark-theme|#root\b|document\.body/, 'no theme hacks, no body writes from CSS');
});

it('every class the code uses has a rule, and every rule is used', () => {
  const defined = new Set([...CSS.matchAll(/\.((?:dwf)-[a-z0-9-]+)/g)].map((match) => match[1]));
  // Class names as the code spells them; a trailing dash marks a prefix completed at runtime.
  const mentioned = new Set([...JS.matchAll(/(?<![A-Za-z-])(dwf-[a-z0-9-]+)/g)].map((match) => match[1]));
  // Modifiers composed at runtime: the suffix sets are listed where the prefix is used.
  const composed = new Set();
  for (const variant of ['primary', 'outline', 'ghost', 'danger', 'dangerSolid', 'sm', 'icon']) composed.add('dwf-btn--' + variant);
  for (const kind of ['project', 'global', 'invalid']) composed.add('dwf-tag--' + kind);
  for (const status of ['running', 'completed', 'failed', 'cancelled', 'unknown']) composed.add('dwf-status--' + status);
  // Element ids and runtime prefixes are not classes.
  const NOT_CLASSES = new Set(['dwf-arg-', 'dwf-run-form', 'dwf-create-form', 'dwf-create-brief', 'dwf-create-error', 'dwf-dialog-title-', 'dwf-tab-', 'dwf-tab-workflows', 'dwf-integrated-body', 'dwf-meta-form', 'dwf-revise-form', 'dwf-revise-brief', 'dwf-meta-description', 'dwf-meta-when', 'dwf-meta-description-error']);
  const undefinedClasses = [...mentioned].filter((name) => !name.endsWith('-') && !defined.has(name) && !composed.has(name) && !NOT_CLASSES.has(name));
  assert.deepEqual(undefinedClasses, [], 'classes used in JS without a CSS rule');
  const referenced = new Set([...mentioned, ...composed].filter((name) => defined.has(name)));
  const dead = [...defined].filter((name) => !referenced.has(name));
  assert.deepEqual(dead, [], 'CSS classes the code never uses');
});

it('switching the UI language re-renders the page in English, including the open detail', async () => {
  env = createEnv();
  await env.mount();
  await env.click(env.row('code-review'));
  assert.equal(env.text(env.q('h1')), '工作流');
  assert.equal(env.text(env.q('select.dwf-projectSelect')), 'shopdemo');
  assert.ok(env.q('.dwf-dialogTitle') === null);

  env.setLang('en');
  assert.equal(env.text(env.q('h1')), 'Workflows');
  assert.deepEqual(env.qa('.dwf-chip').map((chip) => chip.textContent), ['All', 'Project', 'Global']);
  assert.equal(env.q('.dwf-searchInput').placeholder, 'Search workflows');
  assert.equal(env.text(env.row('code-review').querySelector('.dwf-tag')), 'Project');
  assert.equal(env.text(env.row('code-review').querySelector('.dwf-rowTitle')), 'code-review');
  assert.equal(env.text(env.row('broken-flow').querySelector('.dwf-tag--invalid')), 'Invalid');
  assert.ok(env.button('新建') === undefined, 'no Chinese label is left on the page');
  assert.ok(env.button('New'));
  const pane = env.q('.dwf-detail');
  assert.equal(pane.getAttribute('aria-label'), 'Workflow details');
  assert.deepEqual(env.qa('.dwf-actions button', pane).map((button) => button.textContent), ['Run', 'Run again', 'Revise in chat', 'Promote to global', 'Edit', 'Delete']);
  assert.deepEqual(env.qa('.dwf-table th', pane.querySelector('table')).map((cell) => cell.textContent), ['Name', 'Type', 'Required', 'Default', 'Description']);
  assert.deepEqual(env.qa('tbody tr', pane.querySelector('table')).map((tr) => Array.from(tr.children).map((cell) => cell.textContent).join('|')), [
    'focus|string|Yes|—|What to look at',
    'maxRounds|number|No|2|How many passes',
    'strict|boolean|No|false|Fail on warnings',
    'tags|json|No|—|Extra labels',
  ]);
  assert.match(env.text(pane), /When to use/);
  assert.match(env.text(pane), /Read-only\. To change it, ask the Agent in a conversation to rewrite the file\./);
  assert.match(env.text(pane), /Script · 11 lines/);
  assert.equal(env.q('.dwf-scriptBar button').textContent, 'Copy');
  assert.equal(env.q('section[aria-label="Run history"] h3').textContent, 'Run history4');

  env.setLang('zh');
  assert.equal(env.text(env.q('h1')), '工作流');
  assert.deepEqual(env.qa('.dwf-actions button', env.q('.dwf-detail')).map((button) => button.textContent), ['运行', '再次运行', '在对话里修订', '提升为全局', '编辑', '删除']);
});

it('dialog copy follows the language too, and dates format with the UI locale', async () => {
  env = createEnv({ lang: 'en' });
  await env.mount();
  await env.click(env.row('code-review'));
  await env.click(env.button('Run', env.q('.dwf-detail')));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), 'Run \u201ccode-review\u201d');
  await env.submit(env.q('#dwf-run-form'));
  assert.equal(env.text(env.q('#dwf-arg-focus-error')), '\u201cfocus\u201d is required');
  assert.equal(env.text(env.q('.dwf-formAlert')), 'Fix the highlighted arguments first.');
  env.setLang('zh');
  assert.equal(env.text(env.q('#dwf-arg-focus-error')), '「focus」是必填项');
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '运行「code-review」');
});
