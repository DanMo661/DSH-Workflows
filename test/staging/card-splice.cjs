'use strict';
// Splices the staged workflow run card (test/staging/card-section.js) into client.js.
//
//   node test/staging/card-splice.cjs                 -> test/staging/out/client.spliced.js
//   node test/staging/card-splice.cjs out/other.js    -> that file
//   node test/staging/card-splice.cjs --write         -> client.js itself (only on the lead's go)
//   add --replace to any of these when client.js already carries an earlier cut of the card
//
// The input is always read from disk at call time, never from a stale copy. client.js is rewritten
// only with --write, and only if it parses. Four edits, each at an anchor the file already has:
//   1. the card's en and zh entries after the `@@extra-dict-en` / `@@extra-dict-zh` markers
//      (the one dictionary of CONTRACT §6; the markers stay for the next section);
//   2. CARD_CSS after the `@@extra-css` marker, inside the `@@card-css-begin` / `@@card-css-end`
//      markers;
//   3. the section's code (minus its dictionary and stylesheet) between its own
//      `@@card-section` / `@@end-card-section` markers, before the timeline section;
//   4. one guarded call in apply(): installRunCard(ctx, { openSession, canOpenSession }), right
//      after the openSession helper and ahead of the comment block on the workflows surface.
//
// --replace takes an earlier cut out first, by marker and by anchor and never by line number:
// the section between its markers, every `card.` entry of the dictionary, the stylesheet between
// its markers (for a cut made before those markers existed: the run of card rules that follows the
// `@@extra-css` marker, every line of it naming dwf-rc), and the one call in apply(). Nothing else in the file is touched, so the
// result is the same whether an earlier cut was there or not, and replacing twice changes nothing.
// Every splice ends in the same check: one section between the markers, `installRunCard` defined
// once and called once, no `card.` key twice in a locale, and the whole file parses.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const CLIENT = path.join(ROOT, 'client.js');
const MARKER = '@@card-section@@';
const END_MARKER = '@@end-card-section@@';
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
// The stylesheet travels inside its own markers, so a later --replace can lift it out whole.
const CSS_BEGIN = '/* @@card-css-begin@@ */';
const CSS_END = '/* @@card-css-end@@ */';
const SECTION_BEGIN = '      // ' + MARKER;
const SECTION_END = '      // ' + END_MARKER;
const DICTS_HEAD = 'const DICTS = {';
const DICTS_TAIL = '\n  };';
const CALL_DEFINE = 'function installRunCard(';
const CALL_SITE = 'installRunCard(ctx, { openSession, canOpenSession })';
const APPLY_CALL = [
  '          // The workflow run card in the conversation timeline (CONTRACT §6.1; section spliced at',
  '          // its marker, nothing is registered without it). Optional services are its own business.',
  "          if (typeof installRunCard === 'function') {",
  '            ctx.effect(() => installRunCard(ctx, { openSession, canOpenSession }) || (() => {}), PLUGIN_ID + \': run card\');',
  '          }',
  '',
].join('\n');

const indent = (text, prefix) => text.split('\n').map((line) => (line.trim() ? prefix + line.replace(/^ {6}/, '') : line)).join('\n');
const occurrences = (source, text) => source.split(text).length - 1;
// Line endings: a checkout with CRLF (no .gitattributes) splices as one with LF does. Every cut
// is made on the text as LF and the result is given back in the line ending it came with, so a
// CRLF client.js comes out byte-identical when it already carries the cut.
const toLf = (text) => text.replace(/\r\n/g, '\n');
const withEol = (text, crlf) => (crlf ? text.replace(/\n/g, '\r\n') : text);
const oneOf = (source, text, label) => {
  const count = occurrences(source, text);
  if (count !== 1) throw new Error(label + ' is in client.js ' + count + ' times, expected exactly once: ' + text.trim());
};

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

/** The lines of a block that opens at the line `head` and closes at the next line that is `tail` (ignoring indentation). */
function blockLines(lines, head, tail, label) {
  const start = lines.findIndex((line) => line.trim() === head.trim());
  if (start < 0) throw new Error('client.js has no ' + label + ': ' + head.trim());
  const end = lines.findIndex((line, index) => index > start && line.trim() === tail.trim());
  if (end < 0) throw new Error('the ' + label + ' never closes: ' + tail.trim());
  return { start, end };
}

/**
 * Lifts an earlier cut of the card out of client.js: the four edits of splice(), each found by its
 * marker or anchor. Throws when one of them is not where it belongs; nothing else is touched.
 */
function unsplice(client) {
  const crlf = client.includes('\r\n');
  let out = toLf(client);
  // 3. the section, from its opening marker to its closing one, and the blank line splice() leaves after it.
  const lines = out.split('\n');
  const section = blockLines(lines, '// ' + MARKER, '// ' + END_MARKER, 'card section');
  lines.splice(section.start, section.end - section.start + 1 + (lines[section.end + 1] === '' ? 1 : 0));
  out = lines.join('\n');
  // 2. the stylesheet: between its markers, or (a cut from before they existed) the card rules that
  //    follow the extra-css marker, one rule per line.
  const sheet = out.split('\n');
  const marked = sheet.findIndex((line) => line.trim() === CSS_BEGIN);
  if (marked >= 0) {
    const block = blockLines(sheet, CSS_BEGIN, CSS_END, 'card stylesheet');
    sheet.splice(block.start, block.end - block.start + 1);
  } else {
    const anchor = sheet.findIndex((line) => line.includes(ANCHORS.css));
    if (anchor < 0) throw new Error('client.js has no anchor for the stylesheet: ' + ANCHORS.css);
    let last = anchor + 1;
    // One rule per line, every line naming a card class or a card keyframes.
    while (last < sheet.length && /dwf-rc/.test(sheet[last])) last += 1;
    if (last === anchor + 1) throw new Error('no card rules follow the stylesheet anchor: ' + ANCHORS.css);
    sheet.splice(anchor + 1, last - anchor - 1);
  }
  out = sheet.join('\n');
  // 1. the card's entries in the one dictionary: the run of `card.` lines that follows each of the
  //    two anchors, with the blank line splice() puts between the anchor and the run.
  const book = out.split('\n');
  for (const anchor of [ANCHORS.dictEn, ANCHORS.dictZh]) {
    const at = book.findIndex((line) => line.includes(anchor));
    if (at < 0) throw new Error('client.js has no anchor for the dictionary: ' + anchor);
    const from = at + 1;
    let last = book[from] === '' ? from + 1 : from;
    while (last < book.length && /^\s*'card\./.test(book[last])) last += 1;
    if (last === from) throw new Error('no card. entry follows the anchor ' + anchor);
    book.splice(from, last - from);
  }
  out = book.join('\n');
  // 4. the one call in apply().
  oneOf(out, APPLY_CALL, 'the run card call in apply()');
  return withEol(out.replace(APPLY_CALL, () => ''), crlf);
}

/** What a spliced client.js must hold: throws with the reason when it does not. */
function check(client) {
  const lines = client.split('\n');
  for (const [marker, label] of [[SECTION_BEGIN, 'the card section marker'], [SECTION_END, 'the card section end marker'], [CSS_BEGIN, 'the card stylesheet marker'], [CSS_END, 'the card stylesheet end marker']]) {
    const count = lines.filter((line) => line.trim() === marker.trim()).length;
    if (count !== 1) throw new Error(label + ' is in the spliced client.js ' + count + ' times, expected once');
  }
  const begin = lines.findIndex((line) => line.trim() === SECTION_BEGIN.trim());
  const end = lines.findIndex((line) => line.trim() === SECTION_END.trim());
  if (begin > end) throw new Error('the card section closes before it opens');
  oneOf(client, CALL_DEFINE, 'the definition of installRunCard');
  oneOf(client, CALL_SITE, 'the call of installRunCard');
  const dict = blockLines(lines, DICTS_HEAD, DICTS_TAIL, 'dictionary');
  const seen = {};
  let locale = '';
  for (const line of lines.slice(dict.start, dict.end + 1)) {
    const head = /^\s*(\w+): \{\s*$/.exec(line);
    if (head) { locale = head[1]; seen[locale] = new Set(); continue; }
    const key = /^\s*'(card\.[^']*)'/.exec(line);
    if (!key) continue;
    if (seen[locale] && seen[locale].has(key[1])) throw new Error('the dictionary carries ' + key[1] + ' twice in ' + locale);
    if (seen[locale]) seen[locale].add(key[1]);
  }
  return true;
}

/**
 * The spliced client.js. Pure: reads nothing, writes nothing. Throws when a section is missing,
 * when the file already carries the card and `replace` was not asked for, or when the result fails
 * its own check. With `replace`, an earlier cut is lifted out first (see unsplice()).
 */
function splice(client, section, { replace = false } = {}) {
  const crlf = client.includes('\r\n');
  client = toLf(client);
  section = toLf(section);
  if (client.includes(MARKER)) {
    if (!replace) throw new Error('client.js already carries the card section (' + MARKER + '); pass --replace to swap it for the staged one');
    client = unsplice(client);
  }
  const piece = parts(section);
  let out = client;
  out = afterLine(out, ANCHORS.dictEn, piece.en, 'en dictionary');
  out = afterLine(out, ANCHORS.dictZh, piece.zh, 'zh dictionary');
  out = afterLine(out, ANCHORS.css, CSS_BEGIN + '\n' + piece.css + '\n' + CSS_END, 'stylesheet');
  out = beforeLine(out, ANCHORS.section, SECTION_BEGIN + '\n' + indent(piece.js.trim(), '      ') + '\n' + SECTION_END + '\n\n', 'section');
  out = beforeLine(out, ANCHORS.apply, APPLY_CALL, 'apply()');
  check(out);
  // Nothing ships that does not parse.
  new vm.Script(out, { filename: 'client.js (spliced)' });
  return withEol(out, crlf);
}

module.exports = { splice, unsplice, check, parts, ANCHORS, MARKER, END_MARKER, CLIENT, toLf };

if (require.main === module) {
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const replace = args.includes('--replace');
  const target = write ? CLIENT : path.resolve(ROOT, args.filter((arg) => !arg.startsWith('--'))[0] || 'test/staging/out/client.spliced.js');
  const clientPath = process.env.DSH_WF_CLIENT ? path.resolve(process.env.DSH_WF_CLIENT) : CLIENT;
  // Only the text between the staging file's markers goes in; the file header stays a comment on disk.
  const staged = fs.readFileSync(path.join(__dirname, 'card-section.js'), 'utf8');
  const section = staged.slice(staged.indexOf(BEGIN) + BEGIN.length, staged.indexOf(END));
  const read = fs.readFileSync(clientPath, 'utf8');
  const out = splice(read, section, { replace });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, out);
  const swapped = read.includes(MARKER) ? (replace ? ', an earlier cut replaced' : '') : ', first cut';
  console.log((write ? 'spliced into ' : 'staged copy ') + path.relative(ROOT, target) + '  (' + out.length + ' chars, from ' + path.relative(ROOT, clientPath) + ' read just now' + swapped + ')');
}
