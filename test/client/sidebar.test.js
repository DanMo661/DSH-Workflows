import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import harness from './harness.cjs';
import fixtures from './fixtures.cjs';
import sidebar from './sidebar-fixtures.cjs';
import vendor from './vendor.cjs';

// Every test stops after 15 s: a hang turns red instead of holding up the whole run.
const it = (name, fn) => test(name, { timeout: 15000 }, fn);

// The resident sidebar label meets a replica of the sidebar's panel list (SidebarRoot.tsx's
// PanelRow). Wide, the row of the Tasks page reads 自动化与工作流 instead of the Host's 自动化任务;
// in the rail it is the icon alone and nothing is touched.
const { createEnv, React, h, act, NS } = harness;
const require = createRequire(import.meta.url);
const ReactDOMClient = require(path.join(vendor.VENDOR, 'node_modules', 'react-dom', 'client'));

const ENTRY = 'dsh-workflows-sidebar'; // our shell.overlay entry
const INTEGRATOR = 'dsh-workflows-integrator'; // the Tasks-page integrator's
const SLOT = '[data-dwf-sidebar-slot]';
const HIDE = 'data-dwf-sidebar-hide';
const TITLE = '.dwf-sidebar-title';
const OURS = '自动化与工作流';
const OURS_EN = 'Automations & Workflows';
const INTEGRATED = { mode: 'integrated', reason: '' };

let env; // the env of the test currently running
let host; // the sidebar replica (the nav)
let page; // the Tasks page replica, where a test needs both surfaces
let scratch = []; // nodes a test put on the shared document besides the replicas
let beside = null; // unmounts a second React root (two overlay entries at once)
// One jsdom document serves the whole file: whatever a test left on it would be met by the next
// one's label, which scans the document for the row.
afterEach(async () => {
  if (beside) { const unmount = beside; beside = null; await unmount(); }
  if (env) { const current = env; env = undefined; await current.dispose(); }
  for (const node of [host, page, ...scratch]) if (node) node.remove();
  host = null;
  page = null;
  scratch = [];
});

/** A fresh env with the replica on it (not mounted yet), so a test can read the Host's markup first. */
async function prepareSidebar({ lang, dictionaries, ...options } = {}) {
  if (env) { const current = env; env = undefined; await current.dispose(); }
  if (host) host.remove();
  env = createEnv({ lang });
  for (const [ns, dicts] of Object.entries(dictionaries || {})) env.ctx.locale.register(ns, dicts);
  host = sidebar.buildSidebar(env.document, options);
  env.document.body.appendChild(host);
  return env;
}
const mount = () => env.mount('shell.overlay', {}, { id: ENTRY });

// The panel rows of the replica (the unpin button has no icon and is no panel row).
const rows = () => env.qa('button', host).filter((button) => button.querySelector('span[aria-hidden="true"] svg'));
const row = (index = 0) => rows()[index];
const glyph = (button) => button.children[0];
const official = (button) => button.children[1]; // the title span, while wide: ours is inserted after it
/** The row's own slot, or null: read by position so that a missing one is not looked up document-wide. */
const slotOrNone = (button) => Array.from(button.children).find((child) => child.hasAttribute('data-dwf-sidebar-slot')) || null;
// Counts and text only: a node that reaches a failing assertion is dumped with everything React hangs on it.
const slots = (root = env.document) => env.qa(SLOT, root).length;
const titles = () => env.qa(TITLE);
const titleText = () => titles().map((node) => node.textContent);
const state = () => env.win.__dshWorkflows.sidebar; // the diagnostics the label reports through
/** A change React would make, then the microtask that re-applies and the render into the slot. */
async function rerender(change) {
  await act(async () => { change(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  await env.flush();
}
/** A title span as React mounts it on expand: a fresh node with the official label. */
const freshTitle = (label = sidebar.TITLE_ZH) => sidebar.buildSidebar(env.document, { label }).querySelectorAll('nav > div > button > span')[1];
/** The replica's markup as the Host wrote it: our slot and marker gone, the accessible name put back. */
function officialMarkup(node, label) {
  const clone = node.cloneNode(true);
  for (const stale of Array.from(clone.querySelectorAll(SLOT))) stale.remove();
  for (const element of [clone, ...clone.querySelectorAll('*')]) {
    for (const name of element.getAttributeNames()) if (name === HIDE) element.removeAttribute(name);
  }
  clone.querySelector('button[aria-label="' + OURS + '"]').setAttribute('aria-label', label);
  return clone.outerHTML;
}
/** Mount our entry on a second root beside the one env.mount owns (the harness holds a single root). */
async function mountBeside(id) {
  const entry = env.entry('shell.overlay', id);
  const injected = entry.options.inject();
  function Outlet() {
    React.useSyncExternalStore(env.ctx.locale.subscribe, () => env.ctx.locale.getSnapshot().revision);
    return h(entry.component, { t: env.ctx.locale.bind(entry.options.locale), ...injected });
  }
  const container = env.document.createElement('div');
  env.document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);
  await act(async () => { root.render(h(Outlet)); });
  await env.flush();
  return async () => {
    await act(async () => { root.unmount(); });
    container.remove();
    await env.flush();
  };
}

it('registers a second shell.overlay entry with the same inject face as the integrator', () => {
  env = createEnv();
  const entry = env.entry('shell.overlay', ENTRY);
  assert.ok(entry, 'the entry is registered');
  assert.equal(entry.options.name, 'shell.overlay');
  assert.equal(entry.options.order, 101);
  assert.equal(entry.options.locale, NS);
  assert.deepEqual(Object.keys(entry.options.inject()).sort(), ['api', 'canOpenSession', 'integratorMode', 'officialTitle', 'onModeChange', 'openSession', 'reportSidebar']);
  const overlays = env.entries.filter((candidate) => candidate.alive && candidate.options.name === 'shell.overlay');
  assert.deepEqual(overlays.map((candidate) => candidate.options.id), [INTEGRATOR, ENTRY]);
  assert.deepEqual(state(), { mode: 'idle', reason: '' }, 'nothing is reported before it mounts');
});

it('wide: the official title is hidden, ours takes its place and the accessible name follows', async () => {
  await prepareSidebar({ active: true, unpin: true, others: true });
  const button = row(1);
  const title = official(button);
  const icon = glyph(button).firstElementChild;
  const iconMarkup = icon.outerHTML;
  const glyphMarkup = glyph(button).outerHTML;
  const attributes = Object.fromEntries(button.getAttributeNames().map((name) => [name, button.getAttribute(name)]));
  const around = env.qa('nav > div', host).map((node) => node.outerHTML);
  await mount();

  // Ours sits right after the official title, which is only marked (the stylesheet hides it) and never rewritten.
  assert.equal(title.textContent, sidebar.TITLE_ZH);
  assert.equal(title.hasAttribute(HIDE), true);
  assert.ok(title.nextElementSibling === env.q(SLOT), 'the slot directly follows the official title');
  assert.ok(env.q(SLOT).parentElement === button);
  assert.ok(button.lastElementChild === slotOrNone(button), 'and nothing follows it');
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(titles()[0].className, 'dwf-sidebar-title');
  assert.ok(titles()[0].parentElement === env.q(SLOT), 'rendered into the slot');
  assert.equal(button.getAttribute('aria-label'), OURS, 'the accessible name is what is shown');
  assert.deepEqual(state(), INTEGRATED);
  const style = env.q('style[data-plugin="dsh-workflows"]').textContent;
  assert.ok(style.includes('[data-dwf-sidebar-hide]{display:none!important}'), 'a rule hides the marked title');
  assert.ok(style.includes('[data-dwf-sidebar-slot]{display:contents}'), 'the slot is boxless: our title is the flex item');
  assert.equal(env.win.getComputedStyle(title).display, 'none', 'the marker hides the official title');

  // The icon, the row's other attributes and the rows around it stay the Host's.
  assert.ok(glyph(button).firstElementChild === icon);
  assert.equal(icon.outerHTML, iconMarkup);
  assert.equal(glyph(button).outerHTML, glyphMarkup);
  assert.ok(glyph(button).nextElementSibling === title);
  assert.equal(officialMarkup(button.parentElement, sidebar.TITLE_ZH), around[1], 'the entry as the Host wrote it');
  assert.deepEqual([0, 2].map((index) => env.qa('nav > div', host)[index].outerHTML), [around[0], around[2]]);
  // Of the row's attributes only the accessible name differs.
  assert.deepEqual(Object.fromEntries(button.getAttributeNames().map((name) => [name, button.getAttribute(name)])), { ...attributes, 'aria-label': OURS });
  assert.equal(env.container.textContent, '', 'the overlay itself renders nothing');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));

  // A re-render of the list that leaves the row alone changes nothing (one slot, one title).
  const slotNode = env.q(SLOT);
  const titleNode = titles()[0];
  await rerender(() => { row(0).setAttribute('aria-current', 'page'); button.removeAttribute('aria-current'); });
  assert.ok(env.q(SLOT) === slotNode);
  assert.ok(titles()[0] === titleNode);
  assert.equal(slots(), 1);
  assert.equal(titles().length, 1);
  assert.equal(button.getAttribute('aria-label'), OURS);
  assert.deepEqual(state(), INTEGRATED);
});
/** The row's own slot, or null: read by position so that a missing one is not looked up document-wide. */
it('rail: the icon row is left alone, down to the byte', async () => {
  await prepareSidebar({ wide: false, others: true });
  const before = host.outerHTML;
  await mount();
  assert.equal(host.outerHTML, before, 'not a byte changed');
  assert.equal(row(1).children.length, 1, 'no title, no slot');
  assert.equal(row(1).getAttribute('aria-label'), sidebar.TITLE_ZH);
  assert.equal(slots(), 0);
  assert.equal(titles().length, 0);
  assert.deepEqual(state(), { mode: 'narrow', reason: '' }, 'found, and nothing to relabel: the tooltip is the Host\'s');
  await env.unmount();
  assert.equal(host.outerHTML, before);
  assert.deepEqual(state(), { mode: 'idle', reason: '' });
});

it('wide to rail and back: the slot leaves with the title and returns right after the new one', async () => {
  await prepareSidebar({ active: true });
  const button = row();
  const first = official(button);
  await mount();
  assert.deepEqual(titleText(), [OURS]);

  // React collapses the sidebar: at settle the title span unmounts.
  await rerender(() => first.remove());
  assert.equal(slots(), 0, 'our slot goes with it');
  assert.equal(titles().length, 0);
  assert.equal(button.children.length, 1);
  assert.equal(button.getAttribute('aria-label'), sidebar.TITLE_ZH, 'the accessible name is the Host\'s again');
  assert.equal(first.hasAttribute(HIDE), false, 'the title span is given back as it was');
  assert.deepEqual(state(), { mode: 'narrow', reason: '' });

  // It expands again: React appends a fresh title span.
  const second = freshTitle();
  await rerender(() => button.append(second));
  assert.equal(second.hasAttribute(HIDE), true);
  assert.ok(second.nextElementSibling === env.q(SLOT));
  assert.ok(button.lastElementChild === env.q(SLOT));
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(button.getAttribute('aria-label'), OURS);
  assert.deepEqual(state(), INTEGRATED);

  // A rebuild that lands between two of our passes: the slot already there moves behind the new title.
  const slotNode = env.q(SLOT);
  const titleNode = titles()[0];
  const third = freshTitle();
  await rerender(() => { second.remove(); button.append(third); });
  assert.deepEqual(Array.from(button.children).map((node) => node === glyph(button) ? 'icon' : node === third ? 'official' : node === slotNode ? 'slot' : 'other'), ['icon', 'official', 'slot']);
  assert.ok(env.q(SLOT) === slotNode, 'the same slot, so the title in it is not remounted');
  assert.ok(titles()[0] === titleNode);
  assert.equal(third.hasAttribute(HIDE), true);
  assert.equal(second.hasAttribute(HIDE), false);
  assert.equal(button.getAttribute('aria-label'), OURS);
  assert.equal(slots(), 1);

  // And the very span that was there first comes back: same again.
  await rerender(() => third.remove());
  assert.equal(slots(), 0);
  await rerender(() => button.append(first));
  assert.ok(first.nextElementSibling === env.q(SLOT));
  assert.deepEqual(titleText(), [OURS]);
  await env.unmount();
  assert.equal(button.getAttribute('aria-label'), sidebar.TITLE_ZH);
  assert.equal(first.hasAttribute(HIDE), false);
});

it('a row React takes down and mounts again is relabelled anew, and the old one is put back first', async () => {
  await prepareSidebar({ others: true });
  await mount();
  const old = row(1);
  const oldSlot = slotOrNone(old);
  const fresh = sidebar.buildSidebar(env.document, { others: true }).children[1];
  await rerender(() => old.parentElement.replaceWith(fresh));
  const button = row(1);
  assert.equal(button === old, false, 'a new button');
  assert.equal(button.getAttribute('aria-label'), OURS);
  assert.equal(official(button).hasAttribute(HIDE), true);
  assert.ok(official(button).nextElementSibling === env.q(SLOT));
  assert.equal(env.q(SLOT) === oldSlot, false, 'a new slot for the new row');
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(old.getAttribute('aria-label'), sidebar.TITLE_ZH, 'the detached row is restored as well');
  assert.equal(Array.from(old.children).some((child) => child === oldSlot), false, 'without our slot');
  assert.equal(official(old).hasAttribute(HIDE), false);
  assert.deepEqual(state(), INTEGRATED);
  await env.unmount();
  assert.equal(host.outerHTML, sidebar.buildSidebar(env.document, { others: true }).outerHTML, 'byte for byte');
});

it('a language switch: our copy follows, the row is found again through the new official title, and that is what unmount restores', async () => {
  await prepareSidebar({ dictionaries: { [sidebar.NS]: sidebar.MANAGER }, active: true });
  const button = row();
  const title = official(button);
  await mount();
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(button.getAttribute('aria-label'), OURS);

  // React rewrites the row (its name and its title) before our outlet has re-rendered.
  await rerender(() => { button.setAttribute('aria-label', sidebar.TITLE_EN); title.textContent = sidebar.TITLE_EN; });
  assert.deepEqual(state(), INTEGRATED, 'the row keeps its identity: it is not mistaken for missing');
  assert.equal(button.getAttribute('aria-label'), OURS);
  assert.deepEqual(titleText(), [OURS]);
  // Our outlet re-renders in the new language.
  env.setLang('en');
  assert.deepEqual(titleText(), [OURS_EN]);
  assert.equal(button.getAttribute('aria-label'), OURS_EN);
  assert.equal(title.textContent, sidebar.TITLE_EN, 'the official title is still the Host\'s');
  assert.equal(title.hasAttribute(HIDE), true);
  assert.equal(slots(), 1);
  assert.deepEqual(state(), INTEGRATED);
  // And back.
  await rerender(() => { button.setAttribute('aria-label', sidebar.TITLE_ZH); title.textContent = sidebar.TITLE_ZH; });
  env.setLang('zh');
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(button.getAttribute('aria-label'), OURS);
  await rerender(() => { button.setAttribute('aria-label', sidebar.TITLE_EN); title.textContent = sidebar.TITLE_EN; });
  env.setLang('en');
  assert.deepEqual(titleText(), [OURS_EN]);
  // Unmount puts back the official name React wrote last, not the one we met first.
  await env.unmount();
  assert.equal(host.outerHTML, sidebar.buildSidebar(env.document, { active: true, label: sidebar.TITLE_EN }).outerHTML, 'byte for byte');
  assert.deepEqual(state(), { mode: 'idle', reason: '' });
});

it('the Host dictionary decides the spelling it looks for; the shipped ones are the fallback', async () => {
  // A language neither shipped spelling knows, read through schedule.manager: the key the sidebar
  // entry itself is registered with (`panel`), not the page's own `title`.
  await prepareSidebar({ lang: 'ja', label: '自動化タスク', dictionaries: { [sidebar.NS]: { ja: { panel: '自動化タスク', title: '自動化タスクのページ' } } } });
  await mount();
  assert.deepEqual(titleText(), [OURS_EN], 'our copy falls back to English, as every dictionary read does');
  assert.equal(row().getAttribute('aria-label'), OURS_EN);
  assert.deepEqual(state(), INTEGRATED);

  // A dictionary without that key answers nothing (the page title is not the row's name): the shipped Chinese spelling finds the row.
  await prepareSidebar({ dictionaries: { [sidebar.NS]: { zh: { title: '任务页面' } } } });
  await mount();
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(row().getAttribute('aria-label'), OURS);
  assert.deepEqual(state(), INTEGRATED);

  // No dictionary at all, an English UI: the shipped English spelling (en.title of task-manager-locales.ts).
  await prepareSidebar({ lang: 'en', label: sidebar.TITLE_EN });
  await mount();
  assert.deepEqual(titleText(), [OURS_EN]);
  assert.equal(row().getAttribute('aria-label'), OURS_EN);
  assert.deepEqual(state(), INTEGRATED);
});

it('no row of that name: nothing is touched, the diagnostics say so, and the row is taken up once it is back', async () => {
  // A Host that renamed the panel, and two buttons of the looked-for name that are not the row.
  await prepareSidebar({ label: '定时任务', others: true });
  const decoys = ['<button aria-label="自动化任务">自动化任务</button>', '<nav><button type="button" aria-label="自动化任务"><svg viewBox="0 0 16 16"></svg></button></nav>']
    .map((markup) => { const node = env.document.createElement('div'); node.innerHTML = markup; return node.firstElementChild; });
  env.document.body.prepend(...decoys);
  scratch.push(...decoys);
  const before = host.outerHTML;
  const decoyMarkup = decoys.map((node) => node.outerHTML);
  await mount();
  assert.equal(host.outerHTML, before, 'not a byte changed');
  assert.deepEqual(decoys.map((node) => node.outerHTML), decoyMarkup, 'nor the buttons that merely share the name');
  assert.equal(slots(), 0);
  assert.equal(titles().length, 0);
  assert.equal(state().mode, 'missing');
  assert.match(state().reason, /自动化任务/);
  assert.match(state().reason, /Automation tasks/);
  assert.equal(env.container.textContent, '');

  // A later Host update brings the row back into the list: nothing watches that list yet, so the
  // one-second look finds it.
  host.children[1].replaceWith(sidebar.buildSidebar(env.document, { others: true }).children[1]);
  assert.equal(await env.waitFor(() => state().mode === 'integrated', { timeout: 2500 }), true, 'picked up by the poll');
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(row(1).getAttribute('aria-label'), OURS);
  await env.unmount();
  assert.equal(slots(), 0);
  assert.equal(row(1).getAttribute('aria-label'), sidebar.TITLE_ZH);
  assert.deepEqual(decoys.map((node) => node.outerHTML), decoyMarkup);
});

it('a panel row that is unpinned and pinned again is relabelled the moment it is back', async () => {
  await prepareSidebar({ others: true });
  await mount();
  const entry = row(1).parentElement;
  await rerender(() => entry.remove());
  assert.equal(slots(), 0);
  assert.equal(titles().length, 0);
  assert.equal(state().mode, 'missing');
  await rerender(() => host.insertBefore(sidebar.buildSidebar(env.document, { others: true }).children[1], host.children[1]));
  assert.deepEqual(state(), INTEGRATED, 'the list was still being watched');
  assert.equal(row(1).getAttribute('aria-label'), OURS);
  assert.ok(official(row(1)).nextElementSibling === env.q(SLOT));
  await env.unmount();
  assert.equal(host.outerHTML, sidebar.buildSidebar(env.document, { others: true }).outerHTML, 'byte for byte');
});

it('a sidebar that mounts after we do is found within a second, and so is one that is rebuilt elsewhere', async () => {
  env = createEnv();
  await mount();
  assert.equal(state().mode, 'missing');
  assert.equal(slots(), 0);
  host = sidebar.buildSidebar(env.document);
  env.document.body.appendChild(host);
  assert.equal(await env.waitFor(() => state().mode === 'integrated', { timeout: 2500 }), true, 'picked up by the poll');
  assert.deepEqual(titleText(), [OURS]);
  assert.deepEqual(state(), INTEGRATED);

  // The whole list is mounted anew somewhere else: the old row is gone, the new one is not ours yet.
  const replacement = sidebar.buildSidebar(env.document, { active: true });
  host.replaceWith(replacement);
  host = replacement;
  const followed = () => titles().length === 1 && titles()[0].closest('nav') === host;
  assert.equal(await env.waitFor(followed, { timeout: 2500 }), true, 'the poll follows the new list');
  assert.equal(host.querySelector('button').getAttribute('aria-label'), OURS);
  assert.equal(slots(), 1, 'one slot in the document');
  assert.deepEqual(state(), INTEGRATED);
  await env.unmount();
  assert.equal(host.outerHTML, sidebar.buildSidebar(env.document, { active: true }).outerHTML, 'byte for byte');
});

it('unmount restores the wide row byte for byte and stops watching', async () => {
  await prepareSidebar({ active: true, unpin: true, others: true });
  const before = host.outerHTML;
  await mount();
  assert.equal(host.outerHTML === before, false);
  await env.unmount();
  assert.equal(host.outerHTML, before);
  assert.equal(env.container.textContent, '');
  assert.deepEqual(state(), { mode: 'idle', reason: '' });

  // Neither the observer nor the one-second look runs any more.
  const button = row(1);
  await rerender(() => official(button).remove());
  await rerender(() => button.append(freshTitle()));
  assert.equal(await env.waitFor(() => false, { timeout: 1200 }), false, 'more than one poll interval later');
  assert.equal(slots(), 0);
  assert.equal(titles().length, 0);
  assert.equal(button.getAttribute('aria-label'), sidebar.TITLE_ZH);
  assert.deepEqual(state(), { mode: 'idle', reason: '' });
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('the Tasks-page integrator and the sidebar label work side by side', async () => {
  env = createEnv({ panel: 'schedules' });
  page = fixtures.buildTasksPage(env.document);
  env.document.body.appendChild(page);
  host = sidebar.buildSidebar(env.document, { active: true });
  env.document.body.appendChild(host);
  const sidebarBefore = host.outerHTML;
  await env.mount('shell.overlay', {}, { id: INTEGRATOR });
  beside = await mountBeside(ENTRY);
  assert.equal(env.text(env.q('h1', page)), sidebar.TITLE_ZH);
  assert.equal(env.text(env.q('[role="tab"]', page)), '工作流');
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(row().getAttribute('aria-label'), OURS);
  assert.deepEqual(env.win.__dshWorkflows, { mode: 'integrated', reason: '', sidebar: INTEGRATED });
  assert.equal(slots(page), 0, 'nothing of ours lands on the Tasks page');
  assert.equal(env.qa('[data-dwf-slot]', host).length, 0, 'nor of the integrator on the sidebar');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));

  // The workflows tab opens with the sidebar in place.
  await env.click(env.q('[role="tab"]', page));
  assert.equal(page.getAttribute('data-dwf-tab'), 'workflows');
  assert.equal(env.qa('.dwf-row', page).length, 5);
  assert.deepEqual(titleText(), [OURS]);

  // The sidebar entry leaves alone: the page keeps its tab and the row is the Host's again.
  const unmount = beside;
  beside = null;
  await unmount();
  assert.equal(host.outerHTML, sidebarBefore);
  assert.equal(env.text(env.q('[role="tab"]', page)), '工作流');
  assert.deepEqual(state(), { mode: 'idle', reason: '' });
});

it('without a diagnostics sink the row is still relabelled', async () => {
  await prepareSidebar();
  await env.mount('shell.overlay', { reportSidebar: undefined }, { id: ENTRY });
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(row().getAttribute('aria-label'), OURS);
  assert.deepEqual(state(), { mode: 'idle', reason: '' }, 'nothing was reported, and nothing broke');
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
  await env.unmount();
  assert.equal(row().getAttribute('aria-label'), sidebar.TITLE_ZH);
});

const RELEASED = { mode: 'released', reason: 'the Tasks page is in the fallback mode' };

it('in the fallback mode (standalone) the row is the Host\'s again: no tab is promised, no new name; integrated brings ours back', async () => {
  await prepareSidebar({ active: true, others: true });
  const before = host.outerHTML;
  await mount();
  assert.deepEqual(titleText(), [OURS]);
  assert.deepEqual(state(), INTEGRATED);
  // The integrator gives up on the Tasks page header: our page then opens from its own sidebar entry.
  const injected = env.entry('shell.overlay', INTEGRATOR).options.inject();
  assert.equal(injected.integratorMode.getSnapshot(), 'idle');
  await act(async () => { injected.onModeChange('standalone', 'tasks page header not found'); });
  await env.flush();
  assert.equal(injected.integratorMode.getSnapshot(), 'standalone');
  assert.deepEqual(titleText(), [], 'our title is gone');
  assert.equal(slots(), 0, 'and its slot');
  assert.equal(row(1).getAttribute('aria-label'), sidebar.TITLE_ZH, 'the accessible name is the Host\'s');
  assert.equal(official(row(1)).hasAttribute(HIDE), false, 'the official title shows again');
  assert.equal(host.outerHTML, before, 'the row as the Host wrote it');
  assert.deepEqual(state(), RELEASED);
  assert.deepEqual(env.win.__dshWorkflows, { mode: 'standalone', reason: 'tasks page header not found', sidebar: RELEASED });
  // The list re-renders while the fallback lasts: the row is left alone all the same.
  await rerender(() => row(0).setAttribute('aria-current', 'page'));
  assert.deepEqual(titleText(), []);
  assert.equal(row(1).getAttribute('aria-label'), sidebar.TITLE_ZH);
  // A Tasks page that shows the tab brings our name back.
  await act(async () => { injected.onModeChange('integrated'); });
  await env.flush();
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(row(1).getAttribute('aria-label'), OURS);
  assert.deepEqual(state(), INTEGRATED);
  assert.equal(env.consoleMessages.length, 0, env.consoleMessages.join('\n'));
});

it('without a Tasks row for longer than the grace period the workflows page gets a sidebar entry; the row back, the entry goes', async () => {
  // Five real seconds: the grace period is a single timer of the wall clock, and React's act does
  // not flush a mount under mocked timers.
  env = createEnv();
  await mount();
  assert.equal(state().mode, 'missing', 'no Tasks row anywhere');
  assert.equal(env.entry('sidebar.panellist'), undefined, 'nothing premature');
  assert.equal(await env.waitFor(() => env.entry('sidebar.panellist') !== undefined, { timeout: 8000 }), true, 'registered after five seconds without the row');
  const fallback = env.entry('sidebar.panellist');
  assert.equal(fallback.options.id, 'workflows');
  assert.equal(fallback.options.order, 11);
  assert.equal(fallback.options.label(), '工作流');
  assert.deepEqual(env.win.__dshWorkflows, { mode: 'idle', reason: '', sidebar: { mode: 'missing', reason: env.win.__dshWorkflows.sidebar.reason } });

  // The Automations page arrives: the row is found and relabelled, and the stand-in entry leaves.
  host = sidebar.buildSidebar(env.document);
  env.document.body.appendChild(host);
  assert.equal(await env.waitFor(() => state().mode === 'integrated', { timeout: 2500 }), true, 'picked up by the poll');
  assert.deepEqual(titleText(), [OURS]);
  assert.equal(env.entry('sidebar.panellist'), undefined, 'the Tasks row is the way in again');
  await env.unmount();
  assert.equal(host.outerHTML, sidebar.buildSidebar(env.document).outerHTML, 'byte for byte');
});
