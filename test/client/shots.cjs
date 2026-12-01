'use strict';
// Mock screenshots of the browser half: node test/client/shots.cjs [name-filter ...]
//
// Renders the real client.js in headless Chrome on test/client/shots.html, with the CONTRACT §4 routes
// answered from test/client/fixtures.cjs (made-up data, no real paths or sessions). Output goes to
// test/shots/*.png (gitignored). These pictures show the plugin against a stand-in token sheet; they
// are not a verification of the installed plugin, which only the live page can give.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ensure } = require('./vendor.cjs');

ensure();

const HERE = __dirname;
const ROOT = path.join(HERE, '..', '..');
const SHOTS = path.join(ROOT, 'test', 'shots');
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

const fixtures = require('./fixtures.cjs');
// The Tasks page replica comes from the same builder the integration tests use (built once with jsdom).
const { JSDOM } = require(path.join(__dirname, '..', 'vendor', 'node_modules', 'jsdom'));
const TASKS_PAGE_HTML = fixtures.buildTasksPage(new JSDOM('').window.document).outerHTML;
// Nicer dates for the pictures: the runs happened over the last two days, relative to the capture.
const HOURS_AGO = (hours) => new Date(Date.now() - hours * 3600000).toISOString();
const runs = [
  { id: 'r-3', runId: 'run-3', jobId: 'job-3', name: 'code-review', scope: 'project', args: { focus: 'auth', maxRounds: 3, strict: true }, sessionId: 'session-3f9c', cwd: fixtures.ROOT, startedAt: HOURS_AGO(0.4), status: 'running' },
  { id: 'r-2', runId: 'run-2', name: 'code-review', scope: 'project', args: { focus: 'api' }, sessionId: 'session-8a21', cwd: fixtures.ROOT, startedAt: HOURS_AGO(5), endedAt: HOURS_AGO(4.8), status: 'failed', summary: 'Error: AGENT_START provider not registered\n    at start (dsh-workflow-ptc/lib/index.js:412:19)' },
  { id: 'r-1', runId: 'run-1', name: 'code-review', scope: 'project', args: { focus: 'state handling', maxRounds: 2 }, sessionId: 'session-c77d', cwd: fixtures.ROOT, startedAt: HOURS_AGO(26), endedAt: HOURS_AGO(25.9), status: 'completed', summary: '' },
  { id: 'r-0', runId: 'run-0', name: 'code-review', scope: 'project', args: {}, sessionId: 'session-51e0', cwd: fixtures.ROOT, startedAt: HOURS_AGO(50), endedAt: HOURS_AGO(49.95), status: 'cancelled' },
];

const WIDE = { width: 1280, height: 760 };
const NARROW = { width: 560, height: 900 };
const SHOT_LIST = [
  { name: '01-list-light', scenario: 'list', viewport: WIDE },
  { name: '02-detail-light', scenario: 'detail', viewport: WIDE },
  { name: '03-detail-dark', scenario: 'detail', theme: 'dark', viewport: WIDE },
  { name: '04-detail-en-light', scenario: 'detail-en', lang: 'en', viewport: WIDE },
  { name: '05-run-dialog-light', scenario: 'run-dialog', viewport: WIDE },
  { name: '06-run-dialog-dark', scenario: 'run-dialog', theme: 'dark', viewport: WIDE },
  { name: '07-create-dialog-light', scenario: 'create-dialog', viewport: WIDE },
  { name: '08-delete-dialog-light', scenario: 'delete-dialog', viewport: WIDE },
  { name: '09-invalid-light', scenario: 'invalid', viewport: WIDE },
  { name: '10-shadowed-light', scenario: 'shadowed', viewport: WIDE },
  { name: '11-warnings-light', scenario: 'warnings', viewport: WIDE },
  { name: '12-runs-error-light', scenario: 'runs-failed', viewport: WIDE },
  { name: '13-empty-light', scenario: 'empty', viewport: WIDE },
  { name: '14-load-error-light', scenario: 'error', viewport: WIDE },
  { name: '15-narrow-light', scenario: 'detail', viewport: NARROW },
  { name: '16-narrow-dark', scenario: 'detail', theme: 'dark', viewport: NARROW },
  // The workflows tab inside the Tasks page (the integrator on a replica of that page).
  { name: '17-tasks-automations-light', scenario: 'tasks-automations', viewport: WIDE },
  { name: '18-tasks-workflows-light', scenario: 'tasks-workflows', viewport: WIDE },
  { name: '19-tasks-detail-light', scenario: 'tasks-detail', viewport: WIDE },
  { name: '20-tasks-detail-dark', scenario: 'tasks-detail', theme: 'dark', viewport: WIDE },
  { name: '21-tasks-detail-en-light', scenario: 'tasks-detail-en', lang: 'en', viewport: WIDE },
  { name: '22-tasks-narrow-light', scenario: 'tasks-narrow', viewport: NARROW },
];

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function launch() {
  const profile = path.join(ROOT, 'test', 'profile-shots-' + process.pid + '-' + Date.now());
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
      // The profile is this run's own scratch directory under the gitignored test/profile-* prefix.
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch (error) { await sleep(250); }
      }
    },
  };
}

const boot = (shot) => `window.__SHOT_ITEMS__ = ${JSON.stringify(fixtures.items)};
window.__SHOT_SCRIPT__ = ${JSON.stringify(fixtures.script)};
window.__SHOT_RUNS__ = ${JSON.stringify(runs)};
window.__SHOT_WORKSPACES__ = ${JSON.stringify(shot.scenario === 'no-project' ? [] : fixtures.workspaces)};
window.__SHOT_TASKS_PAGE__ = ${JSON.stringify(shot.scenario.startsWith('tasks-') ? TASKS_PAGE_HTML : '')};`;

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
      const url = 'file:///' + path.join(HERE, 'shots.html').replace(/\\/g, '/') + '?scenario=' + shot.scenario + '&lang=' + (shot.lang || 'zh') + '&theme=' + (shot.theme || 'light');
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
      const facts = await page('Runtime.evaluate', { expression: 'JSON.stringify({ items: (window.__SHOT_ITEMS__ || []).length, rows: document.querySelectorAll(".dwf-row").length, scenario: location.search })', returnByValue: true });
      await page('Page.removeScriptToEvaluateOnNewDocument', { identifier: injected.identifier });
      if (list.length) throw new Error(shot.name + ': page errors: ' + list.join(' | ') + ' page: ' + facts.result.value);
      await sleep(300);
      const { data } = await page('Page.captureScreenshot', { format: 'png' });
      const file = path.join(SHOTS, shot.name + '.png');
      const png = Buffer.from(data, 'base64');
      fs.writeFileSync(file, png);
      report.push({ name: shot.name, px: png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), kb: Math.round(png.length / 1024) });
      console.log('test/shots/' + shot.name + '.png  ' + report[report.length - 1].px + '  ' + report[report.length - 1].kb + ' KB');
    }
  } finally {
    await browser.close();
  }
  console.log(report.length + ' screenshot(s) in test/shots');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
