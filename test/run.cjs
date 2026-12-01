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
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit', cwd: root });
process.exit(result.status == null ? 1 : result.status);
