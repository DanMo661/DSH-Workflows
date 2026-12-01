'use strict';
// Scratch copy of staging/splice-section.cjs (the staging tool has a syntax error: its object
// keys are computed without brackets). Same contract:
//   node splice.cjs <client.js> <out.js> <name> <stagingDir>
const fs = require('node:fs');
const path = require('node:path');
const [clientPath, outPath, name, stagingDir] = process.argv.slice(2);
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
const client = read(clientPath);
const section = read(path.join(stagingDir, name + '-section.js'));
const css = read(path.join(stagingDir, name + '.css'));
const dictEn = read(path.join(stagingDir, name + '.dict-en.json'));
const dictZh = read(path.join(stagingDir, name + '.dict-zh.json'));
const lines = (json, label) => {
  if (!json.trim()) return '';
  const parsed = JSON.parse(json);
  return Object.entries(parsed).map(([key, value]) => `      ${JSON.stringify(key)}: ${JSON.stringify(value)}, // ${label}\n`).join('');
};
const markers = {
  ['// @@' + name + '-section@@']: section ? section.replace(/\n$/, '') + '\n' : '',
  ['/* @@extra-css@@ */']: css.trim() ? '/* @@extra-css@@ */\n' + css.trim() + '\n' : '/* @@extra-css@@ */',
  ['// @@extra-dict-en@@']: '// @@extra-dict-en@@\n' + lines(dictEn, name),
  ['// @@extra-dict-zh@@']: '// @@extra-dict-zh@@\n' + lines(dictZh, name),
};
let out = client;
for (const [marker, replacement] of Object.entries(markers)) {
  if (out.indexOf(marker) === -1) throw new Error('marker not found: ' + marker);
  out = out.replace(marker, () => replacement);
}
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, out);
console.log('spliced', name, '->', outPath, '(+' + (out.length - client.length) + ' chars)');
