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
  assert.match(pane.querySelector('.dwf-scriptBar').textContent, /^脚本 · 11 行复制复制路径$/);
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
  assert.deepEqual(buttons, ['运行', '再次运行', '在对话里修订', '提升为全局', '编辑', '删除']);
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('a workflow without arguments and without whenToUse renders the empty-arguments line and no 提升为全局 for globals', async () => {
  await env.mount();
  await env.click(env.qa('.dwf-row').find((row) => row.querySelector('.dwf-tag').textContent === '全局'));
  const pane = env.q('.dwf-detail');
  assert.equal(env.text(pane.querySelector('h2')), 'lint-all');
  assert.match(env.text(pane), /没有参数，直接运行即可。/);
  assert.equal(env.qa('.dwf-sectionTitle', pane).map((el) => el.textContent).includes('适用场景'), false, 'no 适用场景 section without whenToUse');
  assert.deepEqual(env.qa('table.dwf-table th', pane).map((cell) => cell.textContent), ['时间', '状态', '参数', '操作', '会话'], 'no arguments table, only the run history table');
  assert.deepEqual(env.qa('.dwf-actions button', pane).map((button) => button.textContent), ['运行', '再次运行', '在对话里修订', '编辑', '删除']);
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
  assert.equal(env.button('再次运行', pane).disabled, true, 'an invalid workflow cannot run');
  assert.equal(env.button('编辑', pane), undefined, 'nor be edited here');
  assert.equal(env.button('在对话里修订', pane).disabled, false, 'but the Agent can repair it');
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
  assert.deepEqual(env.qa('.dwf-actions button', pane).map((button) => button.textContent), ['运行', '再次运行', '在对话里修订', '编辑', '删除'], 'promote makes no sense for a copy that is already global');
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

// ---- CONTRACT §9.4: detail-page additions ------------------------------------------------------
const detail = () => env.q('.dwf-detail');
const openDetail = async (name = 'code-review') => { await env.mount(); await env.click(env.row(name)); };
const metaField = (field, row) => (row === undefined ? env.q('[data-meta-field="' + field + '"]', detail()) : env.q('[data-meta-row="' + row + '"][data-meta-field="' + field + '"]', detail()));
const saveBar = () => env.q('.dwf-metaBar', detail());

it('the metadata editor opens from 编辑, shows the file as field text and stays quiet while clean', async () => {
  await openDetail();
  assert.ok(env.q('#dwf-meta-form') === null, 'the detail starts in read mode');
  assert.match(env.text(detail()), /Review the current changes for a given focus\./);
  await env.click(env.button('编辑', detail()));
  const form = env.q('#dwf-meta-form');
  assert.ok(form, 'the editor replaces the description and argument sections');
  assert.equal(env.q('dl.dwf-meta code', detail()).textContent, fixtures.ROOT + '/.dsh/workflows/code-review.dwf.js', 'the read-only facts stay');
  assert.ok(env.button('编辑', detail()).getAttribute('aria-pressed'), 'the toggle says it is on');
  assert.deepEqual(env.qa('[data-meta-field]', form).map((input) => [input.dataset.metaRow ?? '', input.dataset.metaField, input.value]).slice(0, 4), [
    ['', 'description', 'Review the current changes for a given focus.'],
    ['', 'whenToUse', 'Use before opening a pull request.'],
    ['0', 'name', 'focus'],
    ['0', 'type', 'string'],
  ]);
  const first = env.qa('tr', form.querySelector('tbody'))[0];
  assert.deepEqual(env.qa('[data-meta-field]', first).filter((input) => input.dataset.metaField !== 'required').map((input) => [input.dataset.metaField, input.tagName.toLowerCase(), input.value]), [
    ['name', 'input', 'focus'], ['type', 'select', 'string'], ['default', 'input', ''], ['description', 'input', 'What to look at'],
  ]);
  assert.equal(first.querySelector('[data-meta-field="required"]').checked, true);
  const round = env.qa('tr', form.querySelector('tbody'))[1];
  assert.deepEqual(env.qa('[data-meta-field]', round).filter((input) => input.dataset.metaField !== 'required').map((input) => [input.dataset.metaField, input.tagName.toLowerCase(), input.value]), [
    ['name', 'input', 'maxRounds'], ['type', 'select', 'number'], ['default', 'input', '2'], ['description', 'input', 'How many passes'],
  ]);
  const json = env.qa('tr', form.querySelector('tbody'))[3];
  assert.equal(json.querySelector('[data-meta-field="default"]').tagName, 'TEXTAREA', 'a json default is edited as text, like the run form');
  assert.equal(json.querySelector('[data-meta-field="default"]').value, '');
  assert.equal(saveBar(), null, 'nothing to save yet');
  assert.equal(callsTo('update-meta').length, 0);
});

it('editing shows the save bar; 放弃更改 restores the file and leaves the editor; a clean editor hides the bar again', async () => {
  await openDetail();
  await env.click(env.button('编辑', detail()));
  await env.type(metaField('description'), 'Changed');
  assert.equal(env.text(saveBar().querySelector('[role="status"]')), '元数据有尚未保存的更改。');
  assert.deepEqual(env.qa('button', saveBar()).map((button) => button.textContent), ['放弃更改', '保存元数据']);
  await env.type(metaField('description'), fixtures.listReview.description);
  assert.equal(saveBar(), null, 'back to the file: nothing to save');
  await env.type(metaField('description'), 'Changed');
  // Escape in a dirty editor does not throw the edits away; it leaves the editor once clean.
  await env.press(env.q('#dwf-meta-form'), 'Escape');
  assert.ok(env.q('#dwf-meta-form'), 'a dirty editor keeps Escape for itself');
  assert.ok(detail(), 'and the detail stays open');
  await env.click(env.button('放弃更改', saveBar()));
  assert.ok(env.q('#dwf-meta-form'), 'the editor stays open');
  assert.equal(metaField('description').value, fixtures.listReview.description, 'the file text is back');
  assert.equal(saveBar(), null);
  await env.press(env.q('#dwf-meta-form'), 'Escape');
  assert.ok(env.q('#dwf-meta-form') === null, 'Escape in a clean editor leaves it');
  assert.ok(detail(), 'the detail itself stays');
  assert.equal(callsTo('update-meta').length, 0, 'nothing was sent');
});

it('saving posts update-meta with the header only, re-reads the detail and the list, and closes the editor', async () => {
  let stored = fixtures.listReview;
  env.setRoute('update-meta', ({ body }) => { stored = { ...fixtures.listReview, ...body.meta, updatedAt: '2026-12-02T04:00:00.000Z' }; return { json: { ok: true, path: fixtures.listReview.path, scope: 'project', warnings: [] } }; });
  env.setRoute('get', () => ({ json: { ...stored, script: fixtures.script } }));
  env.setRoute('list', () => ({ json: { items: [stored, ...fixtures.items.slice(1)] } }));
  await openDetail();
  const getsBefore = callsTo('get').length;
  const listsBefore = callsTo('list').length;
  await env.click(env.button('编辑', detail()));
  await env.type(metaField('description'), '  Review the changes, stricter.  ');
  await env.type(metaField('whenToUse'), '   ');
  await env.type(metaField('description', '0'), 'Look here');
  await env.click(metaField('required', '0')); // focus is no longer required
  await env.type(metaField('default', '1'), '4');
  await env.type(metaField('default', '2'), 'true'); // a boolean default is a select, as in the run form
  await env.type(metaField('default', '3'), '{"a":1}');
  await env.click(env.button('添加参数', detail()));
  await env.type(metaField('name', '4'), 'mode');
  await env.type(metaField('type', '4'), 'number');
  await env.type(metaField('default', '4'), '3.5');
  await env.type(metaField('description', '4'), ' How thorough ');
  // Removing a row: the tags argument goes.
  await env.click(env.q('tbody tr:nth-child(4) button[aria-label="删除参数 tags"]', env.q('#dwf-meta-form')));
  assert.equal(env.qa('tbody tr', env.q('#dwf-meta-form')).length, 4);
  await env.click(env.button('保存元数据', saveBar()));
  const sent = callsTo('update-meta');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'POST');
  assert.equal(sent[0].headers['content-type'], 'application/json');
  assert.deepEqual(sent[0].body, {
    cwd: fixtures.ROOT,
    name: 'code-review',
    scope: 'project',
    meta: {
      description: 'Review the changes, stricter.',
      args: {
        focus: { type: 'string', required: false, description: 'Look here' },
        maxRounds: { type: 'number', required: false, default: 4, description: 'How many passes' },
        strict: { type: 'boolean', required: false, default: true, description: 'Fail on warnings' },
        mode: { type: 'number', required: false, default: 3.5, description: 'How thorough' },
      },
    },
  });
  assert.ok('script' in sent[0].body === false && 'script' in sent[0].body.meta === false, 'the script never travels');
  assert.equal('whenToUse' in sent[0].body.meta, false, 'a blanked whenToUse is dropped');
  assert.ok(env.q('#dwf-meta-form') === null, 'the editor closed');
  assert.equal(callsTo('get').length, getsBefore + 1, 'the detail was read again');
  assert.equal(callsTo('list').length, listsBefore + 1, 'and so was the list');
  await env.flush();
  assert.match(env.text(detail()), /Review the changes, stricter\./);
  assert.equal(env.row('code-review').querySelector('.dwf-rowText').textContent, 'Review the changes, stricter.');
  assert.match(env.text(env.q('.dwf-toast')), /^元数据已保存/);
  assert.ok(env.q('table.dwf-table:not(.dwf-argEdit)', detail()), 'back to the read-only argument table');
});

it('a refused save keeps the editor and its edits with the Host message; a bad field blocks the request', async () => {
  env.setRoute('update-meta', () => ({ status: 500, json: { error: { code: 'internal', message: 'header did not read back: line 2' } } }));
  await openDetail();
  await env.click(env.button('编辑', detail()));
  await env.type(metaField('description'), 'Will not stick');
  await env.click(env.button('保存元数据', saveBar()));
  assert.equal(callsTo('update-meta').length, 1);
  const alert = env.q('#dwf-meta-form .dwf-errorBox');
  assert.equal(alert.getAttribute('role'), 'alert');
  assert.match(env.text(alert), /保存元数据失败/);
  assert.match(env.text(alert), /header did not read back/);
  assert.equal(env.text(alert.querySelector('.dwf-errorBoxCode')), 'internal');
  assert.equal(metaField('description').value, 'Will not stick', 'the edits stay');
  assert.equal(env.button('保存元数据', saveBar()).disabled, false, 'busy state cleared');
  // Field checks: an empty description, a duplicate name and a default that does not fit its type.
  await env.type(metaField('description'), '   ');
  await env.type(metaField('default', '1'), 'yes');
  await env.type(metaField('name', '2'), 'focus');
  await env.type(metaField('default', '3'), '{bad');
  await env.submit(env.q('#dwf-meta-form'));
  assert.equal(callsTo('update-meta').length, 1, 'nothing is sent');
  assert.equal(env.text(env.q('#dwf-meta-description-error')), '说明不能为空');
  assert.equal(env.text(env.q('#dwf-meta-form tbody tr:nth-child(2) .dwf-fieldError')), '「maxRounds」的默认值必须是数字');
  assert.equal(env.text(env.q('#dwf-meta-form tbody tr:nth-child(3) .dwf-fieldError')), '参数名「focus」重复了');
  assert.equal(env.text(env.q('#dwf-meta-form tbody tr:nth-child(4) .dwf-fieldError')), '「tags」的默认值不是合法的 JSON');
  assert.equal(metaField('description').getAttribute('aria-invalid'), 'true');
  await env.type(metaField('name', '2'), 'focus!');
  await env.submit(env.q('#dwf-meta-form'));
  assert.equal(env.text(env.q('#dwf-meta-form tbody tr:nth-child(3) .dwf-fieldError')), '「focus!」不是合法的参数名：只能用字母、数字、_ 和 -，并以字母或 _ 开头');
  await env.type(metaField('name', '2'), 'strict');
  await env.type(metaField('default', '1'), '2');
  await env.type(metaField('default', '3'), '{"ok":true}');
  await env.type(metaField('description'), 'Fine again');
  assert.ok(env.q('#dwf-meta-form .dwf-fieldError') === null, 'every field error is gone');
  await env.submit(env.q('#dwf-meta-form'));
  assert.equal(callsTo('update-meta').length, 2, 'sent once everything fits');
});

it('a workflow whose header does not parse offers no editor; a global copy posts scope: global', async () => {
  await openDetail('broken-flow');
  assert.equal(env.button('编辑', detail()), undefined);
  assert.ok(env.q('#dwf-meta-form') === null);
  env.setRoute('update-meta', () => ({ json: { ok: true, path: 'C:/Users/example/.dsh/workflows/lint-all.dwf.js', scope: 'global', warnings: ['参数 speed 的默认值与类型不符，已丢弃'] } }));
  await env.click(env.row('lint-all'));
  await env.click(env.button('编辑', detail()));
  assert.equal(metaField('description').value, 'Lint every package.');
  assert.ok(env.q('tbody tr', env.q('#dwf-meta-form')) === null, 'no arguments: the table is empty and the add button is there');
  assert.match(env.text(env.q('#dwf-meta-form')), /没有参数，直接运行即可。/);
  await env.type(metaField('description'), 'Lint every package, twice.');
  await env.click(env.button('保存元数据', saveBar()));
  assert.deepEqual(callsTo('update-meta')[0].body, { cwd: fixtures.ROOT, name: 'lint-all', scope: 'global', meta: { description: 'Lint every package, twice.', args: {} } });
  await env.flush();
  const notes = env.qa('.dwf-detail .dwf-notice');
  assert.ok(notes.some((note) => note.getAttribute('role') === 'status' && env.text(note.querySelector('.dwf-noticeTitle')) === '文件头部的提醒' && env.text(note.querySelector('.dwf-noticeBody')) === '文件头部的提醒参数 speed 的默认值与类型不符，已丢弃'), 'the warnings of the answer are listed');
});

it('复制路径 copies the file path and says so', async () => {
  const copied = [];
  Object.defineProperty(env.win.navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { copied.push(text); } } });
  await openDetail();
  const bar = detail().querySelector('.dwf-scriptBar');
  assert.deepEqual(env.qa('button', bar).map((button) => button.textContent), ['复制', '复制路径']);
  assert.equal(bar.querySelectorAll('button')[1].title, fixtures.listReview.path);
  await env.click(bar.querySelectorAll('button')[1]);
  assert.deepEqual(copied, [fixtures.ROOT + '/.dsh/workflows/code-review.dwf.js']);
  assert.equal(env.text(env.q('.dwf-toast')), '已复制路径');
  assert.equal(callsTo('get').length, 1, 'the path comes from the detail already loaded');
});

it('再次运行 on the detail prefills the run dialog from the newest record and submits through run', async () => {
  env.setRoute('run', () => ({ json: { ok: true, runId: 'run-9', jobId: 'job-9', sessionId: 's-new' } }));
  await openDetail();
  await env.click(env.button('再次运行', detail()));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '运行「code-review」');
  // r-3 is the newest record: { focus: 'auth', maxRounds: 3, strict: true }; tags was not given, so it is empty.
  assert.deepEqual(env.qa('[data-arg]', env.q('.dwf-dialog')).map((input) => [input.dataset.arg, input.value]), [
    ['focus', 'auth'], ['maxRounds', '3'], ['strict', 'true'], ['tags', ''],
  ]);
  await env.click(env.button('运行', env.q('.dwf-dialog')));
  assert.deepEqual(callsTo('run')[0].body, { cwd: fixtures.ROOT, name: 'code-review', args: { focus: 'auth', maxRounds: 3, strict: true } });
  assert.equal(await env.waitFor(() => env.openCalls.length === 1), true);
});

it('再次运行 on a history row prefills from that record; a name the file no longer declares becomes a string field', async () => {
  env.setRoute('runs', () => ({ json: { items: [
    { id: 'r-9', name: 'code-review', scope: 'project', args: { focus: 'auth', extra: 5, tags: [1, 2] }, sessionId: 's-9', cwd: fixtures.ROOT, startedAt: '2026-11-30T09:00:00.000Z', endedAt: '2026-11-30T09:05:00.000Z', status: 'completed' },
    { id: 'r-8', name: 'code-review', scope: 'project', args: {}, sessionId: 's-8', cwd: fixtures.ROOT, startedAt: '2026-11-29T09:00:00.000Z', endedAt: '2026-11-29T09:05:00.000Z', status: 'completed' },
  ] } }));
  await openDetail();
  const rows = env.qa('tbody tr', env.q('section[aria-label="运行历史"]'));
  assert.deepEqual(env.qa('.dwf-runActions button', rows[0]).map((button) => button.textContent), ['再次运行', '在对话里修订']);
  await env.click(env.button('再次运行', rows[1]));
  assert.deepEqual(env.qa('[data-arg]', env.q('.dwf-dialog')).map((input) => [input.dataset.arg, input.value]), [['focus', ''], ['maxRounds', '2'], ['strict', 'false'], ['tags', '']], 'a record without arguments gives the plain form');
  await env.press(env.q('.dwf-dialog'), 'Escape');
  assert.ok(env.q('section[aria-label="运行历史"]'), 'the row button did not open the timeline');
  await env.click(env.button('再次运行', rows[0]));
  assert.deepEqual(env.qa('[data-arg]', env.q('.dwf-dialog')).map((input) => [input.dataset.arg, input.type, input.value]), [
    ['focus', 'text', 'auth'], ['maxRounds', 'number', '2'], ['strict', 'select-one', 'false'], ['tags', 'textarea', '[1,2]'], ['extra', 'text', '5'],
  ]);
  assert.equal(env.text(env.q('label[for="dwf-arg-extra"]')), 'extrastring', 'undeclared names fall back to string');
  await env.submit(env.q('#dwf-run-form'));
  assert.deepEqual(callsTo('run')[0].body, { cwd: fixtures.ROOT, name: 'code-review', args: { focus: 'auth', maxRounds: 2, strict: false, tags: [1, 2], extra: '5' } });
});

it('再次运行 with no run record opens the plain form', async () => {
  env.setRoute('runs', () => ({ json: { items: [] } }));
  await openDetail();
  await env.click(env.button('再次运行', detail()));
  assert.deepEqual(env.qa('[data-arg]', env.q('.dwf-dialog')).map((input) => [input.dataset.arg, input.value]), [['focus', ''], ['maxRounds', '2'], ['strict', 'false'], ['tags', '']]);
});

it('在对话里修订 posts the template brief with the supplement, then opens the Session', async () => {
  env.setRoute('create', () => ({ json: { ok: true, sessionId: 's-revise' } }));
  await openDetail();
  const trigger = env.button('在对话里修订', detail());
  await env.click(trigger);
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '修订工作流「code-review」');
  assert.equal(env.text(env.q('.dwf-deletePath')), fixtures.listReview.path);
  assert.equal(env.text(env.q('.dwf-briefPreview')), '请修订工作流「code-review」（' + fixtures.listReview.path + '）', 'nothing to add: the first sentence alone');
  assert.ok(env.document.activeElement === env.q('#dwf-revise-brief'));
  await env.type(env.q('#dwf-revise-brief'), ' 加一个参数决定是否跳过测试 ');
  assert.equal(env.text(env.q('.dwf-briefPreview')), '请修订工作流「code-review」（' + fixtures.listReview.path + '）：加一个参数决定是否跳过测试', 'the preview follows the typing');
  await env.click(env.button('开始', env.q('.dwf-dialog')));
  const sent = callsTo('create');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'POST');
  assert.deepEqual(sent[0].body, { cwd: fixtures.ROOT, brief: '请修订工作流「code-review」（' + fixtures.listReview.path + '）：加一个参数决定是否跳过测试' });
  assert.ok(env.q('.dwf-dialog') === null);
  assert.match(env.text(env.q('.dwf-toast')), /已交给 Agent/);
  assert.equal(await env.waitFor(() => env.openCalls.length === 1), true);
  assert.deepEqual(env.openCalls, ['s-revise']);
});

it('a global workflow appends the keep-it-global sentence, also from a history row', async () => {
  env.setRoute('create', () => ({ json: { ok: true, sessionId: 's-revise' } }));
  await openDetail('lint-all');
  await env.click(env.button('在对话里修订', detail()));
  assert.equal(env.text(env.q('.dwf-briefPreview')), '请修订工作流「lint-all」（C:/Users/example/.dsh/workflows/lint-all.dwf.js）\n它是全局工作流，保存时保持 scope: "global"。');
  await env.type(env.q('#dwf-revise-brief'), ' 也检查样式');
  await env.click(env.button('开始', env.q('.dwf-dialog')));
  assert.equal(callsTo('create')[0].body.brief, '请修订工作流「lint-all」（C:/Users/example/.dsh/workflows/lint-all.dwf.js）：也检查样式\n它是全局工作流，保存时保持 scope: "global"。');
  // The shadowed global copy is global too; the row entry of the history uses the same template.
  env.setRoute('runs', () => ({ json: { items: [{ id: 'r-1', name: 'code-review', scope: 'global', args: {}, sessionId: 's-7', cwd: fixtures.ROOT, startedAt: '2026-11-28T08:00:00.000Z', endedAt: '2026-11-28T08:05:00.000Z', status: 'failed' }] } }));
  await env.click(env.qa('.dwf-row')[4]);
  await env.click(env.button('在对话里修订', env.q('section[aria-label="运行历史"] tbody')));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '修订工作流「code-review」');
  await env.type(env.q('#dwf-revise-brief'), '修一下');
  await env.click(env.button('开始', env.q('.dwf-dialog')));
  assert.equal(callsTo('create')[1].body.brief, '请修订工作流「code-review」（C:/Users/example/.dsh/workflows/code-review.dwf.js）：修一下\n它是全局工作流，保存时保持 scope: "global"。');
});

it('an invalid workflow can be revised in a conversation', async () => {
  env.setRoute('create', () => ({ json: { ok: true, sessionId: 's-revise' } }));
  await openDetail('broken-flow');
  assert.equal(env.button('在对话里修订', detail()).disabled, false);
  await env.click(env.button('在对话里修订', detail()));
  await env.click(env.button('开始', env.q('.dwf-dialog')));
  assert.equal(callsTo('create')[0].body.brief, '请修订工作流「broken-flow」（' + fixtures.listBroken.path + '）');
});

it('the per-run entries and the editor toggle: editing turns the other entries off, 编辑 again closes the editor', async () => {
  await openDetail('release-notes');
  await env.click(env.button('编辑', detail()));
  assert.equal(env.button('再次运行', detail()).disabled, true);
  assert.equal(env.button('在对话里修订', detail()).disabled, true);
  assert.equal(env.qa('.dwf-runActions button', detail())[0].disabled, true, 'history rows too');
  await env.click(env.button('编辑', detail()));
  assert.ok(env.q('#dwf-meta-form') === null, '编辑 again closes the editor');
  assert.equal(env.button('再次运行', detail()).disabled, false);
});