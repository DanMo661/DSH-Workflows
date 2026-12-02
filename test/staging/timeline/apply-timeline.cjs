'use strict';
// wf-timeline: splice the staged timeline section into a copy of client.js. Idempotent: the same
// command re-applies after a change to the staging files or to the rest of client.js.
//   node apply-timeline.cjs <client.js> <out.js>
// <client.js> is read from disk on every pass and read again right before the write: when
// another section changed it in between, the pass restarts from the newer text instead of
// overwriting it. Only what belongs to this task is replaced:
//   - the JS between `// @@timeline-section@@` and `// @@end-timeline-section@@`
//   - the stylesheet lines that mention a dwf-timeline class, after `/* @@extra-css@@ */`
//   - the dictionary lines `'timeline.*'` and `'run.handoff'`, after the `@@extra-dict-*@@` marks
//   - the one line of the run submit that picks its notice (the approval fallback)
//   - the timeline read and the record it is addressed by (the engine's run id)
const fs = require('node:fs');
const path = require('node:path');

const [clientPath, outPath] = process.argv.slice(2);
if (!clientPath || !outPath) {
  console.error('usage: node apply-timeline.cjs <client.js> <out.js>');
  process.exit(2);
}
// The staging files sit in this script's own folder (test/staging); nothing depends on line endings.
const read = (file) => fs.readFileSync(file, 'utf8');
// Line endings: a CRLF client.js (a checkout without .gitattributes) is split on either ending and
// joined back in its own; the staging files may be CRLF as well.
const split = (text) => text.replace(/\r?\n$/, '').split(/\r?\n/);
// Dictionary lines in the file's own style: single quotes; the en block spells every
// non-ASCII character as an escape, the zh block keeps its characters.
const jsString = (value, locale) => "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  .replace(locale === 'en' ? /[\u0080-\uffff]/g : /$^/g, (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')) + "'";
const stagingDir = __dirname;
const sectionLines = split(read(path.join(stagingDir, 'timeline-section.js')));
const cssLines = split(read(path.join(stagingDir, 'timeline.css')).trim());
const dicts = {
  en: JSON.parse(read(path.join(stagingDir, 'timeline.dict-en.json'))),
  zh: JSON.parse(read(path.join(stagingDir, 'timeline.dict-zh.json'))),
};
const dictLines = (locale) => Object.entries(dicts[locale]).map(([key, value]) => '      ' + jsString(key, locale) + ': ' + jsString(value, locale) + ',');

const BEGIN = '// @@timeline-section@@';
const END = '// @@end-timeline-section@@';
const CSS_MARK = '/* @@extra-css@@ */';
const DICT_MARK = { en: '// @@extra-dict-en@@', zh: '// @@extra-dict-zh@@' };
const isDictLine = (line) => /^ {6}'(?:timeline\.[^']*|run\.handoff)': .*,$/.test(line);
const isMarker = (line) => /^\/\/ @@.*@@$/.test(line.trim());
const RUN_NOTICE_BEFORE = "          notify('success', t('notice.started'));";
const RUN_NOTICE_AFTER = "          notify('success', t(result && result.handoff ? 'run.handoff' : 'notice.started'));";
const RUN_NOTICE_COMMENT = [
  '          // The approval fallback (CONTRACT §4 run): { ok, handoff, sessionId } names no run',
  '          // of its own; the Agent of that session runs it. Same jump, another notice.',
];
// The timeline read: the Host keeps timelines under the engine's run id, not the record id.
const TIMELINE_BEFORE = 'const timeline = useResource((signal) => api.timeline(runView, signal), { enabled: live && runView !== null, key: runView });';
const TIMELINE_AFTER = 'const timeline = useResource((signal) => api.timeline(engineRunId, signal), { enabled: live && runView !== null, key: runView });';
const RUN_RECORD_COMMENT = '// The run whose timeline is shown, as the run history knows it (arguments, session).';
const RUN_RECORD_LINE = 'const runRecord = runView === null || !runs.data || !Array.isArray(runs.data.items) ? undefined : runs.data.items.find((run) => run && run.id === runView);';
const ENGINE_RUN_ID = [
  '// The Host keeps a timeline under the run id the engine gave (Timeline.runId), which the',
  '// history record carries as its own runId; a record without one has only its id to offer.',
  'const engineRunId = runRecord && runRecord.runId ? runRecord.runId : runView;',
];

// The lines of a top-level block, from the one that equals `open` to the one that equals `close`.
function block(lines, open, close) {
  const start = lines.findIndex((line) => line.trim() === open);
  const end = lines.findIndex((line, index) => index > start && line.trim() === close);
  if (start === -1 || end === -1) throw new Error('block not found: ' + open);
  return [start, end + 1];
}

function splice(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);

  // 1. The section, right at its marker. The region is the marker line alone on a first
  //    apply, or everything up to the end marker when this re-applies.
  const begin = lines.findIndex((line) => line.trim() === BEGIN);
  if (begin === -1) throw new Error('marker not found: ' + BEGIN);
  const indent = lines[begin].slice(0, lines[begin].length - lines[begin].trimStart().length);
  let last = begin;
  for (let index = begin + 1; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed === END) { last = index; break; }
    // Anything that belongs to another section ends the search: nothing of ours is in the way.
    if (isMarker(lines[index]) || trimmed.startsWith('// Sidebar entry icon:')) break;
  }
  lines.splice(begin, last - begin + 1, indent + BEGIN, ...sectionLines, indent + END);

  // 2. The stylesheet: drop this section's earlier lines inside the CSS template, then put the
  //    new ones right after the shared marker.
  const [cssStart, cssEnd] = block(lines, 'const CSS = `', '`;');
  for (let index = cssEnd - 1; index >= cssStart; index -= 1) if (lines[index].includes('dwf-timeline')) lines.splice(index, 1);
  const cssMark = lines.findIndex((line) => line.trim() === CSS_MARK);
  if (cssMark === -1) throw new Error('marker not found: ' + CSS_MARK);
  lines.splice(cssMark + 1, 0, ...cssLines);

  // 3. The dictionaries, the same way.
  const [dictStart, dictEnd] = block(lines, 'const DICTS = {', '};');
  for (let index = dictEnd - 1; index >= dictStart; index -= 1) if (isDictLine(lines[index])) lines.splice(index, 1);
  for (const locale of ['en', 'zh']) {
    const mark = lines.findIndex((line) => line.trim() === DICT_MARK[locale]);
    if (mark === -1) throw new Error('marker not found: ' + DICT_MARK[locale]);
    lines.splice(mark + 1, 0, ...dictLines(locale));
  }

  // 4. The run submit: a handoff answer gets its own notice, everything else is as it was.
  if (!lines.includes(RUN_NOTICE_AFTER)) {
    const at = lines.indexOf(RUN_NOTICE_BEFORE);
    const next = at === -1 ? '' : lines[at + 1];
    if (at === -1 || lines.indexOf(RUN_NOTICE_BEFORE, at + 1) !== -1 || !next.includes('await jumpTo(result ? result.sessionId : undefined)')) {
      throw new Error('the run submit no longer looks as expected: nothing written');
    }
    lines.splice(at, 1, ...RUN_NOTICE_COMMENT, RUN_NOTICE_AFTER);
  }

  // 5. The timeline is asked for by the engine's run id. The record it belongs to is read
  //    first (a plain derivation, so it may move above the read).
  if (!lines.includes('        ' + TIMELINE_AFTER)) {
    const trimmed = (line) => line.trim();
    const count = (text) => lines.filter((line) => trimmed(line) === text).length;
    const timelineAt = lines.findIndex((line) => trimmed(line) === TIMELINE_BEFORE);
    const recordAt = lines.findIndex((line) => trimmed(line) === RUN_RECORD_LINE);
    if (timelineAt === -1 || recordAt < timelineAt + 2 || trimmed(lines[recordAt - 1]) !== RUN_RECORD_COMMENT
      || count(TIMELINE_BEFORE) !== 1 || count(RUN_RECORD_LINE) !== 1) {
      throw new Error('the timeline read no longer looks as expected: nothing written');
    }
    lines.splice(recordAt - 1, 2);
    lines.splice(timelineAt, 1, '        ' + RUN_RECORD_COMMENT, '        ' + RUN_RECORD_LINE, ...ENGINE_RUN_ID.map((line) => '        ' + line), '        ' + TIMELINE_AFTER);
  }

  const out = lines.join(eol);
  check(text, out, lines);
  return out;
}

// What the guard tests would say, said here first: nothing is written that would turn them red.
function check(before, after, lines) {
  const problems = [];
  // A name declared here must not be declared anywhere else in the factory scope.
  const declared = [...sectionLines.join('\n').matchAll(/^ {6}(?:function|const) ([A-Za-z_$][\w$]*)/gm)].map((match) => match[1]);
  for (const name of declared) {
    const count = lines.filter((line) => new RegExp('^\\s*(?:function|const|let|var|class) ' + name + '\\b').test(line)).length;
    if (count !== 1) problems.push('identifier ' + name + ' is declared ' + count + ' times');
  }
  // Dictionaries: same keys, own prefix, same placeholders, each asked for by the code.
  const placeholders = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(',');
  const en = Object.keys(dicts.en).sort();
  const zh = Object.keys(dicts.zh).sort();
  if (en.join('\n') !== zh.join('\n')) problems.push('en and zh dictionaries differ');
  const js = after.slice(0, after.indexOf('const DICTS = {')) + after.slice(after.indexOf('`;', after.indexOf('const CSS = `')));
  for (const key of en) {
    if (!key.startsWith('timeline.') && key !== 'run.handoff') problems.push('key outside this section: ' + key);
    if (placeholders(dicts.en[key]) !== placeholders(dicts.zh[key])) problems.push('placeholders differ: ' + key);
    if (!js.includes("'" + key + "'")) problems.push('key never asked for: ' + key);
  }
  // Classes: every dwf-timeline class of the stylesheet is used by the section, and vice versa.
  const css = cssLines.join('\n');
  const section = sectionLines.join('\n');
  const defined = new Set([...css.matchAll(/\.((?:dwf)-[a-z0-9-]+)/g)].map((match) => match[1]));
  const mentioned = new Set([...section.matchAll(/(?<![A-Za-z-])(dwf-timeline[a-z0-9-]*)/g)].map((match) => match[1]));
  for (const name of defined) if (name.startsWith('dwf-timeline') && !mentioned.has(name)) problems.push('CSS class never used: ' + name);
  for (const name of mentioned) if (!defined.has(name)) problems.push('class without a rule: ' + name);
  if (/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(css)) problems.push('a colour literal in the stylesheet');
  if (before.includes('\r\n') !== after.includes('\r\n')) problems.push('line endings changed');
  if (problems.length > 0) throw new Error(problems.join('\n'));
}

let written = null;
for (let attempt = 0; attempt < 20 && written === null; attempt += 1) {
  const before = read(clientPath);
  const after = splice(before);
  if (read(clientPath) !== before) continue; // changed underneath: start over from the newer text
  const changed = after !== before;
  // An unchanged input still has to reach a separate output file (a scratch copy).
  if (changed || path.resolve(outPath) !== path.resolve(clientPath)) fs.writeFileSync(outPath, after);
  written = { changed, before: before.length, after: after.length, lines: after.split(/\r?\n/).length };
}
if (written === null) {
  console.error('client.js kept changing underneath; nothing written');
  process.exit(1);
}
console.log((written.changed ? 'applied' : 'up to date') + ' -> ' + outPath + ' (' + written.lines + ' lines, ' + (written.after - written.before) + ' chars vs. the file read)');
