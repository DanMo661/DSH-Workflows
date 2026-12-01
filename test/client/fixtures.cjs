'use strict';
// Shared fixture data for the browser-half suites: the shapes of docs/CONTRACT.md §4, with made-up content.
const ROOT = 'D:/Work_Project/demo';

const workspaces = [
  { workspaceId: 'ws-shop', title: 'shop', path: 'D:/Work_Project/shop', sessionIds: ['s-1', 's-2'], createdAt: '2026-11-20T10:00:00.000Z' },
  { workspaceId: 'ws-demo', title: '', path: ROOT, sessionIds: ['s-3'], createdAt: '2026-11-21T10:00:00.000Z' },
];

// s-3 is the Session the main view shows (retainedBy.mainView), so `demo` (untitled -> basename) is the current project.
const sessions = {
  phase: 'ready',
  ids: ['s-1', 's-2', 's-3'],
  byId: {
    's-1': { id: 's-1', title: 'Pricing page', cwd: 'D:/Work_Project/shop', blank: false, updatedAt: 3 },
    's-2': { id: 's-2', title: 'Cart bug', cwd: 'D:/Work_Project/shop', blank: false, updatedAt: 2 },
    's-3': { id: 's-3', title: 'demo', cwd: ROOT, blank: true, updatedAt: 1, retainedBy: { mainView: 1 } },
  },
  projectionsBySession: {},
};

const item = (name, extra) => ({
  name,
  scope: 'project',
  path: ROOT + '/.dsh/workflows/' + name + '.dwf.js',
  description: 'Review the current changes for a given focus.',
  whenToUse: 'Use before opening a pull request.',
  args: {
    focus: { type: 'string', required: true, description: 'What to look at' },
    maxRounds: { type: 'number', default: 2, description: 'How many passes' },
    strict: { type: 'boolean', default: false, description: 'Fail on warnings' },
    tags: { type: 'json', description: 'Extra labels' },
  },
  updatedAt: '2026-11-30T08:15:00.000Z',
  valid: true,
  shadowed: false,
  warnings: [],
  ...extra,
});

const script = [
  '/* dsh-workflow',
  'description: Review the current changes for a given focus.',
  'whenToUse: Use before opening a pull request.',
  'args:',
  '  focus:',
  '    type: string',
  '    required: true',
  '*/',
  "phase('审查')",
  'const report = await agent(`Review with focus: ${args.focus}`, { label: \'reviewer\' })',
  'return { summary: report }',
  '',
].join('\n');

const listReview = item('code-review');
const listRelease = item('release-notes', { description: 'Draft release notes from the merged commits.', whenToUse: undefined, args: { version: { type: 'string', required: true } }, warnings: ['unknown header key "version" was ignored'] });
const listLinter = item('lint-all', { scope: 'global', path: 'C:/Users/example/.dsh/workflows/lint-all.dwf.js', description: 'Lint every package.', whenToUse: undefined, args: {} });
const listBroken = item('broken-flow', { description: '', valid: false, error: 'line 9: expected 2 spaces of indentation, found 1', args: {} });
const listShadowed = item('code-review', { scope: 'global', path: 'C:/Users/example/.dsh/workflows/code-review.dwf.js', shadowed: true });

const items = [listReview, listRelease, listLinter, listBroken, listShadowed];

// `summary` carries text only for failed runs (the error); successful runs leave it empty.
const runs = [
  { id: 'r-3', runId: 'run-3', jobId: 'job-3', name: 'code-review', scope: 'project', args: { focus: 'auth', maxRounds: 3, strict: true }, sessionId: 's-9', cwd: ROOT, startedAt: '2026-11-30T09:00:00.000Z', status: 'running' },
  { id: 'r-2', runId: 'run-2', name: 'code-review', scope: 'project', args: { focus: 'api' }, sessionId: 's-8', cwd: ROOT, startedAt: '2026-11-29T18:30:00.000Z', endedAt: '2026-11-29T18:42:00.000Z', status: 'failed', summary: 'Error: AGENT_START provider not registered\n    at start (D:\\DSH\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-workflow-ptc\\lib\\index.js:412:19)\n    at Object.start (D:\\DSH\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-workflow\\src\\index.ts:158:30)' },
  { id: 'r-1', runId: 'run-1', name: 'code-review', scope: 'project', args: {}, sessionId: 's-7', cwd: ROOT, startedAt: '2026-11-28T08:00:00.000Z', endedAt: '2026-11-28T08:05:00.000Z', status: 'completed', summary: '' },
  { id: 'r-0', name: 'code-review', scope: 'project', args: {}, sessionId: 's-6', cwd: ROOT, startedAt: '2026-11-27T08:00:00.000Z', endedAt: '2026-11-27T08:00:30.000Z', status: 'cancelled' },
];

/** Route handlers answering the fixture data. `cwd` decides which project the list belongs to. */
function defaultRoutes() {
  return {
    list: ({ query }) => ({
      json: {
        projectRoot: query.get('cwd'),
        globalRoot: 'C:/Users/example/.dsh/workflows',
        items: query.get('cwd') === ROOT ? items : [listLinter],
      },
    }),
    get: ({ query }) => {
      const found = items.find((entry) => entry.name === query.get('name') && entry.scope === query.get('scope'));
      return found ? { json: { ...found, script } } : { status: 404, json: { error: { code: 'not_found', message: 'workflow not found: ' + query.get('name') } } };
    },
    runs: () => ({ json: { items: runs } }),
  };
}

/**
 * The Tasks page as TaskManagerPage.tsx renders it, for the integration tests: the class names stand
 * in for the build's hashed module names (the real bundle spells them `olCj9W_page` and so on), so
 * the integration can only rely on structure, the `data-testid` and element types.
 */
function buildTasksPage(document, { detail = false } = {}) {
  const c = (name) => 'olCj9W_' + name;
  const el = (tag, className, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attrs)) if (value !== undefined && value !== null) node.setAttribute(name, value);
    for (const child of children) node.append(child);
    return node;
  };
  const text = (tag, className, value, attrs) => { const node = el(tag, className, attrs); node.textContent = value; return node; };

  const section = el('section', c('page'), { 'aria-label': '自动化任务', 'data-testid': 'task-manager-page' });
  const listPane = el('div', c('listPane'));
  const pageScroll = el('div', c('pageScroll'));
  const pageContent = el('div', c('pageContent'));
  const heading = el('div', c('pageHeading'));
  const title = text('h1', '', '自动化任务', { tabindex: '-1' });
  const actions = el('div', c('creationActions'));
  const group = el('span', c('createGroup'), { role: 'group', 'aria-label': '创建' });
  group.append(
    text('button', c('headerAction') + ' ' + c('createPrimary'), '新建'),
    text('button', c('createMore'), '', { 'aria-label': '创建方式', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }),
  );
  actions.append(group);
  heading.append(title, actions);
  const filters = el('div', c('filters'));
  const filterTabs = el('div', c('filterTabs'), { role: 'group', 'aria-label': '状态筛选' });
  for (const [label, pressed] of [['进行中', 'true'], ['已暂停', 'false'], ['已结束', 'false'], ['全部', 'false']]) {
    filterTabs.append(text('button', c('filterTab') + (pressed === 'true' ? ' ' + c('filterTabActive') : ''), label, { type: 'button', 'aria-pressed': pressed }));
  }
  filters.append(filterTabs);
  const searchTools = el('div', c('searchTools'));
  searchTools.append(el('div', c('searchField'), {}, el('input', '', { type: 'search', 'aria-label': '搜索任务', placeholder: '搜索任务' })));
  const list = el('div', c('list'));
  const rows = el('ul', c('listRows'), { 'aria-label': '任务列表' });
  for (const name of ['站会提醒', '周报草稿']) {
    const row = el('button', c('row'), { type: 'button' },
      el('span', c('rowGlyph')),
      el('span', c('rowContent'), {}, text('span', c('rowTitle'), name), text('span', c('rowSummary'), '每天 09:00')));
    rows.append(el('li', '', {}, row));
  }
  list.append(rows);
  pageContent.append(heading, filters, searchTools, list);
  pageScroll.append(pageContent);
  listPane.append(pageScroll);
  section.append(listPane);
  if (detail) section.append(el('aside', c('detail'), { tabindex: '-1', 'aria-label': '任务详情' }, text('h2', c('readonlyName'), '站会提醒')));
  return section;
}

module.exports = { ROOT, workspaces, sessions, items, listReview, listRelease, listLinter, listBroken, listShadowed, runs, script, item, defaultRoutes, buildTasksPage };
