'use strict';
// Scratch copy of test/client/shots.cjs for the sidebar-label picture, until the section is merged:
//   node shots-sidebar.cjs [name-filter ...]
// Renders the scratch client.js (the repository's client.js with the sidebar section spliced in) in
// headless Chrome on shots-sidebar.html: the sidebar replica (sidebar-fixtures.cjs) inside a stand-in
// sidebar column, the Tasks page replica (fixtures.cjs) beside it, and both overlay entries mounted.
// Output goes to <this dir>/shots/*.png. The browser is a separate headless process with its own
// scratch profile; it never touches the running desktop app.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const HERE = __dirname;
const REPO = 'D:/Work_Project/dsh-workflows';
const TEST = path.join(REPO, 'test', 'client');
const { ensure } = require(path.join(TEST, 'vendor.cjs'));
ensure();
const fixtures = require(path.join(TEST, 'fixtures.cjs'));
const sidebar = require(path.join(TEST, 'sidebar-fixtures.cjs'));
const { JSDOM } = require(path.join(TEST, '..', 'vendor', 'node_modules', 'jsdom'));

const SHOTS = path.join(HERE, 'shots');
// Since the section is in the repository's client.js, the stage renders that file (cache-busted).
const CLIENT_URL = 'file:///' + path.join(REPO, 'client.js').replace(/\\/g, '/') + '?v=' + Date.now();
const CHROME = process.env.DSH_WF_CHROME || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((candidate) => fs.existsSync(candidate));
if (!CHROME) {
  console.error('no Chrome/Edge found: set DSH_WF_CHROME to the browser executable');
  process.exit(2);
}

const dom = new JSDOM('').window.document;
const TASKS_PAGE_HTML = fixtures.buildTasksPage(dom).outerHTML;
// Nicer dates for the pictures: the runs happened over the last two days, relative to the capture.
const HOURS_AGO = (hours) => new Date(Date.now() - hours * 3600000).toISOString();
const runs = [
  { id: 'r-1', runId: 'run-1', jobId: 'job-1', name: 'code-review', scope: 'project', args: { focus: 'state handling', maxRounds: 2 }, sessionId: 'session-c77d', cwd: fixtures.ROOT, startedAt: HOURS_AGO(26), endedAt: HOURS_AGO(25.9), status: 'completed', summary: '' },
];

const ICON = {
  brand: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M3.5 13.5c0-5 4-9 9-9 3.6 0 6.7 2.1 8.2 5.2l-3.2.6 2.3 2.8c-1.1 3.6-4.2 6.2-7.8 6.2-1 0-2-.2-2.9-.5L5.4 20.6l.9-3.7c-1.7-1-2.8-2-2.8-3.4zm8-4.2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/></svg>',
  panel: (size) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2.25"/><path d="M6.25 2.75v10.5"/></svg>`,
  newChat: (size) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 3.25v9.5M3.25 8h9.5"/></svg>`,
  folder: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.5 1.5h4.7A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/></svg>',
  chat: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M14 8A6 6 0 1 1 11.6 3.4L14 2.7l-.5 2.6A5.97 5.97 0 0 1 14 8z"/></svg>',
  settings: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2"/><path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1"/></svg>',
};

/** The sidebar column around the panel-list replica: logo row, New Session, the list, a workspace stand-in. */
function sidebarFrame({ rail, lang }) {
  const zh = lang === 'zh';
  const label = zh ? sidebar.TITLE_ZH : sidebar.TITLE_EN;
  const nav = sidebar.buildSidebar(dom, { wide: !rail, label, active: true, others: zh ? true : ['Plugins', 'More'] }).outerHTML;
  const newText = zh ? '新会话' : 'New Session';
  const newLabel = zh ? '新建会话' : 'New session';
  const toggleLabel = zh ? (rail ? '打开侧边栏' : '收起侧边栏') : (rail ? 'Open sidebar' : 'Collapse sidebar');
  const settings = zh ? '设置' : 'Settings';
  const sessions = zh ? ['定价页重构', '购物车 bug', '周报草稿'] : ['Pricing page', 'Cart bug', 'Weekly draft'];
  const region = rail
    ? `<div class="shot-railWorkspace">${ICON.folder}</div>`
    : `<div class="shot-workspaces"><div class="shot-workspace">${ICON.folder}<span>demo</span></div>${sessions.map((name) => `<div class="shot-session">${ICON.chat}<span>${name}</span></div>`).join('')}</div>`;
  return `<div class="shot-root${rail ? ' shot-collapsed' : ''}">
<div class="shot-logoRow" data-window-drag><span class="shot-brand shot-wide"><span class="shot-brandIdentity"><span class="shot-brandMark">${ICON.brand}</span><span class="shot-brandName">DeepSeek</span></span></span><button type="button" class="shot-iconButton shot-toggle" aria-label="${toggleLabel}">${rail ? ICON.brand : ICON.panel(16)}</button></div>
<div class="shot-newSessionRow"><button type="button" class="shot-newSession" aria-label="${newLabel}"><span class="shot-newSessionLabelMask"><span class="shot-newSessionContent">${ICON.newChat(rail ? 18 : 14)}${rail ? '' : `<span class="shot-newSessionLabel shot-wide">${newText}</span>`}</span></span></button></div>
<div class="shot-scrollRegion"><div class="shot-scrollArea">${nav}<div class="shot-regionArea">${region}</div></div></div>
<div class="shot-footArea"><div class="shot-settings">${ICON.settings}${rail ? '' : `<span>${settings}</span>`}</div></div>
</div>`;
}

const WIDE = { width: 1280, height: 760 };
const SHOT_LIST = [
  { name: '23-sidebar-light', scenario: 'sidebar', viewport: WIDE },
  { name: '24-sidebar-dark', scenario: 'sidebar', theme: 'dark', viewport: WIDE },
  { name: '25-sidebar-en-light', scenario: 'sidebar', lang: 'en', viewport: WIDE },
  { name: '26-sidebar-rail-light', scenario: 'sidebar-rail', viewport: WIDE },
];

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function launch() {
  const profile = path.join(HERE, 'profile-' + process.pid + '-' + Date.now());
  const child = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run',
    '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--hide-scrollbars',
    '--force-device-scale-factor=1', '--window-size=1280,800', '--allow-file-access-from-files', '--lang=zh-CN', 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  let port = 0;
  for (let attempt = 0; attempt < 150 && !port; attempt += 1) {
    try {
      const first = fs.readFileSync(portFile, 'utf8').split('\n')[0];
      if (first && Number(first) > 0) port = Number(first);
    } catch (error) { /* not written yet */ }
    if (!port) await sleep(100);
  }
  if (!port) { child.kill(); throw new Error('chrome did not publish its debugging port'); }
  let version = null;
  for (let attempt = 0; attempt < 150 && !version; attempt += 1) {
    try { version = await (await fetch('http://127.0.0.1:' + port + '/json/version')).json(); } catch (error) { await sleep(100); }
  }
  if (!version) { child.kill(); throw new Error('chrome did not expose its debugging port'); }
  const socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('CDP websocket failed')); });
  const pending = new Map();
  let nextId = 1;
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message)); else waiter.resolve(message.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  return {
    send,
    async close() {
      try { await Promise.race([send('Browser.close'), sleep(1500)]); } catch (error) { /* already gone */ }
      try { child.kill(); } catch (error) { /* already exited */ }
      // The profile is this run's own directory under the scratch folder.
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch (error) { await sleep(250); }
      }
    },
  };
}

const boot = (shot) => `window.__SHOT_ITEMS__ = ${JSON.stringify(fixtures.items)};
window.__SHOT_SCRIPT__ = ${JSON.stringify(fixtures.script)};
window.__SHOT_RUNS__ = ${JSON.stringify(runs)};
window.__SHOT_WORKSPACES__ = ${JSON.stringify(fixtures.workspaces)};
window.__SHOT_CLIENT__ = ${JSON.stringify(CLIENT_URL)};
window.__SHOT_SIDEBAR__ = ${JSON.stringify(sidebarFrame({ rail: shot.scenario === 'sidebar-rail', lang: shot.lang || 'zh' }))};
window.__SHOT_TASKS_PAGE__ = ${JSON.stringify(TASKS_PAGE_HTML)};`;

(async () => {
  const only = process.argv.slice(2);
  const wanted = (shot) => only.length === 0 || only.some((part) => shot.name.includes(part));
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await launch();
  const report = [];
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => browser.send(method, params, sessionId);
    await page('Page.enable');
    await page('Runtime.enable');
    await page('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Tokyo' });
    for (const shot of SHOT_LIST) {
      if (!wanted(shot)) continue;
      await page('Emulation.setDeviceMetricsOverride', { width: shot.viewport.width, height: shot.viewport.height, deviceScaleFactor: 2, mobile: false });
      await page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      const url = 'file:///' + path.join(HERE, 'shots-sidebar.html').replace(/\\/g, '/') + '?scenario=' + shot.scenario + '&lang=' + (shot.lang || 'zh') + '&theme=' + (shot.theme || 'light');
      const injected = await page('Page.addScriptToEvaluateOnNewDocument', { source: boot(shot) });
      await page('Page.navigate', { url });
      let ready = false;
      for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
        const result = await page('Runtime.evaluate', { expression: 'window.__SHOT_READY__ === true', returnByValue: true }).catch(() => ({ result: { value: false } }));
        ready = result.result && result.result.value === true;
        if (!ready) await sleep(100);
      }
      const errors = await page('Runtime.evaluate', { expression: 'JSON.stringify(window.__SHOT_ERRORS__ || ["page never signalled ready"])', returnByValue: true });
      const list = JSON.parse(errors.result.value);
      const factsText = await page('Runtime.evaluate', { expression: 'JSON.stringify(window.__SHOT_FACTS__ || null)', returnByValue: true });
      await page('Page.removeScriptToEvaluateOnNewDocument', { identifier: injected.identifier });
      if (list.length) throw new Error(shot.name + ': page errors: ' + list.join(' | '));
      await sleep(300);
      const { data } = await page('Page.captureScreenshot', { format: 'png' });
      const file = path.join(SHOTS, shot.name + '.png');
      const png = Buffer.from(data, 'base64');
      fs.writeFileSync(file, png);
      const size = png.readUInt32BE(16) + 'x' + png.readUInt32BE(20);
      report.push({ name: shot.name, px: size, kb: Math.round(png.length / 1024) });
      console.log('shots/' + shot.name + '.png  ' + size + '  ' + report[report.length - 1].kb + ' KB  ' + factsText.result.value);
    }
  } finally {
    await browser.close();
  }
  console.log(report.length + ' screenshot(s) in ' + SHOTS);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
