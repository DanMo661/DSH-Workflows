import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import harness from './harness.cjs';
import fixtures from './fixtures.cjs';

// Every test stops after 15 s: a hang turns red instead of holding up the whole run.
const it = (name, fn) => test(name, { timeout: 15000 }, fn);

const { createEnv } = harness;
let env;
beforeEach(async () => { env = createEnv(); });
afterEach(async () => { await env.dispose(); });

const callsTo = (route) => env.calls.filter((call) => call.route === '/api/dsh-workflows/' + route);
const openDetail = async () => { await env.mount(); await env.click(env.row('code-review')); };
const history = () => env.q('.dwf-detail section.dwf-section'); // the run history is the page's only <section> in the detail
const rows = () => env.qa('tbody tr', history());

it('run history lists time, status, arguments and a session action for every record', async () => {
  await openDetail();
  assert.equal(env.text(history().querySelector('.dwf-sectionTitle')), '运行历史4');
  assert.deepEqual(env.qa('thead th', history()).map((cell) => cell.textContent), ['时间', '状态', '参数', '操作', '会话']);
  assert.equal(rows().length, 4);
  const [running, failed, completed, cancelled] = rows();
  assert.deepEqual(env.qa('.dwf-status', history()).map((badge) => [badge.textContent, badge.className]), [
    ['运行中', 'dwf-status dwf-status--running'],
    ['失败', 'dwf-status dwf-status--failed'],
    ['已完成', 'dwf-status dwf-status--completed'],
    ['已停止', 'dwf-status dwf-status--cancelled'],
  ]);
  assert.equal(running.querySelector('.dwf-args').textContent, '{"focus":"auth","maxRounds":3,"strict":true}');
  assert.equal(failed.querySelector('.dwf-args').textContent, '{"focus":"api"}');
  assert.equal(completed.querySelector('.dwf-args').textContent, '无参数');
  assert.equal(running.querySelector('time').getAttribute('datetime'), '2026-11-30T09:00:00.000Z');
  // Absolute times use the UI locale and the machine zone: 09:00Z formatted like the implementation does.
  const expectedStamp = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date('2026-11-30T09:00:00.000Z'));
  assert.equal(env.qa('tbody .dwf-runTime', history())[0].firstChild.textContent, expectedStamp);
  const sessionButtons = () => env.qa('tbody td:last-child button', history()).map((button) => button.textContent);
  assert.deepEqual(sessionButtons(), ['打开会话', '打开会话', '打开会话', '打开会话']);
  // Only the failed run carries a summary (the error text); a completed run shows no empty result cell.
  assert.deepEqual(env.qa('tbody .dwf-summary', history()).map((node) => node.closest('tr').querySelector('.dwf-status').textContent), ['失败']);
});

it('an unknown status is spelled out and rendered neutral', async () => {
  env.setRoute('runs', () => ({ json: { items: [{ id: 'r-x', name: 'code-review', scope: 'project', args: {}, sessionId: 's-1', cwd: fixtures.ROOT, startedAt: '2026-11-30T09:00:00.000Z', status: 'paused' }] } }));
  await openDetail();
  assert.equal(env.text(env.q('.dwf-status', history())), '未知');
  assert.equal(env.q('.dwf-status', history()).className, 'dwf-status dwf-status--unknown');
});

it('打开会话 opens that Session through uiWorkspace', async () => {
  await openDetail();
  const buttons = env.qa('tbody td:last-child button', history());
  await env.click(buttons[1]);
  await env.click(buttons[2]);
  assert.deepEqual(env.openCalls, ['s-8', 's-7']);
});

it('without uiWorkspace the table shows the Session id instead of an action', async () => {
  env = createEnv({ uiWorkspace: 'missing' });
  await openDetail();
  assert.equal(env.qa('tbody td:last-child button', history()).length, 0);
  assert.deepEqual(env.qa('tbody td:last-child code', history()).map((code) => code.textContent), ['s-9', 's-8', 's-7', 's-6']);
  assert.equal(env.qa('tbody td:last-child code', history())[0].title, '当前环境不能直接打开会话，先显示会话 ID');
});

it('when opening a Session throws, the page explains instead of failing silently', async () => {
  env = createEnv({ uiWorkspace: 'throw' });
  await openDetail();
  await env.click(env.qa('tbody td:last-child button', history())[0]);
  assert.equal(env.text(env.q('.dwf-toast--error')), '打不开会话：sessions.retain: unknown session s-9');
});

it('a long error summary is clamped to two lines and expands on request; a short one has no toggle', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  await openDetail();
  const summaries = env.qa('.dwf-summary', history());
  assert.equal(summaries.length, 1);
  const long = summaries[0];
  assert.equal(long.className, 'dwf-summary');
  assert.match(long.querySelector('p').textContent, /^Error: AGENT_START provider not registered\n/);
  const toggle = long.querySelector('.dwf-summaryToggle');
  assert.equal(toggle.textContent, '展开');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  await env.click(toggle);
  assert.equal(long.className, 'dwf-summary dwf-summary--open');
  assert.equal(toggle.textContent, '收起');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  // The next poll (a run is still in progress) brings a short summary.
  env.setRoute('runs', () => ({ json: { items: [{ id: 'r-s', name: 'code-review', scope: 'project', args: {}, sessionId: 's-1', cwd: fixtures.ROOT, startedAt: '2026-11-30T09:00:00.000Z', status: 'failed', summary: 'Error: AGENT_START' }] } }));
  await env.act(async () => { t.mock.timers.tick(5000); });
  assert.equal(env.text(env.q('.dwf-summary p')), 'Error: AGENT_START');
  assert.ok(env.q('.dwf-summary .dwf-summaryToggle') === null, 'a short summary has no toggle');
  t.mock.timers.reset();
});

it('run history refreshes every 5 seconds while a run is running and stops when none is', async (t) => {
  let running = true;
  env.setRoute('runs', () => ({ json: { items: [{ id: 'r-3', name: 'code-review', scope: 'project', args: {}, sessionId: 's-9', cwd: fixtures.ROOT, startedAt: '2026-11-30T09:00:00.000Z', status: running ? 'running' : 'completed' }] } }));
  t.mock.timers.enable({ apis: ['setInterval'] });
  await openDetail();
  assert.equal(callsTo('runs').length, 1);
  await env.act(async () => { t.mock.timers.tick(4999); });
  assert.equal(callsTo('runs').length, 1, 'not before 5 seconds');
  await env.act(async () => { t.mock.timers.tick(1); });
  assert.equal(callsTo('runs').length, 2);
  await env.act(async () => { t.mock.timers.tick(5000); });
  assert.equal(callsTo('runs').length, 3);
  running = false;
  await env.act(async () => { t.mock.timers.tick(5000); });
  assert.equal(callsTo('runs').length, 4);
  await env.act(async () => { t.mock.timers.tick(60000); });
  assert.equal(callsTo('runs').length, 4, 'polling stops once no run is in progress');
  t.mock.timers.reset();
});

it('a finished history is not polled', async (t) => {
  env.setRoute('runs', () => ({ json: { items: [{ id: 'r-1', name: 'code-review', scope: 'project', args: {}, sessionId: 's-7', cwd: fixtures.ROOT, startedAt: '2026-11-30T09:00:00.000Z', endedAt: '2026-11-30T09:05:00.000Z', status: 'completed' }] } }));
  t.mock.timers.enable({ apis: ['setInterval'] });
  await openDetail();
  await env.act(async () => { t.mock.timers.tick(20000); });
  assert.equal(callsTo('runs').length, 1);
  t.mock.timers.reset();
});

it('polling pauses while the page is hidden and refreshes once on return', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  await openDetail();
  const visibility = (value) => {
    Object.defineProperty(env.document, 'visibilityState', { configurable: true, get: () => value });
    env.act(() => { env.document.dispatchEvent(new env.win.Event('visibilitychange')); });
  };
  visibility('hidden');
  await env.act(async () => { t.mock.timers.tick(15000); });
  assert.equal(callsTo('runs').length, 1, 'nothing is fetched while hidden');
  visibility('visible');
  await env.flush();
  assert.equal(callsTo('runs').length, 2, 'one refresh on return');
  await env.act(async () => { t.mock.timers.tick(5000); });
  assert.equal(callsTo('runs').length, 3, 'polling resumes');
  t.mock.timers.reset();
});

it('unmounting stops the poll and the clock and drops the subscriptions', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  await openDetail();
  assert.equal(callsTo('runs').length, 1);
  await env.unmount();
  await env.act(async () => { t.mock.timers.tick(120000); });
  assert.equal(callsTo('runs').length, 1, 'nothing is fetched after unmount');
  Object.defineProperty(env.document, 'visibilityState', { configurable: true, get: () => 'visible' });
  env.act(() => { env.document.dispatchEvent(new env.win.Event('visibilitychange')); });
  env.setLang('en');
  await env.flush();
  assert.equal(callsTo('runs').length, 1, 'no visibility or locale listener is left behind');
  assert.equal(env.qa('style[data-plugin="dsh-workflows"]').length, 1, 'the style belongs to apply(), not to the mount');
  t.mock.timers.reset();
});

it('a failed history read shows the message with a retry, and an empty history says so', async () => {
  env.setRoute('runs', () => ({ status: 500, json: { error: { code: 'internal', message: 'runs.json is not readable' } } }));
  await openDetail();
  const alert = history().querySelector('.dwf-errorBox');
  assert.equal(alert.getAttribute('role'), 'alert');
  assert.match(env.text(alert), /运行记录加载失败/);
  assert.match(env.text(alert), /runs\.json is not readable/);
  assert.equal(env.text(env.q('.dwf-errorBoxCode')), 'internal');
  env.setRoute('runs', () => ({ json: { items: [] } }));
  await env.click(env.button('重试', history()));
  assert.equal(history().querySelector('.dwf-errorBox'), null);
  assert.equal(env.text(history()), '运行历史0还没有运行记录。');
});

it('relative time follows the UI language and the records order stays newest first', async () => {
  await openDetail();
  const relative = env.qa('.dwf-runRelative', history()).map((node) => node.textContent);
  assert.equal(relative.length, 4);
  // "yesterday" is what RelativeTimeFormat answers for one day back with numeric: 'auto', and
  // "前天" / "2 days ago" once the fixed fixture dates are more than a day old.
  assert.match(relative[0], /天前$|^刚刚$|小时前$|^昨天$|^前天$/);
  env.setLang('en');
  const english = env.qa('.dwf-runRelative', history()).map((node) => node.textContent);
  assert.match(english[0], /day ago$|days ago$|^just now$|hours? ago$|^yesterday$/);
  assert.deepEqual(env.qa('thead th', history()).map((cell) => cell.textContent), ['Time', 'Status', 'Arguments', 'Actions', 'Session']);
  assert.deepEqual(env.qa('.dwf-status', history()).map((badge) => badge.textContent), ['Running', 'Failed', 'Completed', 'Stopped']);
  assert.equal(env.qa('.dwf-args', history())[2].textContent, 'no arguments');
});
