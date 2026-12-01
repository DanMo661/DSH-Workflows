'use strict';
// Page behaviour: registration, list rendering, filters, selection -> detail, invalid and
// shadowed workflows, empty and failure states, project picker, keyboard.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import harness from './harness.cjs';
import fixtures from './fixtures.cjs';

// Every test stops after 15 s: a hang turns red instead of holding up the whole run.
const it = (name, fn) => test(name, { timeout: 15000 }, fn);

const { createEnv, NS } = harness;

let env;
beforeEach(async () => { env = createEnv(); });
afterEach(async () => { await env.dispose(); });

const callsTo = (route) => env.calls.filter((call) => call.route === '/api/dsh-workflows/' + route);
const rowsVisible = () => env.qa('.dwf-row').map((row) => row.querySelector('.dwf-rowTitle').textContent);

it('apply registers the standalone page, the resident integrator, the dictionaries and one owned style tag', async () => {
  assert.equal(env.registration.id, 'dsh-workflows');
  assert.deepEqual(Object.keys(env.plugin).sort(), ['apply', 'inject']);
  assert.deepEqual(env.plugin.inject, ['slots', 'locale']);

  const main = env.entry('main');
  assert.equal(main.options.name, 'main');
  assert.equal(main.options.key, 'workflows');
  assert.equal(main.options.locale, NS);
  const integrator = env.entry('shell.overlay');
  assert.equal(integrator.options.id, 'dsh-workflows-integrator');
  assert.equal(integrator.options.order, 100);
  assert.equal(integrator.options.locale, NS);
  assert.equal(typeof main.options.inject, 'function');
  const injected = main.options.inject();
  assert.deepEqual(Object.keys(injected).sort(), ['api', 'canOpenSession', 'integratorMode', 'officialTitle', 'onModeChange', 'openSession', 'reportSidebar']);
  assert.equal(injected.officialTitle(), null, 'the Tasks page dictionary is not registered in this harness; the sidebar label falls back to the shipped spellings');
  assert.deepEqual(integrator.options.inject(), injected);

  // No sidebar entry while the Tasks page can host the tab; it appears only as the fallback.
  assert.equal(env.entry('sidebar.panellist'), undefined);
  assert.deepEqual(env.win.__dshWorkflows, { mode: 'idle', reason: '', sidebar: { mode: 'idle', reason: '' } });
  injected.onModeChange('standalone', 'tasks page header not found');
  const sidebar = env.entry('sidebar.panellist');
  assert.equal(sidebar.options.id, 'workflows');
  assert.equal(sidebar.options.order, 11);
  assert.equal(sidebar.options.locale, NS);
  assert.equal(sidebar.options.label(), '工作流');
  assert.deepEqual(env.win.__dshWorkflows, { mode: 'standalone', reason: 'tasks page header not found', sidebar: { mode: 'idle', reason: '' } });
  injected.onModeChange('integrated');
  assert.equal(env.entry('sidebar.panellist'), undefined, 'and leaves when the Tasks page is usable again');
  injected.onModeChange('standalone');
  assert.equal(env.entry('sidebar.panellist').options.order, 11, 're-registered on demand');

  assert.deepEqual(env.localeRegistrations, [NS]);
  const styles = env.qa('style[data-plugin="dsh-workflows"]');
  assert.equal(styles.length, 1);
  assert.ok(styles[0].textContent.includes('.dwf-page'));

  await env.dispose(); // plugin unload: the fallback entry, the style and the diagnostics hook all go
  assert.equal(env.win.__dshWorkflows, undefined);
  env = createEnv(); // the disposed env must not leak its style or dictionary
  assert.equal(env.qa('style[data-plugin="dsh-workflows"]').length, 1, 'second apply re-creates exactly one tag');
  await env.unmount();
});

it('a hot reload keeps the diagnostics of the newer instance: the old one removes only its own getter', async () => {
  const old = env;
  env = createEnv(); // the new instance applies first …
  env.entry('main').options.inject().onModeChange('standalone', 'tasks page header not found');
  assert.equal(env.win.__dshWorkflows.mode, 'standalone', 'and it is the new instance that answers');
  await old.dispose(); // … and the old one cleans up afterwards
  assert.deepEqual(env.win.__dshWorkflows, { mode: 'standalone', reason: 'tasks page header not found', sidebar: { mode: 'idle', reason: '' } }, 'still there, still the new instance\'s');
  env.entry('main').options.inject().onModeChange('integrated');
  assert.equal(env.win.__dshWorkflows.mode, 'integrated', 'and it keeps answering');
  await env.dispose(); // the last instance out takes the field with it
  assert.equal(env.win.__dshWorkflows, undefined);
});

it('the fallback sidebar entry renders a currentColor glyph at the requested size and follows the locale', async () => {
  env.entry('main').options.inject().onModeChange('standalone');
  await env.mount('sidebar.panellist', { size: 18, active: true });
  const svg = env.q('svg');
  assert.ok(svg, 'icon is an svg');
  assert.equal(svg.getAttribute('width'), '18');
  assert.equal(svg.getAttribute('height'), '18');
  assert.equal(svg.getAttribute('viewBox'), '0 0 16 16');
  assert.equal(svg.getAttribute('stroke'), 'currentColor');
  assert.equal(svg.parentElement, env.container, 'no wrapper element: the glyph is the row child');
  assert.equal(env.entry('sidebar.panellist').options.label(), '工作流');
  env.setLang('en');
  assert.equal(env.entry('sidebar.panellist').options.label(), 'Workflows');
});

it('the list renders every workflow with name, description and scope tag, for the current session project', async () => {
  await env.mount();
  const section = env.q('section.dwf-page');
  assert.equal(section.getAttribute('aria-label'), '工作流');
  assert.equal(env.text(env.q('h1.dwf-title')), '工作流');
  assert.deepEqual(rowsVisible(), ['code-review', 'release-notes', 'lint-all', 'broken-flow', 'code-review']);

  const review = env.row('code-review');
  assert.equal(review.querySelector('.dwf-tag').textContent, '项目');
  assert.equal(review.querySelector('.dwf-tag').title, '项目级：只在这个项目里可用');
  assert.match(review.querySelector('.dwf-rowSummary').textContent, /Review the current changes for a given focus\./);

  const linter = env.qa('.dwf-row').find((row) => row.querySelector('.dwf-tag').textContent === '全局');
  assert.equal(linter.querySelector('.dwf-rowTitle').textContent, 'lint-all');

  // The main-view Session lives in the untitled `demo` workspace: its basename is the project label and cwd.
  const select = env.q('select.dwf-projectSelect');
  assert.equal(select.value, fixtures.ROOT);
  assert.deepEqual(env.qa('option', select).map((option) => [option.value, option.textContent]), [
    ['D:/Work_Project/shop', 'shop'],
    [fixtures.ROOT, 'demo'],
  ]);
  const listCalls = callsTo('list');
  assert.equal(listCalls.length, 1);
  assert.equal(listCalls[0].query.get('cwd'), fixtures.ROOT);
  assert.equal(listCalls[0].method, 'GET');
  assert.equal(listCalls[0].headers.accept, 'application/json');
});

it('filters narrow the list by scope and search narrows it by name or description', async () => {
  await env.mount();
  const chips = env.qa('.dwf-chip');
  assert.deepEqual(chips.map((chip) => chip.textContent), ['全部', '项目', '全局']);
  assert.equal(chips[0].getAttribute('aria-pressed'), 'true');

  await env.click(chips[2]);
  assert.equal(chips[2].getAttribute('aria-pressed'), 'true');
  assert.equal(chips[0].getAttribute('aria-pressed'), 'false');
  assert.deepEqual(rowsVisible(), ['lint-all', 'code-review']);

  await env.click(chips[1]);
  assert.deepEqual(rowsVisible(), ['code-review', 'release-notes', 'broken-flow']);

  await env.click(chips[0]);
  await env.type(env.q('.dwf-searchInput'), 'release');
  assert.deepEqual(rowsVisible(), ['release-notes']);
  await env.type(env.q('.dwf-searchInput'), 'LINT EVERY');
  assert.deepEqual(rowsVisible(), ['lint-all'], 'search is case-insensitive over descriptions');
  await env.type(env.q('.dwf-searchInput'), 'nope');
  assert.equal(env.qa('.dwf-row').length, 0);
  assert.equal(env.text(env.q('.dwf-stateTitle')), '还没有工作流');
  assert.match(env.text(env.q('.dwf-stateBody')), /没有名字或说明包含「nope」的工作流。/);
  await env.click(env.q('.dwf-searchClear'));
  assert.equal(env.q('.dwf-searchInput').value, '');
  assert.equal(env.qa('.dwf-row').length, 5);
  assert.equal(callsTo('list').length, 1, 'filtering is client-side');
});

it('selecting a row opens the detail: description, when to use, arguments, file, script and run history', async () => {
  await env.mount();
  assert.ok(env.q('.dwf-detail') === null, 'no detail pane before a selection');

  const review = env.row('code-review');
  await env.click(review);
  assert.equal(review.className, 'dwf-row dwf-row--selected');
  assert.equal(review.getAttribute('aria-current'), 'true');

  const pane = env.q('.dwf-detail');
  assert.equal(pane.getAttribute('aria-label'), '工作流详情');
  assert.equal(env.text(pane.querySelector('h2')), 'code-review');
  assert.match(env.text(pane.querySelector('.dwf-detailName')), /项目/);
  assert.equal(pane.querySelector('.dwf-detailActions button').getAttribute('aria-label'), '关闭详情');

  const getCalls = callsTo('get');
  assert.equal(getCalls.length, 1);
  assert.equal(getCalls[0].query.get('cwd'), fixtures.ROOT);
  assert.equal(getCalls[0].query.get('name'), 'code-review');
  assert.equal(getCalls[0].query.get('scope'), 'project', 'scope addresses the exact copy');

  assert.match(env.text(pane), /Review the current changes for a given focus\./);
  assert.match(env.text(pane), /Use before opening a pull request\./);
  assert.match(env.text(pane), /Use before opening a pull request\./);

  const table = pane.querySelector('table.dwf-table');
  const head = Array.from(table.querySelectorAll('th')).map((cell) => cell.textContent);
  assert.deepEqual(head, ['名字', '类型', '必填', '默认值', '说明']);
  const body = Array.from(table.querySelectorAll('tbody tr')).map((tr) => Array.from(tr.children).map((cell) => cell.textContent));
  assert.deepEqual(body, [
    ['focus', 'string', '是', '—', 'What to look at'],
    ['maxRounds', 'number', '否', '2', 'How many passes'],
    ['strict', 'boolean', '否', 'false', 'Fail on warnings'],
    ['tags', 'json', '否', '—', 'Extra labels'],
  ]);

  const meta = pane.querySelector('dl.dwf-meta');
  assert.equal(meta.querySelector('code').textContent, fixtures.ROOT + '/.dsh/workflows/code-review.dwf.js');
  assert.equal(meta.querySelector('time').dateTime, '2026-11-30T08:15:00.000Z');
  assert.ok(meta.querySelector('time').textContent.length > 0);

  const pre = pane.querySelector('.dwf-script pre');
  assert.equal(pre.textContent, fixtures.script);
  assert.equal(pre.getAttribute('aria-label'), '脚本');
  assert.match(pane.querySelector('.dwf-scriptBar').textContent, /^脚本 · 11 行复制$/);
  assert.equal(pane.querySelector('.dwf-scriptBar button').textContent, '复制');
  assert.match(env.text(pane), /只读。要修改，在对话里让 Agent 改写这个文件。/);

  const runsCalls = callsTo('runs');
  assert.equal(runsCalls.length, 1);
  assert.equal(runsCalls[0].query.get('name'), 'code-review');
  assert.equal(runsCalls[0].query.get('limit'), '50');
  const runsTable = pane.querySelector('section[aria-label="运行历史"] table');
  assert.ok(runsTable, 'run history table');
  assert.equal(runsTable.querySelectorAll('tbody tr').length, 4);

  const buttons = env.qa('.dwf-actions button', pane).map((button) => button.textContent);
  assert.deepEqual(buttons, ['运行', '提升为全局', '删除']);
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('a workflow without arguments and without whenToUse renders the empty-arguments line and no 提升为全局 for globals', async () => {
  await env.mount();
  await env.click(env.qa('.dwf-row').find((row) => row.querySelector('.dwf-tag').textContent === '全局'));
  const pane = env.q('.dwf-detail');
  assert.equal(env.text(pane.querySelector('h2')), 'lint-all');
  assert.match(env.text(pane), /没有参数，直接运行即可。/);
  assert.equal(env.qa('.dwf-sectionTitle', pane).map((el) => el.textContent).includes('适用场景'), false, 'no 适用场景 section without whenToUse');
  assert.deepEqual(env.qa('table.dwf-table th', pane).map((cell) => cell.textContent), ['时间', '状态', '参数', '会话'], 'no arguments table, only the run history table');
  assert.deepEqual(env.qa('.dwf-actions button', pane).map((button) => button.textContent), ['运行', '删除']);
  assert.equal(callsTo('get')[0].query.get('scope'), 'global');
});

it('a workflow that failed to parse is marked red in the list with its reason and cannot run', async () => {
  await env.mount();
  const broken = env.row('broken-flow');
  assert.equal(broken.className, 'dwf-row dwf-row--invalid');
  assert.equal(broken.querySelector('.dwf-tag--invalid').textContent, '解析失败');
  assert.match(broken.querySelector('.dwf-rowText').textContent, /line 9: expected 2 spaces of indentation, found 1/);

  await env.click(broken);
  const pane = env.q('.dwf-detail');
  assert.ok(pane.querySelector('.dwf-errorBox[role="alert"]'));
  assert.match(env.text(pane.querySelector('.dwf-errorBox')), /这个文件的头部解析失败，修好之前不能运行。/);
  assert.match(env.text(pane.querySelector('.dwf-errorBox')), /line 9: expected 2 spaces of indentation, found 1/);
  assert.ok(pane.querySelector('.dwf-detailName .dwf-tag--invalid'));
  const run = env.button('运行', pane);
  assert.equal(run.disabled, true);
  assert.equal(run.title, '这个文件的头部解析失败，修好之前不能运行。');
  assert.equal(env.button('提升为全局', pane).disabled, true);
  assert.equal(env.button('删除', pane).disabled, false);
});

it('a global workflow shadowed by a project one explains itself: run and delete act on the global copy, no promote', async () => {
  await env.mount();
  const shadowed = env.qa('.dwf-row')[4];
  assert.equal(shadowed.querySelector('.dwf-rowTitle').textContent, 'code-review');
  await env.click(shadowed);
  const pane = env.q('.dwf-detail');
  assert.equal(env.text(pane.querySelector('.dwf-notice')), '被项目里的同名工作流覆盖：命令会优先用项目那一份，这里的「运行」和「删除」只作用于全局的这一份。');
  assert.equal(pane.querySelector('.dwf-notice').getAttribute('role'), 'status');
  assert.equal(env.button('运行', pane).disabled, false, 'the global copy itself can be run');
  assert.deepEqual(env.qa('.dwf-actions button', pane).map((button) => button.textContent), ['运行', '删除'], 'promote makes no sense for a copy that is already global');
  assert.equal(callsTo('get')[0].query.get('scope'), 'global');
  assert.equal(env.text(pane.querySelector('h2')), 'code-review');
  assert.equal(env.text(pane.querySelector('.dwf-detailName .dwf-tag')), '全局');
});

it('an empty project shows the two ways to create and a working 新建 button', async () => {
  env.setRoute('list', () => ({ json: { items: [] } }));
  await env.mount();
  assert.equal(env.qa('.dwf-row').length, 0);
  const state = env.q('.dwf-state');
  assert.equal(env.text(state.querySelector('.dwf-stateTitle')), '还没有工作流');
  assert.match(env.text(state), /在对话里输入 \/workflow 加上你的需求/);
  assert.match(env.text(state), /或者在这里点「新建」/);
  await env.click(env.button('新建', state));
  assert.ok(env.q('.dwf-dialog'));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '新建工作流');
});

it('a failed list load shows the Host message with a retry that reloads', async () => {
  let attempts = 0;
  env.setRoute('list', (record) => {
    attempts += 1;
    return attempts === 1
      ? { status: 500, json: { error: { code: 'internal', message: 'EACCES: permission denied, scandir' } } }
      : fixtures.defaultRoutes().list(record);
  });
  await env.mount();
  const state = env.q('.dwf-state');
  assert.equal(state.getAttribute('role'), null, 'the wrapper carries no role; the body is the live region');
  assert.equal(state.querySelector('.dwf-stateBody').getAttribute('role'), 'alert');
  assert.equal(env.text(state.querySelector('.dwf-stateTitle')), '工作流加载失败');
  assert.match(env.text(state.querySelector('.dwf-stateDetail')), /^EACCES: permission denied, scandir/);
  assert.equal(env.text(state.querySelector('.dwf-errorBoxCode')), 'internal');
  assert.equal(env.qa('.dwf-row').length, 0);
  await env.click(env.button('重试'));
  assert.equal(attempts, 2);
  assert.equal(env.qa('.dwf-row').length, 5);
  assert.ok(env.q('.dwf-state') === null);
});

it('a network failure and a malformed payload are reported in words, not as raw keys', async () => {
  env.setRoute('list', () => ({ reject: new TypeError('Failed to fetch') }));
  await env.mount();
  assert.match(env.text(env.q('.dwf-stateDetail')), /连不上服务：Failed to fetch/);
  env.setRoute('list', () => ({ json: { nope: true } }));
  await env.click(env.button('重试'));
  assert.equal(env.text(env.q('.dwf-stateDetail')), '服务返回了无法识别的数据');
  assert.equal(env.text(env.q('.dwf-stateTitle')), '工作流加载失败');
});
it('a failed refresh keeps the rows on screen with a compact notice', async () => {
  let attempts = 0;
  env.setRoute('list', (record) => {
    attempts += 1;
    return attempts === 1 ? fixtures.defaultRoutes().list(record) : { status: 503, json: { error: { code: 'internal', message: 'busy' } } };
  });
  env.setRoute('promote', () => ({ json: { ok: true, path: 'C:/Users/example/.dsh/workflows/code-review.dwf.js' } }));
  await env.mount();
  await env.click(env.row('code-review'));
  // 提升为全局 copies the file and reloads the list; that reload fails.
  await env.click(env.button('提升为全局'));
  assert.match(env.text(env.q('.dwf-errorBoxText')), /^busy/);
  assert.equal(env.text(env.q('.dwf-errorBoxCode')), 'internal');
  assert.equal(env.qa('.dwf-row').length, 5, 'previous rows stay readable');
  assert.match(env.text(env.q('.dwf-toast')), /已复制到全局/);
});

it('the project picker lists workspaces and the list follows the chosen cwd', async () => {
  await env.mount();
  await env.type(env.q('select.dwf-projectSelect'), 'D:/Work_Project/shop');
  assert.equal(callsTo('list').length, 2);
  assert.equal(callsTo('list')[1].query.get('cwd'), 'D:/Work_Project/shop');
  assert.deepEqual(rowsVisible(), ['lint-all']);
  // Falls back to the first workspace when the main-view Session has none.
  env.setSessions({ phase: 'ready', ids: [], byId: {}, projectionsBySession: {} });
  env.setWorkspaces([fixtures.workspaces[0]]);
  assert.equal(env.q('select.dwf-projectSelect').value, 'D:/Work_Project/shop');
  assert.equal(env.q('option').textContent, 'shop');
});

it('without any workspace the page explains that a project is needed and disables 新建', async () => {
  env.setWorkspaces([]);
  env.setSessions({ phase: 'ready', ids: [], byId: {}, projectionsBySession: {} });
  await env.mount();
  assert.ok(env.q('select.dwf-projectSelect') === null);
  assert.equal(env.text(env.q('.dwf-stateTitle')), '还没有项目');
  assert.match(env.text(env.q('.dwf-state')), /先在侧栏添加一个工作区/);
  assert.equal(env.button('新建').disabled, true);
  assert.equal(callsTo('list').length, 0);
});

it('the detail loads with a spinner, can fail with retry, and closes on Escape returning focus to its row', async () => {
  let resolveGet;
  env.setRoute('get', () => new Promise((resolve) => { resolveGet = resolve; }));
  await env.mount();
  const row = env.row('release-notes');
  await env.click(row);
  assert.match(env.text(env.q('.dwf-detail')), /正在读取工作流…/);
  assert.ok(env.document.activeElement === env.q('.dwf-detail'), 'detail takes focus for reader context when it opens');

  resolveGet({ status: 404, json: { error: { code: 'not_found', message: 'workflow not found: release-notes' } } });
  await env.flush();
  assert.match(env.text(env.q('.dwf-detail .dwf-stateDetail')), /workflow not found: release-notes/);
  assert.equal(env.text(env.q('.dwf-detail .dwf-errorBoxCode')), 'not_found');
  assert.match(env.text(env.q('.dwf-detail .dwf-stateTitle')), /工作流详情加载失败/);

  env.setRoute('get', fixtures.defaultRoutes().get);
  await env.click(env.button('重试', env.q('.dwf-detail')));
  assert.equal(env.text(env.q('.dwf-detail h2')), 'release-notes');
  assert.ok(env.q('.dwf-detail .dwf-state') === null, 'the error state is gone once the read succeeds');

  await env.press(env.q('.dwf-detail'), 'Escape');
  assert.ok(env.q('.dwf-detail') === null);
  assert.ok(env.document.activeElement === row, 'focus returns to the row that opened the detail');
});

it('a selection that disappears from a refreshed list closes the detail', async () => {
  let items = fixtures.items;
  env.setRoute('list', () => ({ json: { items } }));
  await env.mount();
  await env.click(env.row('release-notes'));
  assert.equal(env.text(env.q('.dwf-detail h2')), 'release-notes');

  items = fixtures.items.filter((item) => item.name !== 'release-notes');
  // Project round trip: both lists reload, the second one without the selected workflow.
  await env.type(env.q('select.dwf-projectSelect'), 'D:/Work_Project/shop');
  await env.type(env.q('select.dwf-projectSelect'), fixtures.ROOT);
  assert.ok(env.q('.dwf-detail') === null);
  assert.ok(env.row('release-notes') === undefined);
});

it('header notes the parser reported show as a small note right above the script', async () => {
  await env.mount();
  await env.click(env.row('release-notes'));
  const note = env.q('.dwf-detail .dwf-notice');
  assert.equal(note.getAttribute('role'), 'status');
  assert.equal(env.text(note.querySelector('.dwf-noticeTitle')), '文件头部的提醒');
  assert.deepEqual(env.qa('.dwf-noticeBody p', note).slice(1).map((line) => line.textContent), ['unknown header key "version" was ignored']);
  assert.ok(note.nextElementSibling !== null && note.nextElementSibling.querySelector('.dwf-script') !== null, 'the note precedes the script');
  await env.click(env.row('code-review'));
  assert.equal(env.qa('.dwf-detail .dwf-notice').length, 0, 'a clean header shows no note');
});

it('a 503 with code unavailable shows the Host message and keeps the retry button', async () => {
  env.setRoute('list', () => ({ status: 503, json: { error: { code: 'unavailable', message: 'sessionController is not mounted in this profile' } } }));
  await env.mount();
  assert.match(env.text(env.q('.dwf-stateDetail')), /sessionController is not mounted in this profile/);
  assert.equal(env.text(env.q('.dwf-errorBoxCode')), 'unavailable');
  assert.ok(env.button('重试'));
});

it('arrow keys move focus between rows and the list is reachable by keyboard', async () => {
  await env.mount();
  const rows = env.qa('.dwf-row');
  rows[0].focus();
  assert.ok(env.document.activeElement === rows[0]);
  await env.press(rows[0], 'ArrowDown');
  assert.ok(env.document.activeElement === rows[1]);
  await env.press(rows[1], 'End');
  assert.ok(env.document.activeElement === rows[4]);
  await env.press(rows[4], 'ArrowDown');
  assert.ok(env.document.activeElement === rows[4], 'clamped at the end');
  await env.press(rows[4], 'ArrowUp');
  assert.ok(env.document.activeElement === rows[3]);
  assert.equal(rows[0].tabIndex, 0, 'rows are plain buttons: natively tabbable');
  assert.equal(env.q('h1').tabIndex, -1);
});
