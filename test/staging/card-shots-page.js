/* Browser side of the workflow run card screenshot stage (see card-shots.cjs): the card on a plain
   page, with the Host routes mocked from window.__SHOT_* and the same `ctx` surface the jsdom
   fixture fakes. Made-up data, no Harness. window.__CARD__ is the repository's client.js plugin
   once that file carries the card section (then apply() runs for real, stylesheet included), else
   the exports of the staged section (test/staging/card-section.js). */
(function () {
  'use strict';
  const React = window.React;
  const h = React.createElement;
  const card = window.__CARD__;
  const fromClient = Boolean(window.__CARD_FROM_CLIENT__);
  const params = new URLSearchParams(location.search);
  const scenario = params.get('scenario') || 'running';
  if (params.get('theme') === 'dark') document.body.setAttribute('data-ds-dark-theme', '');
  const state = { lang: params.get('lang') || 'zh', revision: 0 };

  window.__SHOT_ERRORS__ = [];
  window.__SHOT_READY__ = false;
  window.addEventListener('error', (event) => { window.__SHOT_ERRORS__.push(String(event.message)); });
  window.addEventListener('unhandledrejection', (event) => { window.__SHOT_ERRORS__.push('rejection: ' + String(event.reason)); });
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  // ---- made-up data: CONTRACT §4 `Timeline` and the official node's `data` -------------------
  // Times count back from the capture, so durations read naturally.
  const now = Date.now();
  const ago = (seconds) => new Date(now - seconds * 1000).toISOString();
  const member = (seq, label, childId, status) => ({ seq, label, childId, status });
  const agent = (seq, label, childId, status, started, ended) => ({ seq, label, childId, status, startedAt: ago(started), ...(ended === undefined ? {} : { endedAt: ago(ended) }) });
  const phase = (key, title, started, ended, members) => ({ key, phase: title, members });
  const tphase = (key, title, started, ended, agents) => ({ key, title, startedAt: ago(started), ...(ended === undefined ? {} : { endedAt: ago(ended) }), agents });
  const NAME = 'release-notes';
  const SCRIPT = [
    "// 为最近的改动起草发布说明：四个子智能体分阶段接力，最后一个阶段只由脚本收尾。",
    "phase('需求梳理');",
    "const changes = await agent({ label: '需求分析员', prompt: '梳理本次改动' });",
    "log('收集到的改动', changes.count, '条');",
    "phase('方案设计');",
    "await agent({ label: '架构师', prompt: '归纳主题' });",
    "phase('实现改造');",
    "await Promise.all([",
    "  agent({ label: '开发工程师', prompt: '撰写初稿' }),",
    "  agent({ label: '测试工程师', prompt: '核对示例' }),",
    "]);",
    "phase('自测验证');",
    "await agent({ label: '审校', prompt: '通读并修正' });",
    "phase('文档更新');",
    "return read('RELEASE-NOTES.md');",
  ].join('\n');
  const WORKFLOW = { name: NAME, scope: 'project', path: 'D:/Work_Project/demo/.dsh/workflows/release-notes.dwf.js', description: 'Draft release notes from the latest changes.', args: {}, updatedAt: ago(90000), valid: true, warnings: [], shadowed: false, script: SCRIPT };

  const RUNNING = {
    node: { key: 'workflow-run|run-7f3a', kind: 'workflow-run', id: 'run-7f3a', data: { name: NAME, status: 'running', phases: [
      phase('value:4:需求梳理', '需求梳理', 0, 0, [member(1, '需求分析员', 'child-1', 'completed')]),
      phase('value:4:方案设计', '方案设计', 0, 0, [member(2, '架构师', 'child-2', 'completed')]),
      phase('value:4:实现改造', '实现改造', 0, 0, [member(3, '开发工程师', 'child-3', 'running'), member(4, '测试工程师', 'child-4', 'running')]),
    ] } },
    timeline: { runId: 'run-7f3a', name: NAME, status: 'running', startedAt: ago(130), phases: [
      tphase('phase-1', '需求梳理', 130, 62, [agent(1, '需求分析员', 'child-1', 'completed', 129, 64)]),
      tphase('phase-2', '方案设计', 62, 20, [agent(2, '架构师', 'child-2', 'completed', 61, 22)]),
      tphase('phase-3', '实现改造', 20, undefined, [agent(3, '开发工程师', 'child-3', 'running', 19), agent(4, '测试工程师', 'child-4', 'running', 6)]),
    ], agents: [], log: [
      { t: ago(129), message: '收集到的改动 12 条' },
      { t: ago(61), message: '归纳出 3 个主题：登录、导出、性能' },
      { t: ago(19), message: '开始撰写初稿' },
      { t: ago(6), message: '示例代码进入核对' },
    ] },
  };
  const DONE = {
    node: { key: 'workflow-run|run-2c91', kind: 'workflow-run', id: 'run-2c91', data: { name: NAME, status: 'completed', phases: [
      phase('value:4:需求梳理', '需求梳理', 0, 0, [member(1, '需求分析员', 'child-a', 'completed')]),
      phase('value:4:方案设计', '方案设计', 0, 0, [member(2, '架构师', 'child-b', 'completed')]),
      phase('value:4:实现改造', '实现改造', 0, 0, [member(3, '开发工程师', 'child-c', 'completed'), member(4, '测试工程师', 'child-d', 'completed')]),
      phase('value:4:自测验证', '自测验证', 0, 0, [member(5, '审校', 'child-e', 'completed')]),
      phase('value:4:文档更新', '文档更新', 0, 0, []),
    ] } },
    timeline: { runId: 'run-2c91', name: NAME, status: 'completed', startedAt: ago(3600 * 5), endedAt: ago(3600 * 5 - 248), phases: [
      tphase('phase-1', '需求梳理', 3600 * 5, 3600 * 5 - 41, [agent(1, '需求分析员', 'child-a', 'completed', 3600 * 5 - 1, 3600 * 5 - 39)]),
      tphase('phase-2', '方案设计', 3600 * 5 - 41, 3600 * 5 - 97, [agent(2, '架构师', 'child-b', 'completed', 3600 * 5 - 42, 3600 * 5 - 95)]),
      tphase('phase-3', '实现改造', 3600 * 5 - 97, 3600 * 5 - 203, [agent(3, '开发工程师', 'child-c', 'completed', 3600 * 5 - 98, 3600 * 5 - 180), agent(4, '测试工程师', 'child-d', 'completed', 3600 * 5 - 110, 3600 * 5 - 150)]),
      tphase('phase-4', '自测验证', 3600 * 5 - 203, 3600 * 5 - 244, [agent(5, '审校', 'child-e', 'completed', 3600 * 5 - 204, 3600 * 5 - 242)]),
      tphase('phase-5', '文档更新', 3600 * 5 - 244, 3600 * 5 - 248, []),
    ], agents: [], log: [
      { t: ago(3600 * 5 - 1), message: '收集到的改动 27 条' },
      { t: ago(3600 * 5 - 42), message: '归纳出 4 个主题' },
      { t: ago(3600 * 5 - 205), message: 'RELEASE-NOTES.md 已更新，共 96 行' },
    ] },
  };
  const FAILED = {
    node: { key: 'workflow-run|run-9b10', kind: 'workflow-run', id: 'run-9b10', data: { name: NAME, status: 'failed', phases: [
      phase('value:4:需求梳理', '需求梳理', 0, 0, [member(1, '需求分析员', 'child-p', 'completed')]),
      phase('value:4:方案设计', '方案设计', 0, 0, [member(2, '架构师', 'child-q', 'failed'), member(3, '开发工程师', 'child-r', 'cancelled')]),
    ] } },
    timeline: { runId: 'run-9b10', name: NAME, status: 'failed', startedAt: ago(3600 * 30), endedAt: ago(3600 * 30 - 88), phases: [
      tphase('phase-1', '需求梳理', 3600 * 30, 3600 * 30 - 30, [agent(1, '需求分析员', 'child-p', 'completed', 3600 * 30 - 1, 3600 * 30 - 28)]),
      tphase('phase-2', '方案设计', 3600 * 30 - 30, 3600 * 30 - 88, [agent(2, '架构师', 'child-q', 'failed', 3600 * 30 - 31, 3600 * 30 - 70), agent(3, '开发工程师', 'child-r', 'cancelled', 3600 * 30 - 32, 3600 * 30 - 88)]),
    ], agents: [], log: [{ t: ago(3600 * 30 - 1), message: '收集到的改动 3 条' }, { t: ago(3600 * 30 - 70), message: 'Error: AGENT_START provider not registered' }] },
  };
  // A run the Host no longer remembers (timeline in memory only): the node stands alone.
  const ALONE = { node: { key: 'workflow-run|run-51e0', kind: 'workflow-run', id: 'run-51e0', data: { name: 'code-review', status: 'completed', phases: [phase('value:5:review', 'review', 0, 0, [member(1, '审查员', 'child-s', 'completed')])] } } };
  const byRun = { 'run-7f3a': RUNNING.timeline, 'run-2c91': DONE.timeline, 'run-9b10': FAILED.timeline };
  // Nine phases: more than a card is wide, so the track scrolls sideways.
  const AGENTS = ['需求分析员', '架构师', '开发工程师', '测试工程师'];
  const MANY = { node: { key: 'workflow-run|run-4d22', kind: 'workflow-run', id: 'run-4d22', data: { name: 'release-notes', status: 'running', phases: [
    '需求梳理', '方案设计', '实现改造', '自测验证', '文档更新', '翻译校对', '发布公告', '通知渠道', '归档复盘',
  ].map((title, index) => phase('value:' + index + ':' + title, title, 0, 0, index < 3 ? [member(index + 1, AGENTS[index], 'child-' + index, 'completed')] : index === 3 ? [member(5, '审校', 'child-x', 'running')] : [])) } } };

  // A crowded phase: nine chips in one column, five kept in view and the rest folded into "还有 4 个".
  const CROWD = { node: { key: 'workflow-run|run-8e44', kind: 'workflow-run', id: 'run-8e44', data: { name: 'release-notes', status: 'running', phases: [
    phase('value:4:需求梳理', '需求梳理', 0, 0, [member(1, '需求分析员', 'child-1', 'completed')]),
    phase('value:4:实现改造', '实现改造', 0, 0, [
      member(2, '接口改造', 'child-i', 'completed'), member(3, '登录页', 'child-j', 'completed'), member(4, '导出页', 'child-k', 'completed'), member(5, '性能压测', 'child-l', 'failed'),
      member(6, '撰写初稿', 'child-m', 'running'), member(7, '示例代码', 'child-n', 'running'), member(8, '文档站', 'child-o', 'completed'), member(9, '变更日志', 'child-p', 'completed'), member(10, '发布公告', 'child-q', 'completed'),
    ]),
  ] } } };
  byRun['run-8e44'] = { runId: 'run-8e44', name: NAME, status: 'running', startedAt: ago(310), phases: [
    tphase('phase-1', '需求梳理', 310, 262, [agent(1, '需求分析员', 'child-1', 'completed', 309, 264)]),
    tphase('phase-2', '实现改造', 262, undefined, [
      agent(2, '接口改造', 'child-i', 'completed', 261, 140), agent(3, '登录页', 'child-j', 'completed', 258, 122), agent(4, '导出页', 'child-k', 'completed', 250, 96),
      agent(5, '性能压测', 'child-l', 'failed', 240, 150), agent(6, '撰写初稿', 'child-m', 'running', 41), agent(7, '示例代码', 'child-n', 'running', 12),
      agent(8, '文档站', 'child-o', 'completed', 232, 101), agent(9, '变更日志', 'child-p', 'completed', 225, 88), agent(10, '发布公告', 'child-q', 'completed', 215, 70),
    ]),
  ], agents: [], log: [
    { t: ago(309), message: '收集到的改动 27 条' },
    { t: ago(261), message: '实现改造拆成 9 个子任务并行' },
    { t: ago(150), message: 'Error: AGENT_START 压测环境不可用，其余任务继续' },
    { t: ago(41), message: '开始撰写初稿' },
  ] };

  // ---- Host routes (CONTRACT §4), answered from the data above ------------------------------
  // (`status` is passed apart from the body: a Timeline carries a `status` of its own.)
  const reply = (json, status = 200) => new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  const notFound = (what) => ({ status: 404, json: { error: { code: 'not_found', message: what } } });
  window.fetch = async (url) => {
    const parsed = new URL(String(url), location.href);
    const route = parsed.pathname.slice(parsed.pathname.indexOf('/api/'));
    await sleep(5);
    if (route === '/api/dsh-workflows/timeline') {
      const found = byRun[parsed.searchParams.get('runId')];
      return found ? reply(found) : reply(notFound('this run has no timeline').json, 404);
    }
    if (route === '/api/dsh-workflows/get') {
      const found = parsed.searchParams.get('name') === NAME ? WORKFLOW : null;
      return found ? reply(found) : reply(notFound('no such workflow').json, 404);
    }
    return reply(notFound('no mock for ' + route).json, 404);
  };

  // ---- ctx: slots, locale (dictionary registry + the face the outlet subscribes to), uiWorkspace, remote ----
  const listeners = new Set();
  const dictionaries = {};
  const entries = [];
  const stopFails = scenario === 'stop-failed';
  const services = {
    uiWorkspace: { openSession() {} },
    remote: { subagents: { interruptByUser: async (childId) => (stopFails ? { accepted: false, error: { message: 'child ' + childId + ' is not running' } } : { accepted: true }) } },
  };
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

  // The Session list the standard `useSessions` prop reads (the subagent projection carries the child mode).
  const sessions = { phase: 'ready', ids: [], byId: {}, projectionsBySession: { 'child-3': { values: { subagent: { mode: 'continuable' } } }, 'child-4': { values: { subagent: { mode: 'one-shot' } } } } };
  const useSessions = (selector) => React.useSyncExternalStore(() => () => {}, () => selector(sessions));
  const useSessionStatus = () => new Map();
  const workspaceService = () => services.uiWorkspace;
  const canOpenSession = () => Boolean(workspaceService());
  const openSession = (target) => { try { workspaceService().openSession(target); return { ok: true }; } catch (error) { return { ok: false, reason: 'failed', error }; } };
  if (fromClient) {
    // The shipped plugin, applied for real: it registers the dictionary and injects its stylesheet.
    card.apply(ctx);
  } else {
    ctx.locale.register(card.NS, window.__SHOT_DICTS__);
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = 'out/card.css';
    document.head.appendChild(sheet);
    card.installRunCard(ctx, { openSession, canOpenSession });
  }
  const entry = entries.find((candidate) => candidate.options.name === 'conversation.chat.node' && candidate.options.key === 'workflow-run');
  if (entry === undefined) throw new Error(fromClient ? 'client.js did not register the workflow run card' : 'the staged section did not register the card');
  const injected = entry.options.inject();
  const t = ctx.locale.bind(entry.options.locale);
  const Card = (props) => h(entry.component, { t, sessionId: 'session-parent', cwd: 'D:/Work_Project/demo', useSessions, useSessionStatus, ...injected, ...props });

  // A stand-in for the conversation column: the cards between a few plain message rows.
  const bubble = (text, who) => h('div', { className: 'bubble', 'data-who': who }, text);
  const LAYOUTS = {
    running: () => [bubble('帮我给最近的改动起草一份发布说明', 'user'), h(Card, { key: 'run', node: RUNNING.node })],
    'running-detail': () => [bubble('帮我给最近的改动起草一份发布说明', 'user'), h(Card, { key: 'run', node: RUNNING.node })],
    crowded: () => [bubble('把实现改造拆给九个子智能体一起做', 'user'), h(Card, { key: 'crowd', node: CROWD.node })],
    'crowded-open': () => [bubble('把实现改造拆给九个子智能体一起做', 'user'), h(Card, { key: 'crowd', node: CROWD.node })],
    folded: () => [bubble('帮我给最近的改动起草一份发布说明', 'user'), h(Card, { key: 'run', node: RUNNING.node })],
    'stop-failed': () => [h(Card, { key: 'run', node: RUNNING.node })],
    completed: () => [bubble('上周那份发布说明重新生成一下', 'user'), h(Card, { key: 'run', node: DONE.node })],
    failed: () => [bubble('再来一次，重点看登录', 'user'), h(Card, { key: 'run', node: FAILED.node })],
    'no-timeline': () => [h(Card, { key: 'run', node: ALONE.node })],
    many: () => [h(Card, { key: 'run', node: MANY.node })],
    timeline: () => [
      bubble('把 code-review 跑一遍', 'user'), h(Card, { key: 'alone', node: ALONE.node }),
      bubble('重新生成发布说明', 'user'), h(Card, { key: 'done', node: DONE.node }),
      bubble('再来一次，重点看登录', 'user'), h(Card, { key: 'failed', node: FAILED.node }),
      bubble('这次的改动也起草一份', 'user'), h(Card, { key: 'running', node: RUNNING.node }),
    ],
  };
  const root = ReactDOM.createRoot(document.getElementById('app'));
  root.render(h('div', { className: 'stage' }, LAYOUTS[scenario]()));

  async function waitFor(condition, label) {
    const started = Date.now();
    while (!condition()) {
      if (Date.now() - started > 10000) throw new Error('timeout waiting for ' + label);
      await sleep(50);
    }
  }
  const settle = async () => {
    await waitFor(() => !document.querySelector('[aria-busy="true"]'), 'pending requests');
    await sleep(250);
  };
  const cardAt = (index) => document.querySelectorAll('.dwf-rc')[index];
  const chipNamed = (root, name) => Array.from(root.querySelectorAll('.dwf-rc-chip-wrap')).find((chip) => chip.querySelector('.dwf-rc-chip-name').textContent === name);
  const buttonNamed = (root, name) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent === name);
  const expand = async (root) => { if (root.querySelector('.dwf-rc-toggle').getAttribute('aria-expanded') !== 'true') { root.querySelector('.dwf-rc-toggle').click(); await sleep(50); } };

  (async () => {
    try {
      await waitFor(() => document.querySelector('.dwf-rc'), 'the card');
      await settle();
      let card = cardAt(0);
      if (scenario === 'running-detail') {
        chipNamed(card, '开发工程师').querySelector('.dwf-rc-chip').click();
      } else if (scenario === 'crowded-open') {
        card.querySelector('.dwf-rc-more').click();
        await sleep(50);
        chipNamed(card, '发布公告').querySelector('.dwf-rc-chip').click();
      } else if (scenario === 'folded') {
        card.querySelector('.dwf-rc-toggle').click();
      } else if (scenario === 'stop-failed') {
        chipNamed(card, '开发工程师').querySelector('.dwf-rc-stop').click();
        await waitFor(() => document.querySelector('.dwf-rc-alert'), 'the stop failure');
        chipNamed(card, '测试工程师').querySelector('.dwf-rc-chip').click();
      } else if (scenario === 'completed') {
        await expand(card);
        card.querySelector('.dwf-rc-script').click();
        await waitFor(() => buttonNamed(card, '查看脚本原文'), 'the saved workflow');
        buttonNamed(card, '查看脚本原文').click();
      } else if (scenario === 'failed') {
        await expand(card);
        chipNamed(card, '架构师').querySelector('.dwf-rc-chip').click();
      } else if (scenario === 'no-timeline') {
        await expand(card);
        card.querySelector('.dwf-rc-script').click();
      } else if (scenario === 'timeline') {
        await expand(cardAt(1));
        await expand(cardAt(2));
      }
      await settle();
    } catch (error) {
      window.__SHOT_ERRORS__.push(String((error && error.stack) || error));
    }
    window.__SHOT_READY__ = true;
  })();
})();
