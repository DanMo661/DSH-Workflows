'use strict';
// The sidebar's panel list as SidebarRoot.tsx's PanelRow renders it, for the sidebar-label tests
// (test/client/sidebar.test.js):
//   nav[aria-label=全局面板] > div.panelEntry[.panelEntryWide][.panelEntryActive] >
//     button[type=button].panelRow[aria-label={label}][aria-current=page when active] >
//       span.panelGlyph[aria-hidden=true] > svg   (the icon, 16 wide / 18 in the rail)
//       span.panelTitle.wide {label}              (wide sidebar only: the rail is the icon alone)
//     [button.panelUnpin]                         (wide only, while the list also offers More)
// followed by the More launcher, which is a panel row of the same shape.
// The class names stand in for the build's hashed module names (k9XqzL_panelRow and so on), so
// the label can only rely on structure, the element types and the accessible names.

const NS = 'schedule.manager'; // the Host dictionary the Tasks page title lives in
const TITLE_ZH = '自动化任务'; // its `title` as shipped
const TITLE_EN = 'Automation tasks'; // task-manager-locales.ts, `en.title`
const PANELS_LABEL = '全局面板'; // sidebar `panels.label`, the list's own accessible name
const MORE_LABEL = '更多'; // sidebar `panels.more`
/** `ctx.locale.register(NS, ...)` payload: the dictionary the label reads the title through. */
const MANAGER = { zh: { title: TITLE_ZH }, en: { title: TITLE_EN } };

const ICONS = {
  calendar: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3"/></svg>',
  puzzle: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M6 2.5a1.5 1.5 0 0 1 3 0V4h3a1 1 0 0 1 1 1v3h-1.5a1.5 1.5 0 0 0 0 3H13v3a1 1 0 0 1-1 1H9v-1.5a1.5 1.5 0 0 0-3 0V15H4a1 1 0 0 1-1-1v-3h1.5a1.5 1.5 0 0 0 0-3H3V5a1 1 0 0 1 1-1h2z"/></svg>',
  dots: '<svg viewBox="0 0 16 16" fill="currentColor"><circle cx="3.5" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="12.5" cy="8" r="1.5"/></svg>',
  pin: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M9.5 1.5l5 5-1.5 1.5-1-.5L9.5 10l.5 2.5L8.5 14 5 10.5l-3 3-1-1 3-3L.5 6l1.5-1.5L4.5 5 7 2.5l-.5-1z"/></svg>',
};

/**
 * The replica. `wide` is the expanded sidebar; `label` the row's accessible name (the Tasks page
 * title by default); `active` the selected panel; `unpin` adds the unpin button a pinned panel
 * carries; `others` surrounds the row with the fixed 插件 panel and the More launcher (true for
 * their Chinese names, or the two names to use).
 */
function buildSidebar(document, { wide = true, label = TITLE_ZH, active = false, unpin = false, others = false } = {}) {
  const c = (name) => 'k9XqzL_' + name;
  const el = (tag, className, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attrs)) if (value !== undefined && value !== null) node.setAttribute(name, value);
    for (const child of children) node.append(child);
    return node;
  };
  const icon = (className, markup, attrs) => { const node = el('span', className, attrs); node.innerHTML = markup; return node; };
  // The icon at the size the row asks the slot for: 16 wide, 18 in the rail (PanelRow's own numbers).
  const glyph = (markup) => {
    const node = icon(c('panelGlyph'), markup, { 'aria-hidden': 'true' });
    const svg = node.firstElementChild;
    svg.setAttribute('width', wide ? 16 : 18);
    svg.setAttribute('height', wide ? 16 : 18);
    return node;
  };
  const [pluginsLabel, moreLabel] = Array.isArray(others) ? others : others ? ['插件', MORE_LABEL] : [];

  // One panel row: the icon, then the title while wide. `menu` is the More launcher's extra state.
  const panelRow = ({ label: text, active: selected = false, menu = false, glyph: shape = ICONS.calendar }) => {
    const button = el('button', c('panelRow'), {
      type: 'button',
      'aria-label': text,
      'aria-current': selected ? 'page' : undefined,
      'aria-haspopup': menu ? 'menu' : undefined,
      'aria-expanded': menu ? 'false' : undefined,
    }, glyph(shape));
    if (wide) button.append(el('span', c('panelTitle') + ' ' + c('wide'), {}, document.createTextNode(text)));
    return button;
  };
  const entry = (button, { active: selected = false, unpinLabel } = {}) => {
    const node = el('div', [c('panelEntry'), wide && c('panelEntryWide'), selected && c('panelEntryActive')].filter(Boolean).join(' '), {}, button);
    if (wide && unpinLabel) node.append(el('button', c('panelUnpin'), { type: 'button', 'aria-label': unpinLabel }, icon('', ICONS.pin)));
    return node;
  };

  const entries = [];
  if (others) entries.push(entry(panelRow({ label: pluginsLabel, glyph: ICONS.puzzle }), { active: false }));
  entries.push(entry(panelRow({ label, active }), { active, unpinLabel: unpin ? '从侧边栏取消固定' + label : undefined }));
  if (others) entries.push(entry(panelRow({ label: moreLabel, menu: true, glyph: ICONS.dots })));
  return el('nav', c('panelList'), { 'aria-label': PANELS_LABEL }, ...entries);
}

module.exports = { buildSidebar, NS, TITLE_ZH, TITLE_EN, PANELS_LABEL, MORE_LABEL, MANAGER };
