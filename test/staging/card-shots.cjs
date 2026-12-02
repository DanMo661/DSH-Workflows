'use strict';
// Mock screenshots of the workflow run card: node test/staging/card-shots.cjs [name-filter ...]
//
// Renders the staged card section (test/staging/card-section.js) in headless Chrome on
// test/staging/card-shots.html, with the CONTRACT §4 routes answered from made-up data
// (card-shots-page.js). Output goes to test/shots/23-card-*.png onward (gitignored). The pictures
// show the card against a stand-in token sheet; they are not a verification of the installed plugin.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const loader = require('./card-loader.cjs');
const MARKER_IN_CLIENT = '// @@card-section@@';

const HERE = __dirname;
const ROOT = path.join(HERE, '..', '..');
const SHOTS = path.join(ROOT, 'test', 'shots');
const OUT = path.join(HERE, 'out');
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

const WIDE = { width: 820, height: 520 };
const TALL = { width: 820, height: 760 };
const NARROW = { width: 440, height: 620 };
// `scenario` is what card-shots-page.js stages; the names continue the page's shot list.
// running = a run in flight (two chips under the running phase); crowded = nine chips in one
// column, five pinned and "还有 4 个"; folded = the same running card, folded to its track.
const SHOT_LIST = [
  { name: '23-card-running-light', scenario: 'running', viewport: TALL },
  { name: '24-card-running-detail-light', scenario: 'running-detail', viewport: TALL },
  { name: '25-card-crowded-light', scenario: 'crowded', viewport: { width: 820, height: 640 } },
  { name: '26-card-stop-failed-light', scenario: 'stop-failed', viewport: TALL },
  { name: '27-card-completed-light', scenario: 'completed', viewport: { width: 820, height: 900 } },
  { name: '28-card-failed-light', scenario: 'failed', viewport: TALL },
  { name: '29-card-no-timeline-light', scenario: 'no-timeline', viewport: WIDE },
  { name: '30-card-timeline-light', scenario: 'timeline', viewport: { width: 820, height: 1100 } },
  { name: '31-card-running-dark', scenario: 'running-detail', theme: 'dark', viewport: TALL },
  { name: '32-card-completed-dark', scenario: 'completed', theme: 'dark', viewport: { width: 820, height: 900 } },
  { name: '33-card-timeline-dark', scenario: 'timeline', theme: 'dark', viewport: { width: 820, height: 1100 } },
  { name: '34-card-running-en-light', scenario: 'running-detail', lang: 'en', viewport: TALL },
  { name: '35-card-timeline-en-light', scenario: 'timeline', lang: 'en', viewport: { width: 820, height: 1100 } },
  { name: '36-card-narrow-light', scenario: 'timeline', viewport: NARROW },
  { name: '37-card-narrow-dark', scenario: 'timeline', theme: 'dark', viewport: NARROW },
  { name: '38-card-many-phases-light', scenario: 'many', viewport: { width: 620, height: 420 } },
  { name: '39-card-crowded-open-light', scenario: 'crowded-open', viewport: { width: 820, height: 860 } },
  { name: '40-card-folded-light', scenario: 'folded', viewport: { width: 820, height: 420 } },
  { name: '41-card-crowded-dark', scenario: 'crowded', theme: 'dark', viewport: { width: 820, height: 640 } },
  // `hover` is a page expression for the element the mouse rests on when the picture is taken.
  { name: '42-card-hover-light', scenario: 'running', viewport: TALL, hover: "document.querySelectorAll('.dwf-rc-chip-wrap')[0]" },
  { name: '43-card-hover-stop-light', scenario: 'running', viewport: TALL, hover: "document.querySelector('.dwf-rc-chip-wrap[data-stoppable]')" },
];

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function launch() {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = path.join(OUT, 'profile-shots-' + process.pid + '-' + Date.now());
  const child = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run',
    '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--hide-scrollbars',
    '--force-device-scale-factor=1', '--window-size=1280,900', '--allow-file-access-from-files', '--lang=zh-CN', 'about:blank',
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
      // The profile is this run's own scratch directory (gitignored with test/shots and out/).
      for (let attempt = 0; attempt < 20; attempt += 1) {
        try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch (error) { await sleep(250); }
      }
    },
  };
}

(async () => {
  const only = process.argv.slice(2);
  const wanted = (shot) => only.length === 0 || only.some((part) => shot.name.includes(part));
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  // What the page runs: the repository's client.js once it carries the card section (loaded the
  // way the platform loads it, stylesheet and all), else the staged section with the real helpers.
  const client = loader.CLIENT_SOURCE;
  const fromClient = client.includes(MARKER_IN_CLIENT);
  let dicts = null;
  if (fromClient) {
    fs.writeFileSync(path.join(OUT, 'card-stage.js'), 'window.__MODULE__ = null;\nwindow.__ModuleLoader__ = { load(definition) { window.__MODULE__ = definition; } };\n' + client + '\n;window.__CARD__ = window.__MODULE__.factory(window.__platformRequire);\n');
  } else {
    fs.writeFileSync(path.join(OUT, 'card-stage.js'), loader.buildStageScript());
    // The stylesheet as the splice leaves it: client.js's CSS with the card's appended.
    const pageCss = client.slice(client.indexOf('const CSS = `'), client.indexOf('`;', client.indexOf('const CSS = `')));
    fs.writeFileSync(path.join(OUT, 'card.css'), pageCss.slice('const CSS = `'.length) + '\n' + loader.loadModule().CARD_CSS + '\n');
    dicts = loader.mergeDicts(loader.clientDicts(), loader.loadModule().CARD_DICTS);
  }
  console.log(fromClient ? 'stage: client.js (spliced)' : 'stage: test/staging/card-section.js');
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
      const url = 'file:///' + path.join(HERE, 'card-shots.html').replace(/\\/g, '/') + '?scenario=' + shot.scenario + '&lang=' + (shot.lang || 'zh') + '&theme=' + (shot.theme || 'light');
      const injected = await page('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__CARD_FROM_CLIENT__ = ' + fromClient + ';window.__SHOT_DICTS__ = ' + JSON.stringify(dicts) + ';' });
      await page('Page.navigate', { url });
      let ready = false;
      for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
        const result = await page('Runtime.evaluate', { expression: 'window.__SHOT_READY__ === true', returnByValue: true }).catch(() => ({ result: { value: false } }));
        ready = result.result && result.result.value === true;
        if (!ready) await sleep(100);
      }
      const errors = await page('Runtime.evaluate', { expression: 'JSON.stringify(window.__SHOT_ERRORS__ || ["page never signalled ready"])', returnByValue: true });
      const list = JSON.parse(errors.result.value);
      const facts = await page('Runtime.evaluate', { expression: 'JSON.stringify({ cards: document.querySelectorAll(".dwf-rc").length, scenario: location.search })', returnByValue: true });
      await page('Page.removeScriptToEvaluateOnNewDocument', { identifier: injected.identifier });
      if (list.length) throw new Error(shot.name + ': page errors: ' + list.join(' | ') + ' page: ' + facts.result.value);
      await sleep(300);
      if (shot.hover) {
        // Headless Chrome honours (hover: hover); a real mouse move puts the chip in its hovered state.
        const spot = await page('Runtime.evaluate', { expression: '(() => { const el = ' + shot.hover + '; if (!el) return "null"; const r = el.getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()', returnByValue: true });
        if (!spot.result.value || spot.result.value === 'null') throw new Error(shot.name + ': nothing to hover at ' + shot.hover);
        const { x, y } = JSON.parse(spot.result.value);
        await page('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
        await sleep(450);
      }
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
