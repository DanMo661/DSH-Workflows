// 跑 test/host 和 test/client 下的全部 *.test.js / *.test.cjs / *.test.mjs。
// 每个测试文件自己负责搭环境（客户端测试自己加载 vendor 里的 react 和 jsdom）。
// 用显式的 node 路径运行；本机裸 `node` 命令是坏的。
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const files = [];
for (const dir of ['host', 'client']) {
  const full = path.join(__dirname, dir);
  if (!fs.existsSync(full)) continue;
  for (const name of fs.readdirSync(full).sort()) {
    if (/\.test\.(c?js|mjs)$/.test(name)) files.push(path.join(full, name));
  }
}
if (files.length === 0) {
  console.error('no test files found under test/host or test/client');
  process.exit(1);
}
console.log(`running ${files.length} test file(s)`);
// One test process at a time, each with a 1 GiB heap cap. A failing DOM assertion can make
// node try to print a huge diff; without the cap that took several GiB and, on a 16 GiB
// machine, starved the whole system (DSH's host process died with it on 2026-12-01).
const result = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1', '--max-old-space-size=1024', '--test-timeout=60000', ...files],
  // A hung test (an uncleared polling timer, for example) must not hold the run forever.
  { stdio: 'inherit', cwd: root, timeout: 15 * 60 * 1000 },
);
if (result.error && result.error.code === 'ETIMEDOUT') {
  console.error('test run exceeded 15 minutes and was stopped');
  process.exit(124);
}
process.exit(result.status == null ? 1 : result.status);
