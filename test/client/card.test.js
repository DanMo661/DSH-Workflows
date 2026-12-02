import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import harness from './harness.cjs';
import loader from '../staging/card-loader.cjs';
import SPLICE from '../staging/card-splice.cjs';
import HOST_TOKENS from './tokens.cjs';

// The workflow run card of the conversation timeline (docs/CONTRACT.md §6.1), tested against the
// staged section (test/staging/card-section.js) evaluated with the real helpers of client.js.
// Every test stops after 15 s: a hang turns red instead of holding up the whole run.
const it = (name, fn) => test(name, { timeout: 15000 }, fn);

const { sectionSource, splitSection, CLIENT_SOURCE, NS, loadModule, createCardEnv } = loader;
const POLL_MS = 30; // the timeline poll, shortened so polling tests need no seconds
const RUN_ID = 'run-7f3a';
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const at = (seconds) => new Date(T0 + seconds * 1000).toISOString();
const NOT_FOUND = { status: 404, json: { error: { code: 'not_found', message: 'no timeline for ' + RUN_ID } } };

// Made-up data in the shapes of CONTRACT §4 (`Timeline`) and of the official node definition.
const member = (seq, label, childId, status = 'completed') => ({ seq, label, childId, status });
const agent = (seq, label, childId, status, startedAt, endedAt) => ({ seq, label, childId, status, startedAt, ...(endedAt ? { endedAt } : {}) });
const NODE = {
  key: 'workflow-run|' + RUN_ID, kind: 'workflow-run', id: RUN_ID, anchorSeq: 12, visibility: 'visible',
  data: {
    name: 'release-notes',
    status: 'running',
    phases: [
      { key: 'value:4:收集改动', phase: '收集改动', members: [member(1, '改动收集', 'child-1')] },
      { key: 'value:4:归纳主题', phase: '归纳主题', members: [member(2, '主题归纳', 'child-2')] },
      { key: 'value:4:撰写初稿', phase: '撰写初稿', members: [member(3, '撰稿', 'child-3', 'running')] },
    ],
  },
};
const TIMELINE = {
  runId: RUN_ID,
  name: 'release-notes',
  status: 'running',
  startedAt: at(0),
  phases: [
    { key: 'phase-1', title: '收集改动', startedAt: at(0), endedAt: at(40), agents: [agent(1, '改动收集', 'child-1', 'completed', at(1), at(38))] },
    { key: 'phase-2', title: '归纳主题', startedAt: at(40), endedAt: at(95), agents: [agent(2, '主题归纳', 'child-2', 'completed', at(41), at(93))] },
    { key: 'phase-3', title: '撰写初稿', startedAt: at(95), agents: [agent(3, '撰稿', 'child-3', 'running', at(96))] },
  ],
  agents: [],
  log: [{ t: at(1), message: '收集到的改动 12 条' }, { t: at(96), message: '开始撰写初稿' }],
};
const DONE = {
  ...NODE,
  data: {
    name: 'release-notes',
    status: 'completed',
    phases: [
      ...NODE.data.phases.slice(0, 2),
      { key: 'value:4:撰写初稿', phase: '撰写初稿', members: [member(3, '撰稿', 'child-3')] },
      { key: 'value:4:校对', phase: '校对', members: [member(4, '审校', 'child-4')] },
    ],
  },
};
const DONE_TIMELINE = {
  ...TIMELINE,
  status: 'completed',
  endedAt: at(240),
  phases: [
    ...TIMELINE.phases.slice(0, 2),
    { key: 'phase-3', title: '撰写初稿', startedAt: at(95), endedAt: at(200), agents: [agent(3, '撰稿', 'child-3', 'completed', at(96), at(198))] },
    { key: 'phase-4', title: '校对', startedAt: at(200), endedAt: at(235), agents: [agent(4, '审校', 'child-4', 'completed', at(201), at(233))] },
    { key: 'phase-5', title: '发布准备', startedAt: at(235), endedAt: at(240), agents: [] },
  ],
};

let env; // the env of the test currently running
let moduleCache = null;
// Every mounted env is torn down after its test: a card left mounted keeps its poll and clock alive.
afterEach(async () => { if (env) { const current = env; env = undefined; await current.dispose(); } });
const mod = () => moduleCache || (moduleCache = loadModule({ pollMs: POLL_MS }));
const open = async (options, props) => { env = createCardEnv({ module: mod(), pollMs: POLL_MS, routes: { timeline: () => ({ json: TIMELINE }) }, ...options }); await env.mount({ node: NODE, ...props }); return env; };
// One row per phase column: the node's name and count (null when the phase observed no member yet) and its status.
const phaseRows = (root = env.q('.dwf-rc-track')) => env.qa('.dwf-rc-col', root).map((row) => ({
  name: env.text(row.querySelector('.dwf-rc-phase-name')),
  count: row.querySelector('.dwf-rc-phase-count') ? env.text(row.querySelector('.dwf-rc-phase-count')) : null,
  status: row.getAttribute('data-status'),
}));
// Every chip of the track in order, then the chips of each column on their own (a column is a phase).
const chips = () => env.qa('.dwf-rc-chip-wrap .dwf-rc-chip-name').map((name) => name.textContent);
const columnChips = () => env.qa('.dwf-rc-col').map((col) => env.qa('.dwf-rc-chip-name', col).map((name) => name.textContent));
// The chip button of a named subagent: the thing that opens its detail.
const chipOf = (label) => {
  const wrap = env.qa('.dwf-rc-chip-wrap').find((chip) => chip.querySelector('.dwf-rc-chip-name').textContent === label);
  return wrap ? wrap.querySelector('.dwf-rc-chip') : undefined;
};
const scriptChip = () => env.q('.dwf-rc-head .dwf-rc-script');
const facts = (panel) => Object.fromEntries(env.qa('dt', panel).map((term, index) => [term.textContent, env.qa('dd', panel)[index].textContent]));
const stampOf = (iso, locale = 'zh') => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
// Absence is asserted as a boolean: a failing strictEqual on an HTMLElement dumps its React tree.
const absent = (element, message) => assert.equal(element === null || element === undefined, true, message);
const present = (element, message) => assert.equal(Boolean(element), true, message);
const clockOf = (iso, locale = 'zh') => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
// Pin the clock where the fixtures are 130 s into the run.
async function withNow(ms, fn) {
  const real = Date.now;
  Date.now = () => ms;
  try { return await fn(); } finally { Date.now = real; }
}

/**
 * Applies a plugin definition to a mock cordis ctx, then unloads it. cordis 4: ctx.inject answers a
 * Fiber, released through dispose(), never a disposer function. `fibers` says what was asked for
 * and whether it was released.
 */
function applyWithMock(definition) {
  const registered = [];
  const dictionaries = [];
  const disposers = [];
  const fibers = [];
  const ctx = {
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); },
    inject(deps, callback) {
      const dispose = callback({});
      if (typeof dispose === 'function') disposers.push(dispose);
      const fiber = { deps, disposed: false, dispose() { fiber.disposed = true; } };
      fibers.push(fiber);
      return fiber;
    },
    get() { return undefined; },
    locale: { register(ns, dicts) { dictionaries.push(dicts); return () => {}; }, bind() { return () => ''; }, getLocale() { return { active: 'zh' }; }, getSnapshot() { return {}; }, subscribe() { return () => {}; } },
    slots: { inject(name, callback) { const dispose = callback(); if (typeof dispose === 'function') disposers.push(dispose); }, register(options) { registered.push(options); return () => {}; } },
  };
  definition.apply(ctx);
  const css = (globalThis.document.head.querySelector('style[data-plugin="dsh-workflows"]') || {}).textContent || '';
  for (const dispose of disposers.splice(0).reverse()) dispose();
  return { registered, dictionaries, css, fibers };
}

// A cordis-like ctx for the section itself: the inject callback runs only once every name it asks
// for is provided, and a Remote namespace read off `remote` is checked against the names the
// callback injected (the check that made the first cards throw at render time). `strict.refresh()`
// replays the services after env.setService(); `strict.errors` collects what was refused.
function strictRemote(mod, strict) {
  const records = [];
  strict.records = records;
  strict.errors = [];
  strict.fibers = [];
  strict.refresh = () => {
    for (const record of records) {
      const ready = record.deps.every((name) => record.ctx.get(name) !== undefined);
      if (ready && !record.done) {
        const scope = {};
        for (const name of record.deps) scope[name] = name === 'remote' ? remoteProxy(record) : record.ctx.get(name);
        record.done = record.callback(scope) || null;
      } else if (!ready && record.done) {
        record.done();
        record.done = null;
      }
    }
  };
  const remoteProxy = (record) => new Proxy({}, {
    get(target, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (!record.deps.includes('remote.' + String(prop))) {
        const error = new Error('cannot get property "' + String(prop) + '" without inject');
        strict.errors.push(error.message);
        throw error;
      }
      return record.ctx.get('remote.' + String(prop));
    },
  });
  return {
    ...mod,
    installRunCard(ctx, deps) {
      return mod.installRunCard(Object.assign(Object.create(ctx), {
        inject(deps, callback) {
          const record = { deps, callback, ctx, done: null };
          records.push(record);
          strict.refresh();
          const fiber = { deps, disposed: false, dispose() { fiber.disposed = true; if (record.done) record.done(); } };
          strict.fibers.push(fiber);
          return fiber;
        },
      }), deps);
    },
  };
}

// ---- guards: the section will be held to the same rules as client.js once it is spliced ----

it('zh and en carry exactly the same card keys, all non-empty, with matching placeholders', () => {
  const { zh, en } = mod().CARD_DICTS;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  assert.ok(Object.keys(zh).length > 50, 'the card has a full dictionary: ' + Object.keys(zh).length);
  for (const locale of ['zh', 'en']) {
    for (const [key, value] of Object.entries(mod().CARD_DICTS[locale])) {
      assert.match(key, /^card\./, 'every card key sits under card.');
      assert.equal(typeof value, 'string');
      assert.ok(value.trim().length > 0, locale + '.' + key + ' is not empty');
      assert.ok(!/[\u200b\ufeff]/u.test(value), locale + '.' + key + ' has no zero-width space or BOM');
      const other = mod().CARD_DICTS[locale === 'zh' ? 'en' : 'zh'][key];
      assert.deepEqual([...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), [...other.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), 'placeholders of ' + key);
    }
  }
  // No key of the page's dictionary is overwritten by the card. Once client.js carries the splice,
  // the page dictionary is expected to hold exactly the card's keys under card.
  const page = loader.clientDicts();
  const spliced = CLIENT_SOURCE.includes(SPLICE.MARKER);
  for (const locale of ['zh', 'en']) {
    const cardKeys = Object.keys(mod().CARD_DICTS[locale]).sort();
    const overlap = Object.keys(page[locale]).filter((key) => key in mod().CARD_DICTS[locale]).sort();
    assert.deepEqual(overlap, spliced ? cardKeys : [], spliced ? 'the spliced page dictionary carries every card key' : 'card keys the page already owns');
  }
});

it('spliced into the current client.js, the section leaves the page whole and passes the page guards', () => {
  if (CLIENT_SOURCE.includes(SPLICE.MARKER)) {
    // The cut in client.js is exactly this section: swapping it for the staged one changes nothing.
    assert.equal(SPLICE.splice(CLIENT_SOURCE, sectionSource(), { replace: true }), CLIENT_SOURCE, 'client.js carries the staged section, dictionary, stylesheet and call as they are');
    return;
  }
  const out = SPLICE.splice(CLIENT_SOURCE, sectionSource());
  // Lifting the cut out gives the page back as it was.
  assert.equal(SPLICE.unsplice(out), CLIENT_SOURCE, 'unsplice() is the exact inverse of splice()');
  // The same split locale.test.js makes: code without the two data blocks.
  const dictsStart = out.indexOf('const DICTS = {');
  const cssStart = out.indexOf('const CSS = `');
  const cssEnd = out.indexOf('`;', cssStart);
  const js = out.slice(0, dictsStart) + out.slice(cssEnd + 2);
  const css = out.slice(cssStart, cssEnd);
  const merged = new Function('return ' + out.slice(dictsStart + 'const DICTS = '.length, out.indexOf('\n  };', dictsStart) + 4))();
  const keys = new Set(Object.keys(merged.zh));
  assert.deepEqual(Object.keys(merged.en).sort(), Object.keys(merged.zh).sort(), 'zh and en still carry the same keys');
  for (const key of Object.keys(mod().CARD_DICTS.zh)) assert.ok(keys.has(key), 'the card key ' + key + ' is in the one dictionary');
  // locale.test.js's rule, with the slot name exempted the way it exempts the other slot names.
  const NOT_KEYS = new Set(['sidebar.panellist', 'shell.overlay', 'schedule.manager', 'conversation.chat.node']);
  for (const match of js.matchAll(/'([a-z]+(?:\.[A-Za-z-]+)+)'/g)) {
    if (NOT_KEYS.has(match[1])) continue;
    assert.ok(keys.has(match[1]), "dotted literal '" + match[1] + "' is a dictionary key");
  }
  for (const match of js.matchAll(/\bt\('([a-z]+)'/g)) assert.ok(keys.has(match[1]), 't() asks for an existing key');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, 'the merged stylesheet has no colour literal');
  // Four edits only: dictionaries, stylesheet, section, and the one call in apply().
  assert.equal((out.match(/installRunCard\(ctx, \{ openSession, canOpenSession \}\)/g) || []).length, 1, 'apply() installs the card exactly once');
  assert.equal(out.split(SPLICE.MARKER).length, 2, 'one section marker');
  // And it loads: the definition registers the card before the page's own entries, which are untouched.
  const captured = [];
  const window = globalThis.window;
  const savedLoader = window.__ModuleLoader__;
  window.__ModuleLoader__ = { load(definition) { captured.push(definition); } };
  try {
    vm.runInThisContext(out, { filename: 'client.spliced.js' });
  } finally {
    window.__ModuleLoader__ = savedLoader;
  }
  const platform = { react: harness.React, 'react-dom': harness.ReactDOM };
  const plugin = captured[0].factory((name) => {
    if (name in platform) return platform[name];
    throw new Error('no module ' + name + ' in the platform module table');
  });
  // The same mock ctx for the spliced plugin and for the repository's own one.
  const applyWith = applyWithMock;
  const spliced = applyWith(plugin);
  const plain = applyWith(harness.plugin);
  // What each instance asked for, and that unloading it released the card's Fiber (never called it);
  // the page's own Fiber goes with the plugin's fiber tree, which this mock has no part of.
  assert.deepEqual(spliced.fibers.map((fiber) => [fiber.deps, fiber.disposed]), [[['uiWorkspace'], false], [['remote', 'remote.subagents'], true]], 'the card subscribes to the subagents namespace by its service name');
  assert.deepEqual(plain.fibers.map((fiber) => [fiber.deps, fiber.disposed]), [[['uiWorkspace'], false]]);
  // Registration facts without function identities (each apply builds its own inject face).
  const face = (list) => list.map(({ inject, component, ...facts }) => facts);
  const names = spliced.registered.map((options) => options.name);
  const card = spliced.registered[0];
  assert.equal(card.name, 'conversation.chat.node', 'the card is registered first');
  assert.equal(card.key, 'workflow-run');
  assert.equal(card.priority, -1);
  assert.equal(card.locale, NS);
  assert.equal(names.filter((name) => name === 'conversation.chat.node').length, 1);
  assert.deepEqual(face(spliced.registered.slice(1)), face(plain.registered), 'the page keeps its own registrations, unchanged, after the card');
  assert.ok(spliced.dictionaries[0] && 'card.run.label' in spliced.dictionaries[0].zh && 'title' in spliced.dictionaries[0].zh, 'the one registered dictionary carries the card and the page');
  assert.ok(spliced.css.includes('.dwf-rc{') && spliced.css.includes('.dwf-page{'), 'the one stylesheet carries the card and the page');
  assert.ok(!plain.css.includes('.dwf-rc{'), 'the stylesheet without the splice has no card rules');
  absent(globalThis.document.head.querySelector('style[data-plugin="dsh-workflows"]'), 'both applies cleaned up their style');
});

it('--replace swaps an earlier cut for the staged one and touches nothing else; replacing twice is the same file', () => {
  const section = sectionSource();
  const base = CLIENT_SOURCE.includes(SPLICE.MARKER) ? SPLICE.unsplice(CLIENT_SOURCE) : CLIENT_SOURCE;
  // An earlier cut of an earlier staging: another word, another rule, another constant.
  const earlier = SPLICE.splice(base, section
    .replace("'card.close': 'Close',", "'card.close': 'Dismiss',")
    .replace('.dwf-rc-body{margin-top:8px}', '.dwf-rc-body{margin-top:6px}')
    .replace('const CARD_TICK_MS = 1000;', 'const CARD_TICK_MS = 1500;'));
  const current = SPLICE.splice(base, section);
  assert.notEqual(earlier, current, 'the earlier cut differs');
  // A cut from before the stylesheet travelled inside its own markers (how client.js looked then).
  const legacy = earlier.replace('/* @@card-css-begin@@ */\n', '').replace('/* @@card-css-end@@ */\n', '');
  for (const stale of [earlier, legacy]) {
    const swapped = SPLICE.splice(stale, section, { replace: true });
    assert.equal(swapped, current, 'the same file as a first cut of the same section');
    assert.equal(SPLICE.splice(swapped, section, { replace: true }), swapped, 'replacing again changes nothing');
    assert.equal(SPLICE.unsplice(swapped), base, 'the rest of the page is as it was before any cut');
  }
  // Without --replace an earlier cut is refused, never doubled.
  assert.throws(() => SPLICE.splice(earlier, section), /already carries the card section/);
  // The check after a splice refuses a doubled entry or a doubled call.
  assert.throws(() => SPLICE.check(current.replace("      'card.close': 'Close',", "      'card.close': 'Close',\n      'card.close': 'Again',")), /card\.close twice in en/);
  const call = 'installRunCard(ctx, { openSession, canOpenSession })';
  assert.throws(() => SPLICE.check(current.replace(call, call + '; ' + call)), /the call of installRunCard is in client\.js 2 times/);
  assert.equal(SPLICE.check(current), true);
});

it('every key the section asks for exists, every dictionary key is asked for, and no other dotted literal is spelled', () => {
  const { js } = splitSection(sectionSource());
  const keys = new Set(Object.keys(mod().CARD_DICTS.zh));
  const used = new Set();
  // Dotted literals that are not copy: the slot name, and the Remote namespace service.
  const NOT_KEYS = new Set(['conversation.chat.node', 'remote.subagents']);
  for (const match of js.matchAll(/'([a-z]+(?:\.[A-Za-z-]+)+)'/g)) {
    const literal = match[1];
    if (NOT_KEYS.has(literal)) continue;
    assert.ok(keys.has(literal), "dotted literal '" + literal + "' is a card key");
    used.add(literal);
  }
  assert.deepEqual([...used].filter((key) => !keys.has(key)), [], 'keys the code asks for that do not exist');
  assert.deepEqual([...keys].filter((key) => !used.has(key)), [], 'dictionary keys the code never asks for');
  assert.doesNotMatch(js, /\bt\('[a-z]+'\)/, 'no key outside the card namespace');
});

it('the stylesheet uses only Host theme tokens and no literal colours, and every class is used and defined', () => {
  const { css, js } = splitSection(sectionSource());
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/, 'no colour literals');
  const NON_COLOUR = new Set(['--dsw-radius-xs', '--dsw-radius-sm', '--dsw-radius-md', '--dsw-radius-lg', '--dsw-font-family', '--dsw-focus-ring-color', '--ds-font-family-code']);
  const used = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]));
  const unknown = [...used].filter((name) => !NON_COLOUR.has(name) && !HOST_TOKENS.includes(name));
  assert.deepEqual(unknown, [], 'every variable is a shipped --dsw-alias-* token or a known non-colour token');
  // Colours the code sets inline (avatar dots, spinner-free marks) are Host tokens too.
  for (const match of js.matchAll(/var\((--[\w-]+)/g)) assert.ok(HOST_TOKENS.includes(match[1]), 'inline variable ' + match[1] + ' is a shipped token');
  assert.doesNotMatch(css, /data-ds-dark-theme|#root\b|document\.body/, 'no theme hacks, no body writes from CSS');
  assert.match(css, /prefers-reduced-motion/, 'the spinner respects reduced motion');
  // Classes: the card owns dwf-rc*, and borrows the page's buttons and spinner.
  const pageCss = CLIENT_SOURCE.slice(CLIENT_SOURCE.indexOf('const CSS = `'), CLIENT_SOURCE.indexOf('`;', CLIENT_SOURCE.indexOf('const CSS = `')));
  const pageClasses = new Set([...pageCss.matchAll(/\.((?:dwf)-[a-z0-9-]+)/g)].map((match) => match[1]));
  const defined = new Set([...css.matchAll(/\.((?:dwf)-[a-z0-9-]+)/g)].map((match) => match[1]));
  const mentioned = new Set([...js.matchAll(/(?<![A-Za-z-])(dwf-[a-z0-9-]+)/g)].map((match) => match[1]));
  const borrowed = [...mentioned].filter((name) => !name.startsWith('dwf-rc'));
  assert.deepEqual([...borrowed].filter((name) => !pageClasses.has(name)), [], 'borrowed classes exist in client.js');
  assert.deepEqual([...mentioned].filter((name) => !defined.has(name) && !pageClasses.has(name)), [], 'classes used in JS without a CSS rule');
  assert.deepEqual([...defined].filter((name) => !mentioned.has(name)), [], 'CSS classes the code never uses');
  // Every class the card owns is spelled in full, in lowercase, so client.js's class guard sees it whole.
  const owned = [...new Set([...mentioned].filter((name) => name.startsWith('dwf-rc')))];
  assert.deepEqual([...defined].filter((name) => name.startsWith('dwf-rc')).sort(), owned.sort(), 'the card owns dwf-rc*, and only what the code uses');
  // A borrowed class is only ever re-styled inside the card (the spinner's size and ring).
  for (const rule of css.matchAll(/^([^{\n]*)\{/gm)) {
    for (const name of rule[1].matchAll(/\.((?:dwf)-[a-z0-9-]+)/g)) {
      assert.ok(name[1].startsWith('dwf-rc') || rule[1].includes('.dwf-rc'), 'the page class ' + name[1] + ' is only styled under the card');
    }
  }
  assert.ok(defined.size >= 40, 'the card is styled by its own rules: ' + defined.size);
  assert.doesNotMatch(js + css, /dwf-[a-z0-9-]*[A-Z]/, 'no camel-case class: the guards match lowercase only');
});

it('the section requires nothing beyond the factory scope and takes the official seat the keyed way', () => {
  const source = sectionSource();
  assert.doesNotMatch(source, /@deepseek-ai\/|\brequire\(/);
  assert.doesNotMatch(source, /window\.|document\.(body|head)/, 'no global reach: the slot renderer owns the document');
  assert.equal(mod().CARD_SLOT, 'conversation.chat.node');
  assert.equal(mod().CARD_KEY, 'workflow-run', 'the official node key (ui-workflow-run index.ts)');
  assert.ok(mod().CARD_PRIORITY < 0, 'keyed slots elect the numerically smallest priority; the official node registers with the default 0');
  assert.equal(mod().CARD_POLL_MS, POLL_MS, 'the timeline poll is the run timeline interval of client.js');
  const helpers = loader.helpersSource();
  assert.ok(helpers.includes('function useResource') && helpers.includes('function glyph'), 'the real helpers of client.js are in scope');
  // Every free name the section reads from the factory scope is one the loader or client.js provides.
  const free = new Set([...source.matchAll(/\b(glyph|api|useResource|useInterval|useDocumentVisible|useTick|stamp|errorText|TIMELINE_POLL_MS|NS|PLUGIN_ID)\b/g)].map((match) => match[1]));
  for (const name of free) assert.ok(helpers.includes(name) || loader.FACTORY_NAMES.includes(name), name + ' comes from the factory scope');
});

// ---- the facts of one run ---------------------------------------------------------------------

it('cardRun joins the node with the timeline by phase title, and stands alone without one', () => {
  const alone = mod().cardRun(NODE.data, null);
  assert.deepEqual(alone.phases.map((phase) => [phase.title, phase.status, phase.settled, phase.total]), [
    ['收集改动', 'completed', 1, 1], ['归纳主题', 'completed', 1, 1], ['撰写初稿', 'running', 0, 1],
  ]);
  assert.equal(alone.startedAt, '', 'no times without the timeline');
  assert.deepEqual(alone.log, []);
  assert.equal(alone.agents, 3);
  assert.equal(alone.status, 'running');

  const joined = mod().cardRun(NODE.data, TIMELINE);
  assert.equal(joined.phases.length, 3, 'the timeline phases and the node phases are the same three');
  assert.equal(joined.startedAt, at(0));
  assert.deepEqual(joined.log, TIMELINE.log);
  assert.deepEqual(joined.phases[2].members, [{ ...TIMELINE.phases[2].agents[0], endedAt: '', detail: '' }], 'members carry their times from the timeline');
  // The node names a phase the timeline never saw, and the timeline declares one no agent entered.
  const wider = mod().cardRun({ ...DONE.data, phases: [...DONE.data.phases] }, DONE_TIMELINE);
  assert.deepEqual(wider.phases.map((phase) => [phase.title, phase.status, phase.settled + '/' + phase.total]), [
    ['收集改动', 'completed', '1/1'], ['归纳主题', 'completed', '1/1'], ['撰写初稿', 'completed', '1/1'], ['校对', 'completed', '1/1'], ['发布准备', 'completed', '0/0'],
  ]);
  assert.equal(wider.status, 'completed');
  assert.equal(wider.endedAt, at(240));
  const unseen = mod().cardRun({ ...DONE.data, phases: [...DONE.data.phases, { key: 'value:4:来不及', phase: '来不及', members: [member(5, '迟到', 'child-5', 'cancelled')] }] }, DONE_TIMELINE);
  assert.deepEqual(unseen.phases.map((phase) => phase.title), ['收集改动', '归纳主题', '撰写初稿', '校对', '发布准备', '来不及'], 'a phase only the node knows is appended');
});

it('the node status is the durable one, an ended timeline wins, and interrupted members read as stopped', () => {
  // The Host hears the engine first: the timeline says the run ended while the node still says running.
  const ahead = mod().cardRun(NODE.data, DONE_TIMELINE);
  assert.equal(ahead.status, 'completed');
  assert.equal(ahead.phases[2].members[0].status, 'completed', 'a member the Host saw settle is settled before the Session log catches up');
  assert.equal(ahead.phases[2].settled, 1);
  // A timeline still running never keeps a node alive that the Session log closed.
  assert.equal(mod().cardRun({ ...NODE.data, status: 'interrupted' }, TIMELINE).status, 'interrupted');
  assert.equal(mod().cardRun({ ...NODE.data, status: 'cancelled' }, null).status, 'cancelled');
  // A member the node marks interrupted keeps that over the timeline's running.
  const forked = mod().cardRun({ ...NODE.data, phases: [{ key: 'k', phase: '撰写初稿', members: [member(3, '撰稿', 'child-3', 'interrupted')] }] }, TIMELINE);
  const forkedPhase = forked.phases.find((phase) => phase.title === '撰写初稿');
  assert.equal(forkedPhase.members[0].status, 'interrupted');
  assert.equal(forkedPhase.status, 'stopped');
  assert.equal(forkedPhase.members[0].startedAt, at(96), 'the time still comes from the timeline');
  // A failed member fails its phase whatever else it holds.
  const failed = mod().cardRun({ ...NODE.data, status: 'failed', phases: [{ key: 'k', phase: '校对', members: [member(4, '审校', 'child-4'), member(5, '格式', 'child-5', 'failed')] }] }, null);
  assert.equal(failed.phases[0].status, 'failed');
  assert.equal(failed.phases[0].settled, 2);
});

it('phases without a phase name share one bucket, empty phases follow the run, and junk is tolerated', () => {
  const loose = mod().cardRun({ name: 'x', status: 'completed', phases: [{ key: 'missing', phase: null, members: [member(1, '散兵', 'c-1')] }] }, { ...DONE_TIMELINE, phases: [], agents: [agent(2, '游勇', 'c-2', 'completed', at(1), at(2))] });
  assert.deepEqual(loose.phases.map((phase) => [phase.title, phase.total]), [[null, 2]], 'the node and the timeline members meet in the unassigned bucket');
  assert.equal(loose.phases[0].members[1].startedAt, at(1));
  // A run that failed: its last empty phase reads failed, an earlier empty one completed.
  const failed = mod().cardRun({ name: 'x', status: 'failed', phases: [] }, { status: 'failed', phases: [{ key: 'phase-1', title: '热身', startedAt: at(0), endedAt: at(1), agents: [] }, { key: 'phase-2', title: '出事', startedAt: at(1), endedAt: at(2), agents: [] }] });
  assert.deepEqual(failed.phases.map((phase) => phase.status), ['completed', 'failed']);
  // Declared but not reached while the run is live: pending until it is closed.
  assert.deepEqual(mod().cardRun(NODE.data, { ...TIMELINE, phases: [...TIMELINE.phases, { key: 'phase-9', title: '校对', startedAt: at(0), agents: [] }] }).phases.map((phase) => phase.status), ['completed', 'completed', 'running', 'pending']);
  // Empty titles are a phase of their own; the empty string is not the absent field.
  const titled = mod().cardRun({ name: 'x', status: 'running', phases: [{ key: 'value:0:', phase: '', members: [member(1, '无名', 'c-1', 'running')] }] }, null);
  assert.equal(titled.phases[0].title, '');
  assert.equal(titled.phases.length, 1, 'an empty bucket is never invented');
  // Junk never throws.
  const junk = mod().cardRun({ name: 7, status: 'who', phases: [{ phase: 3, members: [{ seq: 'a', label: {}, status: 'running' }] }, null, 'x'] }, { status: 1, phases: [null, { title: 5, agents: 'no' }], log: [null, { t: 1, message: 2 }, { t: 1, message: 'ok' }], agents: [{}] });
  assert.equal(junk.status, 'running');
  assert.equal(junk.log.length, 1);
  assert.doesNotThrow(() => mod().cardRun(null, null));
  assert.equal(mod().cardRun(null, null).phases.length, 0);
});

it('the run id is the node id (the engine runId), and the palette is nine Host tokens taken in the order of first appearance', () => {
  assert.equal(mod().cardRunId(NODE), RUN_ID);
  assert.equal(mod().cardRunId({ key: 'only-a-key' }), 'only-a-key');
  assert.equal(mod().cardRunId(null), '');
  const { css } = splitSection(sectionSource());
  const tones = [...css.matchAll(/\.dwf-rc-avatar\[data-tone='(\d)'\]\{background:var\((--dsw-alias-[a-z0-9-]+)\)\}/g)].map((match) => [Number(match[1]), match[2]]);
  assert.equal(mod().CARD_TONES, 9, 'the nine colours of ZCode\'s palette');
  assert.deepEqual(tones.map(([tone]) => tone), Array.from({ length: mod().CARD_TONES }, (_, index) => index), 'one Host-token colour per tone, in order');
  assert.equal(new Set(tones.map(([, token]) => token)).size, mod().CARD_TONES, 'every tone is its own token');
  for (const [, token] of tones) assert.ok(HOST_TOKENS.includes(token), token + ' is a shipped token');
  assert.ok(!tones.some(([, token]) => /error/.test(token)), 'no error tone in the palette: a colour never reads as a status');
  // The three subagents of the run, in the order they first show up.
  const run = mod().cardRun(NODE.data, null);
  assert.deepEqual(run.phases.flatMap((phase) => phase.members).map((member) => mod().cardAvatar(run, member)), [0, 1, 2]);
  assert.equal(mod().cardAvatar(null, member(1, 'a', 'child-1')), 0, 'a member of a run that is not known gets the first colour');
  assert.equal(mod().cardDuration(0), '0:00');
  assert.equal(mod().cardDuration(65430), '1:05');
  assert.equal(mod().cardDuration(654300), '10:54');
  assert.equal(mod().cardDuration(3725000), '1:02:05');
  assert.equal(mod().cardDuration(-5), '0:00');
});

it('one subagent, one colour and one count, in every phase it shows up in; known by its child id, else by its label; the palette wraps after nine', () => {
  const rows = (run) => run.phases.flatMap((phase) => phase.members);
  const toneOf = (run, seq) => mod().cardAvatar(run, rows(run).find((member) => member.seq === seq));
  // 乙 has a row in two phases: the second colour in both, and one subagent in the count.
  const shared = mod().cardRun({ name: 'x', status: 'running', phases: [
    { key: 'a', phase: '一', members: [member(1, '甲', 'c-1'), member(2, '乙', 'c-2')] },
    { key: 'b', phase: '二', members: [member(3, '丙', 'c-3'), member(4, '乙', 'c-2', 'running')] },
  ] }, null);
  assert.deepEqual([1, 2, 3, 4].map((seq) => toneOf(shared, seq)), [0, 1, 2, 1]);
  assert.equal(shared.agents, 3, '乙 is counted once');
  assert.equal(shared.working, 1, 'and once as the one that runs');
  // No child id: the label is the subagent, and the label it had before its id arrived is the same one.
  const labelled = mod().cardRun({ name: 'x', status: 'running', phases: [{ key: 'a', phase: '一', members: [
    member(1, '丁'), { seq: 2, label: '丁', childId: 'c-4', status: 'running' }, member(3, '戊', undefined, 'running'), member(4, '戊', undefined, 'running'),
  ] }] }, null);
  assert.deepEqual([1, 2, 3, 4].map((seq) => toneOf(labelled, seq)), [0, 0, 1, 1]);
  assert.equal(labelled.agents, 2, '丁 with or without its id is one subagent, and 戊 without an id is one');
  assert.equal(labelled.working, 2);
  // Unnamed, without an id or a label: one apiece, by seq.
  const nameless = mod().cardRun({ name: 'x', status: 'running', phases: [{ key: 'a', phase: '一', members: [member(1, '', undefined, 'running'), member(2, '', undefined, 'running')] }] }, null);
  assert.deepEqual([1, 2].map((seq) => toneOf(nameless, seq)), [0, 1]);
  assert.equal(nameless.agents, 2);
  // The tenth subagent takes the first colour again.
  const many = mod().cardRun({ name: 'x', status: 'completed', phases: [{ key: 'a', phase: '一', members: Array.from({ length: 11 }, (_, index) => member(index + 1, 'm' + index, 'c-' + index)) }] }, null);
  assert.deepEqual([0, 8, 9, 10].map((index) => mod().cardAvatar(many, many.phases[0].members[index])), [0, 8, 0, 1], 'index % 9');
  assert.equal(many.agents, 11);
  assert.equal(many.working, 0);
  assert.equal(mod().cardMemberKey(null), '');
});

// ---- the seat ---------------------------------------------------------------------------------

it('install registers the card on the official key with a lower priority and injects what it needs', () => {
  env = createCardEnv({ module: mod(), pollMs: POLL_MS });
  const entry = env.entry();
  assert.ok(entry, 'registered');
  assert.equal(entry.options.name, 'conversation.chat.node');
  assert.equal(entry.options.key, 'workflow-run');
  assert.equal(entry.options.priority, -1);
  assert.equal(entry.options.locale, NS);
  assert.equal(env.entries.length, 1, 'one registration');
  const injected = entry.options.inject();
  for (const name of ['memory', 'stopState', 'stopSubagent', 'openSession', 'canOpenSession', 'getLang']) assert.ok(name in injected, name + ' is injected');
  assert.equal(injected.getLang(), 'zh');
  assert.equal(typeof injected.stopSubagent, 'function');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('a slot that cannot be taken registers nothing and says so; a failing render gives the seat back', async () => {
  env = createCardEnv({ module: mod(), pollMs: POLL_MS, slotThrows: true });
  assert.equal(env.entries.length, 0, 'nothing is registered when the slot throws');
  assert.equal(env.consoleMessages.length, 1);
  assert.match(env.consoleMessages[0], /conversation\.chat\.node is not available/);
  await env.dispose();
  env = undefined;

  env = createCardEnv({ module: mod(), pollMs: POLL_MS });
  const boom = { name: 'x', status: 'running', phases: [] };
  Object.defineProperty(boom, 'name', { get() { throw new Error('boom'); }, enumerable: true });
  await env.mount({ node: { ...NODE, data: boom } });
  absent(env.q('.dwf-rc'), 'the failed card draws nothing');
  absent(env.entry(), 'its registration is withdrawn, so the official node renders again');
  assert.ok(env.consoleMessages.some((line) => /the official node takes over/.test(line)), env.consoleMessages.join('\n'));
});

it('the real client.js names remote.subagents in its inject and releases the Fiber of that subscription when it unloads', () => {
  const applied = applyWithMock(harness.plugin);
  assert.equal(applied.registered[0].name, 'conversation.chat.node', 'the card is registered first');
  // The workspace service of the page, then the card's Remote namespace: each asked for by name.
  assert.deepEqual(applied.fibers.map((fiber) => fiber.deps), [['uiWorkspace'], ['remote', 'remote.subagents']]);
  // The card releases its own Fiber when it unloads (the page's is released with the plugin's fiber tree).
  assert.deepEqual(applied.fibers.map((fiber) => fiber.disposed), [false, true]);
});

it('remote.subagents is read only through an inject that names it: without the service the card renders, offers no Stop and keeps its seat', async () => {
  const strict = {};
  // A Host that has the Remote service but not its subagents namespace.
  env = createCardEnv({ module: strictRemote(mod(), strict), pollMs: POLL_MS, remote: {} });
  assert.equal(env.entry() !== null, true, 'registered');
  assert.deepEqual(strict.fibers.map((fiber) => fiber.deps), [['remote', 'remote.subagents']], 'the namespace is asked for as a service of its own');
  await env.mount({ node: NODE });
  assert.equal(env.text(env.q('.dwf-rc-status')), '运行中', 'the card renders on the node facts alone');
  assert.equal(env.qa('.dwf-rc-stop').length, 0, 'no Stop without the namespace');
  await env.click(chipOf('撰稿'));
  absent(env.button('停止', env.q('.dwf-rc-panel')), 'nor in the detail');
  assert.deepEqual(strict.errors, [], 'nothing was read without inject');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
  assert.ok(env.entry(), 'and the registration is not withdrawn');

  // The namespace arrives (a Host update): the subscription starts and Stop is offered.
  const interrupts = [];
  env.setService('remote.subagents', { interruptByUser: async (childId) => { interrupts.push(childId); return { accepted: true }; } });
  strict.refresh();
  await env.flush();
  assert.equal(env.qa('.dwf-rc-stop').length, 1, 'Stop with the service');
  await env.click(env.q('.dwf-rc-stop'));
  assert.deepEqual(interrupts, ['child-3']);
  assert.deepEqual(strict.errors, []);
  // And goes again: the button leaves, the card stays.
  env.setService('remote.subagents', undefined);
  strict.refresh();
  await env.flush();
  assert.equal(env.qa('.dwf-rc-stop').length, 0);
  assert.ok(env.entry());
  await env.dispose();
  env = undefined;
  assert.deepEqual(strict.fibers.map((fiber) => fiber.disposed), [true], 'unloading the card releases the Fiber of its subscription');
});

it('a Remote namespace the Host refuses to hand out costs the Stop button, never the card', async () => {
  // The read is refused even though it was injected (a Host of another make): that is said once, and that is all.
  const refused = {
    ...mod(),
    installRunCard(ctx, deps) {
      const scope = { remote: new Proxy({}, { get(target, prop) { throw new Error('cannot get property "' + String(prop) + '" without inject'); } }) };
      return mod().installRunCard(Object.assign(Object.create(ctx), {
        inject(deps, callback) {
          const done = callback(scope);
          return { disposed: false, dispose() { if (typeof done === 'function') done(); } };
        },
      }), deps);
    },
  };
  env = createCardEnv({ module: refused, pollMs: POLL_MS });
  await env.mount({ node: NODE });
  assert.equal(env.text(env.q('.dwf-rc-status')), '运行中');
  assert.equal(env.qa('.dwf-rc-stop').length, 0);
  assert.ok(env.entry(), 'the registration stands');
  assert.deepEqual(env.consoleMessages, ['warn: [dsh-workflows] remote.subagents cannot be read; the run card offers no Stop button Error: cannot get property "subagents" without inject']);
});

it('an earlier entry that keeps the workflow-run seat makes the card stand back; a registry that cannot say changes nothing', async () => {
  const withRegistry = (mod, entriesOfSlot) => ({
    ...mod,
    installRunCard(ctx, deps) {
      return mod.installRunCard(Object.assign(Object.create(ctx), { slots: { ...ctx.slots, entriesOfSlot } }), deps);
    },
  });
  const holder = { options: { key: 'workflow-run', priority: -2 }, component: () => null, inject: () => ({}) };
  // A smaller priority keeps the seat: ours would be registered but never drawn.
  env = createCardEnv({ module: withRegistry(mod(), () => [holder]), pollMs: POLL_MS });
  absent(env.entry(), 'ours is withdrawn');
  assert.deepEqual(env.consoleMessages, ['warn: [dsh-workflows] conversation.chat.node/workflow-run is held by another entry; the workflow run card stands back']);
  await env.dispose();
  env = undefined;

  // We take the seat (the previous holder is replaced by our registration): it stays ours.
  let mine = null;
  const taking = {
    ...mod(),
    installRunCard(ctx, deps) {
      const slots = {
        ...ctx.slots,
        register(options, component) { mine = { options, component }; return ctx.slots.register(options, component); },
        entriesOfSlot: () => (mine ? [mine] : [{ options: { key: 'workflow-run' }, component: () => null, inject: () => ({}) }]),
      };
      return mod().installRunCard(Object.assign(Object.create(ctx), { slots }), deps);
    },
  };
  env = createCardEnv({ module: taking, pollMs: POLL_MS });
  assert.ok(env.entry(), 'ours holds the seat');
  assert.equal(env.consoleMessages.length, 0);
  await env.dispose();
  env = undefined;

  // A registry without the answer (or one that throws) is no reason to go.
  for (const entriesOfSlot of [() => { throw new Error('no such query'); }, undefined]) {
    env = createCardEnv({ module: withRegistry(mod(), entriesOfSlot), pollMs: POLL_MS });
    assert.ok(env.entry(), 'kept when the registry cannot say');
    assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
    await env.dispose();
    env = undefined;
  }
});

// ---- the card ---------------------------------------------------------------------------------

it('a running run is expanded by default: status, name, counts, and a track where every chip sits in the column of its own phase', async () => withNow(T0 + 130000, async () => {
  await open({});
  const root = env.q('section.dwf-rc');
  assert.equal(root.getAttribute('data-run-status'), 'running');
  assert.equal(root.getAttribute('data-dwf-run'), RUN_ID);
  assert.equal(root.hasAttribute('data-open'), true, 'expanded');
  assert.equal(env.text(root.querySelector('.dwf-rc-status')), '运行中');
  assert.equal(env.text(root.querySelector('.dwf-rc-name')), 'release-notes');
  assert.equal(env.text(root.querySelector('.dwf-rc-counts')), '3 个阶段 · 1 个子智能体工作中', 'the distinct subagent at work, while there is one');
  assert.equal(root.querySelector('.dwf-rc-toggle').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(phaseRows(), [
    { name: '收集改动', count: '1/1', status: 'completed' },
    { name: '归纳主题', count: '1/1', status: 'completed' },
    { name: '撰写初稿', count: '0/1', status: 'running' },
  ]);
  // Each chip is in the column of its phase, in start order; the Script chip sits in the header.
  assert.deepEqual(columnChips(), [['改动收集'], ['主题归纳'], ['撰稿']]);
  assert.deepEqual(chips(), ['改动收集', '主题归纳', '撰稿']);
  assert.equal(env.text(scriptChip()), '脚本');
  assert.equal(env.qa('.dwf-rc-chip-wrap').length, 3, 'no other chip in the track');
  // The lines between the nodes: deeper once both ends started, flowing into the node that runs.
  assert.deepEqual(env.qa('.dwf-rc-link').map((link) => [link.hasAttribute('data-deep'), link.hasAttribute('data-flow')]), [[true, false], [true, true]]);
  // Each avatar wears its subagent's colour, a palette colour of the stylesheet (never an inline style).
  const run = mod().cardRun(NODE.data, TIMELINE);
  const tones = env.qa('.dwf-rc-chip-wrap .dwf-rc-avatar[data-tone]').map((face) => face.getAttribute('data-tone'));
  assert.deepEqual(tones, ['0', '1', '2']);
  assert.deepEqual(run.phases.flatMap((phase) => phase.members).map((member) => String(mod().cardAvatar(run, member))), tones);
  absent(env.q('.dwf-rc-avatar[style]'), 'no inline style: the colour is a stylesheet rule');
  // The face follows the status: a blink while running, the green badge once completed.
  assert.deepEqual(env.qa('.dwf-rc-chip-wrap .dwf-rc-avatar').map((face) => face.getAttribute('data-face')), ['completed', 'completed', 'running']);
  assert.equal(env.qa('.dwf-rc-badge').length, 2, 'the two settled chips wear the badge');
  assert.equal(env.qa('.dwf-rc-eye').length, 6, 'two eyes per face');
  // The tail: a spinner while running, nothing once completed; the arrow only stands by.
  assert.deepEqual(env.qa('.dwf-rc-chip-wrap').map((chip) => [Boolean(chip.querySelector('.dwf-rc-chip-state .dwf-spinner')), Boolean(chip.querySelector('.dwf-rc-chip-state svg'))]), [[false, false], [false, false], [true, false]]);
  assert.equal(env.qa('.dwf-rc-chip-go svg').length, 3);
  // Only the running chip offers Stop, in its own tail.
  assert.equal(env.qa('.dwf-rc-stop').length, 1);
  assert.equal(env.qa('.dwf-rc-stop')[0].getAttribute('aria-label'), '停止 撰稿');
  assert.equal(env.q('.dwf-rc-stop').closest('.dwf-rc-chip-wrap').getAttribute('data-stoppable'), '');
  // The track takes focus for its arrow keys and says what it is.
  const track = env.q('.dwf-rc-track');
  assert.equal(track.getAttribute('tabindex'), '0');
  assert.equal(track.getAttribute('role'), 'group');
  assert.equal(track.getAttribute('aria-label'), '工作流阶段：按左右方向键滚动');
  assert.equal(track.hasAttribute('data-fade'), false, 'nothing overflows in jsdom: no fade');

  // The timeline was asked for by the node id.
  assert.deepEqual(env.calls.map((call) => [call.route, call.query.get('runId')]), [['/api/dsh-workflows/timeline', RUN_ID]]);
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
}));

it('without timeline data (not_found) the node facts alone are shown, and nothing says error', async () => withNow(T0 + 130000, async () => {
  await open({ routes: { timeline: () => NOT_FOUND } });
  assert.equal(env.text(env.q('.dwf-rc-status')), '运行中');
  assert.deepEqual(phaseRows().map((row) => row.name), ['收集改动', '归纳主题', '撰写初稿']);
  assert.deepEqual(columnChips(), [['改动收集'], ['主题归纳'], ['撰稿']], 'each in the column of its phase, from the node alone');
  absent(env.q('.dwf-rc-alert'));
  await env.click(scriptChip());
  assert.equal(env.text(env.q('.dwf-rc-note')), '这次运行没有时间线数据。');
  await env.click(chipOf('撰稿'));
  assert.deepEqual(facts(env.q('.dwf-rc-panel')), { 所属阶段: '撰写初稿', 状态: '运行中' }, 'no start or duration without the timeline');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
}));

it('the timeline is polled while running and the poll stops when the run ends', async () => {
  let timeline = TIMELINE;
  await open({ routes: { timeline: () => ({ json: timeline }) } });
  assert.equal(env.calls.length, 1);
  assert.ok(await env.waitFor(() => env.calls.length >= 3), 'polled every interval: ' + env.calls.length);
  // The Session log catches up with the engine: the run ends, the card follows and polls once more.
  timeline = DONE_TIMELINE;
  await env.setProps({ node: DONE });
  const settled = env.calls.length;
  await env.flush(2);
  const after = env.calls.length;
  assert.ok(after >= settled, 'a last read when the run ends');
  await new Promise((resolve) => { setTimeout(resolve, 120); });
  await env.flush();
  assert.equal(env.calls.length, after, 'no more polls once the run has ended');
  assert.equal(env.q('.dwf-rc').getAttribute('data-run-status'), 'completed');
  assert.equal(env.text(env.q('.dwf-rc-status')), '已完成');
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'true', 'an untouched card stays as it was when the run ends');
  // Remounting the finished node elsewhere (no choice remembered for it) is folded: the track alone.
  await env.unmount();
  await env.mount({ node: DONE });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(phaseRows().length, 5, 'folded, the track stays');
  assert.equal(env.qa('.dwf-rc-chip-wrap').length, 0, 'and not one chip is rendered');
});

it('the timeline ending first updates the header while the node still says running', async () => {
  let timeline = TIMELINE;
  await open({ routes: { timeline: () => ({ json: timeline }) } });
  assert.equal(env.text(env.q('.dwf-rc-status')), '运行中');
  timeline = DONE_TIMELINE;
  await env.waitFor(() => env.text(env.q('.dwf-rc-status')) === '已完成');
  assert.equal(env.text(env.q('.dwf-rc-counts')), '5 个阶段 · 4 个子智能体', 'declared phases count once the timeline has them');
  assert.deepEqual(phaseRows().map((row) => row.count), ['1/1', '1/1', '1/1', '1/1', null], 'a phase that observed no member yet shows no count');
  assert.deepEqual(env.qa('.dwf-rc-link').map((link) => [link.hasAttribute('data-deep'), link.hasAttribute('data-flow')]), [[true, false], [true, false], [true, false], [true, false]], 'every line is deep once both ends started; none flows once nothing runs');
});

it('a timeline the Host does not have is not polled; a change of the node status reads it once more, and then no more', async () => {
  // Runs the model started itself are unknown to the Host's timeline: every read answers not_found.
  // (Only the timeline reads are counted: the ended run also reads its record and saved workflow.)
  const reads = () => env.calls.filter((call) => call.route === '/api/dsh-workflows/timeline').length;
  await open({ routes: { timeline: () => NOT_FOUND } });
  assert.equal(reads(), 1);
  await new Promise((resolve) => { setTimeout(resolve, 150); }); // five poll intervals
  await env.flush();
  assert.equal(reads(), 1, 'no polling while the run is running and the Host has nothing');
  // The node changes without its status changing: still nothing.
  await env.setProps({ node: { ...NODE, data: { ...NODE.data, phases: [...NODE.data.phases.slice(0, 2)] } } });
  await new Promise((resolve) => { setTimeout(resolve, 60); });
  await env.flush();
  assert.equal(reads(), 1, 'a phase list change is not a reason to look');
  // The run ends on the node: one read, and that is all.
  await env.setProps({ node: DONE });
  await env.flush();
  assert.equal(reads(), 2, 'one read when the status changes');
  await new Promise((resolve) => { setTimeout(resolve, 120); });
  await env.flush();
  assert.equal(reads(), 2, 'nothing after it');
  assert.equal(env.q('.dwf-rc').getAttribute('data-run-status'), 'completed');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('polling pauses while the document is hidden', async () => {
  await open({});
  assert.ok(await env.waitFor(() => env.calls.length >= 2));
  const document = globalThis.document;
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new globalThis.window.Event('visibilitychange'));
  await env.flush();
  const paused = env.calls.length;
  await new Promise((resolve) => { setTimeout(resolve, 100); });
  await env.flush();
  assert.equal(env.calls.length, paused, 'no polls while hidden');
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  document.dispatchEvent(new globalThis.window.Event('visibilitychange'));
  assert.ok(await env.waitFor(() => env.calls.length > paused), 'polls resume when visible again');
});

it('collapse and expand is the user choice and is remembered for the node in the session', async () => {
  await open({});
  await env.click(env.q('.dwf-rc-toggle'));
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-label'), '展开工作流运行');
  assert.equal(env.q('.dwf-rc').hasAttribute('data-open'), false);
  // Folded, the card is the track alone: the nodes stay, not one chip is rendered.
  present(env.q('.dwf-rc-body'), 'the body stays');
  assert.equal(phaseRows().length, 3, 'the track stays');
  assert.equal(env.qa('.dwf-rc-chip-wrap').length, 0, 'and no chip is rendered');
  absent(env.q('.dwf-rc-stack'));
  // The Script chip of the header still opens the log.
  await env.click(scriptChip());
  assert.equal(env.q('.dwf-rc-panel').getAttribute('aria-label'), '脚本日志');
  await env.click(env.q('.dwf-rc-panel-close'));
  absent(env.q('.dwf-rc-panel'));
  // A re-render with fresh node data keeps the choice.
  await env.setProps({ node: { ...NODE, data: { ...NODE.data } } });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(env.qa('.dwf-rc-chip-wrap').length, 0);
  // So does a remount (the virtualized flow remounts rows), even though the run is still running.
  await env.unmount();
  await env.mount({ node: NODE });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false', 'the choice outlives the mount');
  await env.click(env.q('.dwf-rc-toggle'));
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-label'), '收起工作流运行');
  assert.deepEqual(columnChips(), [['改动收集'], ['主题归纳'], ['撰稿']], 'and the chips are back under their nodes');
  // Another session's node with the same run id starts fresh: running means expanded.
  await env.unmount();
  await env.mount({ node: NODE, sessionId: 'session-other' });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'true');
  // A run first mounted after it ended is collapsed.
  await env.unmount();
  await env.mount({ node: DONE, sessionId: 'session-third' });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false');
});

it('clicking the header folds and unfolds the card; its buttons keep their own clicks, and a text selection is no click', async () => {
  await open({});
  const isOpen = () => env.q('.dwf-rc').hasAttribute('data-open');
  const fire = async (target, type, init) => {
    await harness.act(async () => { target.dispatchEvent(new globalThis.window.MouseEvent(type, { bubbles: true, cancelable: true, ...init })); });
    await env.flush();
  };
  assert.equal(isOpen(), true);
  await env.click(env.q('.dwf-rc-name'));
  assert.equal(isOpen(), false, 'a click on the name folds the card');
  await env.click(env.q('.dwf-rc-status'));
  assert.equal(isOpen(), true, 'a click on the status unfolds it');
  await env.click(scriptChip());
  assert.equal(isOpen(), true, 'the Script chip opens its panel and leaves the fold alone');
  assert.equal(env.q('.dwf-rc-panel').getAttribute('aria-label'), '脚本日志');
  await env.click(env.q('.dwf-rc-toggle'));
  assert.equal(isOpen(), false, 'one fold: the toggle handles its own click, the header does not add one');
  assert.equal(env.q('.dwf-rc-panel').getAttribute('aria-label'), '脚本日志', 'and the open panel stays');
  // A press at one spot and a release far away only selected text: that is no click.
  const head = env.q('.dwf-rc-head');
  await fire(head, 'pointerdown', { clientX: 10, clientY: 10 });
  await fire(head, 'click', { clientX: 90, clientY: 10 });
  assert.equal(isOpen(), false, 'still folded');
  await fire(head, 'pointerdown', { clientX: 10, clientY: 10 });
  await fire(head, 'click', { clientX: 12, clientY: 11 });
  assert.equal(isOpen(), true, 'a click in place unfolds');
});

it('a finished, failed, stopped and interrupted run reads 已完成 / 失败 / 已停止 / 已中断 with the matching marks', async () => {
  const variants = [
    ['completed', '已完成', 'completed'], ['failed', '失败', 'failed'], ['cancelled', '已停止', 'cancelled'], ['interrupted', '已中断', 'interrupted'],
  ];
  for (const [status, label, attribute] of variants) {
    const node = { ...DONE, data: { ...DONE.data, status, phases: [{ key: 'k', phase: '校对', members: [{ ...member(4, '审校', 'child-4', status) }] }] } };
    await open({ routes: { timeline: () => NOT_FOUND } }, { node, sessionId: 'session-' + status });
    const root = env.q('.dwf-rc');
    assert.equal(root.getAttribute('data-run-status'), attribute);
    assert.equal(env.text(root.querySelector('.dwf-rc-status')), label);
    assert.equal(env.qa('.dwf-rc-stop').length, 0, 'nothing to stop in a finished run');
    assert.equal(root.querySelector('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false', 'a run first seen finished is collapsed');
    await env.click(env.q('.dwf-rc-toggle'));
    const settled = status === 'failed' ? 'failed' : status === 'completed' ? 'completed' : 'stopped';
    assert.equal(phaseRows()[0].status, settled);
    // The lamp of the node carries the status in its column; the chip says it at its tail and on its face.
    assert.equal(env.q('.dwf-rc-col').getAttribute('data-status'), settled);
    assert.equal(env.qa('.dwf-rc-chip-state svg').length, status === 'completed' ? 0 : 1, 'a settled chip wears the red cross, unless it completed');
    assert.equal(env.qa('.dwf-rc-badge').length, status === 'completed' ? 1 : 0, 'the green badge of a completion');
    assert.equal(env.q('.dwf-rc-chip-wrap .dwf-rc-avatar').getAttribute('data-face'), status === 'completed' ? 'completed' : 'failed', 'crossed eyes for a failure or a stop');
    assert.equal(env.qa('.dwf-rc-stack').length, 1, 'expanded again');
    await env.dispose();
    env = undefined;
  }
});

it('the phase node is no control: clicking it changes nothing, and Escape only closes an open detail', async () => {
  await open({});
  const nodes = env.qa('.dwf-rc-node');
  assert.equal(nodes.length, 3);
  for (const node of nodes) {
    assert.equal(node.tagName, 'DIV', 'not a button');
    absent(node.closest('button'), 'and not inside one');
    assert.equal(node.hasAttribute('role'), false);
    assert.equal(node.hasAttribute('tabindex'), false);
    assert.equal(node.hasAttribute('aria-pressed'), false);
    assert.equal(node.getAttribute('title'), env.text(node.querySelector('.dwf-rc-phase-name')), 'the full name is its tooltip');
  }
  const before = JSON.stringify(columnChips());
  for (const node of nodes) await env.click(node);
  assert.equal(JSON.stringify(columnChips()), before, 'every chip is still where it was');
  assert.equal(env.q('.dwf-rc').hasAttribute('data-open'), true, 'and the card is still open');
  assert.equal(env.qa('.dwf-rc-track button').length, 4, 'the track holds no button but its three chips and the one Stop');
  absent(env.q('.dwf-rc-panel'));
  // Escape closes an open detail; with none open it does nothing.
  await env.click(chipOf('撰稿'));
  assert.equal(env.qa('.dwf-rc-panel').length, 1);
  await env.press(env.q('.dwf-rc'), 'Escape');
  absent(env.q('.dwf-rc-panel'));
  await env.press(env.q('.dwf-rc'), 'Escape');
  assert.equal(env.q('.dwf-rc').hasAttribute('data-open'), true);
  assert.deepEqual(chips(), ['改动收集', '主题归纳', '撰稿']);
});

it('Stop is only ever in the tail of a running chip with a session; a failed or stopped chip wears the red cross and no Stop', async () => {
  const MIXED = { ...NODE, data: { name: 'mixed', status: 'running', phases: [{ key: 'value:4:实现改造', phase: '实现改造', members: [
    member(1, '失败者', 'child-a', 'failed'), member(2, '被停者', 'child-b', 'cancelled'), member(3, '跑着', 'child-c', 'running'), member(4, '没会话', undefined, 'running'),
  ] }] } };
  await open({ routes: { timeline: () => NOT_FOUND } });
  await env.setProps({ node: MIXED });
  // status | stoppable | a Stop button | a cross at the tail | the face | the green badge
  assert.deepEqual(env.qa('.dwf-rc-chip-wrap').map((wrap) => [
    wrap.getAttribute('data-status'), wrap.hasAttribute('data-stoppable'), Boolean(wrap.querySelector('.dwf-rc-stop')),
    Boolean(wrap.querySelector('.dwf-rc-chip-state svg')), wrap.querySelector('.dwf-rc-avatar').getAttribute('data-face'), Boolean(wrap.querySelector('.dwf-rc-badge')),
  ]), [
    ['failed', false, false, true, 'failed', false],
    ['cancelled', false, false, true, 'failed', false],
    ['running', true, true, false, 'running', false],
    ['running', false, false, false, 'running', false],
  ]);
  absent(env.q('.dwf-rc-stop').closest('.dwf-rc-chip'), 'the Stop button sits beside the chip button: stopping is not opening the detail');
  assert.deepEqual(phaseRows(), [{ name: '实现改造', count: '2/4', status: 'failed' }], 'a failed member fails its phase whatever else it holds');
  assert.equal(env.text(env.q('.dwf-rc-counts')), '1 个阶段 · 2 个子智能体工作中');
  // The stylesheet shows Stop only while its chip is hovered (or the button is focused), where it
  // takes the tail over from the arrow; the cross of a settled chip never meets a Stop.
  const { css } = splitSection(sectionSource());
  assert.match(css, /@media \(hover:hover\)\{\.dwf-rc-stop\{opacity:0;pointer-events:none\}\.dwf-rc-chip-wrap:hover \.dwf-rc-stop,\.dwf-rc-stop:focus-visible\{opacity:1;pointer-events:auto\}/);
  assert.match(css, /\.dwf-rc-chip-wrap\[data-stoppable\]:hover \.dwf-rc-chip-go\{opacity:0\}/);
  assert.match(css, /@media \(hover:hover\)\{\.dwf-rc-chip-wrap:hover\{border-color:var\(--dsw-alias-border-l2\);background:var\(--dsw-alias-interactive-bg-hover\)\}\}/, 'a hovered chip changes its ground');
  assert.match(css, /\.dwf-rc-chip-wrap:hover \.dwf-rc-chip-go\{opacity:1\}/, 'and shows the arrow');
});

it('a phase with more than six chips keeps five in view (running first, then failed) and folds the rest into "还有 N 个"; one click unfolds it in place', async () => {
  assert.deepEqual([mod().CARD_PINNED, mod().CARD_FOLD_FROM, mod().CARD_STEP], [5, 7, 192], 'five pinned, folding from the seventh chip, columns 168 wide and 24 apart');
  const crowd = { ...NODE, data: { name: 'crowd', status: 'running', phases: [
    { key: 'value:4:收集改动', phase: '收集改动', members: [member(1, '改动收集', 'child-1')] },
    { key: 'value:4:实现改造', phase: '实现改造', members: [
      member(2, '完成A', 'crowd-2'), member(3, '完成B', 'crowd-3'), member(4, '完成C', 'crowd-4'), member(5, '失败D', 'crowd-5', 'failed'),
      member(6, '运行E', 'crowd-6', 'running'), member(7, '运行F', 'crowd-7', 'running'), member(8, '完成G', 'crowd-8'), member(9, '完成H', 'crowd-9'), member(10, '完成I', 'crowd-10'),
    ] },
  ] } };
  await open({ routes: { timeline: () => NOT_FOUND } });
  await env.setProps({ node: crowd });
  const [first, second] = env.qa('.dwf-rc-col');
  assert.deepEqual(env.qa('.dwf-rc-chip-name', first).map((name) => name.textContent), ['改动收集'], 'a phase under the limit shows all its chips');
  absent(env.q('.dwf-rc-more', first));
  assert.deepEqual(env.qa('.dwf-rc-chip-name', second).map((name) => name.textContent), ['运行E', '运行F', '失败D', '完成A', '完成B'], 'five pinned: running first, then failed, the rest in start order');
  const more = env.q('.dwf-rc-more', second);
  assert.equal(env.text(more), '还有 4 个');
  assert.deepEqual(env.qa('.dwf-rc-more-faces .dwf-rc-avatar', more).map((face) => face.getAttribute('data-tone')), ['8', '7', '3'], 'three stacked faces of the folded chips, the first of them on top');
  assert.equal(env.text(env.q('.dwf-rc-counts')), '2 个阶段 · 2 个子智能体工作中');
  // One click unfolds the whole phase in place, in start order, and it stays that way.
  await env.click(more);
  absent(env.q('.dwf-rc-more'));
  assert.deepEqual(env.qa('.dwf-rc-chip-name', second).map((name) => name.textContent), ['完成A', '完成B', '完成C', '失败D', '运行E', '运行F', '完成G', '完成H', '完成I']);
  await env.setProps({ node: { ...crowd, data: { ...crowd.data } } });
  assert.equal(env.qa('.dwf-rc-chip-name', second).length, 9, 'still unfolded after a re-render');
  // A chip that was folded away opens its detail like any other.
  await env.click(chipOf('完成I'));
  assert.equal(env.q('.dwf-rc-panel').getAttribute('aria-label'), '完成I 的详情');
  // English counts too ("4 more"). Six chips still make a whole column: the seventh is what folds
  // two away. A remount starts folded.
  env.setLang('en');
  await env.unmount();
  await env.mount({ node: crowd, sessionId: 'session-crowd' });
  assert.equal(env.text(env.q('.dwf-rc-more')), '4 more');
  const lineUp = (count, tag) => ({ ...crowd, key: 'workflow-run|run-' + tag, id: 'run-' + tag, data: { ...crowd.data, phases: [
    { key: 'value:4:实现改造', phase: '实现改造', members: Array.from({ length: count }, (_, index) => member(index + 1, '成员' + (index + 1), tag + '-' + index, index === count - 1 ? 'running' : 'completed')) },
  ] } });
  await env.unmount();
  await env.mount({ node: lineUp(6, 'six'), sessionId: 'session-six' });
  absent(env.q('.dwf-rc-more'), 'six chips are all shown');
  assert.equal(env.qa('.dwf-rc-chip-wrap').length, 6);
  await env.unmount();
  await env.mount({ node: lineUp(7, 'seven'), sessionId: 'session-seven' });
  assert.equal(env.text(env.q('.dwf-rc-more')), '2 more');
  assert.equal(env.qa('.dwf-rc-chip-wrap').length, 5, 'five pinned');
  env.setLang('zh');
  assert.equal(env.text(env.q('.dwf-rc-more')), '还有 2 个');
});

it('the header counts distinct subagents (the same one in two phases is one) and says how many are working while some run', async () => {
  const twice = { ...NODE, id: 'run-twice', key: 'workflow-run|run-twice', data: { name: 'twice', status: 'running', phases: [
    { key: 'value:4:收集改动', phase: '收集改动', members: [member(1, '收集员', 'child-1'), member(2, '审校', 'child-2', 'running')] },
    { key: 'value:4:归纳主题', phase: '归纳主题', members: [member(3, '撰稿', 'child-3'), member(4, '审校', 'child-2', 'running')] },
  ] } };
  await open({ routes: { timeline: () => NOT_FOUND } });
  await env.setProps({ node: twice });
  assert.equal(env.text(env.q('.dwf-rc-counts')), '2 个阶段 · 1 个子智能体工作中', '审校 runs in two phases, and is one subagent at work');
  assert.deepEqual(columnChips(), [['收集员', '审校'], ['撰稿', '审校']]);
  assert.deepEqual(env.qa('.dwf-rc-chip-wrap .dwf-rc-avatar').map((face) => face.getAttribute('data-tone')), ['0', '1', '2', '1'], 'the same subagent wears the same colour in both columns');
  // Nobody at work: the distinct total.
  const settled = { ...twice, data: { ...twice.data, status: 'completed', phases: twice.data.phases.map((phase) => ({ ...phase, members: phase.members.map((item) => ({ ...item, status: 'completed' })) })) } };
  await env.setProps({ node: settled });
  assert.equal(env.text(env.q('.dwf-rc-counts')), '2 个阶段 · 3 个子智能体');
  // The English plural follows the number at work.
  env.setLang('en');
  assert.equal(env.text(env.q('.dwf-rc-counts')), '2 phases · 3 subagents');
  const atWork = (running) => ({ ...twice, data: { ...twice.data, phases: [
    { key: 'value:4:收集改动', phase: '收集改动', members: [member(1, '收集员', 'child-1')] },
    { key: 'value:4:归纳主题', phase: '归纳主题', members: running.map((seq, index) => member(seq, '跑' + index, 'child-' + seq, 'running')) },
  ] } });
  await env.setProps({ node: atWork([2]) });
  assert.equal(env.text(env.q('.dwf-rc-counts')), '2 phases · 1 subagent working');
  await env.setProps({ node: atWork([2, 3]) });
  assert.equal(env.text(env.q('.dwf-rc-counts')), '2 phases · 2 subagents working');
});

it('a chip opens a detail: phase, status, start and duration from the timeline, and Open session', async () => withNow(T0 + 130000, async () => {
  await open({ sessions: { projectionsBySession: { 'child-3': { values: { subagent: { mode: 'continuable' } } } } } });
  await env.click(chipOf('撰稿'));
  const panel = env.q('.dwf-rc-panel');
  assert.equal(panel.getAttribute('aria-label'), '撰稿 的详情');
  assert.deepEqual(facts(panel), { 所属阶段: '撰写初稿', 状态: '运行中', 开始时间: stampOf(at(96)), 耗时: '已运行 0:34' });
  // The chip of the open detail is the selected one, and the detail shows the same face.
  assert.equal(chipOf('撰稿').getAttribute('aria-pressed'), 'true');
  assert.equal(chipOf('撰稿').closest('.dwf-rc-chip-wrap').hasAttribute('data-selected'), true);
  assert.equal(panel.querySelector('.dwf-rc-avatar').getAttribute('data-tone'), chipOf('撰稿').querySelector('.dwf-rc-avatar').getAttribute('data-tone'));
  await env.click(env.button('打开会话', panel));
  assert.deepEqual(env.openCalls, [{ parentSessionId: 'session-parent', childSessionId: 'child-3', mode: 'continuable' }], 'the official address: parent, child, and the subagent mode');
  absent(env.q('.dwf-rc-alert'));
  // A finished member shows how long it took; the address falls back to the unknown mode.
  await env.click(chipOf('改动收集'));
  assert.deepEqual(facts(env.q('.dwf-rc-panel')), { 所属阶段: '收集改动', 状态: '已完成', 开始时间: stampOf(at(1)), 耗时: '0:37' });
  await env.click(env.button('打开会话', env.q('.dwf-rc-panel')));
  assert.equal(env.openCalls[1].mode, 'unknown');
  // Clicking the chip again closes the detail.
  await env.click(chipOf('改动收集'));
  absent(env.q('.dwf-rc-panel'));
}));

it('Open session is offered with a child id, shown as the id without the service, and its failure is said', async () => {
  await open({ uiWorkspace: 'throw' });
  await env.click(chipOf('撰稿'));
  await env.click(env.button('打开会话', env.q('.dwf-rc-panel')));
  assert.equal(env.openCalls.length, 1, 'the service was asked');
  assert.equal(env.text(env.q('.dwf-rc-alert')), '打不开会话：uiWorkspace rejected the address');
  await env.dispose();
  env = undefined;
  await open({ uiWorkspace: 'missing' });
  await env.click(chipOf('撰稿'));
  absent(env.button('打开会话', env.q('.dwf-rc-panel')), 'no link without the service');
  assert.equal(env.text(env.q('.dwf-rc-panel .dwf-rc-note')), '会话 child-3');
  // The service arriving later turns the id into the link (on the card's next render, here the poll).
  env.setService('uiWorkspace', { openSession() {} });
  assert.ok(await env.waitFor(() => env.button('打开会话', env.q('.dwf-rc-panel')) !== undefined), 'the link appears with the service');
  absent(env.q('.dwf-rc-panel .dwf-rc-note'));
});

it('Stop asks the Harness once, retries a failed stop once, and explains a stop that fails twice', async () => {
  let attempts = 0;
  await open({});
  await env.click(env.q('.dwf-rc-stop'));
  assert.deepEqual(env.interrupts, ['child-3'], 'interruptByUser with the child session id, once');
  absent(env.q('.dwf-rc-alert'));
  assert.equal(env.q('.dwf-rc-stop').disabled, false, 'the button is free again');
  await env.dispose();
  env = undefined;

  attempts = 0;
  await open({ remote: { subagents: { interruptByUser: async () => { attempts += 1; if (attempts === 1) throw new Error('connection reset'); return { accepted: true }; } } } });
  await env.click(env.q('.dwf-rc-stop'));
  assert.equal(attempts, 2, 'a failed stop is retried once');
  absent(env.q('.dwf-rc-alert'), 'and the retry succeeded, so nothing is reported');
  assert.equal(env.q('.dwf-rc-stop').disabled, false);
  await env.dispose();
  env = undefined;

  attempts = 0;
  await open({ remote: { subagents: { interruptByUser: async (childId) => { attempts += 1; return { accepted: false, error: { message: 'child ' + childId + ' is not running' } }; } } } });
  await env.click(env.q('.dwf-rc-stop'));
  assert.equal(attempts, 2);
  assert.equal(env.text(env.q('.dwf-rc-alert-text')), '停止 撰稿 失败：child child-3 is not running');
  assert.equal(env.q('.dwf-rc-alert').getAttribute('role'), 'alert');
  // The message stays until it is dismissed, or the member settles.
  await env.click(env.q('.dwf-rc-alert .dwf-rc-panel-close'));
  absent(env.q('.dwf-rc-alert'));
  await env.dispose();
  env = undefined;

  await open({ remote: { subagents: { interruptByUser: async () => { throw new Error('nope'); } } } });
  await env.click(env.q('.dwf-rc-stop'));
  assert.equal(env.text(env.q('.dwf-rc-alert-text')), '停止 撰稿 失败：nope');
  await env.setProps({ node: DONE });
  absent(env.q('.dwf-rc-alert'), 'a settled member drops its failure message');
});

it('without the remote service there is no Stop; it appears when the service does', async () => {
  await open({ remote: 'missing' });
  assert.equal(env.qa('.dwf-rc-stop').length, 0);
  await env.click(chipOf('撰稿'));
  absent(env.button('停止', env.q('.dwf-rc-panel')));
  env.setService('remote', { subagents: { interruptByUser: async () => ({ accepted: true }) } });
  await env.flush();
  assert.equal(env.qa('.dwf-rc-stop').length, 1, 'the card re-renders with the service');
  assert.ok(env.button('停止', env.q('.dwf-rc-panel')));
  env.setService('remote', undefined);
  await env.flush();
  assert.equal(env.qa('.dwf-rc-stop').length, 0);
});

it('older Hosts are stopped through interruptByParent', async () => {
  const seen = [];
  await open({ remote: { subagents: { interruptByParent: async (...args) => { seen.push(args); return { ok: true }; } } } });
  await env.click(env.q('.dwf-rc-stop'));
  await env.flush();
  assert.deepEqual(seen, [['child-3', 'session-parent', 'continuable']]);
  absent(env.q('.dwf-rc-alert'));
});

it('the script chip shows the run log, the run times, and the saved workflow source when its name resolves', async () => withNow(T0 + 130000, async () => {
  const script = "// release-notes\nphase('收集改动');\nlog('done');";
  await open({ routes: { timeline: () => ({ json: TIMELINE }), get: (call) => (call.query.get('name') === 'release-notes' ? { json: { name: 'release-notes', scope: 'project', path: 'x', description: '', args: {}, updatedAt: at(0), valid: true, warnings: [], shadowed: false, script } } : { status: 404, json: { error: { code: 'not_found', message: 'no such workflow' } } }) } });
  assert.equal(env.calls.length, 1, 'the script is not read before the panel opens');
  await env.click(scriptChip());
  const panel = env.q('.dwf-rc-panel');
  assert.equal(panel.getAttribute('aria-label'), '脚本日志');
  assert.deepEqual(facts(panel), { 开始时间: stampOf(at(0)), 耗时: '已运行 2:10' });
  assert.deepEqual(env.qa('.dwf-rc-log li').map((line) => line.textContent), [clockOf(at(1)) + '收集到的改动 12 条', clockOf(at(96)) + '开始撰写初稿']);
  const read = env.calls.find((call) => call.route === '/api/dsh-workflows/get');
  assert.deepEqual([read.query.get('cwd'), read.query.get('name'), read.query.get('scope')], ['D:/Work_Project/demo', 'release-notes', null], 'the saved workflow is read for the session cwd');
  assert.equal(env.text(env.q('.dwf-rc-source-head .dwf-rc-panel-title')), '已保存的工作流：release-notes');
  assert.ok(env.text(env.q('.dwf-rc-source-head')).includes('3 行'));
  absent(env.q('.dwf-rc-source'), 'the source waits to be asked for');
  await env.click(env.button('查看脚本原文'));
  assert.equal(env.text(env.q('.dwf-rc-source')), script);
  await env.click(env.button('收起脚本原文'));
  absent(env.q('.dwf-rc-source'));
  await env.click(env.q('.dwf-rc-panel-close'));
  absent(env.q('.dwf-rc-panel'));
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
}));

it('the saved workflow is read for the Session folder: the owner prop cwd, else what the Session list knows', async () => {
  const script = "// a\nlog('x');";
  const get = (call) => (call.query.get('name') === 'release-notes' ? { json: { script } } : NOT_FOUND);
  const routes = { timeline: () => ({ json: TIMELINE }), get };
  await open({ routes }, { cwd: undefined, sessionId: 'session-shop' });
  await env.click(scriptChip());
  await env.flush();
  assert.equal(env.calls.filter((call) => call.route === '/api/dsh-workflows/get').length, 0, 'nothing is read while no folder is known');
  assert.equal(env.qa('.dwf-rc-log li').length, 2, 'the log still shows');
  absent(env.q('.dwf-rc-source-head'));
  absent(env.q('.dwf-rc-error'));
  // The Session list carries the Session's cwd (session-controller's byId[id].cwd): the read starts.
  env.setSessions({ byId: { 'session-shop': { id: 'session-shop', title: 'Shop', cwd: 'D:/Work_Project/shop' } } });
  assert.ok(await env.waitFor(() => env.text(env.q('.dwf-rc-source-head')) !== null), 'the saved workflow is found through the Session folder');
  let read = env.calls.filter((call) => call.route === '/api/dsh-workflows/get').pop();
  assert.equal(read.query.get('cwd'), 'D:/Work_Project/shop');
  await env.dispose();
  env = undefined;

  // The owner prop is used as is when the Chat flow passes it.
  await open({ routes }, { cwd: 'D:/Work_Project/demo', sessionId: 'session-shop' });
  await env.click(scriptChip());
  await env.waitFor(() => env.text(env.q('.dwf-rc-source-head')) !== null);
  read = env.calls.filter((call) => call.route === '/api/dsh-workflows/get').pop();
  assert.equal(read.query.get('cwd'), 'D:/Work_Project/demo');
});

it('an empty log, a missing saved workflow, a failed timeline and a failed script read are each said plainly', async () => {
  let timeline = { ...TIMELINE, log: [] };
  await open({
    routes: {
      timeline: () => ({ json: timeline }),
      get: () => ({ status: 404, json: { error: { code: 'not_found', message: 'no such workflow' } } }),
    },
  });
  await env.click(scriptChip());
  assert.equal(env.text(env.q('.dwf-rc-panel .dwf-rc-note')), '脚本还没有输出。');
  absent(env.q('.dwf-rc-source-head'), 'nothing about a source the Host does not have');
  timeline = TIMELINE;
  await env.waitFor(() => env.qa('.dwf-rc-log li').length === 2);
  await env.dispose();
  env = undefined;

  await open({ routes: { timeline: () => ({ status: 503, json: { error: { code: 'unavailable', message: 'timeline store is rebuilding' } } }) } });
  await env.click(scriptChip());
  assert.equal(env.text(env.q('.dwf-rc-error')), '时间线加载失败：timeline store is rebuilding重试');
  await env.setRoute('timeline', () => ({ json: TIMELINE }));
  await env.click(env.button('重试', env.q('.dwf-rc-error')));
  await env.waitFor(() => env.qa('.dwf-rc-log li').length === 2);
  absent(env.q('.dwf-rc-error'));
  await env.dispose();
  env = undefined;

  await open({ routes: { timeline: () => ({ json: TIMELINE }), get: () => ({ status: 500, json: { error: { code: 'internal', message: 'EACCES: permission denied' } } }) } });
  await env.click(scriptChip());
  assert.equal(env.text(env.q('.dwf-rc-error')), '脚本原文加载失败：EACCES: permission denied重试');
});

it('a run with no subagent yet says so and counts nothing, and a node without data draws nothing', async () => {
  const fresh = { ...NODE, data: { name: 'fresh', status: 'running', phases: [] } };
  await open({ routes: { timeline: () => ({ json: { runId: RUN_ID, name: 'fresh', status: 'running', startedAt: at(0), phases: [], agents: [], log: [] } }) } });
  await env.setProps({ node: fresh });
  assert.equal(env.text(env.q('.dwf-rc-counts')), '0 个阶段 · 0 个子智能体', 'nobody at work: the total, and no "working"');
  assert.equal(env.text(env.q('.dwf-rc-empty')), '还没有子智能体启动。');
  assert.equal(env.qa('.dwf-rc-chip-wrap').length, 0, 'no chip, not even the Script one: that is in the header');
  assert.equal(env.text(scriptChip()), '脚本');
  await env.setProps({ node: { ...NODE, data: null } });
  absent(env.q('.dwf-rc'));
  await env.setProps({ node: null });
  absent(env.q('.dwf-rc'));
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('a run with many phases or long names keeps every phase in its own column and truncates by CSS, never by data', async () => {
  const phases = Array.from({ length: 9 }, (_, index) => ({ key: 'value:' + index, phase: '第' + (index + 1) + '阶段：一个很长很长很长的阶段名字', members: [member(index + 1, '子智能体' + (index + 1), 'child-' + (index + 1), index === 8 ? 'running' : 'completed')] }));
  await open({ routes: { timeline: () => NOT_FOUND } });
  await env.setProps({ node: { ...NODE, data: { name: 'big', status: 'running', phases } } });
  assert.equal(env.text(env.q('.dwf-rc-counts')), '9 个阶段 · 1 个子智能体工作中');
  assert.equal(phaseRows().length, 9);
  assert.equal(phaseRows()[8].name, '第9阶段：一个很长很长很长的阶段名字');
  assert.deepEqual(columnChips(), phases.map((_, index) => ['子智能体' + (index + 1)]), 'one column per phase, each with its own chip under it');
  // Eight lines: deep, and the one into the running node flows.
  assert.deepEqual(env.qa('.dwf-rc-link').map((link) => [link.hasAttribute('data-deep'), link.hasAttribute('data-flow')]), Array.from({ length: 8 }, (_, index) => [true, index === 7]));
});

it('the arrow keys scroll the track by one column, the column that runs is brought into view when it changes, and the sides that overflow fade', async () => {
  // Nine columns of 192 (168 wide, 24 apart) in a view 600 wide.
  const phases = (running) => Array.from({ length: 9 }, (_, index) => ({ key: 'value:' + index, phase: '第' + (index + 1) + '阶段', members: index <= running ? [member(index + 1, '子智能体' + (index + 1), 'child-' + (index + 1), index === running ? 'running' : 'completed')] : [] }));
  await open({ routes: { timeline: () => NOT_FOUND } });
  await env.setProps({ node: { ...NODE, data: { name: 'wide', status: 'running', phases: phases(-1) } } });
  const track = env.q('.dwf-rc-track');
  const calls = [];
  const view = { scroll: 0 };
  Object.defineProperty(track, 'scrollLeft', { get: () => view.scroll, set: (value) => { view.scroll = value; }, configurable: true });
  Object.defineProperty(track, 'clientWidth', { get: () => 600, configurable: true });
  Object.defineProperty(track, 'scrollWidth', { get: () => 9 * 192, configurable: true });
  track.getBoundingClientRect = () => ({ left: 100, width: 600 });
  env.qa('.dwf-rc-col').forEach((column, index) => {
    column.getBoundingClientRect = () => ({ left: 100 + index * 192 - view.scroll, width: 168 });
    column.scrollIntoView = () => calls.push(['intoView']);
  });
  track.scrollBy = (options) => calls.push(['by', options.left, options.behavior]);
  track.scrollTo = (options) => { calls.push(['to', options.left, options.behavior]); view.scroll = options.left; };
  const key = async (k) => {
    const event = new globalThis.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    await harness.act(async () => { track.dispatchEvent(event); });
    await env.flush();
    return event.defaultPrevented;
  };
  // Left and right move by one column and never move the page; other keys are not the track's.
  assert.equal(await key('ArrowRight'), true);
  assert.equal(await key('ArrowLeft'), true);
  assert.equal(await key('ArrowDown'), false);
  assert.equal(await key('a'), false);
  assert.deepEqual(calls, [['by', 192, 'smooth'], ['by', -192, 'smooth']], 'one column each: 168 wide, 24 apart');
  // The sides that overflow fade: the right one at the start, both in the middle, the left one at the end.
  const scroll = async (to) => {
    view.scroll = to;
    await harness.act(async () => { track.dispatchEvent(new globalThis.window.Event('scroll')); });
    await env.flush();
  };
  await scroll(0);
  assert.equal(track.getAttribute('data-fade'), 'right');
  await scroll(336);
  assert.equal(track.getAttribute('data-fade'), 'left right');
  await scroll(9 * 192 - 600);
  assert.equal(track.getAttribute('data-fade'), 'left');
  // The column that runs is scrolled into view whenever that changes, and only the track moves.
  await scroll(0);
  await env.setProps({ node: { ...NODE, data: { name: 'wide', status: 'running', phases: phases(4) } } });
  assert.deepEqual(calls.slice(2), [['to', 336, 'smooth']], 'the fifth column (at 768..936 of the track) to the right edge of the view');
  await env.setProps({ node: { ...NODE, data: { name: 'wide', status: 'running', phases: phases(0) } } });
  assert.deepEqual(calls.slice(3), [['to', 0, 'smooth']], 'back to the first column when that is the one that runs');
  // The same running column, re-rendered, is left alone.
  await env.setProps({ node: { ...NODE, data: { name: 'wide', status: 'running', phases: phases(0).map((phase) => ({ ...phase })) } } });
  assert.equal(calls.length, 4);
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('switching the UI language re-renders the card in English', async () => {
  await open({});
  await env.click(chipOf('撰稿'));
  env.setLang('en');
  assert.equal(env.text(env.q('.dwf-rc-status')), 'Running');
  assert.equal(env.text(env.q('.dwf-rc-counts')), '3 phases · 1 subagent working');
  assert.deepEqual(chips(), ['改动收集', '主题归纳', '撰稿']);
  assert.equal(env.text(scriptChip()), 'Script');
  assert.equal(env.q('.dwf-rc-track').getAttribute('aria-label'), 'Workflow phases: press the left and right arrow keys to scroll');
  assert.equal(env.q('.dwf-rc-stop').getAttribute('aria-label'), 'Stop 撰稿');
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-label'), 'Collapse the workflow run');
  const english = facts(env.q('.dwf-rc-panel'));
  assert.deepEqual([english.Phase, english.Status], ['撰写初稿', 'Running']);
  assert.match(english.Started, /Dec 1, 2026/, 'the start time formats with the UI locale');
  assert.match(english.Duration, /^Running for \d/);
  env.setLang('zh');
  assert.equal(env.text(env.q('.dwf-rc-status')), '运行中');
});

it('an untitled member and an unassigned phase get plain words', async () => {
  await open({ routes: { timeline: () => NOT_FOUND } });
  await env.setProps({ node: { ...NODE, data: { name: 'loose', status: 'running', phases: [{ key: 'missing', phase: null, members: [{ seq: 1, label: '', childId: 'child-9', status: 'running' }] }] } } });
  assert.deepEqual(phaseRows().map((row) => row.name), ['未分阶段']);
  assert.deepEqual(chips(), ['未命名子智能体']);
  assert.equal(env.text(env.q('.dwf-rc-counts')), '1 个阶段 · 1 个子智能体工作中');
  await env.click(chipOf('未命名子智能体'));
  assert.equal(env.q('.dwf-rc-panel').getAttribute('aria-label'), '未命名子智能体 的详情');
  assert.equal(facts(env.q('.dwf-rc-panel')).所属阶段, '未分阶段');
});

// ---- CONTRACT §9.4: the run's Stop, the figure row, and 再次运行 / 在对话里修订 ---------------------

const SAVED = {
  name: 'release-notes', scope: 'project', path: 'D:/Work_Project/demo/.dsh/workflows/release-notes.dwf.js', description: 'Draft notes',
  whenToUse: undefined, updatedAt: at(0), valid: true, warnings: [], shadowed: false, script: "// release-notes\nlog('done');",
  args: { version: { type: 'string', required: true, description: 'What to release' }, rounds: { type: 'number', required: false, default: 2 }, strict: { type: 'boolean', required: false } },
};
const RECORD = { id: 'rec-9', runId: RUN_ID, jobId: 'job-9', name: 'release-notes', scope: 'project', args: { version: '1.2.0', rounds: 3, extra: 'x' }, sessionId: 's-old', cwd: 'D:/Work_Project/demo', startedAt: at(0), endedAt: at(240), status: 'completed' };
const OTHER = { id: 'rec-8', runId: 'run-other', name: 'release-notes', scope: 'project', args: { version: '0.9.0' }, sessionId: 's-8', cwd: 'D:/Work_Project/demo', startedAt: at(0), status: 'failed' };
const NO_WORKFLOW = { status: 404, json: { error: { code: 'not_found', message: 'no such workflow' } } };
const doneRoutes = (extra = {}) => ({ timeline: () => ({ json: DONE_TIMELINE }), get: () => ({ json: SAVED }), runs: () => ({ json: { items: [RECORD, OTHER] } }), ...extra });
const openDone = async (routes, node = DONE, props, envOptions = {}) => { env = createCardEnv({ module: mod(), pollMs: POLL_MS, routes, ...envOptions }); await env.mount({ node, ...props }); return env; };
const figures = () => env.qa('.dwf-rc-fig', env.q('.dwf-rc')).map((fig) => [env.text(fig.querySelector('.dwf-rc-fig-label')), env.text(fig.querySelector('.dwf-rc-fig-value'))]);
const runStop = () => env.q('.dwf-rc-head .dwf-rc-runstop');
const acts = () => env.qa('.dwf-rc-acts button', env.q('.dwf-rc')).map((button) => button.textContent);
const post = (route) => env.calls.filter((call) => call.route === '/api/dsh-workflows/' + route && call.method === 'POST');
// The card env has no typing helpers: change a field and submit a form the way the page's harness does.
async function type(element, value) {
  const win = globalThis.window;
  const prototype = element instanceof win.HTMLTextAreaElement ? win.HTMLTextAreaElement.prototype
    : element instanceof win.HTMLSelectElement ? win.HTMLSelectElement.prototype : win.HTMLInputElement.prototype;
  await harness.act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
    element.dispatchEvent(new win.Event(element instanceof win.HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  await env.flush();
}
async function submit(form) {
  await harness.act(async () => { form.dispatchEvent(new globalThis.window.Event('submit', { bubbles: true, cancelable: true })); });
  await env.flush();
}
const field = (name) => env.q('[data-arg="' + name + '"]');

it('cardSpan reads like a figure: seconds, then minutes and seconds, then hours and minutes; junk is nothing', () => {
  assert.equal(mod().cardSpan(12000), '12s');
  assert.equal(mod().cardSpan(59000), '59s');
  assert.equal(mod().cardSpan(252000), '4m 12s');
  assert.equal(mod().cardSpan(240000), '4m 0s');
  assert.equal(mod().cardSpan(7325000), '2h 2m', 'rounded to the second, no odd minutes lost');
  assert.equal(mod().cardSpan(0), '0s');
  assert.equal(mod().cardSpan(-5), '');
  assert.equal(mod().cardSpan(NaN), '');
  assert.equal(mod().cardSpan(Infinity), '');
  // The record of this run: by runId, else by the record's own id; junk is no record.
  assert.equal(mod().cardFigures(mod().cardRun(DONE.data, DONE_TIMELINE), true).duration, '4m 0s');
  assert.deepEqual([mod().cardFigures(mod().cardRun(DONE.data, DONE_TIMELINE), true).agents, mod().cardFigures(mod().cardRun(DONE.data, DONE_TIMELINE), true).phases], ['4', '5']);
  assert.deepEqual(Object.values(mod().cardFigures(mod().cardRun(DONE.data, null), false)), ['\u2014', '\u2014', '\u2014'], 'no timeline: all dashes, never a zero');
  assert.equal(mod().cardRecord([OTHER, RECORD], RUN_ID), RECORD);
  assert.equal(mod().cardRecord([OTHER], 'run-other'), OTHER);
  assert.equal(mod().cardRecord([{ id: 'legacy' }], 'legacy').id, 'legacy');
  assert.equal(mod().cardRecord([OTHER, RECORD], 'run-nobody'), null);
  assert.equal(mod().cardRecord('junk', RUN_ID), null);
  assert.equal(mod().cardRecord([RECORD], ''), null);
});

it('an ended run shows the figure row under the header: duration, distinct subagents, phases; a running one does not', async () => {
  await open({});
  absent(env.q('.dwf-rc-figure'), 'no figure row while the run is live');
  // The Host settles the run first: the row appears with it, read off the timeline.
  let timeline = DONE_TIMELINE;
  env.setRoute('timeline', () => ({ json: timeline }));
  await env.waitFor(() => env.text(env.q('.dwf-rc-status')) === '已完成');
  assert.deepEqual(figures(), [['耗时', '4m 0s'], ['子智能体', '4'], ['阶段', '5']]);
  // It sits right under the header, outside the folded body: a folded card keeps it.
  assert.equal(env.q('.dwf-rc-figure').previousElementSibling.className, 'dwf-rc-head');
  assert.equal(env.q('.dwf-rc-figure').parentElement.className, 'dwf-rc');
  // A timeline that lacks an end time: the duration is the dash, the counts stand.
  await env.dispose();
  env = undefined;
  await open({ routes: { timeline: () => ({ json: { ...DONE_TIMELINE, endedAt: undefined } }) } });
  await env.setProps({ node: DONE });
  await env.waitFor(() => env.q('.dwf-rc-figure') !== null);
  assert.deepEqual(figures(), [['耗时', '\u2014'], ['子智能体', '4'], ['阶段', '5']]);
  // English too.
  env.setLang('en');
  assert.deepEqual(figures(), [['Duration', '\u2014'], ['Subagents', '4'], ['Phases', '5']]);
});

it('without a timeline (not_found) the figure row is all dashes, for completed, failed, stopped and interrupted alike; it is read once', async () => {
  for (const status of ['completed', 'failed', 'cancelled', 'interrupted']) {
    const node = { ...DONE, data: { ...DONE.data, status } };
    await openDone({ timeline: () => NOT_FOUND }, node, { sessionId: 'session-' + status });
    assert.deepEqual(figures(), [['耗时', '\u2014'], ['子智能体', '\u2014'], ['阶段', '\u2014']], status + ': no field is invented');
    assert.equal(env.calls.filter((call) => call.route === '/api/dsh-workflows/timeline').length, 1, status + ': not polled');
    await env.dispose();
    env = undefined;
  }
});

it('Stop (the whole run) is in the header while the run is live and the Host has a timeline, whatever its subagents do; without a timeline (not_found) it is not offered', async () => {
  await open({ remote: 'missing' });
  present(runStop(), 'with a timeline: jobs.kill needs no subagent');
  assert.equal(runStop().closest('.dwf-rc-head') !== null, true);
  assert.equal(env.text(runStop()), '停止');
  assert.equal(env.qa('.dwf-rc-stop').length, 0, 'the header Stop is its own control, apart from the chip Stop it needs no service for');
  // Right of the status, ahead of the Script chip.
  const head = env.qa('.dwf-rc-head > *').map((child) => child.className.split(' ')[0]);
  assert.ok(head.indexOf('dwf-rc-status') < head.indexOf('dwf-rc-runstop') && head.indexOf('dwf-rc-runstop') < head.indexOf('dwf-rc-script'), head.join(' '));
  // A run that just started, sits between phases, or never calls agent(): still stoppable.
  for (const phases of [[], [{ key: 'k', phase: '撰写初稿', members: [{ ...member(3, '撰稿', undefined, 'running') }] }], [{ key: 'k', phase: '撰写初稿', members: [member(3, '撰稿', 'child-3')] }]]) {
    await env.setProps({ node: { ...NODE, data: { ...NODE.data, phases } } });
    present(runStop(), 'no running subagent with a session: the job itself can still be killed');
  }
  // The Host has no timeline for this run (not_found): the route has nothing to act on.
  env.setRoute('timeline', () => NOT_FOUND);
  await env.unmount();
  await env.mount({ node: NODE, sessionId: 'session-lost' });
  absent(runStop(), 'no timeline, no Stop');
  // The timeline is back on a later mount: so is the button.
  env.setRoute('timeline', () => ({ json: TIMELINE }));
  await env.unmount();
  await env.mount({ node: NODE, sessionId: 'session-back' });
  present(runStop());
  // An ended run never offers it.
  for (const status of ['completed', 'failed', 'cancelled', 'interrupted']) {
    await env.setProps({ node: { ...DONE, data: { ...DONE.data, status, phases: [{ key: 'k', phase: '校对', members: [member(4, '审校', 'child-4', status)] }] } } });
    absent(runStop(), status);
  }
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('a stop the Host answers with a note (no subagent was in flight) shows the note lightly and it dismisses itself', async () => {
  await open({ routes: { timeline: () => ({ json: TIMELINE }), stop: () => ({ json: { ok: true, runId: RUN_ID, mode: 'job', kill: 'requested', interrupted: [], failed: [], note: 'no subagent was running; the job was killed' } }) } });
  await env.click(runStop());
  absent(runStop());
  const note = env.q('.dwf-rc-note');
  present(note, 'the note is said');
  assert.equal(env.text(note), 'no subagent was running; the job was killed');
  assert.equal(note.getAttribute('role'), 'status');
  absent(env.q('.dwf-rc-alert'), 'nothing failed, so nothing is an alert');
  // The note goes by itself; the status is the engine's to settle.
  assert.ok(await env.waitFor(() => env.q('.dwf-rc-note') === null, { timeout: 7000 }), 'dismissed after the notice interval');
  assert.equal(env.text(env.q('.dwf-rc-status')), '运行中');
});

it('Stop posts the run id, shows 停止中… while it waits, and the button leaves once the Host accepted', async () => {
  let answer = null;
  const asked = [];
  await open({ routes: { timeline: () => ({ json: TIMELINE }), stop: (call) => { asked.push(call); return answer ? answer() : { status: 503, json: {} }; } } });
  let release;
  answer = () => new Promise((resolve) => { release = () => resolve({ json: { ok: true, runId: RUN_ID, mode: 'job', kill: 'requested', interrupted: ['child-3'], failed: [] } }); });
  await env.click(runStop());
  assert.deepEqual(asked.map((call) => [call.method, call.body]), [['POST', { runId: RUN_ID }]], 'POST /stop with the node id as runId');
  assert.equal(env.text(runStop()), '停止中…');
  assert.equal(runStop().disabled, true);
  assert.equal(runStop().getAttribute('aria-busy'), 'true');
  await env.click(runStop());
  assert.equal(asked.length, 1, 'disabled: a second click asks nothing');
  await harness.act(async () => { release(); });
  await env.flush();
  absent(runStop(), 'the Host accepted: the button goes, the engine settles the run');
  absent(env.q('.dwf-rc-alert'), 'a clean stop reports nothing');
  assert.equal(env.text(env.q('.dwf-rc-status')), '运行中', 'the status is the engine\'s to settle, not the button\'s');
  // The read after the stop shows the settlement as it comes.
  env.setRoute('timeline', () => ({ json: DONE_TIMELINE }));
  assert.ok(await env.waitFor(() => env.text(env.q('.dwf-rc-status')) === '已完成'), 'the lamp follows the engine');
  absent(runStop());
  // A run that ends without a stop asked shows the button gone with its status.
  assert.deepEqual(figures(), [['耗时', '4m 0s'], ['子智能体', '4'], ['阶段', '5']]);
});

it('a stop the Host could only partly do says so; a stop that fails says why and the button stays', async () => {
  await open({ routes: { timeline: () => ({ json: TIMELINE }), stop: () => ({ json: { ok: true, runId: RUN_ID, mode: 'agents', interrupted: [], failed: [{ childId: 'child-3', reason: 'not running' }] } }) } });
  await env.click(runStop());
  absent(runStop(), 'accepted all the same');
  const note = env.q('.dwf-rc-alert[data-tone=warn]');
  present(note, 'the partial stop is said');
  assert.equal(env.text(note.querySelector('.dwf-rc-alert-text')), '部分子智能体未能停止');
  assert.equal(note.getAttribute('role'), 'status');
  // mode and interrupted are not spelled out.
  assert.equal(/job|agents|child-3/.test(note.textContent), false);
  // It dismisses itself, or with its close button.
  await env.click(note.querySelector('.dwf-rc-panel-close'));
  absent(env.q('.dwf-rc-alert'));
  await env.dispose();
  env = undefined;

  await open({ routes: { timeline: () => ({ json: TIMELINE }), stop: () => ({ status: 409, json: { error: { code: 'not_running', message: 'run ' + RUN_ID + ' already ended' } } }) } });
  await env.click(runStop());
  present(runStop(), 'a failed stop leaves the button');
  assert.equal(runStop().disabled, false);
  assert.equal(env.text(env.q('.dwf-rc-alert')), '停止失败：run ' + RUN_ID + ' already ended');
  assert.equal(env.q('.dwf-rc-alert').getAttribute('role'), 'alert');
  // The run ends: the message goes with its status.
  await env.setProps({ node: DONE });
  absent(env.q('.dwf-rc-alert'));
  await env.dispose();
  env = undefined;

  // The network is down, then the Host answers nothing usable.
  await open({ routes: { timeline: () => ({ json: TIMELINE }), stop: () => ({ reject: new TypeError('fetch failed') }) } });
  await env.click(runStop());
  assert.match(env.text(env.q('.dwf-rc-alert-text')), /^停止失败：.*fetch failed$/);
  await env.dispose();
  env = undefined;
  await open({ routes: { timeline: () => ({ json: TIMELINE }), stop: () => ({ json: { ok: false } }) } });
  await env.click(runStop());
  assert.equal(env.text(env.q('.dwf-rc-alert-text')), '停止失败：DSH 没有接受这次请求');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('再次运行 and 在对话里修订 appear on a completed or failed run whose saved workflow resolves and whose record is found; nothing is read otherwise', async () => {
  // A running run reads neither the record nor the saved workflow.
  await open({ routes: { ...doneRoutes(), timeline: () => ({ json: TIMELINE }) } });
  assert.deepEqual(env.calls.map((call) => call.route), ['/api/dsh-workflows/timeline']);
  await env.dispose();
  env = undefined;

  await openDone(doneRoutes(), DONE, { sessionId: 's-done' });
  const reads = env.calls.filter((call) => call.route !== '/api/dsh-workflows/timeline');
  assert.deepEqual(reads.map((call) => [call.route, call.query.get('name'), call.query.get('limit'), call.query.get('cwd')]), [
    ['/api/dsh-workflows/get', 'release-notes', null, 'D:/Work_Project/demo'],
    ['/api/dsh-workflows/runs', 'release-notes', '50', null],
  ]);
  assert.deepEqual(acts(), ['再次运行', '在对话里修订'], 'in the figure row, after the numbers');
  assert.equal(env.q('.dwf-rc-acts').parentElement.className, 'dwf-rc-figure');
  // Each is read once: no polling of a finished run.
  await new Promise((resolve) => { setTimeout(resolve, 100); });
  await env.flush();
  assert.equal(env.calls.length, 3);
  env.setLang('en');
  assert.deepEqual(acts(), ['Run again', 'Revise in chat']);
  env.setLang('zh');
  // A failed run has them too.
  await env.setProps({ node: { ...DONE, data: { ...DONE.data, status: 'failed' } } });
  assert.deepEqual(acts(), ['再次运行', '在对话里修订']);
  await env.dispose();
  env = undefined;
  // Stopped or interrupted: no (a card mounted with a timeline that agrees).
  for (const [status, liveStatus] of [['cancelled', 'cancelled'], ['interrupted', 'running']]) {
    await openDone(doneRoutes({ timeline: () => ({ json: { ...DONE_TIMELINE, status: liveStatus } }) }), { ...DONE, data: { ...DONE.data, status } }, { sessionId: 'session-' + status });
    assert.equal(env.q('.dwf-rc').getAttribute('data-run-status'), status);
    assert.deepEqual(figures().map(([, value]) => value), ['4m 0s', '4', '5'], status + ': the figure row stays');
    assert.deepEqual(acts(), [], status + ': no entries');
    await env.dispose();
    env = undefined;
  }

  // No record of this run among the last fifty: no entries, though the figure stands.
  await openDone(doneRoutes({ runs: () => ({ json: { items: [OTHER] } }) }), DONE, { sessionId: 's-norec' });
  assert.deepEqual(figures(), [['耗时', '4m 0s'], ['子智能体', '4'], ['阶段', '5']]);
  assert.deepEqual(acts(), [], 'no record, no entries');
  await env.dispose();
  env = undefined;
  // The saved workflow is gone (or cannot be read): the record alone is not enough.
  for (const get of [() => NO_WORKFLOW, () => ({ status: 500, json: { error: { code: 'internal', message: 'EACCES' } } })]) {
    await openDone(doneRoutes({ get }), DONE, { sessionId: 's-nofile' });
    assert.deepEqual(acts(), []);
    absent(env.q('.dwf-rc-error'), 'nothing is said: the entries simply are not there');
    await env.dispose();
    env = undefined;
  }
  // No folder known for the Session: nothing is read at all.
  await openDone(doneRoutes(), DONE, { cwd: undefined });
  assert.deepEqual(env.calls.map((call) => call.route), ['/api/dsh-workflows/timeline']);
  assert.deepEqual(acts(), []);
});

it('再次运行 opens the run dialog prefilled from the record, submits run for the record folder, says 已启动 and opens the new Session', async () => {
  await openDone(doneRoutes({ run: () => ({ json: { ok: true, runId: 'run-new', jobId: 'job-new', sessionId: 's-new' } }) }), DONE, { sessionId: 's-rerun' });
  const trigger = env.button('再次运行', env.q('.dwf-rc'));
  await env.click(trigger);
  const dialog = env.q('.dwf-dialog');
  present(dialog, 'the page\'s run dialog, over the timeline');
  assert.equal(env.text(dialog.querySelector('.dwf-dialogTitle')), '运行「release-notes」');
  // Declared arguments take the record's values by their type; one the record carried that the file
  // no longer declares is a string field; one the record lacked stays empty.
  assert.deepEqual(['version', 'rounds', 'strict', 'extra'].map((name) => [name, field(name).value, field(name).type || field(name).tagName.toLowerCase()]), [
    ['version', '1.2.0', 'text'], ['rounds', '3', 'number'], ['strict', '', 'select-one'], ['extra', 'x', 'text'],
  ]);
  // The Script panel shares the read of the saved workflow: nothing is asked twice.
  assert.equal(env.calls.filter((call) => call.route === '/api/dsh-workflows/get').length, 1);
  await type(field('rounds'), '5');
  await submit(env.q('#dwf-run-form'));
  const [call] = post('run');
  assert.deepEqual([call.body.cwd, call.body.name, call.body.args, call.body.scope], ['D:/Work_Project/demo', 'release-notes', { version: '1.2.0', rounds: 5, extra: 'x' }, undefined], 'the record\'s cwd and args, no scope for a project workflow');
  absent(env.q('.dwf-dialog'), 'the dialog closes on success');
  assert.equal(env.text(env.q('.dwf-rc-note')), '已启动');
  assert.ok(await env.waitFor(() => env.openCalls.length === 1), 'the new Session opens after the note paints');
  assert.deepEqual(env.openCalls, ['s-new'], 'the Host\'s session id, as a plain address');
  assert.equal(env.text(env.q('.dwf-rc-status')), '已完成', 'the old card stays as it was');
  // Cancel leaves everything alone, and focus returns to the button.
  await env.click(env.button('再次运行', env.q('.dwf-rc')));
  await env.click(env.button('取消', env.q('.dwf-dialog')));
  absent(env.q('.dwf-dialog'));
  assert.equal(post('run').length, 1);
  assert.equal(env.button('再次运行', env.q('.dwf-rc')) === globalThis.document.activeElement, true, 'focus is back on the button that opened the dialog');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('a shadowed global workflow runs with scope global and its revision keeps it global; the handoff is said', async () => {
  const global = { ...SAVED, scope: 'global', path: 'C:/Users/example/.dsh/workflows/release-notes.dwf.js', shadowed: true, args: {} };
  const routes = doneRoutes({ get: () => ({ json: global }), run: () => ({ json: { ok: true, handoff: true, sessionId: 's-hand' } }) });
  await openDone(routes, DONE, { sessionId: 's-global' });
  await env.click(env.button('再次运行', env.q('.dwf-rc')));
  assert.ok(env.q('.dwf-dialogIntro'), 'the dialog says which copy it runs');
  await submit(env.q('#dwf-run-form'));
  assert.deepEqual([post('run')[0].body.name, post('run')[0].body.scope, post('run')[0].body.args], ['release-notes', 'global', { version: '1.2.0', rounds: '3', extra: 'x' }], 'scope global; a file that declares nothing runs the record as string fields');
  assert.equal(env.text(env.q('.dwf-rc-note')), '已交给 Agent', 'the approval fallback hands the run to the Agent');
  // Revise: the path of the global copy, and the sentence that keeps it global.
  await env.click(env.button('在对话里修订', env.q('.dwf-rc')));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '修订工作流「release-notes」');
  assert.equal(env.text(env.q('.dwf-deletePath')), global.path);
  assert.equal(env.text(env.q('.dwf-briefPreview')), '请修订工作流「release-notes」（' + global.path + '）\n它是全局工作流，保存时保持 scope: "global"。');
  await type(env.q('#dwf-revise-brief'), ' 加上校验 ');
  assert.equal(env.text(env.q('.dwf-briefPreview')), '请修订工作流「release-notes」（' + global.path + '）：加上校验\n它是全局工作流，保存时保持 scope: "global"。');
  env.setRoute('create', () => ({ json: { ok: true, sessionId: 's-revise' } }));
  await submit(env.q('#dwf-revise-form'));
  assert.deepEqual(post('create').map((call) => call.body), [{ cwd: 'D:/Work_Project/demo', brief: '请修订工作流「release-notes」（' + global.path + '）：加上校验\n它是全局工作流，保存时保持 scope: "global"。' }]);
  assert.equal(env.text(env.q('.dwf-rc-note')), '已交给 Agent');
  await env.waitFor(() => env.openCalls.length === 2);
  assert.deepEqual(env.openCalls, ['s-hand', 's-revise']);
});

it('在对话里修订 posts the template brief without the global sentence, and a Session that cannot be opened is said', async () => {
  await openDone(doneRoutes({ create: () => ({ json: { ok: true, sessionId: 's-revise' } }) }), DONE, { sessionId: 's-revise' });
  await env.click(env.button('在对话里修订', env.q('.dwf-rc')));
  assert.equal(env.text(env.q('.dwf-deletePath')), SAVED.path);
  await submit(env.q('#dwf-revise-form'));
  assert.deepEqual(post('create')[0].body, { cwd: 'D:/Work_Project/demo', brief: '请修订工作流「release-notes」（' + SAVED.path + '）' });
  await env.waitFor(() => env.openCalls.length === 1);
  await env.dispose();
  env = undefined;

  // The workspace service throws: the note says why, the card stays.
  await openDone(doneRoutes({ create: () => ({ json: { ok: true, sessionId: 's-revise' } }) }), DONE, { sessionId: 's-fail' }, { uiWorkspace: 'throw' });
  await env.click(env.button('在对话里修订', env.q('.dwf-rc')));
  await submit(env.q('#dwf-revise-form'));
  assert.ok(await env.waitFor(() => env.q('.dwf-rc-alert') !== null), 'the failure is said in the card');
  assert.equal(env.text(env.q('.dwf-rc-alert-text')), '打不开会话：uiWorkspace rejected the address');
  assert.equal(env.text(env.q('.dwf-rc-status')), '已完成');
  await env.dispose();
  env = undefined;

  // A start the Host refuses keeps the dialog open with the page's own error box.
  await openDone(doneRoutes({ run: () => ({ status: 422, json: { error: { code: 'invalid_workflow', message: 'line 9: unexpected token' } } }) }), DONE, { sessionId: 's-bad' });
  await env.click(env.button('再次运行', env.q('.dwf-rc')));
  await submit(env.q('#dwf-run-form'));
  present(env.q('.dwf-dialog'), 'the dialog stays for the user to see why');
  assert.match(env.text(env.q('.dwf-errorBoxText')), /^line 9: unexpected token/);
  absent(env.q('.dwf-rc-note'));
  assert.deepEqual(env.openCalls, []);
});

// ---- the splice tools on a CRLF checkout (no .gitattributes: a fresh clone may be CRLF) ----------

const os = await import('node:os');
const fs = await import('node:fs');
const path = await import('node:path');
const { spawnSync } = await import('node:child_process');
const STAGING = path.join(import.meta.dirname, '..', 'staging');
const crlf = (text) => text.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
// Runs a staging script; returns what it printed, or throws with its stderr.
function runStaging(script, args, env = {}) {
  const result = spawnSync(process.execPath, [path.join(STAGING, script), ...args], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60000 });
  if (result.status !== 0) throw new Error(script + ' failed: ' + result.stderr);
  return result.stdout;
}

it('card-splice replaces the cut in a CRLF client.js byte for byte, and cuts a CRLF page that has none; the staging files may be CRLF too', () => {
  const section = sectionSource();
  const current = crlf(CLIENT_SOURCE);
  assert.equal(SPLICE.splice(current, crlf(section), { replace: true }), current, 'already spliced: CRLF in, the same CRLF out');
  const bare = crlf(SPLICE.unsplice(CLIENT_SOURCE));
  assert.equal(SPLICE.unsplice(SPLICE.splice(bare, section)), bare, 'CRLF out of a CRLF page that never carried the card');
  const cut = SPLICE.splice(bare, crlf(section));
  assert.equal(cut, current, 'the same bytes as the repository file, line ending included');
  assert.equal(SPLICE.splice(CLIENT_SOURCE, section, { replace: true }), CLIENT_SOURCE, 'and LF in, LF out, as before');
  assert.ok(!/(?<!\r)\n/.test(cut) && !/\r(?!\n)/.test(cut), 'every line ends the one way');
});

it('the three staging tools (card, timeline, sidebar) work on a CRLF copy of client.js and keep its line endings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dwf-crlf-'));
  const section = sectionSource();
  try {
    const client = path.join(dir, 'client.js');
    const out = path.join(dir, 'out.js');
    // The card splice, as a command, on a CRLF copy that has no card yet (and one that has).
    fs.writeFileSync(client, crlf(SPLICE.unsplice(CLIENT_SOURCE)));
    runStaging('card-splice.cjs', [out], { DSH_WF_CLIENT: client });
    const first = fs.readFileSync(out, 'utf8');
    assert.equal(first, crlf(CLIENT_SOURCE), 'a first cut of a CRLF page is the repository file');
    fs.writeFileSync(client, first);
    runStaging('card-splice.cjs', [out, '--replace'], { DSH_WF_CLIENT: client });
    assert.equal(fs.readFileSync(out, 'utf8'), first, 'replacing the cut changes nothing, not even a line ending');
    // The timeline apply is idempotent: CRLF in, CRLF out, a change announced.
    fs.writeFileSync(client, crlf(SPLICE.unsplice(CLIENT_SOURCE)));
    runStaging('card-splice.cjs', [client, '--replace'], { DSH_WF_CLIENT: path.join(dir, 'client.js') });
    assert.equal(fs.readFileSync(client, 'utf8'), crlf(CLIENT_SOURCE));
    const applied = runStaging('timeline/apply-timeline.cjs', [client, path.join(dir, 'timeline.js')]);
    assert.match(applied, /up to date|applied/);
    const after = fs.readFileSync(path.join(dir, 'timeline.js'), 'utf8');
    assert.ok(after === crlf(CLIENT_SOURCE) ? applied.includes('up to date') : applied.includes('applied'), 'a change is announced');
    assert.ok(!/(?<!\r)\n/.test(after), 'the timeline apply keeps CRLF');
    // The sidebar splice (a first-cut tool) gives the CRLF copy exactly what it gives the LF one.
    fs.writeFileSync(client, crlf(SPLICE.unsplice(CLIENT_SOURCE)));
    runStaging('sidebar/splice.cjs', [client, out, 'sidebar', path.join(STAGING, 'sidebar')]);
    const sidebar = fs.readFileSync(out, 'utf8');
    assert.ok(!/(?<!\r)\n/.test(sidebar), 'the sidebar splice keeps CRLF');
    assert.ok(sidebar.includes('// sidebar'), 'the sidebar dictionary went in');
    fs.writeFileSync(client, SPLICE.unsplice(CLIENT_SOURCE));
    runStaging('sidebar/splice.cjs', [client, path.join(dir, 'lf.js'), 'sidebar', path.join(STAGING, 'sidebar')]);
    assert.equal(sidebar.replace(/\r\n/g, '\n'), fs.readFileSync(path.join(dir, 'lf.js'), 'utf8'), 'CRLF and LF pages get the same splice');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

after(() => { /* the module cache is process-wide and garbage-collected with the process */ });
