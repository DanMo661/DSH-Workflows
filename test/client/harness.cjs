'use strict';
// Browser-half test harness: node:test + jsdom, no build step.
//
// One jsdom document per test process carries the globals React DOM and client.js read. Each
// `createEnv()` loads the real client.js through a fake `window.__ModuleLoader__` (the platform
// module table answers `react` / `react-dom` only, like the shipped one), applies the plugin to a
// mock cordis `ctx` (slots, locale, optional uiWorkspace), mocks `fetch` per CONTRACT §4 route,
// and mounts the registered `main` entry through an outlet that re-renders on locale changes,
// the way the shipped slot renderer does.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ensure, VENDOR } = require('./vendor.cjs');

ensure();

const ROOT = path.join(__dirname, '..', '..');
// The client under test: the repository's client.js unless DSH_WF_CLIENT points at another copy
// (a scratch copy with an unmerged section spliced in, for parallel work).
const CLIENT_PATH = process.env.DSH_WF_CLIENT ? path.resolve(process.env.DSH_WF_CLIENT) : path.join(ROOT, 'client.js');
const NS = 'dsh-workflows';
const BASE = '/api/dsh-workflows';

const { JSDOM, VirtualConsole } = require(path.join(VENDOR, 'node_modules', 'jsdom'));

const domErrors = [];
const virtualConsole = new VirtualConsole();
for (const level of ['jsdomError', 'error', 'warn']) {
  virtualConsole.on(level, (message) => { domErrors.push(level + ': ' + String(message && message.message || message)); });
}
const dom = new JSDOM('<!doctype html><html lang="zh-CN"><head></head><body></body></html>', {
  url: 'http://dsh-workflows.test/', pretendToBeVisual: true, virtualConsole,
});
const win = dom.window;

// Globals: every jsdom window member Node lacks, plus window/document/navigator/location.
const FORCE = new Set(['window', 'document', 'navigator', 'location', 'self']);
const SKIP = new Set(['localStorage', 'sessionStorage']);
for (const name of Object.getOwnPropertyNames(win)) {
  if (SKIP.has(name) || (!FORCE.has(name) && name in globalThis)) continue;
  try {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: win[name] });
  } catch (error) { /* read-only accessor on the Node side: keep Node's */ }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// A DOM node that reaches a failing assertion prints as one short line instead of a dump of its
// React fibre tree (an unbounded dump once took the whole machine's memory with it).
const INSPECT = Symbol.for('nodejs.util.inspect.custom');
win.Node.prototype[INSPECT] = function inspectNode() {
  const name = this.nodeName ? this.nodeName.toLowerCase() : 'node';
  const className = typeof this.className === 'string' && this.className ? ' class="' + this.className + '"' : '';
  return '<' + name + className + '>';
};

const React = require(path.join(VENDOR, 'node_modules', 'react'));
const ReactDOM = require(path.join(VENDOR, 'node_modules', 'react-dom'));
const ReactDOMClient = require(path.join(VENDOR, 'node_modules', 'react-dom', 'client'));
const h = React.createElement;
const act = typeof React.unstable_act === 'function'
  ? React.unstable_act
  : async (fn) => { await fn(); await new Promise((resolve) => { setTimeout(resolve, 0); }); };
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// ---- load the real client.js --------------------------------------------------------------
let registration = null;
win.__ModuleLoader__ = { load(definition) { registration = definition; } };
vm.runInThisContext(fs.readFileSync(CLIENT_PATH, 'utf8'), { filename: 'client.js' });
if (!registration) throw new Error('client.js did not call window.__ModuleLoader__.load');
const MODULE_TABLE = new Map([['react', React], ['react-dom', ReactDOM]]);
function platformRequire(name) {
  if (MODULE_TABLE.has(name)) return MODULE_TABLE.get(name);
  throw new Error('no module ' + name + ' in the platform module table');
}
const CLIENT_SOURCE = fs.readFileSync(CLIENT_PATH, 'utf8');
const plugin = registration.factory(platformRequire);

const API_ROUTE = (name) => (String(name).startsWith('/') ? name : BASE + '/' + name);

function store(initial) {
  let snapshot = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    set(next) { snapshot = next; for (const listener of [...listeners]) listener(); },
  };
}

function createEnv(options = {}) {
  const fixtures = require('./fixtures.cjs');
  const state = {
    lang: options.lang || 'zh',
    workspaces: options.workspaces === undefined ? fixtures.workspaces : options.workspaces,
    sessions: options.sessions === undefined ? fixtures.sessions : options.sessions,
  };
  const disposers = [];
  const fibers = []; // what ctx.inject answered, so that a test can see them released
  const entries = [];
  const dictionaries = Object.create(null);
  const localeRegistrations = [];
  const localeListeners = new Set();
  const calls = [];
  const openCalls = [];
  const consoleMessages = [];
  const routes = new Map();
  for (const [name, handler] of Object.entries(options.routes || fixtures.defaultRoutes())) routes.set(API_ROUTE(name), handler);

  const workspaceStore = store({ phase: 'ready', state: 'ready', items: state.workspaces, archivedSessionIds: [], pinnedSessionIds: [] });
  const sessionStore = store(state.sessions);
  // Which `main` panel is selected; `options.panel` decides (the standalone page's own by default).
  const panelStore = store({ activePanelId: options.panel === undefined ? 'workflows' : options.panel });
  const useSync = (source, selector) => React.useSyncExternalStore(source.subscribe, () => selector(source.getSnapshot()));
  const useWorkspaces = (selector) => useSync(workspaceStore, selector);
  const useSessions = (selector) => useSync(sessionStore, selector);
  const usePanelInfo = (selector) => useSync(panelStore, selector);

  // uiWorkspace is an optional service: 'ok' | 'throw' | 'missing'.
  const uiWorkspace = options.uiWorkspace === 'missing' ? undefined : {
    openSession(sessionId) {
      openCalls.push(sessionId);
      if (options.uiWorkspace === 'throw') throw new Error('sessions.retain: unknown session ' + sessionId);
    },
  };
  const services = { uiWorkspace };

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

  const ctx = {
    effect(fn) {
      const dispose = fn();
      const done = typeof dispose === 'function' ? dispose : () => {};
      disposers.push(done);
      return done;
    },
    // cordis 4: the callback runs with the services it names, and ctx.inject answers a Fiber, which
    // goes away through dispose() (running the callback's own disposer); it is never a plain function.
    inject(deps, callback) {
      const scope = {};
      for (const name of deps) scope[name] = services[name];
      const dispose = callback(scope);
      const done = typeof dispose === 'function' ? dispose : () => {};
      const fiber = {
        deps,
        disposed: false,
        dispose() {
          if (fiber.disposed) return;
          fiber.disposed = true;
          done();
        },
      };
      fibers.push(fiber);
      return fiber;
    },
    get(name) { return services[name]; },
    locale: {
      register(ns, dicts) {
        dictionaries[ns] = dicts;
        localeRegistrations.push(ns);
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

  // ---- fetch mock: programmed per CONTRACT route, recorded, never touches the network ----
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url), 'http://dsh-workflows.test');
    const record = {
      route: parsed.pathname,
      query: parsed.searchParams,
      method: init.method || 'GET',
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: init.headers || {},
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

  plugin.apply(ctx);

  const env = {
    win, document: win.document, React, h, act, ctx, entries, calls, openCalls, routes, consoleMessages, dictionaries, localeRegistrations,
    registration, plugin, fibers, services,
    t: ctx.locale.bind(NS),
    async flush(rounds = 4) { for (let round = 0; round < rounds; round += 1) await act(async () => { await sleep(0); }); },
    async waitFor(predicate, { timeout = 2000 } = {}) {
      const started = Date.now();
      for (;;) {
        if (predicate()) return true;
        if (Date.now() - started > timeout) return false;
        await act(async () => { await sleep(5); });
      }
    },
    setRoute: (name, handler) => routes.set(API_ROUTE(name), handler),
    setWorkspaces(items) { workspaceStore.set({ ...workspaceStore.getSnapshot(), items }); },
    setSessions(sessions) { sessionStore.set(sessions); },
    /** Select another `main` panel (null = the conversation), the way ctx.layout.selectPanel does. */
    setPanel(panelId) { act(() => { panelStore.set({ activePanelId: panelId }); }); },
    setLang(lang) { state.lang = lang; act(() => { publish(); }); },
    entry: (name, id) => entries.find((entry) => entry.alive && entry.options.name === name && (id === undefined || entry.options.id === id)),
    q: (selector, root = win.document) => root.querySelector(selector),
    qa: (selector, root = win.document) => Array.from(root.querySelectorAll(selector)),
    text: (element) => (element ? element.textContent : null),
    row: (name) => env.qa('.dwf-row').find((row) => row.querySelector('.dwf-rowTitle').textContent === name),
    button: (label, root = win.document) => env.qa('button', root).find((button) => button.textContent === label),
    async click(element) {
      if (!element) throw new Error('click: element not found');
      await act(async () => {
        // Chromium moves focus to a focusable control on click (Safari does not): do the same, so a
        // dialog that restores focus to its trigger is exercised against a real focus history.
        if (!element.disabled && element.tabIndex >= 0 && typeof element.focus === 'function') element.focus({ preventScroll: true });
        element.click();
      });
      await env.flush();
    },
    async press(element, key, { shiftKey = false } = {}) {
      if (!element) throw new Error('press: element not found');
      await act(async () => { element.dispatchEvent(new win.KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })); });
      await env.flush();
    },
    async submit(form) {
      if (!form) throw new Error('submit: form not found');
      await act(async () => { form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })); });
      await env.flush();
    },
    async type(element, value) {
      if (!element) throw new Error('type: element not found');
      const prototype = element instanceof win.HTMLTextAreaElement ? win.HTMLTextAreaElement.prototype
        : element instanceof win.HTMLSelectElement ? win.HTMLSelectElement.prototype : win.HTMLInputElement.prototype;
      await act(async () => {
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
        element.dispatchEvent(new win.Event(element instanceof win.HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
      });
      await env.flush();
    },
    /** Mount the registered entry (default: the main page) the way the slot renderer does. `options.id` picks one of several entries in a list slot. */
    async mount(name = 'main', props = {}, options = {}) {
      const entry = env.entry(name, options.id);
      if (!entry) throw new Error('no slot entry named ' + name);
      const injected = entry.options.inject ? entry.options.inject() : {};
      const kit = { t: ctx.locale.bind(entry.options.locale), useWorkspaces, useSessions, usePanelInfo, ...injected, ...props };
      function Outlet() {
        React.useSyncExternalStore(env.ctx.locale.subscribe, () => env.ctx.locale.getSnapshot().revision);
        return h(entry.component, kit);
      }
      env.container = win.document.createElement('div');
      win.document.body.appendChild(env.container);
      env.root = ReactDOMClient.createRoot(env.container);
      await act(async () => { env.root.render(h(Outlet)); });
      await env.flush();
      return env;
    },
    async unmount() {
      if (env.root) await act(async () => { env.root.unmount(); });
      if (env.container) env.container.remove();
      env.root = null;
    },
    async dispose() {
      await env.unmount();
      for (const dispose of disposers.splice(0).reverse()) dispose();
      for (const fiber of fibers.splice(0).reverse()) fiber.dispose();
      globalThis.fetch = savedFetch;
      console.error = savedConsole.error;
      console.warn = savedConsole.warn;
    },
  };
  return env;
}

module.exports = { createEnv, CLIENT_PATH, CLIENT_SOURCE, plugin, registration, NS, BASE, domErrors, React, h, act };
