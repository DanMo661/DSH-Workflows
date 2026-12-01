/* Browser side of the mock screenshot stage (see shots.html). A miniature stand-in for the slot
   renderer: the same `ctx` surface the jsdom harness fakes, a fetch that answers the CONTRACT §4
   routes from window.__SHOT_*, and a scenario that drives the page into the state to capture. */
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  const scenario = params.get('scenario') || 'detail';
  if (params.get('theme') === 'dark') document.body.setAttribute('data-ds-dark-theme', '');
  const state = { lang: params.get('lang') || 'zh', revision: 0 };
  const items = window.__SHOT_ITEMS__ || [];
  const scriptText = window.__SHOT_SCRIPT__ || '';
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const notFound = { status: 404, json: { error: { code: 'not_found', message: 'workflow not found' } } };

  window.__SHOT_ERRORS__ = [];
  window.__SHOT_READY__ = false;
  window.addEventListener('error', (event) => { window.__SHOT_ERRORS__.push(String(event.message)); });
  window.addEventListener('unhandledrejection', (event) => { window.__SHOT_ERRORS__.push('rejection: ' + String(event.reason)); });

  const routes = {
    '/api/dsh-workflows/list': () => ({ json: { projectRoot: 'D:/Work_Project/demo', globalRoot: 'C:/Users/example/.dsh/workflows', items } }),
    '/api/dsh-workflows/get': (url) => {
      const found = items.find((item) => item.name === url.searchParams.get('name') && item.scope === url.searchParams.get('scope'));
      return found ? { json: { ...found, script: scriptText } } : notFound;
    },
    '/api/dsh-workflows/runs': () => ({ json: { items: window.__SHOT_RUNS__ || [] } }),
  };
  const overrides = {
    empty: { '/api/dsh-workflows/list': () => ({ json: { items: [] } }) },
    error: { '/api/dsh-workflows/list': () => ({ status: 500, json: { error: { code: 'internal', message: 'EACCES: permission denied, scandir \'D:\\Work_Project\\demo\\.dsh\\workflows\'' } } }) },
    'runs-failed': { '/api/dsh-workflows/runs': () => ({ status: 503, json: { error: { code: 'unavailable', message: 'runs.json is being rewritten, try again' } } }) },
  };
  window.fetch = async (url) => {
    const parsed = new URL(String(url), location.href);
    // The stage lives on file://, where '/api/...' resolves under the drive letter: key by the route.
    const pathname = parsed.pathname.slice(parsed.pathname.indexOf('/api/'));
    const handler = (overrides[scenario] || {})[pathname] || routes[pathname];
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

  // Root-scope stores: the workspaces, and the Session list whose main-view Session lives in `demo`.
  const store = (value) => ({ getSnapshot: () => value, subscribe: () => () => {} });
  const sessionIds = Object.fromEntries((window.__SHOT_WORKSPACES__ || []).map((workspace, index) => [workspace.workspaceId, index === 0 ? ['s-1'] : ['s-2']]));
  const workspaceStore = store({ phase: 'ready', items: (window.__SHOT_WORKSPACES__ || []).map((workspace) => ({ ...workspace, sessionIds: sessionIds[workspace.workspaceId] || [] })), archivedSessionIds: [], pinnedSessionIds: [] });
  const sessionStore = store({ phase: 'ready', ids: ['s-1', 's-2'], byId: { 's-1': { id: 's-1', cwd: (window.__SHOT_WORKSPACES__ || [{}])[0].path }, 's-2': { id: 's-2', cwd: (window.__SHOT_WORKSPACES__ || [{}, {}])[1].path, retainedBy: { mainView: 1 } } }, projectionsBySession: {} });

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
  script.src = '../../client.js?v=' + Date.now();
  script.onload = async () => {
    try {
      plugin.apply(ctx);
      await mount();
      await runScenario();
    } catch (error) {
      window.__SHOT_ERRORS__.push(String((error && error.stack) || error));
    }
    window.__SHOT_READY__ = true;
  };
  script.onerror = () => { window.__SHOT_ERRORS__.push('client.js failed to load'); window.__SHOT_READY__ = true; };
  document.body.appendChild(script);

  const rootHooks = {
    useWorkspaces: (selector) => useSyncFn(workspaceStore, selector),
    useSessions: (selector) => useSyncFn(sessionStore, selector),
    usePanelInfo: (selector) => useSyncFn(panelStore, selector),
  };
  function useSyncFn(source, selector) { return window.React.useSyncExternalStore(source.subscribe, () => selector(source.getSnapshot())); }
  const panelStore = store({ activePanelId: 'schedules' });

  async function mount() {
    // The tasks-* scenarios host the integrator (shell.overlay) on a replica of the Tasks page.
    const integrated = scenario.startsWith('tasks-');
    const entry = entries.find((candidate) => candidate.options.name === (integrated ? 'shell.overlay' : 'main'));
    // The replica sits beside the React root container (React clears its own container on mount).
    if (integrated && window.__SHOT_TASKS_PAGE__) {
      document.getElementById('app').style.display = 'none'; // only portals are drawn in this mode
      document.body.insertAdjacentHTML('beforeend', window.__SHOT_TASKS_PAGE__);
    }
    const injected = entry.options.inject();
    function Outlet() {
      window.React.useSyncExternalStore(ctx.locale.subscribe, () => ctx.locale.getSnapshot().revision);
      return window.React.createElement(entry.component, { t: ctx.locale.bind(entry.options.locale), ...rootHooks, ...injected });
    }
    window.ReactDOM.createRoot(document.getElementById('app')).render(window.React.createElement(Outlet));
    await waitFor(() => document.querySelector(integrated ? '.dwf-tabs' : '.dwf-page'), 'the page to mount');
  }

  // A headless page throttles timers, so every step waits for its state instead of sleeping.
  async function waitFor(condition, label) {
    const started = Date.now();
    while (!condition()) {
      if (Date.now() - started > 10000) throw new Error('timeout waiting for ' + label);
      await sleep(50);
    }
  }

  const rowsNamed = (name) => Array.from(document.querySelectorAll('.dwf-row')).filter((row) => row.querySelector('.dwf-rowTitle').textContent === name);
  const button = (label, root) => Array.from((root || document).querySelectorAll('button')).find((candidate) => candidate.textContent === label);
  const detail = () => document.querySelector('.dwf-detail');
  const SCRIPT_LOADED = () => Boolean(document.querySelector('.dwf-detail .dwf-script pre'));

  async function openDetail(name, nth) {
    await waitFor(() => rowsNamed(name).length > nth, 'the list rows');
    rowsNamed(name)[nth].click();
    await waitFor(SCRIPT_LOADED, 'the detail to load');
  }

  async function runScenario() {
    if (scenario.startsWith('tasks-')) {
      await waitFor(() => document.querySelector('.dwf-tabs [role="tab"]'), 'the tab strip');
      if (scenario !== 'tasks-automations') {
        document.querySelector('.dwf-tabs [role="tab"]').click();
        await waitFor(() => document.querySelectorAll('.dwf-body .dwf-row').length > 0, 'the workflow rows');
      }
      if (scenario === 'tasks-detail' || scenario === 'tasks-detail-en' || scenario === 'tasks-narrow') {
        document.querySelector('.dwf-body .dwf-row').click();
        await waitFor(() => document.querySelector('[data-dwf-slot="detail"] .dwf-script pre'), 'the detail');
      }
      await waitFor(() => !document.querySelector('[aria-busy="true"]'), 'pending requests');
      await sleep(250);
      return;
    }
    if (scenario === 'empty' || scenario === 'error' || scenario === 'no-project') {
      await waitFor(() => document.querySelector('.dwf-state'), 'the state panel');
    }
    if (scenario === 'list') await waitFor(() => document.querySelectorAll('.dwf-row').length > 0, 'the list rows');
    if (scenario === 'detail' || scenario === 'detail-en' || scenario === 'run-dialog' || scenario === 'delete-dialog' || scenario === 'runs-failed') {
      await openDetail('code-review', 0);
    }
    if (scenario === 'invalid') await openDetail('broken-flow', 0);
    if (scenario === 'shadowed') await openDetail('code-review', 1);
    if (scenario === 'warnings') await openDetail('release-notes', 0);
    if (scenario === 'run-dialog') {
      await waitFor(() => Boolean(detail()), 'the detail');
      button('运行', detail()).click();
      await waitFor(() => document.querySelector('.dwf-dialog [data-arg]'), 'the run dialog');
    }
    if (scenario === 'delete-dialog') {
      await waitFor(() => Boolean(detail()), 'the detail');
      button('删除', detail()).click();
      await waitFor(() => document.querySelector('.dwf-dialog .dwf-deletePath'), 'the delete dialog');
    }
    if (scenario === 'create-dialog') {
      await waitFor(() => Boolean(button('新建')), 'the 新建 button');
      button('新建').click();
      await waitFor(() => document.querySelector('#dwf-create-brief'), 'the create dialog');
    }
    if (scenario === 'runs-failed') await waitFor(() => document.querySelector('.dwf-detail .dwf-errorBox'), 'the failed run history');
    // Let the Host-mocked requests settle and late transitions finish before the capture.
    await waitFor(() => !document.querySelector('[aria-busy="true"]'), 'pending requests');
    await sleep(250);
  }
})();
