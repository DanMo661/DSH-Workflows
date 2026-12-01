'use strict';
// Splices the staged workflow run card (test/staging/card-section.js) into client.js.
//
//   node test/staging/card-splice.cjs                 -> test/staging/out/client.spliced.js
//   node test/staging/card-splice.cjs out/other.js    -> that file
//   node test/staging/card-splice.cjs --write         -> client.js itself (only on the lead's go)
//
// The input is always read from disk at call time, never from a stale copy. client.js is rewritten
// only with --write, and only if it parses. Four edits, each at an anchor the file already has:
//   1. the card's en and zh entries after the `@@extra-dict-en` / `@@extra-dict-zh` markers
//      (the one dictionary of CONTRACT §6; the markers stay for the next section);
//   2. CARD_CSS after the `@@extra-css` marker;
//   3. the section's code (minus its dictionary and stylesheet) between its own
//      `@@card-section` / `@@end-card-section` markers, before the timeline section;
//   4. one guarded call in apply(): installRunCard(ctx, { openSession, canOpenSession }).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const CLIENT = path.join(ROOT, 'client.js');
const MARKER = '@@card-section@@';
// The staging file's own markers: the section is the text between them.
const BEGIN = '// @@card-section-begin@@';
const END = '// @@card-section-end@@';
const ANCHORS = {
  dictEn: '// @@extra-dict-en@@',
  dictZh: '// @@extra-dict-zh@@',
  css: '/* @@extra-css@@ */',
  section: '      // @@timeline-section@@',
  apply: '          // Which way the workflows surface is reachable',
};
const APPLY_CALL = [
  '          // The workflow run card in the conversation timeline (CONTRACT §6.1; section spliced at',
  '          // its marker, nothing is registered without it). Optional services are its own business.',
  "          if (typeof installRunCard === 'function') {",
  '            ctx.effect(() => installRunCard(ctx, { openSession, canOpenSession }) || (() => {}), PLUGIN_ID + \': run card\');',
  '          }',
  '',
].join('\n');

/** The section split into dictionary entries (per locale, re-indented for DICTS), stylesheet and code. */
function parts(section, indent = '') {
  const dict = /const CARD_DICTS = \{\s*en: \{([\s\S]*?)\n {8}\},\s*zh: \{([\s\S]*?)\n {8}\},?\s*\};/.exec(section);
  const cssHead = 'const CARD_CSS = `';
  const cssStart = section.indexOf(cssHead, dict.index);
  const cssEnd = section.indexOf('`;', cssStart);
  if (cssEnd < 0) throw new Error('card-section.js lost CARD_CSS');
  // Entries keep their trailing commas, so they drop in after any existing last entry.
  const entries = (text) => text.split('\n').map((line) => (line.trim() ? line.slice(4) : line)).join('\n');
  const css = section.slice(cssStart + cssHead.length, cssEnd).replace(/^\n/, '').replace(/\n[ \t]*$/, '');
  const js = section.slice(0, dict.index) + section.slice(cssEnd + 2);
  return { en: entries(dict[1]), zh: entries(dict[2]), css, js: js.replace(/\s+$/, '') };
}

/** Insert `text` right after the (one) line that contains `anchor`, keeping the anchor line. */
function afterLine(source, anchor, text, label) {
  const index = source.indexOf(anchor);
  if (index < 0) throw new Error('client.js has no anchor for the ' + label + ': ' + anchor.trim());
  if (source.indexOf(anchor, index + 1) >= 0) throw new Error('client.js has the ' + label + ' anchor twice: ' + anchor.trim());
  const end = source.indexOf('\n', index);
  const eol = end < 0 ? '' : '\n';
  return source.slice(0, end) + eol + text + source.slice(end);
}

/** Insert `text` right before the (one) line that starts with `anchor`. */
function beforeLine(source, anchor, text, label) {
  const index = source.indexOf('\n' + anchor);
  if (index < 0) throw new Error('client.js has no anchor for the ' + label + ': ' + anchor.trim());
  const at = index + 1;
  return source.slice(0, at) + text + source.slice(at);
}

/** The spliced client.js. Pure: reads nothing, writes nothing. Throws when a section is missing. */
function splice(client, section) {
  if (client.includes(MARKER)) throw new Error('client.js already carries the card section (' + MARKER + ')');
  if (client.includes("'card.run.label'")) throw new Error('client.js already carries the card dictionary');
  const piece = parts(section);
  let out = client;
  out = afterLine(out, ANCHORS.dictEn, piece.en, 'en dictionary');
  out = afterLine(out, ANCHORS.dictZh, piece.zh, 'zh dictionary');
  out = afterLine(out, ANCHORS.css, piece.css, 'stylesheet');
  out = beforeLine(out, ANCHORS.section, '      // ' + MARKER + '\n' + indent(piece.js.trim(), '      ') + '\n      // @@end-card-section@@\n\n', 'section');
  out = beforeLine(out, ANCHORS.apply, APPLY_CALL, 'apply()');
  // Nothing ships that does not parse.
  new vm.Script(out, { filename: 'client.js (spliced)' });
  return out;
}

const indent = (text, prefix) => text.split('\n').map((line) => (line.trim() ? prefix + line.replace(/^ {6}/, '') : line)).join('\n');

module.exports = { splice, parts, ANCHORS, MARKER, CLIENT };

if (require.main === module) {
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const target = write ? CLIENT : path.resolve(ROOT, args.filter((arg) => arg !== '--write')[0] || 'test/staging/out/client.spliced.js');
  const clientPath = process.env.DSH_WF_CLIENT ? path.resolve(process.env.DSH_WF_CLIENT) : CLIENT;
  // Only the text between the staging file's markers goes in; the file header stays a comment on disk.
  const staged = fs.readFileSync(path.join(__dirname, 'card-section.js'), 'utf8');
  const section = staged.slice(staged.indexOf(BEGIN) + BEGIN.length, staged.indexOf(END));
  const out = splice(fs.readFileSync(clientPath, 'utf8'), section);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, out);
  console.log((write ? 'spliced into ' : 'staged copy ') + path.relative(ROOT, target) + '  (' + out.length + ' chars, from ' + path.relative(ROOT, clientPath) + ' read just now)');
}
