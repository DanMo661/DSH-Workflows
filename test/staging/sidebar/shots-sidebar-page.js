/* Browser side of the sidebar-label mock stage (see shots-sidebar.html): a copy of
   test/client/shots-page.js's stand-in for the slot renderer, with the Tasks-page integrator and
   the sidebar label mounted together on replicas of the sidebar and of that page. */
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  const scenario = params.get('scenario') || 'sidebar';
  const rail = scenario === 'sidebar-rail';
  if (params.get('theme') === 'dark') document.body.setAttribute('data-ds-dark-theme', '');
  const state = { lang: params.get('lang') || 'zh', revision: 0 };
  const items = window.__SHOT_ITEMS__ || [];
  const scriptText = window.__SHOT_SCRIPT__ || '';
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const notFound = { status: 404, json: { error: { code: 'not_found', message: 'workflow not found' } } };

  window.__SHOT_ERRORS__ = [];
  window.__SHOT_READY__ = false;
  window.__SHOT_FACTS__ = null;
  window.addEventListener('error', (event) => { window.__SHOT_ERRORS__.push(String(event.message)); });
  window.addEventListener('unhandledrejection', (event) => { window.__SHOT_ERRORS__.push('rejection: ' + String(event.reason && event.reason.stack || event.reason)); });
  // React reports a failed render or effect through the console before it reaches window.onerror.
  for (const level of ['error', 'warn']) {
    const original = console[level].bind(console);
    console[level] = (...args) => { window.__SHOT_ERRORS__.push(level + ': ' + args.map(String).join(' ').slice(0, 600)); original(...args); };
  }

  const routes = {
    '/api/dsh-workflows/list': () => ({ json: { projectRoot: 'D:/Work_Project/demo', globalRoot: 'C:/Users/example/.dsh/workflows', items } }),
    '/api/dsh-workflows/get': (url) => {
      const found = items.find((item) => item.name === url.searchParams.get('name') && item.scope === url.searchParams.get('scope'));
      return found ? { json: { ...found, script: scriptText } } : notFound;
    },
    '/api/dsh-workflows/runs': () => ({ json: { items: window.__SHOT_RUNS__ || [] } }),
  };
  window.fetch = async (url) => {
    const parsed = new URL(String(url), location.href);
    const pathname = parsed.pathname.slice(parsed.pathname.indexOf('/api/'));
    const handler = routes[pathname];
    await sleep(5);
    const spec = handler ? handler(parsed) : { status: 404, json: { error: { code: 'not_found', message: 'no mock for ' + pathname } } };
    return new Response(JSON.stringify(spec.json), { status: spec.status || 200, headers: { 'content-type': 'application/json' } });
  };

  // ---- ctx: slots, locale (dictionary registry + the face the outlet subscribes to), uiWorkspace ----
  const listeners = new Set();
  const dictionaries = {};
  const entries = [];
  const services = { uiWorkspace: { openSession() {} } };
  let snapshot = { active: state.lang, revision: 0 };
  const translate = (ns, key, values) => {
    for (const locale of [state.lang, 'en']) {
      const template = dictionaries[ns] && dictionaries[ns][locale] && dictionaries[ns][locale][key];
      if (typeof template !== 'string') continue;
      return values ? template.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match)) : template;
    }
    return key;
  };
  const ctx = {
    effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {}; },
    inject(deps, callback) {
      const scope = {};
      for (const name of deps) scope[name] = services[name];
      const dispose = callback(scope);
      return typeof dispose === 'function' ? dispose : () => {};
    },
    get(name) { return services[name]; },
    locale: {
      register(ns, dicts) { dictionaries[ns] = dicts; return () => {}; },
      bind(ns) { return (key, values) => translate(ns, key, values); },
      getLocale() { return { active: state.lang, revision: state.revision }; },
      getSnapshot() { return snapshot; },
      subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    },
    slots: {
      inject(name, callback) { const dispose = callback(); return typeof dispose === 'function' ? dispose : () => {}; },
      register(options, component) { entries.push({ options, component }); return () => {}; },
    },
  };
  // The Host's own dictionary the sidebar label reads the Tasks page title through.
  ctx.locale.register('schedule.manager', { zh: { title: '自动化任务' }, en: { title: 'Automation tasks' } });

  // Root-scope stores: the workspaces, the Session list and the selected panel (the Tasks page).
  const store = (value) => ({ getSnapshot: () => value, subscribe: () => () => {} });
  const workspaces = window.__SHOT_WORKSPACES__ || [];
  const workspaceStore = store({ phase: 'ready', items: workspaces.map((workspace, index) => ({ ...workspace, sessionIds: index === 0 ? ['s-1'] : ['s-2'] })), archivedSessionIds: [], pinnedSessionIds: [] });
  const sessionStore = store({ phase: 'ready', ids: ['s-1', 's-2'], byId: { 's-1': { id: 's-1', cwd: workspaces[0] && workspaces[0].path }, 's-2': { id: 's-2', cwd: workspaces[1] && workspaces[1].path, retainedBy: { mainView: 1 } } }, projectionsBySession: {} });
  const panelStore = store({ activePanelId: 'schedules' });
  const rootHooks = {
    useWorkspaces: (selector) => useSyncFn(workspaceStore, selector),
    useSessions: (selector) => useSyncFn(sessionStore, selector),
    usePanelInfo: (selector) => useSyncFn(panelStore, selector),
  };
  function useSyncFn(source, selector) { return window.React.useSyncExternalStore(source.subscribe, () => selector(source.getSnapshot())); }

  let plugin = null;
  window.__ModuleLoader__ = {
    load(definition) {
      plugin = definition.factory((name) => {
        if (name === 'react') return window.React;
        if (name === 'react-dom') return window.ReactDOM;
        throw new Error('no module ' + name + ' in the platform module table');
      });
    },
  };
  const script = document.createElement('script');
  script.src = window.__SHOT_CLIENT__;
  script.onload = async () => {
    try {
      plugin.apply(ctx);
      await mount();
      await settle();
      reportFacts();
    } catch (error) {
      window.__SHOT_ERRORS__.push(String((error && error.stack) || error));
    }
    window.__SHOT_READY__ = true;
  };
  script.onerror = () => { window.__SHOT_ERRORS__.push('client.js failed to load'); window.__SHOT_READY__ = true; };
  document.body.appendChild(script);

  async function mount() {
    // The replicas sit beside the React root container (React clears its own container on mount).
    document.getElementById('sidebar').innerHTML = window.__SHOT_SIDEBAR__;
    if (rail) document.getElementById('sidebar').classList.add('shot-rail');
    document.getElementById('main').innerHTML = window.__SHOT_TASKS_PAGE__ || '';
    const byId = (id) => entries.find((candidate) => candidate.options.id === id);
    const integrator = byId('dsh-workflows-integrator');
    const label = byId('dsh-workflows-sidebar');
    if (!integrator || !label) throw new Error('overlay entries missing: ' + entries.map((candidate) => candidate.options.id || candidate.options.name).join(','));
    const kit = (entry) => ({ t: ctx.locale.bind(entry.options.locale), ...rootHooks, ...entry.options.inject() });
    function Outlet() {
      window.React.useSyncExternalStore(ctx.locale.subscribe, () => ctx.locale.getSnapshot().revision);
      // The same slot renderer mounts both overlay entries, in registration order.
      return window.React.createElement(window.React.Fragment, null,
        window.React.createElement(integrator.component, kit(integrator)),
        window.React.createElement(label.component, kit(label)));
    }
    window.ReactDOM.createRoot(document.getElementById('app')).render(window.React.createElement(Outlet));
    // window.__dshWorkflows is a getter: { mode, reason, sidebar: { mode, reason } }.
    const diagnostics = () => (('__dshWorkflows' in window) ? window.__dshWorkflows : null);
    // Rail: the row is found and left alone (narrow). Wide: our title is rendered into the row.
    await waitFor(() => diagnostics() && diagnostics().sidebar.mode === (rail ? 'narrow' : 'integrated'), 'the sidebar label (rail: ' + rail + ', diagnostics ' + JSON.stringify(diagnostics()) + ') ' + JSON.stringify({
      appHtml: document.getElementById('app').innerHTML.length,
      tabs: Boolean(document.querySelector('.dwf-tabs')),
      sidebarHtml: document.getElementById('sidebar').innerHTML.length,
      sidebarType: typeof window.__SHOT_SIDEBAR__,
      entries: entries.length,
      panelButtons: document.querySelectorAll('#sidebar nav button').length,
    }));
  }

  async function settle() {
    await waitFor(() => document.querySelector('.dwf-tabs [role="tab"]'), 'the tab strip');
    await waitFor(() => !document.querySelector('[aria-busy="true"]'), 'pending requests');
    await sleep(250);
  }

  function reportFacts() {
    const nav = document.querySelector('#sidebar nav');
    // Wide: the row that carries our slot. Rail: the row nobody touched.
    const relabelled = nav && nav.querySelector('[data-dwf-sidebar-slot]');
    const row = relabelled ? relabelled.parentElement : (nav && Array.from(nav.querySelectorAll('button')).find((button) => button.querySelector('span[aria-hidden="true"] svg') && !button.hasAttribute('aria-haspopup') && button.closest('.k9XqzL_panelEntryActive')));
    const diagnostics = ('__dshWorkflows' in window) ? window.__dshWorkflows : null;
    const hidden = nav && Array.from(nav.querySelectorAll('button span')).find((node) => node.hasAttribute('data-dwf-sidebar-hide'));
    window.__SHOT_FACTS__ = {
      mode: diagnostics && diagnostics.sidebar,
      rowAriaLabel: row ? row.getAttribute('aria-label') : null,
      ours: Array.from(document.querySelectorAll('.dwf-sidebar-title')).map((node) => node.textContent),
      officialTitleDisplay: hidden ? getComputedStyle(hidden).display : '(no marker)',
    };
  }

  // A headless page throttles timers, so every step waits for its state instead of sleeping.
  async function waitFor(condition, label) {
    const started = Date.now();
    while (!condition()) {
      if (Date.now() - started > 10000) throw new Error('timeout waiting for ' + label + (window.__SHOT_ERRORS__.length ? ' | errors so far: ' + window.__SHOT_ERRORS__.join(' | ') : ''));
      await sleep(50);
    }
  }
})();
