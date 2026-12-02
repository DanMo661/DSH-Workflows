// The run timeline: what the detail area shows after a click on a run-history row (CONTRACT §4
// `timeline`): header and facts, phases with their sub-agents, the script log, its states
// (loading, missing, failed, refreshing), polling, language, the Tasks-page host, and the
// approval handoff answer of `run`.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import harness from './harness.cjs';
import fixtures from './fixtures.cjs';
import {
  timelineRunning, timelineFailed, timelineCompleted, timelineCancelled, timelineEmpty,
  timelineLongLog, timelineMalformed, timelineRoute, runAnswers,
} from './timeline-fixtures.cjs';

// Every test stops after 15 s: a hang turns red instead of holding up the whole run.
const it = (name, fn) => test(name, { timeout: 15000 }, fn);

const { createEnv } = harness;
let env;
beforeEach(async () => { env = createEnv(); });
afterEach(async () => { await env.dispose(); });

// A fresh env whose routes are the default ones plus these timelines by run-history id.
const setup = async (timelines, options = {}) => {
  await env.dispose();
  env = createEnv({ ...options, routes: { ...fixtures.defaultRoutes(), ...options.routes, timeline: timelineRoute(timelines) } });
  return env;
};
const callsTo = (route) => env.calls.filter((call) => call.route === '/api/dsh-workflows/' + route);
const detail = () => env.q('aside.dwf-detail:not(.dwf-timeline)'); // the workflow detail, in either language
const view = () => env.q('aside.dwf-timeline');
const runLinks = () => env.qa('.dwf-runRow .dwf-runLink', env.document); // newest first: r-3, r-2, r-1, r-0
/** Select the workflow, then the run-history row number `index`: its timeline opens. */
const openTimeline = async (index = 0) => {
  await env.mount();
  await env.click(env.row('code-review'));
  const link = runLinks()[index];
  await env.click(link);
  return link;
};
/** Every sub-agent row: [label, status class of its dot, duration, result]. */
const nodes = () => env.qa('.dwf-timelineNode', view()).map((node) => [
  env.text(node.querySelector('.dwf-timelineLabel, .dwf-timelineLink')),
  node.querySelector('.dwf-timelineRail').className,
  env.text(node.querySelector('.dwf-timelineTime')),
  env.text(node.querySelector('.dwf-summary p')),
]);
/** Every section: [title, status text, duration]. The last section holds sub-agents outside any phase. */
const sections = () => env.qa('.dwf-timelinePhase', view()).map((phase) => [
  env.text(phase.querySelector('.dwf-timelinePhaseTitle')),
  env.text(phase.querySelector('.dwf-status')),
  env.text(phase.querySelector('.dwf-timelinePhaseHead .dwf-timelineTime')),
]);
const muted = () => env.qa('.dwf-timelineMuted', view()).map((node) => node.textContent);
const logMessages = () => env.qa('.dwf-timelineLogMessage', view()).map((node) => node.textContent);
const stampOf = (locale, iso, options) => new Intl.DateTimeFormat(locale, options).format(new Date(iso));
const STAMP = { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
const CLOCK = { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };

it("clicking a run-history row replaces the workflow detail with that run's timeline", async () => {
  const data = timelineRunning();
  await setup({ 'run-3': data });
  await openTimeline();
  assert.deepEqual(callsTo('timeline').map((call) => [call.query.get('runId'), call.method]), [['run-3', 'GET']], 'one read, for the clicked run, by the run id the engine gave it');
  assert.equal(detail(), null, 'the workflow detail is gone');
  const pane = view();
  assert.equal(pane.getAttribute('role'), 'region');
  assert.equal(pane.getAttribute('aria-label'), '运行时间线');
  assert.equal(pane.tabIndex, -1);
  assert.ok(env.document.activeElement === pane, 'the view takes focus when it opens, for reader context');
  assert.equal(pane.getAttribute('aria-busy'), null);

  // Header: which workflow, how the run is going, and the way back.
  assert.equal(env.text(pane.querySelector('h2')), 'code-review');
  assert.equal(env.text(pane.querySelector('.dwf-detailBar .dwf-status')), '运行中');
  assert.equal(pane.querySelector('.dwf-detailBar .dwf-status').className, 'dwf-status dwf-status--running');
  assert.equal(env.button('返回工作流详情', pane).tagName, 'BUTTON');

  // The facts, as the run history knows them.
  const facts = pane.querySelector('dl.dwf-meta');
  assert.deepEqual(env.qa('dt', facts).map((dt) => dt.textContent), ['参数', '开始时间', '耗时', '会话']);
  const cells = env.qa('dd', facts);
  assert.equal(cells[0].querySelector('code').textContent, '{"focus":"auth","maxRounds":3,"strict":true}');
  assert.equal(cells[1].querySelector('time').dateTime, data.startedAt);
  assert.equal(cells[1].querySelector('time').textContent, stampOf('zh-CN', data.startedAt, STAMP));
  assert.equal(cells[2].textContent, '已运行 3 分 12 秒', 'a running run counts on from now');
  assert.equal(env.button('打开会话', facts).textContent, '打开会话');
  await env.click(env.button('打开会话', facts));
  assert.deepEqual(env.openCalls, ['s-9'], 'the Session of the run opens through uiWorkspace');

  // Phases in order of start, each with its status and duration; sub-agents in `seq` order.
  assert.deepEqual(sections(), [
    ['审查', '已完成', '2 分 10 秒'],
    ['修复', '运行中', '已运行 50 秒'],
    ['未分阶段', null, ''],
  ]);
  assert.deepEqual(env.qa('.dwf-timelinePhase .dwf-status', pane).map((badge) => badge.className), ['dwf-status dwf-status--completed', 'dwf-status dwf-status--running']);
  assert.deepEqual(nodes(), [
    ['reviewer-auth', 'dwf-timelineRail dwf-status--completed', '1 分 0 秒', 'No blocking issues; one nit: rename fetchUser to loadUser.'],
    ['reviewer-api', 'dwf-timelineRail dwf-status--completed', '1 分 0 秒', 'Found 2 issues in the auth module.'],
    ['fixer', 'dwf-timelineRail dwf-status--running', '已运行 45 秒', null],
    ['planner', 'dwf-timelineRail dwf-status--running', '已运行 30 秒', null],
    ['notifier', 'dwf-timelineRail dwf-status--running', '已运行 10 秒', null],
  ]);
  // The dot sits on the rail of every row, coloured through the shared status classes, and is
  // decoration for assistive technology.
  assert.equal(env.qa('.dwf-timelineRail > .dwf-dot', pane).length, 5);
  assert.equal(env.qa('.dwf-timelineRail[aria-hidden="true"]', pane).length, 5);

  // The script log, oldest first, each line with its time of day.
  assert.deepEqual(env.qa('.dwf-timelineLogLine', pane).map((line) => [line.querySelector('time').dateTime, line.querySelector('.dwf-timelineLogMessage').textContent]),
    data.log.map((entry) => [entry.t, entry.message]));
  assert.equal(env.qa('.dwf-timelineLogLine time', pane)[0].textContent, stampOf('zh-CN', data.log[0].t, CLOCK));
  assert.equal(env.text(pane.querySelector('.dwf-timelineLogBar h3')), '日志4');
  assert.equal(pane.querySelector('.dwf-timelineLogBar button'), null, 'four lines need no toggle');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('a sub-agent with a child Session opens it; one without stays plain text', async () => {
  await setup({ 'run-2': timelineFailed() });
  await openTimeline(1);
  const pane = view();
  const links = env.qa('button.dwf-timelineLink', pane);
  assert.deepEqual(links.map((link) => link.textContent), ['reviewer', 'fixer']);
  assert.equal(links[1].type, 'button');
  assert.equal(links[1].tabIndex, 0, 'a real button: Tab reaches it and Enter clicks it');
  assert.equal(links[1].title, 'child-fixer');
  assert.equal(links[1].getAttribute('aria-label'), '打开 fixer 的会话');
  await env.click(links[1]);
  await env.click(links[0]);
  assert.deepEqual(env.openCalls, ['child-fixer', 'child-reviewer']);
  assert.equal(callsTo('timeline').length, 1, 'opening a child Session does not read the timeline again');

  const plain = env.qa('.dwf-timelineNode', pane)[2];
  assert.equal(plain.querySelector('button'), null, 'no child Session: no link');
  assert.equal(env.text(plain.querySelector('.dwf-timelineLabel')), 'verifier');
  assert.equal(plain.querySelector('.dwf-summary'), null, 'no result: no empty placeholder');
});

it('without uiWorkspace the child Session ids show as text and nothing is a link', async () => {
  await setup({ 'run-3': timelineRunning() }, { uiWorkspace: 'missing' });
  await openTimeline();
  const pane = view();
  assert.equal(env.qa('button.dwf-timelineLink', pane).length, 0);
  assert.equal(env.qa('.dwf-timelineNode code', pane).map((code) => code.textContent).join(' '), 'child-auth child-api child-fixer child-notifier');
  assert.equal(env.text(env.qa('.dwf-timelineNode', pane)[3].querySelector('.dwf-timelineLabel')), 'planner');
  assert.equal(env.qa('.dwf-timelineNode', pane)[3].querySelector('code'), null);
  const session = env.qa('dd', pane).pop();
  assert.equal(session.querySelector('button'), null);
  assert.equal(session.querySelector('code').textContent, 's-9');
  assert.equal(session.querySelector('code').title, '当前环境不能直接打开会话，先显示会话 ID');
  assert.deepEqual(env.qa('button', pane).map((button) => button.textContent), ['返回工作流详情'], 'the way back needs no service');
  assert.deepEqual(env.openCalls, []);
});

it('the back button and Escape return to the workflow detail with focus on the run-history row', async () => {
  await setup({ 'run-2': timelineFailed() });
  const link = await openTimeline(1);
  assert.equal(env.text(view().querySelector('.dwf-detailBar .dwf-status')), '失败');
  await env.click(env.button('返回工作流详情', view()));
  assert.equal(view(), null);
  assert.equal(env.text(detail().querySelector('h2')), 'code-review', 'the workflow is back');
  const again = runLinks()[1];
  assert.notEqual(again, link, 'the history is rendered anew with the detail');
  assert.ok(env.document.activeElement === again, 'focus returns to the run-history row that opened the timeline');

  await env.click(again);
  assert.ok(view(), 'and the timeline opens again');
  assert.ok(env.document.activeElement === view());
  await env.press(view(), 'Escape');
  assert.equal(view(), null);
  assert.ok(env.document.activeElement === runLinks()[1], 'Escape gives the focus back the same way');
  assert.ok(detail(), 'Escape goes back one level only: the workflow detail stays open');
  assert.equal(callsTo('timeline').length, 2);
});

it('a failed run puts its outcome on the phase it left open, and a long node error is clamped and expands', async () => {
  const data = timelineFailed();
  await setup({ 'run-2': data });
  await openTimeline(1);
  const pane = view();
  assert.equal(env.text(pane.querySelector('.dwf-detailBar .dwf-status')), '失败');
  assert.equal(env.qa('dd', pane)[2].textContent, '12 分 0 秒');
  assert.deepEqual(sections(), [
    ['审查', '已完成', '8 分 0 秒'],
    ['修复', '失败', ''],
  ]);
  assert.deepEqual(nodes(), [
    ['reviewer', 'dwf-timelineRail dwf-status--completed', '8 分 0 秒', 'Report: 3 findings.'],
    ['fixer', 'dwf-timelineRail dwf-status--failed', '2 分 30 秒', data.phases[1].agents[0].detail],
    ['verifier', 'dwf-timelineRail dwf-status--cancelled', null, null],
  ]);
  const summaries = env.qa('.dwf-summary', pane);
  assert.equal(summaries.length, 2);
  assert.equal(summaries[0].querySelector('.dwf-summaryToggle'), null, 'a short result shows in full');
  assert.equal(summaries[1].className, 'dwf-summary');
  const toggle = summaries[1].querySelector('.dwf-summaryToggle');
  assert.equal(toggle.textContent, '展开');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  await env.click(toggle);
  assert.equal(summaries[1].className, 'dwf-summary dwf-summary--open');
  assert.equal(toggle.textContent, '收起');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
});

it('a run the Host has no timeline for says so, and the way back stays', async () => {
  const asked = () => callsTo('timeline').map((call) => call.query.get('runId'));
  await setup({}); // the Host keeps nothing: it restarted since
  await openTimeline(2);
  const pane = view();
  const state = pane.querySelector('.dwf-state');
  assert.equal(state.querySelector('.dwf-stateBody').getAttribute('role'), 'status', 'an empty state, not an alert');
  assert.equal(env.text(state.querySelector('.dwf-stateTitle')), '这次运行没有时间线数据');
  assert.equal(env.text(state.querySelector('p')), '这次运行没有留下时间线：它是 Agent 自己发起的、运行记录已被淘汰（超过 200 条）或早于时间线落盘的版本。');
  assert.equal(pane.querySelector('[role="alert"]'), null, 'nothing failed, so nothing to retry');
  assert.equal(env.button('重试', pane), undefined);
  assert.equal(pane.querySelector('.dwf-detailBar .dwf-status'), null, 'no status without an answer');
  assert.equal(env.text(pane.querySelector('h2')), 'code-review', 'the name comes from the run history');
  const cells = env.qa('dd', pane);
  assert.equal(cells[0].textContent, '—', 'this run had no arguments');
  assert.equal(cells[2].textContent, '5 分 0 秒', 'the history record still tells how long it ran');
  assert.equal(env.button('打开会话', pane).textContent, '打开会话', 'and still opens its Session');
  await env.click(env.button('返回工作流详情', pane));
  assert.equal(view(), null);
  assert.ok(detail());
  // A record the engine gave no run id (a foreground run) has only its own id to offer: same answer.
  await env.click(runLinks()[3]);
  assert.equal(env.text(view().querySelector('.dwf-stateTitle')), '这次运行没有时间线数据');
  assert.deepEqual(asked(), ['run-1', 'r-0']);
  assert.equal(callsTo('timeline').length, 2, 'a missing timeline is not polled');
});

it('a failed timeline read shows the Host message with a retry that reloads', async () => {
  let attempts = 0;
  const data = timelineCompleted();
  await setup({ 'run-1': () => {
    attempts += 1;
    return attempts === 1 ? { status: 500, json: { error: { code: 'internal', message: 'timeline store is closed' } } } : { json: data };
  } });
  await openTimeline(2);
  const state = view().querySelector('.dwf-state');
  assert.equal(state.querySelector('.dwf-stateBody').getAttribute('role'), 'alert');
  assert.equal(env.text(state.querySelector('.dwf-stateTitle')), '时间线加载失败');
  assert.match(env.text(state.querySelector('.dwf-stateDetail')), /timeline store is closed/);
  assert.equal(env.text(state.querySelector('.dwf-errorBoxCode')), 'internal');
  assert.ok(env.button('返回工作流详情', view()));
  await env.click(env.button('重试', view()));
  assert.equal(attempts, 2);
  assert.equal(view().querySelector('.dwf-state'), null);
  assert.equal(env.text(view().querySelector('.dwf-detailBar .dwf-status')), '已完成');
});

it('the first read shows a spinner under the header, then the timeline', async () => {
  let release = null;
  const data = timelineCompleted();
  await setup({ 'run-1': () => new Promise((resolve) => { release = resolve; }) });
  await openTimeline(2);
  assert.equal(env.text(view().querySelector('.dwf-detailBar h2')), 'code-review');
  assert.equal(view().querySelector('.dwf-detailBar .dwf-status'), null);
  assert.equal(env.text(view().querySelector('.dwf-state p')), '正在加载时间线…');
  release({ json: data });
  await env.flush();
  assert.equal(view().querySelector('.dwf-state'), null);
  assert.deepEqual(sections(), [['审查', '已完成', '3 分 0 秒']]);
  assert.deepEqual(nodes(), [['reviewer', 'dwf-timelineRail dwf-status--completed', '2 分 30 秒', null]], 'a node without a result shows its name and its time, nothing else');
});

it('a running timeline refreshes every 2 seconds and stops once the Host reports the run finished', async (t) => {
  let status = 'running';
  const data = timelineRunning();
  await setup({ 'run-3': () => ({ json: { ...data, status } }) });
  t.mock.timers.enable({ apis: ['setInterval'] });
  await openTimeline();
  assert.equal(callsTo('timeline').length, 1);
  await env.act(async () => { t.mock.timers.tick(1999); });
  assert.equal(callsTo('timeline').length, 1, 'not before 2 seconds');
  await env.act(async () => { t.mock.timers.tick(1); });
  assert.equal(callsTo('timeline').length, 2);
  await env.act(async () => { t.mock.timers.tick(2000); });
  assert.equal(callsTo('timeline').length, 3);
  status = 'completed';
  await env.act(async () => { t.mock.timers.tick(2000); });
  assert.equal(callsTo('timeline').length, 4);
  assert.equal(env.text(view().querySelector('.dwf-detailBar .dwf-status')), '已完成', 'the badge follows the last answer');
  assert.deepEqual(env.qa('.dwf-timelinePhase .dwf-status', view()).map((badge) => badge.textContent), ['已完成', '已完成'], 'a phase the run left open closes with the run');
  await env.act(async () => { t.mock.timers.tick(60000); });
  assert.equal(callsTo('timeline').length, 4, 'nothing is read once the run is over');
  t.mock.timers.reset();
});

it('a refresh keeps the timeline on screen and marks it busy; a failed refresh adds a compact error with a retry', async (t) => {
  let release = null;
  let answer = 0;
  const data = timelineRunning();
  await setup({ 'run-3': () => {
    answer += 1;
    if (answer === 2) return new Promise((resolve) => { release = resolve; });
    if (answer === 3) return { status: 503, json: { error: { code: 'internal', message: 'timeline store is closed' } } };
    return { json: data };
  } });
  t.mock.timers.enable({ apis: ['setInterval'] });
  await openTimeline();
  await env.act(async () => { t.mock.timers.tick(2000); });
  assert.equal(answer, 2);
  assert.equal(view().getAttribute('aria-busy'), 'true');
  assert.equal(nodes().length, 5, 'the last timeline stays readable meanwhile');
  release({ json: data });
  await env.flush();
  assert.equal(view().getAttribute('aria-busy'), null);
  await env.act(async () => { t.mock.timers.tick(2000); });
  assert.equal(answer, 3);
  const alert = view().querySelector('.dwf-errorBox');
  assert.equal(alert.getAttribute('role'), 'alert');
  assert.match(env.text(alert), /时间线加载失败/);
  assert.match(env.text(alert), /timeline store is closed/);
  assert.equal(nodes().length, 5, 'a failed refresh does not blank the view');
  await env.click(env.button('重试', view()));
  assert.equal(answer, 4);
  assert.equal(view().querySelector('.dwf-errorBox'), null);
  t.mock.timers.reset();
});

it('switching the UI language relabels the open timeline, durations included', async () => {
  const data = timelineCompleted();
  await setup({ 'run-1': data, 'run-3': timelineRunning() });
  await openTimeline(2);
  assert.equal(env.qa('dd', view())[2].textContent, '5 分 0 秒');
  env.setLang('en');
  const pane = view();
  assert.equal(pane.getAttribute('aria-label'), 'Run timeline');
  assert.equal(env.button('Back to workflow', pane).textContent, 'Back to workflow');
  assert.equal(env.text(pane.querySelector('.dwf-detailBar .dwf-status')), 'Completed');
  assert.deepEqual(env.qa('dt', pane).map((dt) => dt.textContent), ['Arguments', 'Started', 'Duration', 'Session']);
  const cells = env.qa('dd', pane);
  assert.equal(cells[1].querySelector('time').textContent, stampOf('en-US', data.startedAt, STAMP));
  assert.equal(cells[2].textContent, '5m 0s');
  assert.equal(env.button('Open session', pane).textContent, 'Open session');
  assert.equal(env.text(pane.querySelector('.dwf-timelinePhaseTitle')), '审查', 'a phase title is the script’s own text');
  assert.equal(env.text(pane.querySelector('.dwf-timelinePhase .dwf-status')), 'Completed');
  assert.deepEqual(nodes(), [['reviewer', 'dwf-timelineRail dwf-status--completed', '2m 30s', null]]);
  assert.equal(env.text(pane.querySelector('.dwf-timelineLogBar h3')), 'Log', 'an empty log shows no line count');
  assert.deepEqual(muted(), ['No log output yet']);

  // A running one, in English: still counted from now.
  await env.click(env.button('Back to workflow', pane));
  await env.click(runLinks()[0]);
  assert.match(env.qa('dd', view())[2].textContent, /^Running for 3m 1[2-9]s$/);
  assert.deepEqual(sections(), [['审查', 'Completed', '2m 10s'], ['修复', 'Running', 'Running for 50s'], ['Outside any phase', null, '']]);
  assert.equal(env.qa('.dwf-timelineLink', view())[2].getAttribute('aria-label'), 'Open the session of fixer');
  env.setLang('zh');
  assert.equal(env.button('返回工作流详情', view()).textContent, '返回工作流详情');
});

it('inside the Tasks page the timeline renders in the detail slot, where the workflow detail was', async () => {
  await setup({ 'run-3': timelineRunning() }, { panel: 'schedules' });
  const host = fixtures.buildTasksPage(env.document);
  env.document.body.appendChild(host);
  try {
    await env.mount('shell.overlay');
    await env.click(env.q('[role="tab"]', env.q('[data-dwf-slot="heading"]')));
    await env.click(env.qa('.dwf-row', env.q('[data-dwf-slot="body"]'))[0]);
    const slot = env.q('[data-dwf-slot="detail"]');
    assert.ok(env.q('aside[aria-label="工作流详情"]', slot));
    await env.click(runLinks()[0]);
    const pane = env.q('aside.dwf-timeline', slot);
    assert.ok(pane, 'the timeline renders through the detail slot at the page root');
    assert.equal(host.getAttribute('data-dwf-detail'), '');
    assert.equal(host.getAttribute('data-dwf-tab'), 'workflows');
    assert.equal(callsTo('timeline')[0].query.get('runId'), 'run-3');
    assert.deepEqual(sections().map((section) => section[0]), ['审查', '修复', '未分阶段']);
    assert.ok(env.document.activeElement === pane);
    await env.press(pane, 'Escape');
    assert.equal(env.q('aside.dwf-timeline', slot), null);
    assert.ok(env.q('aside[aria-label="工作流详情"]', slot), 'back to the workflow, in the same slot');
    assert.ok(env.document.activeElement === runLinks()[0]);
  } finally {
    host.remove();
  }
});

it('a run that has not reached its first phase yet says so', async () => {
  // A cancelled record that has an engine run id, for the second half.
  const cancelled = { ...fixtures.runs[3], runId: 'run-0' };
  await setup({ 'run-3': timelineEmpty(), 'run-0': timelineCancelled() }, { routes: { runs: () => ({ json: { items: [fixtures.runs[0], cancelled] } }) } });
  await openTimeline();
  assert.equal(env.qa('.dwf-timelinePhase', view()).length, 0);
  assert.equal(env.qa('.dwf-timelineNode', view()).length, 0);
  assert.deepEqual(muted(), ['等待第一个阶段…', '暂无日志输出']);
  assert.equal(env.qa('dd', view())[2].textContent, '已运行 5 秒');
  // A run that is over shows no such line, and a phase it cancelled is marked that way (read 已停止, as everywhere else).
  await env.click(env.button('返回工作流详情', view()));
  await env.click(runLinks()[1]);
  assert.equal(callsTo('timeline').pop().query.get('runId'), 'run-0');
  assert.deepEqual(sections(), [['审查', '已停止', '']]);
  assert.deepEqual(muted(), ['暂无日志输出']);
  assert.equal(env.qa('dd', view())[2].textContent, '30 秒');
});

it('the log shows its last 50 lines and expands to all of them', async () => {
  await setup({ 'run-1': timelineLongLog(200) });
  await openTimeline(2);
  assert.equal(logMessages().length, 50);
  assert.equal(logMessages()[0], 'line 151');
  assert.equal(logMessages()[49], 'line 200');
  assert.equal(env.text(view().querySelector('.dwf-timelineLogBar h3')), '日志200');
  const toggle = env.button('显示全部 200 行', view());
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  await env.click(toggle);
  assert.equal(logMessages().length, 200);
  assert.equal(logMessages()[0], 'line 1');
  const back = env.button('只看最近 50 行', view());
  assert.equal(back.getAttribute('aria-expanded'), 'true');
  await env.click(back);
  assert.equal(logMessages().length, 50);
});

it('a payload with arrays missing or full of junk shows what is there', async () => {
  await setup({ 'run-3': timelineMalformed() });
  await openTimeline();
  assert.deepEqual(sections(), [['孤儿阶段', '运行中', '已运行 3 秒']]);
  assert.equal(env.qa('.dwf-timelineNode', view()).length, 0, 'a phase without its agents has no rows');
  assert.deepEqual(logMessages(), ['ok', '42']);
  const stamps = env.qa('.dwf-timelineLogLine time', view());
  assert.equal(stamps[0].textContent, 'not-a-date', 'a stamp that does not parse is shown as it came');
  assert.equal(stamps[1].hasAttribute('datetime'), false, 'a line without a stamp has no time element attribute');
  assert.equal(stamps[1].textContent, '');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('an approval handoff says so, opens the Session and reads no timeline', async () => {
  await setup({ 'run-3': timelineRunning() }, { routes: { run: () => runAnswers.handoff } });
  await env.mount();
  await env.click(env.row('code-review'));
  await env.click(env.button('运行', detail()));
  await env.type(env.q('[data-arg="focus"]'), 'auth');
  await env.click(env.button('运行', env.q('.dwf-dialog')));
  assert.equal(env.q('.dwf-dialog'), null);
  const toast = env.q('.dwf-toast');
  assert.equal(toast.className, 'dwf-toast', 'an ordinary notice, not an error');
  assert.equal(env.text(toast.querySelector('.dwf-toastText')), '当前模式需要审批，已交给 Agent 在那个会话里运行');
  assert.equal(env.openCalls.length, 0, 'the notice paints first');
  assert.equal(await env.waitFor(() => env.openCalls.length === 1), true);
  assert.deepEqual(env.openCalls, ['s-new'], 'the Session opens as after any other start');
  assert.equal(env.q('.dwf-toast--error'), null);
  assert.equal(view(), null, 'nothing is opened for a run that is not ours');
  assert.equal(callsTo('timeline').length, 0, 'and no timeline is read');
  assert.ok(detail(), 'the detail stays underneath');
  // In English the same answer gets the English notice (a notice keeps the words of the moment).
  env.setLang('en');
  await env.click(env.button('Run', detail()));
  await env.type(env.q('[data-arg="focus"]'), 'auth');
  await env.click(env.button('Run', env.q('.dwf-dialog')));
  assert.equal(env.text(env.q('.dwf-toast .dwf-toastText')), 'The current mode needs approval, so the Agent runs it in that session');
  assert.equal(callsTo('timeline').length, 0, 'still no timeline read');
});
