'use strict';
// Loader and browser-half fixture for the staged workflow run card (test/staging/card-section.js).
//
// The section is plain text that will be spliced into client.js's factory body, so it is evaluated
// here exactly the way it will run there: inside a Function whose parameters are the names of that
// scope, with the real helper code (ApiError, call, api, useResource, useInterval,
// useDocumentVisible, useTick, stamp, errorText) cut out of the current client.js. Around it:
// the jsdom globals and React of test/client/harness.cjs, a mock cordis `ctx`, and `fetch` mocked
// per CONTRACT §4 route. Nothing here touches the network or a Harness.
const fs = require('node:fs');
const path = require('node:path');
const harness = require('../client/harness.cjs');

const ROOT = path.join(__dirname, '..', '..');
const { VENDOR } = require('../client/vendor.cjs');
const ReactDOMClient = require(path.join(VENDOR, 'node_modules', 'react-dom', 'client'));
const ReactDOM = require(path.join(VENDOR, 'node_modules', 'react-dom'));
const { React, h, act } = harness;
const NS = harness.NS;
const BASE = harness.BASE;
const PLUGIN_ID = 'dsh-workflows';
const SECTION_FILE = path.join(__dirname, 'card-section.js');
const BEGIN = '// @@card-section-begin@@';
const END = '// @@card-section-end@@';
// Names of the factory scope the section may use; client.js defines them all before the marker.
const FACTORY_NAMES = ['React', 'ReactDOM', 'h', 'useState', 'useEffect', 'useMemo', 'useRef', 'useCallback', 'API', 'RUNS_LIMIT', 'NS', 'PLUGIN_ID', 'TIMELINE_POLL_MS'];
const EXPORTS = [
  'CARD_DICTS', 'CARD_CSS', 'CARD_SLOT', 'CARD_KEY', 'CARD_PRIORITY', 'CARD_POLL_MS', 'CARD_TONES', 'CARD_PINNED', 'CARD_FOLD_FROM', 'CARD_STEP', 'NS',
  'installRunCard', 'WorkflowRunCard', 'cardRun', 'cardRunId', 'cardAvatar', 'cardMemberKey', 'cardPinned', 'cardCounts', 'cardDuration',
];
const HELPERS_START = 'class ApiError extends Error {';
const HELPERS_END = 'const displayDefault =';
const GLYPH_START = 'function glyph(props, ...children) {';
const GLYPH_END = '// Same geometry as icon.svg';
const DICTS_HEAD = 'const DICTS = ';
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const CLIENT_PATH = process.env.DSH_WF_CLIENT ? path.resolve(process.env.DSH_WF_CLIENT) : path.join(ROOT, 'client.js');
const CLIENT_SOURCE = fs.readFileSync(CLIENT_PATH, 'utf8');

const routePath = (name) => (String(name).startsWith('/') ? name : BASE + '/' + name);

/** The section between its markers: the text that goes into client.js. */
function sectionSource() {
  const text = fs.readFileSync(SECTION_FILE, 'utf8');
  const begin = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (begin < 0 || end < begin) throw new Error('card-section.js lost its markers');
  return text.slice(begin + BEGIN.length, end);
}

/** The section split into its dictionary, stylesheet and code, the way client.js is split for its guards. */
function splitSection(source) {
  const dictsStart = source.indexOf('const CARD_DICTS = {');
  const cssHead = 'const CARD_CSS = `';
  const cssStart = source.indexOf(cssHead, dictsStart);
  const cssEnd = source.indexOf('`;', cssStart);
  if (dictsStart < 0 || cssStart < 0 || cssEnd < 0) throw new Error('card-section.js lost CARD_DICTS or CARD_CSS');
  return {
    dicts: source.slice(dictsStart, cssStart),
    css: source.slice(cssStart + cssHead.length, cssEnd),
    js: source.slice(0, dictsStart) + source.slice(cssEnd + 2),
  };
}

/** The real Host-route helpers and hooks of client.js, from ApiError up to the display formatters, and its svg glyph(). */
function helpersSource(client = CLIENT_SOURCE) {
  const start = client.indexOf(HELPERS_START);
  const end = client.indexOf(HELPERS_END, start);
  const glyphStart = client.indexOf(GLYPH_START);
  const glyphEnd = client.indexOf(GLYPH_END, glyphStart);
  if (start < 0 || end < 0 || glyphStart < 0 || glyphEnd < 0) throw new Error('client.js no longer has the helper block the card section uses');
  return client.slice(start, end) + '\n' + client.slice(glyphStart, glyphEnd);
}

/** client.js's DICTS literal, evaluated (the card's keys are merged into it at the splice). */
function clientDicts(client = CLIENT_SOURCE) {
  const head = client.indexOf(DICTS_HEAD);
  const close = client.indexOf('\n  };', head);
  if (head < 0 || close < 0) throw new Error('client.js no longer has its DICTS literal');
  // eslint-disable-next-line no-new-func
  return new Function('return ' + client.slice(head + DICTS_HEAD.length, close + 4))();
}

/** The Function body the section runs in: helpers, then the section, then its exports. */
function buildBody({ pollMs = 2000 } = {}) {
  return helpersSource() + '\n' + sectionSource() + '\nreturn {' + EXPORTS.join(', ') + '};';
}

let loaded = null;
/** The section evaluated against the real helpers. One instance per poll interval per process. */
function loadModule(options = {}) {
  const pollMs = options.pollMs === undefined ? 2000 : options.pollMs;
  if (loaded && loaded.pollMs === pollMs) return loaded.module;
  const { useState, useEffect, useMemo, useRef, useCallback } = React;
  // eslint-disable-next-line no-new-func
  const factory = new Function(...FACTORY_NAMES, buildBody({ pollMs }));
  const module = factory(React, ReactDOM, h, useState, useEffect, useMemo, useRef, useCallback, BASE, 50, NS, PLUGIN_ID, pollMs);
  loaded = { pollMs, module };
  return module;
}

// A data URL of the section bundle, for the screenshot stage: `window.__CARD__` is the exports.
function buildStageScript(options = {}) {
  return 'window.__CARD__ = (function (' + FACTORY_NAMES.join(', ') + ') {\n' + buildBody(options) + '\n})(window.React, window.ReactDOM, window.React.createElement,'
    + ' window.React.useState, window.React.useEffect, window.React.useMemo, window.React.useRef, window.React.useCallback,'
    + ' ' + JSON.stringify(BASE) + ', 50, ' + JSON.stringify(NS) + ', ' + JSON.stringify(PLUGIN_ID) + ', ' + JSON.stringify(options.pollMs === undefined ? 2000 : options.pollMs) + ');\n';
}

/**
 * A mock browser half around the card. `options`: `lang`, `routes` (CONTRACT §4 route -> handler),
 * `uiWorkspace` ('ok' | 'throw' | 'missing' or an object), `remote' ('missing' or an object),
 * `sessions` (the Session list the standard props read), `pollMs`.
 */
function createCardEnv(options = {}) {
  const mod = options.module || loadModule(options);
  const state = { lang: options.lang || 'zh' };
  const disposers = [];
  const injections = [];
  const entries = [];
  const dictionaries = Object.create(null);
  const localeListeners = new Set();
  const sessionListeners = new Set();
  const calls = [];
  const openCalls = [];
  const interrupts = [];
  const consoleMessages = [];
  const routes = new Map();
  for (const [name, handler] of Object.entries(options.routes || {})) routes.set(routePath(name), handler);

  const services = {};
  if (options.uiWorkspace !== 'missing') {
    services.uiWorkspace = options.uiWorkspace && typeof options.uiWorkspace === 'object' ? options.uiWorkspace : {
      openSession(target) {
        openCalls.push(target);
        if (options.uiWorkspace === 'throw') throw new Error('uiWorkspace rejected the address');
      },
    };
  }
  if (options.remote !== 'missing') {
    services.remote = options.remote || {
      subagents: {
        interruptByUser: async (childId) => { interrupts.push(childId); return { accepted: true }; },
      },
    };
  }
  // The Session list the standard `useSessions` prop reads (subagent projections carry the child mode).
  const sessions = { phase: 'ready', ids: [], byId: {}, projectionsBySession: {}, ...(options.sessions || {}) };
  const useSessions = (selector) => React.useSyncExternalStore(
    (listener) => { sessionListeners.add(listener); return () => { sessionListeners.delete(listener); }; },
    () => selector(sessions),
  );
  const useSessionStatus = () => new Map();

  let revision = 0;
  let localeSnapshot = { active: state.lang, locales: [], revision };
  const publish = () => {
    revision += 1;
    localeSnapshot = { active: state.lang, locales: [], revision };
    for (const listener of [...localeListeners]) listener();
  };
  const translate = (ns, key, params) => {
    for (const locale of [state.lang, 'en']) {
      const template = dictionaries[ns] && dictionaries[ns][locale] && dictionaries[ns][locale][key];
      if (typeof template !== 'string') continue;
      return params ? template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match)) : template;
    }
    return key;
  };

  // cordis-like inject: the callback runs with the services it names, and again when one of them changes.
  const inject = (deps, callback) => {
    const record = { deps, callback, scope: {}, dispose: null };
    injections.push(record);
    const run = () => {
      for (const name of deps) record.scope[name] = services[name];
      const dispose = callback(record.scope);
      record.dispose = typeof dispose === 'function' ? dispose : null;
    };
    run();
    const disposeFiber = () => {
      if (record.dispose) record.dispose();
      const index = injections.indexOf(record);
      if (index >= 0) injections.splice(index, 1);
    };
    // cordis 4 returns a Fiber, not a disposer function: mirror that, so the cleanup
    // path exercised here is the one the real runtime takes.
    return { dispose: disposeFiber };
  };

  // The same helpers apply() of client.js gives the page (the splice hands them to installRunCard).
  const workspaceService = () => services.uiWorkspace;
  const canOpenSession = () => {
    const service = workspaceService();
    return Boolean(service && typeof service.openSession === 'function');
  };
  const openSession = (target) => {
    const service = workspaceService();
    if (!service || typeof service.openSession !== 'function') return { ok: false, reason: 'unavailable' };
    try {
      service.openSession(target);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: 'failed', error };
    }
  };

  const ctx = {
    effect(fn) {
      const dispose = fn();
      const done = typeof dispose === 'function' ? dispose : () => {};
      disposers.push(done);
      return done;
    },
    inject,
    get(name) { return services[name]; },
    locale: {
      register(ns, dicts) {
        dictionaries[ns] = dicts;
        publish();
        return () => { delete dictionaries[ns]; publish(); };
      },
      bind(ns) { const fn = (key, params) => translate(ns, key, params); fn.ns = ns; return fn; },
      getLocale() { return { active: state.lang, locales: [], revision }; },
      resolveText: (text) => text,
      getSnapshot() { return localeSnapshot; },
      subscribe(listener) { localeListeners.add(listener); return () => { localeListeners.delete(listener); }; },
    },
    slots: {
      inject(name, callback) {
        const dispose = callback();
        const done = typeof dispose === 'function' ? dispose : () => {};
        disposers.push(done);
        return done;
      },
      register(opts, component) {
        const entry = { options: opts, component, alive: true };
        entries.push(entry);
        return () => { entry.alive = false; };
      },
    },
  };

  // ---- fetch: programmed per CONTRACT §4 route, recorded, never touches the network ----
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url), 'http://dsh-workflows.test');
    const record = {
      route: parsed.pathname,
      query: parsed.searchParams,
      method: init.method || 'GET',
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      signal: init.signal,
    };
    calls.push(record);
    const handler = routes.get(parsed.pathname);
    const spec = handler ? await handler(record) : { status: 404, json: { error: { code: 'not_found', message: 'no mock for ' + parsed.pathname } } };
    if (spec && spec.reject) throw spec.reject;
    const status = spec.status || 200;
    const text = Object.prototype.hasOwnProperty.call(spec, 'json') ? JSON.stringify(spec.json) : (spec.text || '');
    return { ok: status >= 200 && status < 300, status, statusText: spec.statusText || '', text: async () => text };
  };
  const savedConsole = { error: console.error, warn: console.warn };
  console.error = (...args) => { consoleMessages.push('error: ' + args.map(String).join(' ')); };
  console.warn = (...args) => { consoleMessages.push('warn: ' + args.map(String).join(' ')); };

  // The card's dictionary goes into the same namespace as client.js's, as the splice merges it.
  ctx.locale.register(NS, mergeDicts(clientDicts(), mod.CARD_DICTS));
  if (options.slotThrows) {
    ctx.slots.inject = () => { throw new Error('slot is gone'); };
  }
  const uninstall = mod.installRunCard(ctx, { openSession, canOpenSession });
  if (typeof uninstall === 'function') disposers.push(uninstall);

  let kit = null;
  function Outlet() {
    React.useSyncExternalStore(ctx.locale.subscribe, () => ctx.locale.getSnapshot().revision);
    return h(Outlet.component, kit);
  }
  const env = {
    mod, ctx, entries, calls, openCalls, interrupts, consoleMessages, dictionaries, routes, services,
    entry: () => entries.find((entry) => entry.alive && entry.options.name === mod.CARD_SLOT && entry.options.key === mod.CARD_KEY) || null,
    /** Mount the registered renderer with the props the slot gives a session-scoped Chat node. */
    async mount(props = {}) {
      const entry = env.entry();
      if (!entry) throw new Error('the workflow run card is not registered');
      Outlet.component = entry.component;
      kit = { t: ctx.locale.bind(entry.options.locale), sessionId: 'session-parent', cwd: 'D:/Work_Project/demo', useSessions, useSessionStatus, ...entry.options.inject(), ...props };
      env.container = globalThis.document.createElement('div');
      globalThis.document.body.appendChild(env.container);
      env.root = ReactDOMClient.createRoot(env.container);
      await act(async () => { env.root.render(h(Outlet)); });
      await env.flush();
      return env;
    },
    /** Change the node (or another prop) the way the Chat flow re-renders it. */
    async setProps(patch) {
      kit = { ...kit, ...patch };
      await act(async () => { env.root.render(h(Outlet)); });
      await env.flush();
    },
    async unmount() {
      if (env.root) await act(async () => { env.root.unmount(); });
      if (env.container) env.container.remove();
      env.root = null;
    },
    async flush(rounds = 4) { for (let round = 0; round < rounds; round += 1) await act(async () => { await sleep(0); }); },
    async waitFor(predicate, { timeout = 2000 } = {}) {
      const started = Date.now();
      for (;;) {
        if (predicate()) return true;
        if (Date.now() - started > timeout) return false;
        await act(async () => { await sleep(5); });
      }
    },
    setRoute: (name, handler) => routes.set(routePath(name), handler),
    setSessions(patch) { Object.assign(sessions, patch); for (const listener of [...sessionListeners]) listener(); },
    setService(name, value) {
      services[name] = value;
      for (const record of [...injections]) {
        if (!record.deps.includes(name)) continue;
        if (record.dispose) record.dispose();
        record.dispose = null;
        for (const dep of record.deps) record.scope[dep] = services[dep];
        const dispose = record.callback(record.scope);
        record.dispose = typeof dispose === 'function' ? dispose : null;
      }
    },
    setLang(lang) { state.lang = lang; act(() => { publish(); }); },
    async click(element) {
      if (!element) throw new Error('click: element not found');
      await act(async () => { element.click(); });
      await env.flush();
    },
    async press(element, key) {
      if (!element) throw new Error('press: element not found');
      await act(async () => { element.dispatchEvent(new globalThis.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
      await env.flush();
    },
    q: (selector, root = globalThis.document) => root.querySelector(selector),
    qa: (selector, root = globalThis.document) => Array.from(root.querySelectorAll(selector)),
    text: (element) => (element ? element.textContent : null),
    button: (label, root = globalThis.document) => env.qa('button', root).find((button) => button.textContent === label),
    async dispose() {
      await env.unmount();
      for (const dispose of disposers.splice(0).reverse()) dispose();
      globalThis.fetch = savedFetch;
      console.error = savedConsole.error;
      console.warn = savedConsole.warn;
    },
  };
  return env;
}

function mergeDicts(base, extra) {
  const out = {};
  for (const locale of new Set([...Object.keys(base), ...Object.keys(extra)])) {
    out[locale] = { ...(base[locale] || {}), ...(extra[locale] || {}) };
  }
  return out;
}

module.exports = {
  CLIENT_PATH, CLIENT_SOURCE, NS, BASE, PLUGIN_ID, FACTORY_NAMES, EXPORTS,
  sectionSource, splitSection, helpersSource, clientDicts, buildBody, buildStageScript, loadModule, createCardEnv, mergeDicts,
};
