import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import harness from './harness.cjs';
import fixtures from './fixtures.cjs';

const { createEnv } = harness;
// Every test stops after 15 s: a hang turns red instead of holding up the whole run.
const it = (name, fn) => test(name, { timeout: 15000 }, fn);

// The resident integrator meets a stand-in of the Tasks page (TaskManagerPage.tsx's structure).
// The official title stays untouched and plays the first tab; 工作流 sits right beside it.
const INTEGRATOR = 'shell.overlay';
const PAGE = 'section[data-testid="task-manager-page"]';
let env;
let host;
beforeEach(async () => {
  env = createEnv({ panel: 'schedules' });
  host = fixtures.buildTasksPage(env.document);
  env.document.body.appendChild(host);
});
afterEach(async () => { await env.dispose(); if (host) host.remove(); });

const page = () => env.q(PAGE);
const title = () => env.q('h1', page());
const slot = (kind) => env.q('[data-dwf-slot="' + kind + '"]');
const slotText = (kind) => env.text(slot(kind));
const tab = () => env.q('[role="tab"]', slot('heading'));
const tabSelected = () => tab().getAttribute('aria-selected');
const clickTab = async () => { await env.click(tab()); };
const clickTitle = async () => { await env.click(title()); };
const callsTo = (route) => env.calls.filter((call) => call.route === '/api/dsh-workflows/' + route);
// `window.__dshWorkflows` is a diagnostic field: { mode, reason }.
const diagnostics = () => ('__dshWorkflows' in env.win ? env.win.__dshWorkflows : null);
const official = () => env.qa('.olCj9W_filters, .olCj9W_searchTools, .olCj9W_list', page());
const markers = () => env.qa('[data-dwf-integrated], [data-dwf-tab], [data-dwf-title], [data-dwf-official], [data-dwf-official-actions], [data-dwf-list-pane], [data-dwf-slot]').length;

it('finds the Tasks page header and adds a 工作流 tab right beside the untouched title', async () => {
  const before = host.outerHTML;
  await env.mount(INTEGRATOR);
  assert.deepEqual(diagnostics(), { mode: 'integrated', reason: '', sidebar: { mode: 'idle', reason: '' } });

  // The official title is React's: same text, same markup, no hiding, nothing inserted after it but the tab.
  assert.equal(env.text(title()), '自动化任务');
  assert.equal(title().hasAttribute('data-dwf-hide'), false);
  assert.equal(env.q('[data-dwf-slot="title"]'), null);
  assert.equal(title().getAttribute('tabindex'), '-1', 'its own attributes are left alone');
  assert.equal(title().hasAttribute('data-dwf-title'), true, 'only marked, for styling while the other tab is shown');
  assert.equal(title().nextSibling, slot('heading'), 'the tab slot directly follows the title');
  const headingRow = title().parentElement;
  assert.ok(slot('heading').parentElement === headingRow);
  assert.ok(slot('heading').nextSibling === headingRow.lastElementChild, 'the strip sits between the title and the official 新建');
  const actions = headingRow.lastElementChild;
  assert.ok(actions.hasAttribute('data-dwf-official-actions'));
  assert.deepEqual(env.qa('button', actions).map((button) => button.textContent), ['新建', ''], 'the official button is untouched');

  assert.equal(tab().textContent, '工作流');
  assert.equal(tab().getAttribute('role'), 'tab');
  assert.equal(tab().getAttribute('id'), 'dwf-tab-workflows');
  assert.equal(tabSelected(), 'false', 'the title is the active tab');
  assert.equal(tab().getAttribute('aria-controls'), null, 'no workflows panel exists yet');
  assert.equal(tab().parentElement.getAttribute('role'), 'tablist');
  assert.equal(tab().tabIndex, 0);

  assert.equal(page().getAttribute('data-dwf-integrated'), '');
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations');
  assert.deepEqual(official().map((node) => node.hasAttribute('data-dwf-official')), [true, true, true]);
  assert.ok(page().firstElementChild.hasAttribute('data-dwf-list-pane'));
  assert.equal(env.q('.dwf-rows', page()), null, 'nothing of the workflows list is on the automations tab');
  assert.equal(env.q('.dwf-headingActions', page()), null);
  assert.equal(slotText('body'), '');
  assert.ok(slot('body').parentElement === headingRow.parentElement, 'the body slot belongs to the content column');
  assert.ok(page().lastElementChild === slot('detail'), 'the detail slot is the page root\'s last child');
  assert.equal(env.entry('sidebar.panellist'), undefined, 'integrated: no sidebar entry of its own');
  assert.equal(callsTo('list').length, 1, 'the list is read once for the panel');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
  // Everything the official page owned is as it was; only our markers and slots were added.
  const stripped = host.cloneNode(true);
  for (const node of Array.from(stripped.querySelectorAll('[data-dwf-slot]'))) node.remove();
  for (const node of [stripped, ...stripped.querySelectorAll('*')]) {
    for (const name of node.getAttributeNames()) if (name.startsWith('data-dwf-')) node.removeAttribute(name);
  }
  assert.equal(stripped.outerHTML, before);
});

it('clicking 工作流 dims the title, hides the official content and shows the workflows body and header actions', async () => {
  await env.mount(INTEGRATOR);
  await clickTab();
  assert.equal(page().getAttribute('data-dwf-tab'), 'workflows');
  assert.equal(tabSelected(), 'true');
  assert.equal(tab().getAttribute('aria-controls'), 'dwf-integrated-body');
  assert.equal(env.text(title()), '自动化任务', 'the title is only dimmed (CSS), never rewritten');
  assert.equal(title().hasAttribute('data-dwf-title'), true);

  const body = env.q('#dwf-integrated-body');
  assert.equal(body.getAttribute('role'), 'tabpanel');
  assert.equal(body.getAttribute('aria-labelledby'), 'dwf-tab-workflows');
  assert.ok(body.parentElement === slot('body'));
  assert.deepEqual(env.qa('.dwf-chip', body).map((chip) => chip.textContent), ['全部', '项目', '全局']);
  assert.deepEqual(env.qa('.dwf-rowTitle', body).map((node) => node.textContent), ['code-review', 'release-notes', 'lint-all', 'broken-flow', 'code-review']);
  assert.ok(slot('body').previousElementSibling.classList.contains('olCj9W_list'), 'the body follows the official list inside the content column');
  assert.deepEqual(official().map((node) => node.hasAttribute('data-dwf-official')), [true, true, true], 'official content stays in place, hidden through its marker');

  const headerActions = env.q('.dwf-headingActions', slot('heading'));
  assert.ok(headerActions, 'the workflows header actions replace the official 新建');
  assert.ok(headerActions.parentElement === tab().parentElement.parentElement, 'they live in the same slot, after the tab');
  assert.deepEqual(env.qa('button', headerActions).map((button) => button.textContent), ['新建工作流']);
  assert.equal(env.q('select.dwf-projectSelect', headerActions).value, fixtures.ROOT);
  assert.equal(page().getAttribute('data-dwf-detail'), null);
  assert.equal(slotText('detail'), '');
});

it('selecting a workflow opens the detail as a second column; Escape closes it and returns focus to its row', async () => {
  await env.mount(INTEGRATOR);
  await clickTab();
  const row = env.qa('.dwf-row', slot('body'))[0];
  await env.click(row);
  assert.equal(page().getAttribute('data-dwf-detail'), '');
  const detail = env.q('aside.dwf-detail', slot('detail'));
  assert.ok(detail, 'the detail renders through the slot at the page root');
  assert.equal(env.text(env.q('h2', detail)), 'code-review');
  assert.equal(callsTo('get')[0].query.get('scope'), 'project');
  assert.equal(env.q('.dwf-script pre', detail).textContent, fixtures.script);
  assert.equal(callsTo('runs').length, 1);

  await env.press(detail, 'Escape');
  assert.equal(env.q('aside.dwf-detail', slot('detail')), null);
  assert.equal(page().getAttribute('data-dwf-detail'), null);
  assert.ok(env.document.activeElement === row);
});

it('clicking the dimmed title goes back to 自动化 and puts everything of the official page first again', async () => {
  await env.mount(INTEGRATOR);
  await clickTab();
  await env.click(env.qa('.dwf-row', slot('body'))[0]);
  await clickTitle();
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations');
  assert.equal(tabSelected(), 'false');
  assert.equal(env.text(title()), '自动化任务');
  assert.equal(slotText('body'), '');
  assert.equal(slotText('detail'), '');
  assert.equal(page().getAttribute('data-dwf-detail'), null);
  assert.equal(env.q('.dwf-headingActions', slot('heading')), null, 'the official 新建 is the only create button again');
  assert.deepEqual(official().map((node) => node.hasAttribute('data-dwf-official')), [true, true, true], 'markers stay; only the tab attribute drives the CSS');
  // Clicking the title while already on 自动化 changes nothing.
  await clickTitle();
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations');
  // And back on 工作流: the open selection is still there, shown from the retained data and refreshed in passing.
  await clickTab();
  assert.equal(env.qa('.dwf-row', slot('body')).length, 5);
  assert.ok(env.q('aside.dwf-detail', slot('detail')), 'the detail comes back without a spinner');
  await env.flush();
  assert.equal(callsTo('runs').length, 2, 'one refresh on return, no reload of the list');
  assert.equal(callsTo('list').length, 1);
});

it('the title and the tab are one keyboard strip: arrows move between them, Enter on the title goes back', async () => {
  await env.mount(INTEGRATOR);
  tab().focus();
  await env.press(tab(), 'ArrowRight');
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations', 'nothing to the right of the tab');
  await env.press(tab(), 'ArrowLeft');
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations', 'already on the title tab; focus moves there');
  assert.ok(env.document.activeElement === title());

  await env.press(title(), 'ArrowRight');
  assert.equal(page().getAttribute('data-dwf-tab'), 'workflows');
  assert.equal(await env.waitFor(() => env.document.activeElement === tab()), true, 'focus follows onto the tab');
  await env.press(tab(), 'ArrowLeft');
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations');
  assert.ok(env.document.activeElement === title());

  await env.press(title(), 'Enter');
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations', 'Enter on the title while it is active is a no-op');
  await clickTab();
  await env.press(title(), ' ');
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations', 'Space on the dimmed title goes back');
});

it('the workflows dialog opens from the integrated page and closes back onto its trigger', async () => {
  await env.mount(INTEGRATOR);
  await clickTab();
  await env.click(env.button('新建工作流', slot('heading')));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '新建工作流');
  await env.press(env.q('.dwf-dialog'), 'Escape');
  assert.ok(env.q('.dwf-dialog') === null);
  assert.ok(env.document.activeElement === env.button('新建工作流', slot('heading')), 'focus returns to the header button');
  assert.equal(page().getAttribute('data-dwf-tab'), 'workflows', 'the dialog Escape does not switch tabs');
});

it('a Tasks-page re-render that drops a slot or rebuilds a node is repaired at once', async () => {
  await env.mount(INTEGRATOR);
  const headingRow = title().parentElement;
  headingRow.removeChild(slot('heading'));
  const rebuilt = env.document.createElement('div');
  rebuilt.className = 'olCj9W_list';
  headingRow.parentElement.replaceChild(rebuilt, env.q('.olCj9W_list', page()));
  await env.flush();
  assert.ok(slot('heading'), 'the heading slot is back');
  assert.ok(title().nextSibling === slot('heading'), 'right beside the title again');
  assert.ok(slot('heading').nextSibling === headingRow.lastElementChild, 'and in front of the official actions');
  assert.equal(tab().textContent, '工作流', 'and the tab is rendered into it again');
  assert.equal(rebuilt.hasAttribute('data-dwf-official'), true, 'a rebuilt content node is marked too');
});

it('leaving the panel restores the Tasks page byte for byte, title listeners included', async () => {
  const before = host.outerHTML;
  await env.mount(INTEGRATOR);
  await clickTab();
  await env.click(env.qa('.dwf-row', slot('body'))[0]);
  assert.ok(markers() > 0);
  env.setPanel('conversation');
  await env.flush();
  assert.equal(host.outerHTML, before);
  assert.equal(markers(), 0);
  assert.equal(env.container.textContent, '');
  assert.deepEqual(diagnostics(), { mode: 'idle', reason: '', sidebar: { mode: 'idle', reason: '' } });
  // The title is plain again: clicking it does nothing to the plugin.
  await clickTitle();
  assert.equal(host.outerHTML, before);
  // Back on the panel: the page starts on 自动化 and integrates again.
  env.setPanel('schedules');
  await env.flush();
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations');
  assert.equal(env.text(title()), '自动化任务');
  assert.equal(tab().textContent, '工作流');
  assert.equal(slotText('body'), '');
});

it('unloading the integrator restores the page; the diagnostics stay until the plugin itself unloads', async () => {
  await env.mount(INTEGRATOR);
  await clickTab();
  const before = fixtures.buildTasksPage(env.document).outerHTML;
  await env.unmount();
  assert.equal(host.outerHTML, before);
  await env.press(title(), 'Enter');
  assert.equal(host.outerHTML, before, 'no listener is left on the title');
  assert.deepEqual(diagnostics(), { mode: 'idle', reason: '', sidebar: { mode: 'idle', reason: '' } });
});

it('without a recognizable Tasks page header nothing is touched and the standalone page gets a sidebar entry', async (t) => {
  env.q('h1', page()).remove();
  const before = host.outerHTML;
  await env.mount(INTEGRATOR);
  assert.deepEqual(diagnostics(), { mode: 'searching', reason: '', sidebar: { mode: 'idle', reason: '' } });
  assert.equal(host.outerHTML, before, 'not a byte changed');
  assert.equal(env.entry('sidebar.panellist'), undefined, 'no premature sidebar entry');
  assert.equal(env.entry('main').options.key, 'workflows', 'the standalone page stays registered either way');

  // Let the search give up: the poll keeps running on a timer. The first poll is a real timer
  // started before the mocks; after it fires, every further poll runs on the mocked clock.
  const realSetTimeout = globalThis.setTimeout;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await new Promise((resolve) => realSetTimeout(resolve, 150));
  for (let round = 0; round < 30; round += 1) await env.act(async () => { t.mock.timers.tick(100); });
  assert.equal(diagnostics().mode, 'standalone');
  assert.match(diagnostics().reason, /header not found/);
  const sidebar = env.entry('sidebar.panellist');
  assert.equal(sidebar.options.id, 'workflows');
  assert.equal(sidebar.options.order, 11);
  assert.equal(sidebar.options.label(), '工作流');

  // A later Host update that brings the header back is picked up: the entry leaves again.
  const heading = env.q('.olCj9W_pageHeading', page());
  const h1 = env.document.createElement('h1');
  h1.textContent = '自动化任务';
  heading.insertBefore(h1, heading.firstElementChild);
  for (let round = 0; round < 15; round += 1) await env.act(async () => { t.mock.timers.tick(250); });
  assert.equal(diagnostics().mode, 'integrated');
  assert.equal(env.text(title()), '自动化任务');
  assert.equal(tab().textContent, '工作流');
  assert.equal(env.entry('sidebar.panellist'), undefined, 'the sidebar entry is gone again');
  t.mock.timers.reset();
});

it('switching the UI language relabels the tab', async () => {
  await env.mount(INTEGRATOR);
  env.setLang('en');
  assert.equal(tab().textContent, 'Workflows');
  assert.equal(env.text(title()), '自动化任务', 'the official title belongs to the Host');
  await clickTab();
  assert.deepEqual(env.qa('.dwf-chip', slot('body')).map((chip) => chip.textContent), ['All', 'Project', 'Global']);
  assert.deepEqual(env.qa('button', env.q('.dwf-headingActions', slot('heading'))).map((button) => button.textContent), ['New workflow']);
});

it('standalone: opening our page through the sidebar entry keeps the entry; only an integrated Tasks page withdraws it', async (t) => {
  env.q('h1', page()).remove();
  await env.mount(INTEGRATOR);
  const realSetTimeout = globalThis.setTimeout;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await new Promise((resolve) => realSetTimeout(resolve, 150)); // the first poll runs on a real timer
  const tick = async (ms, rounds) => { for (let round = 0; round < rounds; round += 1) await env.act(async () => { t.mock.timers.tick(ms); }); };
  await tick(100, 30);
  assert.equal(diagnostics().mode, 'standalone');
  assert.ok(env.entry('sidebar.panellist'), 'the fallback entry');

  // The user clicks it: our page is the active panel now, the integrator idles, and the row stays.
  env.setPanel('workflows');
  await tick(100, 3);
  assert.equal(diagnostics().mode, 'idle');
  assert.ok(env.entry('sidebar.panellist'), 'the entry does not vanish with the integrator');
  // Back on the Tasks page the search starts again; the entry is still there, up to the verdict and past it.
  env.setPanel('schedules');
  assert.equal(diagnostics().mode, 'searching');
  assert.ok(env.entry('sidebar.panellist'));
  await tick(100, 30);
  assert.equal(diagnostics().mode, 'standalone');
  assert.ok(env.entry('sidebar.panellist'));

  // A Tasks page that can host the tab is the one thing that makes the entry redundant.
  const heading = env.q('.olCj9W_pageHeading', page());
  const h1 = env.document.createElement('h1');
  h1.textContent = '自动化任务';
  heading.insertBefore(h1, heading.firstElementChild);
  await tick(250, 15);
  assert.equal(diagnostics().mode, 'integrated');
  assert.equal(env.entry('sidebar.panellist'), undefined, 'the sidebar entry is gone again');
  t.mock.timers.reset();
});

it('a dialog left open on the workflows tab does not come back after the panel is left and reopened', async () => {
  await env.mount(INTEGRATOR);
  await clickTab();
  await env.click(env.button('新建工作流', slot('heading')));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '新建工作流');
  env.setPanel('conversation');
  await env.flush();
  assert.equal(env.q('.dwf-dialog') === null, true, 'the dialog goes with the panel');
  env.setPanel('schedules');
  await env.flush();
  await clickTab();
  assert.equal(page().getAttribute('data-dwf-tab'), 'workflows');
  // Boolean on purpose: a stale dialog in the message would be printed as a whole DOM.
  assert.equal(env.q('.dwf-dialog') === null, true, 'and is not restored with it');
  // The page is as it was before the dialog: the list is there and the dialog can be opened afresh.
  assert.equal(env.qa('.dwf-row', slot('body')).length, 5);
  await env.click(env.button('新建工作流', slot('heading')));
  assert.equal(env.text(env.q('.dwf-dialogTitle')), '新建工作流');
});

it('a Tasks page rebuilt from its root is integrated again at once', async () => {
  await env.mount(INTEGRATOR);
  assert.equal(tab().textContent, '工作流');
  // A Host re-render that replaces the page element itself: the old root is gone with its observer.
  const rebuilt = fixtures.buildTasksPage(env.document);
  host.replaceWith(rebuilt);
  host = rebuilt;
  assert.equal(env.q('[role="tab"]', page()), null, 'nothing of ours is in the new page yet');
  await env.flush();
  assert.equal(env.text(title()), '自动化任务', 'the title is the Host\'s');
  assert.equal(tab().textContent, '工作流', 'the tab is rendered into the new page');
  assert.equal(page().getAttribute('data-dwf-integrated'), '');
  assert.equal(page().getAttribute('data-dwf-tab'), 'automations');
  assert.equal(env.entry('sidebar.panellist'), undefined, 'and no fallback entry was needed');
  // It is the same integration as before: leaving restores the new page byte for byte.
  const before = fixtures.buildTasksPage(env.document).outerHTML;
  env.setPanel('conversation');
  await env.flush();
  assert.equal(host.outerHTML, before);
});
