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
const phaseRows = (root = env.q('.dwf-rc-track')) => env.qa('.dwf-rc-phase', root).map((row) => ({
  name: env.text(row.querySelector('.dwf-rc-phase-name')), count: env.text(row.querySelector('.dwf-rc-phase-count')), status: row.getAttribute('data-status'), pressed: row.getAttribute('aria-pressed'),
}));
const chips = () => env.qa('.dwf-rc-agents .dwf-rc-chip-wrap').map((chip) => chip.querySelector('.dwf-rc-chip-name').textContent);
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
    assert.ok(true, 'client.js already carries the card section; the guards above run on the real thing');
    return;
  }
  const out = SPLICE.splice(CLIENT_SOURCE, sectionSource());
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
  assert.equal(globalThis.document.head.querySelector('style[data-plugin="dsh-workflows"]'), null, 'both applies cleaned up their style');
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

it('the run id is the node id (the engine runId), and avatars are fixed per child id, else per seq', () => {
  assert.equal(mod().cardRunId(NODE), RUN_ID);
  assert.equal(mod().cardRunId({ key: 'only-a-key' }), 'only-a-key');
  assert.equal(mod().cardRunId(null), '');
  const avatar = mod().cardAvatar;
  const { css } = splitSection(sectionSource());
  const tones = [...css.matchAll(/\.dwf-rc-avatar\[data-tone='(\d)'\]\{background:var\((--dsw-alias-[a-z0-9-]+)\)\}/g)].map((match) => [Number(match[1]), match[2]]);
  assert.deepEqual(tones.map(([tone]) => tone), Array.from({ length: mod().CARD_TONES }, (_, index) => index), 'one Host-token colour per tone, in order');
  assert.equal(new Set(tones.map(([, token]) => token)).size, mod().CARD_TONES, 'every tone is its own token');
  for (const [, token] of tones) assert.ok(HOST_TOKENS.includes(token), token + ' is a shipped token');
  assert.equal(avatar(member(1, 'a', 'child-1')), avatar(member(9, 'b', 'child-1')), 'the same child id keeps its colour');
  assert.equal(avatar(member(1, 'a', undefined)), avatar(member(1, 'b', null)), 'without a child id the seq decides');
  assert.notEqual(avatar(member(1, 'a', undefined)), avatar(member(2, 'a', undefined)), 'another seq, another colour');
  // Eight child ids spread over several tones (not all the same one).
  const colours = new Set(Array.from({ length: 40 }, (_, index) => avatar(member(index, '', 'child-' + index))));
  assert.ok(colours.size >= 4, 'the palette is used: ' + colours.size);
  assert.ok([...colours].every((tone) => tone >= 0 && tone < mod().CARD_TONES), 'tones stay inside the palette');
  assert.equal(mod().cardDuration(0), '0:00');
  assert.equal(mod().cardDuration(65430), '1:05');
  assert.equal(mod().cardDuration(654300), '10:54');
  assert.equal(mod().cardDuration(3725000), '1:02:05');
  assert.equal(mod().cardDuration(-5), '0:00');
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
  await env.click(env.qa('.dwf-rc-chip')[3]);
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
  assert.equal(env.entry(), null, 'ours is withdrawn');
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

it('a running run is expanded by default: status, name, counts, the phase track and one chip per subagent', async () => withNow(T0 + 130000, async () => {
  await open({});
  const root = env.q('section.dwf-rc');
  assert.equal(root.getAttribute('data-run-status'), 'running');
  assert.equal(root.getAttribute('data-dwf-run'), RUN_ID);
  assert.equal(env.text(root.querySelector('.dwf-rc-status')), '运行中');
  assert.equal(env.text(root.querySelector('.dwf-rc-name')), 'release-notes');
  assert.equal(env.text(root.querySelector('.dwf-rc-counts')), '3 个阶段 · 3 个子代理');
  assert.equal(root.querySelector('.dwf-rc-toggle').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(phaseRows(), [
    { name: '收集改动', count: '1/1', status: 'completed', pressed: 'false' },
    { name: '归纳主题', count: '1/1', status: 'completed', pressed: 'false' },
    { name: '撰写初稿', count: '0/1', status: 'running', pressed: 'false' },
  ]);
  assert.equal(env.qa('.dwf-rc-link').length, 2, 'track lines between the phases');
  assert.deepEqual(env.qa('.dwf-rc-link').map((link) => link.hasAttribute('data-done')), [true, true], 'the track is green up to the running phase');
  // The first chip is the script, then one per subagent in seq order.
  assert.deepEqual(chips(), ['脚本', '改动收集', '主题归纳', '撰稿']);
  // Each chip wears its member's tone (a Host-token colour in the stylesheet).
  const tones = env.qa('.dwf-rc-agents .dwf-rc-avatar').map((dot) => dot.getAttribute('data-tone'));
  assert.deepEqual(tones, [String(mod().cardAvatar(member(1, '', 'child-1'))), String(mod().cardAvatar(member(2, '', 'child-2'))), String(mod().cardAvatar(member(3, '', 'child-3')))]);
  // Two different subagents differ here (child-1 and child-3 hash to different tones).
  assert.notEqual(tones[0], tones[2]);
  absent(env.q('.dwf-rc-agents .dwf-rc-avatar[style]'), 'no inline style: the colour is a stylesheet rule');
  // Only the running chip offers Stop.
  assert.equal(env.qa('.dwf-rc-stop').length, 1);
  assert.equal(env.qa('.dwf-rc-stop')[0].getAttribute('aria-label'), '停止 撰稿');
  // The timeline was asked for by the node id.
  assert.deepEqual(env.calls.map((call) => [call.route, call.query.get('runId')]), [['/api/dsh-workflows/timeline', RUN_ID]]);
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
}));

it('without timeline data (not_found) the node facts alone are shown, and nothing says error', async () => withNow(T0 + 130000, async () => {
  await open({ routes: { timeline: () => NOT_FOUND } });
  assert.equal(env.text(env.q('.dwf-rc-status')), '运行中');
  assert.deepEqual(phaseRows().map((row) => row.name), ['收集改动', '归纳主题', '撰写初稿']);
  assert.deepEqual(chips(), ['脚本', '改动收集', '主题归纳', '撰稿']);
  absent(env.q('.dwf-rc-alert'));
  await env.click(env.q('.dwf-rc-chip'));
  assert.equal(env.text(env.q('.dwf-rc-note')), '这次运行没有时间线数据。');
  const panel = env.qa('.dwf-rc-chip')[3];
  await env.click(panel);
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
  // Remounting the finished node elsewhere (no choice remembered for it) is collapsed.
  await env.unmount();
  await env.mount({ node: DONE });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false');
  absent(env.q('.dwf-rc-track'));
});

it('the timeline ending first updates the header while the node still says running', async () => {
  let timeline = TIMELINE;
  await open({ routes: { timeline: () => ({ json: timeline }) } });
  assert.equal(env.text(env.q('.dwf-rc-status')), '运行中');
  timeline = DONE_TIMELINE;
  await env.waitFor(() => env.text(env.q('.dwf-rc-status')) === '已完成');
  assert.equal(env.text(env.q('.dwf-rc-counts')), '5 个阶段 · 4 个子代理', 'declared phases count once the timeline has them');
  assert.deepEqual(phaseRows().map((row) => row.count), ['1/1', '1/1', '1/1', '1/1', '0/0']);
});

it('a timeline the Host does not have is not polled; a change of the node status reads it once more, and then no more', async () => {
  // Runs the model started itself are unknown to the Host's timeline: every read answers not_found.
  await open({ routes: { timeline: () => NOT_FOUND } });
  assert.equal(env.calls.length, 1);
  await new Promise((resolve) => { setTimeout(resolve, 150); }); // five poll intervals
  await env.flush();
  assert.equal(env.calls.length, 1, 'no polling while the run is running and the Host has nothing');
  // The node changes without its status changing: still nothing.
  await env.setProps({ node: { ...NODE, data: { ...NODE.data, phases: [...NODE.data.phases.slice(0, 2)] } } });
  await new Promise((resolve) => { setTimeout(resolve, 60); });
  await env.flush();
  assert.equal(env.calls.length, 1, 'a phase list change is not a reason to look');
  // The run ends on the node: one read, and that is all.
  await env.setProps({ node: DONE });
  await env.flush();
  assert.equal(env.calls.length, 2, 'one read when the status changes');
  await new Promise((resolve) => { setTimeout(resolve, 120); });
  await env.flush();
  assert.equal(env.calls.length, 2, 'nothing after it');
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
  absent(env.q('.dwf-rc-body'));
  // A re-render with fresh node data keeps the choice.
  await env.setProps({ node: { ...NODE, data: { ...NODE.data } } });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false');
  // So does a remount (the virtualized flow remounts rows), even though the run is still running.
  await env.unmount();
  await env.mount({ node: NODE });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false', 'the choice outlives the mount');
  await env.click(env.q('.dwf-rc-toggle'));
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-label'), '收起工作流运行');
  // Another session's node with the same run id starts fresh: running means expanded.
  await env.unmount();
  await env.mount({ node: NODE, sessionId: 'session-other' });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'true');
  // A run first mounted after it ended is collapsed.
  await env.unmount();
  await env.mount({ node: DONE, sessionId: 'session-third' });
  assert.equal(env.q('.dwf-rc-toggle').getAttribute('aria-expanded'), 'false');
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
    assert.equal(phaseRows()[0].status, status === 'failed' ? 'failed' : status === 'completed' ? 'completed' : 'stopped');
    assert.equal(env.q('.dwf-rc-phase svg') !== null, true, 'a settled phase has a mark');
    assert.equal(env.q('.dwf-rc-agents .dwf-rc-chip-state svg') !== null, true, 'a settled chip has a mark');
    await env.dispose();
    env = undefined;
  }
});

it('clicking a phase shows only its subagents; clicking it again, the clear chip or Escape shows all', async () => {
  await open({});
  const [first, , third] = env.qa('.dwf-rc-phase');
  await env.click(third);
  assert.equal(third.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(chips(), ['脚本', '撰稿']);
  assert.equal(env.text(env.q('.dwf-rc-clear')), '全部子智能体');
  await env.click(env.q('.dwf-rc-clear'));
  assert.equal(chips().length, 4);
  await env.click(first);
  assert.deepEqual(chips(), ['脚本', '改动收集']);
  await env.click(first);
  assert.equal(chips().length, 4, 'a second click on the phase clears the filter');
  absent(env.q('.dwf-rc-clear'));
  await env.click(third);
  await env.press(env.q('.dwf-rc'), 'Escape');
  assert.equal(chips().length, 4, 'Escape clears the filter');
  // Escape closes an open detail first.
  await env.click(env.qa('.dwf-rc-chip')[3]);
  assert.equal(env.qa('.dwf-rc-panel').length, 1);
  await env.press(env.q('.dwf-rc'), 'Escape');
  absent(env.q('.dwf-rc-panel'));
});

it('a chip opens a detail: phase, status, start and duration from the timeline, and Open session', async () => withNow(T0 + 130000, async () => {
  await open({ sessions: { projectionsBySession: { 'child-3': { values: { subagent: { mode: 'continuable' } } } } } });
  await env.click(env.qa('.dwf-rc-chip')[3]);
  const panel = env.q('.dwf-rc-panel');
  assert.equal(panel.getAttribute('aria-label'), '撰稿 的详情');
  assert.deepEqual(facts(panel), { 所属阶段: '撰写初稿', 状态: '运行中', 开始时间: stampOf(at(96)), 耗时: '已运行 0:34' });
  await env.click(env.button('打开会话', panel));
  assert.deepEqual(env.openCalls, [{ parentSessionId: 'session-parent', childSessionId: 'child-3', mode: 'continuable' }], 'the official address: parent, child, and the subagent mode');
  absent(env.q('.dwf-rc-alert'));
  // A finished member shows how long it took; the address falls back to the unknown mode.
  await env.click(env.qa('.dwf-rc-chip')[1]);
  assert.deepEqual(facts(env.q('.dwf-rc-panel')), { 所属阶段: '收集改动', 状态: '已完成', 开始时间: stampOf(at(1)), 耗时: '0:37' });
  await env.click(env.button('打开会话', env.q('.dwf-rc-panel')));
  assert.equal(env.openCalls[1].mode, 'unknown');
  // Clicking the chip again closes the detail.
  await env.click(env.qa('.dwf-rc-chip')[1]);
  absent(env.q('.dwf-rc-panel'));
}));

it('Open session is offered with a child id, shown as the id without the service, and its failure is said', async () => {
  await open({ uiWorkspace: 'throw' });
  await env.click(env.qa('.dwf-rc-chip')[3]);
  await env.click(env.button('打开会话', env.q('.dwf-rc-panel')));
  assert.equal(env.openCalls.length, 1, 'the service was asked');
  assert.equal(env.text(env.q('.dwf-rc-alert')), '打不开会话：uiWorkspace rejected the address');
  await env.dispose();
  env = undefined;
  await open({ uiWorkspace: 'missing' });
  await env.click(env.qa('.dwf-rc-chip')[3]);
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
  await env.click(env.qa('.dwf-rc-chip')[3]);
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
  await env.click(env.q('.dwf-rc-chip'));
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
  await env.click(env.q('.dwf-rc-chip'));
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
  await env.click(env.q('.dwf-rc-chip'));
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
  await env.click(env.q('.dwf-rc-chip'));
  assert.equal(env.text(env.q('.dwf-rc-panel .dwf-rc-note')), '脚本还没有输出。');
  absent(env.q('.dwf-rc-source-head'), 'nothing about a source the Host does not have');
  timeline = TIMELINE;
  await env.waitFor(() => env.qa('.dwf-rc-log li').length === 2);
  await env.dispose();
  env = undefined;

  await open({ routes: { timeline: () => ({ status: 503, json: { error: { code: 'unavailable', message: 'timeline store is rebuilding' } } }) } });
  await env.click(env.q('.dwf-rc-chip'));
  assert.equal(env.text(env.q('.dwf-rc-error')), '时间线加载失败：timeline store is rebuilding重试');
  await env.setRoute('timeline', () => ({ json: TIMELINE }));
  await env.click(env.button('重试', env.q('.dwf-rc-error')));
  await env.waitFor(() => env.qa('.dwf-rc-log li').length === 2);
  absent(env.q('.dwf-rc-error'));
  await env.dispose();
  env = undefined;

  await open({ routes: { timeline: () => ({ json: TIMELINE }), get: () => ({ status: 500, json: { error: { code: 'internal', message: 'EACCES: permission denied' } } }) } });
  await env.click(env.q('.dwf-rc-chip'));
  assert.equal(env.text(env.q('.dwf-rc-error')), '脚本原文加载失败：EACCES: permission denied重试');
});

it('a run with no subagent yet shows the empty track, and a node without data draws nothing', async () => {
  const fresh = { ...NODE, data: { name: 'fresh', status: 'running', phases: [] } };
  await open({ routes: { timeline: () => ({ json: { runId: RUN_ID, name: 'fresh', status: 'running', startedAt: at(0), phases: [], agents: [], log: [] } }) } });
  await env.setProps({ node: fresh });
  assert.equal(env.text(env.q('.dwf-rc-counts')), '0 个阶段 · 0 个子代理');
  assert.equal(env.text(env.q('.dwf-rc-empty')), '还没有子智能体启动。');
  assert.deepEqual(chips(), ['脚本']);
  await env.setProps({ node: { ...NODE, data: null } });
  absent(env.q('.dwf-rc'));
  await env.setProps({ node: null });
  absent(env.q('.dwf-rc'));
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('a run with many phases or long names keeps every phase and truncates by CSS, never by data', async () => {
  const phases = Array.from({ length: 9 }, (_, index) => ({ key: 'value:' + index, phase: '第' + (index + 1) + '阶段：一个很长很长很长的阶段名字', members: [member(index + 1, '子智能体' + (index + 1), 'child-' + (index + 1), index === 8 ? 'running' : 'completed')] }));
  await open({ routes: { timeline: () => NOT_FOUND } });
  await env.setProps({ node: { ...NODE, data: { name: 'big', status: 'running', phases } } });
  assert.equal(env.text(env.q('.dwf-rc-counts')), '9 个阶段 · 9 个子代理');
  assert.equal(phaseRows().length, 9);
  assert.equal(phaseRows()[8].name, '第9阶段：一个很长很长很长的阶段名字');
  assert.equal(chips().length, 10);
});

it('switching the UI language re-renders the card in English', async () => {
  await open({});
  await env.click(env.qa('.dwf-rc-chip')[3]);
  env.setLang('en');
  assert.equal(env.text(env.q('.dwf-rc-status')), 'Running');
  assert.equal(env.text(env.q('.dwf-rc-counts')), '3 phases · 3 subagents');
  assert.deepEqual(chips(), ['Script', '改动收集', '主题归纳', '撰稿']);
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
  assert.deepEqual(chips(), ['脚本', '未命名子智能体']);
  await env.click(env.qa('.dwf-rc-chip')[1]);
  assert.equal(env.q('.dwf-rc-panel').getAttribute('aria-label'), '未命名子智能体 的详情');
  assert.equal(facts(env.q('.dwf-rc-panel')).所属阶段, '未分阶段');
});

after(() => { /* the module cache is process-wide and garbage-collected with the process */ });
