// DSH-Workflows — browser half.
//
// Registers the "Workflows" main panel (key `workflows`) and its sidebar entry, modelled on
// ZCode's workflow hub: a project picker and "New" in the header, the workflow list on the left
// (scope filter + search), and the selected workflow on the right (description, arguments,
// read-only script, run history). Every read and write goes through the Host routes listed in
// docs/CONTRACT.md §4. There is no Host-to-browser push, so run history polls while a run is
// `running`. Nothing here requires a Harness Client package: React comes from the platform
// module table and every control is drawn in this file with `--dsw-alias-*` tokens only.
(function () {
  'use strict';

  const PLUGIN_ID = 'dsh-workflows'; // package name; also the module id the loader expects
  const NS = 'dsh-workflows'; // locale namespace of every user-facing string below
  const PANEL = 'workflows'; // `main` slot key and the sidebar panel id that selects it
  const API = '/api/dsh-workflows';
  const POLL_MS = 5000; // run-history refresh while a run is `running`
  const RUNS_LIMIT = 50; // records asked per runs read (the route caps at 200)
  const NOTICE_MS = 5000; // success notices dismiss themselves
  const JUMP_DELAY_MS = 250; // lets the "started" notice paint before the session opens

  // Flat key -> template ({name} placeholders), the shape ctx.locale.register takes.
  // zh and en carry the same keys; test/client/locale.test.js guards that.
  const DICTS = {
    en: {
      'panel': 'Workflows',
      'title': 'Workflows',
      'project.label': 'Project',
      'project.empty.title': 'No project yet',
      'project.empty.body': 'Add a workspace in the sidebar first. Workflows are saved per project; project-level workflows live in the project\u2019s .dsh/workflows folder.',
      'filter.label': 'Filter by scope',
      'filter.all': 'All',
      'filter.project': 'Project',
      'filter.global': 'Global',
      'search.label': 'Search workflows',
      'search.placeholder': 'Search workflows',
      'search.clear': 'Clear search',
      'list.label': 'Workflow list',
      'list.loading': 'Loading workflows\u2026',
      'list.error': 'Failed to load workflows',
      'list.empty.title': 'No workflows yet',
      'list.empty.chat': 'In a conversation, type /workflow followed by what you need. The Agent writes and test-runs the script, then saves it.',
      'list.empty.page': 'Or click New here and describe what you need; it starts in a new session for the project.',
      'list.empty.filter': 'No workflows in this scope yet.',
      'list.empty.search': 'No workflow name or description contains \u201c{query}\u201d.',
      'list.invalid': 'Invalid',
      'scope.project': 'Project',
      'scope.global': 'Global',
      'scope.project.hint': 'Project: available in this project only',
      'scope.global.hint': 'Global: available in every project',
      'scope.shadowed': 'Shadowed by the project workflow with the same name: commands use that one, while Run and Delete here act on this global copy only.',
      'detail.label': 'Workflow details',
      'detail.close': 'Close details',
      'detail.loading': 'Loading workflow\u2026',
      'detail.error': 'Failed to load the workflow',
      'detail.invalid': 'The header of this file could not be parsed. Fix it before running.',
      'detail.description': 'Description',
      'detail.whenToUse': 'When to use',
      'detail.noDescription': '(no description)',
      'detail.args': 'Arguments',
      'detail.args.empty': 'No arguments. Just run it.',
      'detail.path': 'File',
      'detail.updated': 'Updated',
      'detail.script': 'Script',
      'detail.script.lines': '{count} lines',
      'detail.script.hint': 'Read-only. To change it, ask the Agent in a conversation to rewrite the file.',
      'detail.warnings': 'Header notes',
      'detail.copy': 'Copy',
      'detail.copied': 'Copied',
      'detail.copyFailed': 'Copy failed',
      'args.name': 'Name',
      'args.type': 'Type',
      'args.required': 'Required',
      'args.default': 'Default',
      'args.description': 'Description',
      'args.required.yes': 'Yes',
      'args.required.no': 'No',
      'args.none': '\u2014',
      'actions.label': 'Actions',
      'action.run': 'Run',
      'action.promote': 'Promote to global',
      'action.delete': 'Delete',
      'action.cancel': 'Cancel',
      'action.retry': 'Retry',
      'action.failed': 'The action failed',
      'action.promote.done': 'Copied to global: {path}',
      'action.delete.done': 'Deleted {name}',
      'delete.title': 'Delete workflow \u201c{name}\u201d?',
      'delete.body': 'The file below will be deleted. Existing run records are kept. This cannot be undone.',
      'delete.global': 'This is the global copy; the project workflow with the same name stays untouched.',
      'delete.confirm': 'Delete',
      'run.title': 'Run \u201c{name}\u201d',
      'run.intro': 'Runs in a new session for the project. Progress and the result show up in that session.',
      'run.global': 'This runs the global copy; the project workflow with the same name is not used.',
      'run.submit': 'Run',
      'run.noArgs': 'This workflow takes no arguments. Just run it.',
      'run.required': '\u201c{name}\u201d is required',
      'run.number': '\u201c{name}\u201d must be a number',
      'run.json': '\u201c{name}\u201d is not valid JSON',
      'run.invalid': 'Fix the highlighted arguments first.',
      'run.error': 'Failed to start',
      'run.startedId': 'Started. Session: {id}',
      'create.new': 'New',
      'create.title': 'New workflow',
      'create.intro': 'Describe the workflow you want. The Agent writes and test-runs the script in a new session for the project, then saves it.',
      'create.label': 'What do you need?',
      'create.placeholder': 'e.g. review the current changes for a given focus and list the issues in a table',
      'create.submit': 'Start',
      'create.required': 'Describe the workflow first',
      'create.error': 'Could not start the new session',
      'runs.label': 'Run history',
      'runs.title': 'Run history',
      'runs.loading': 'Loading runs\u2026',
      'runs.error': 'Failed to load runs',
      'runs.empty': 'No runs yet.',
      'runs.time': 'Time',
      'runs.status': 'Status',
      'runs.args': 'Arguments',
      'runs.session': 'Session',
      'runs.open': 'Open session',
      'runs.noArgs': 'no arguments',
      'runs.openFailed': 'Could not open the session: {message}',
      'runs.unavailable': 'Sessions cannot be opened from here; showing the session id',
      'runs.expand': 'Show more',
      'runs.collapse': 'Show less',
      'status.running': 'Running',
      'status.completed': 'Completed',
      'status.failed': 'Failed',
      'status.cancelled': 'Cancelled',
      'status.unknown': 'Unknown',
      'time.locale': 'en-US',
      'time.justNow': 'just now',
      'time.unknown': 'unknown time',
      'error.network': 'Cannot reach the service: {message}',
      'error.shape': 'The service returned data in an unexpected shape',
      'dialog.close': 'Close dialog',
      'notice.started': 'Started',
      'notice.createStarted': 'Handed to the Agent',
      'notice.dismiss': 'Dismiss',
      'integrated.tabs.label': 'Page sections',
      'integrated.tab.workflows': 'Workflows',
    },
    zh: {
      'panel': '工作流',
      'title': '工作流',
      'project.label': '项目',
      'project.empty.title': '还没有项目',
      'project.empty.body': '先在侧栏添加一个工作区。工作流按项目保存，项目级的工作流放在项目的 .dsh/workflows 目录里。',
      'filter.label': '按范围筛选',
      'filter.all': '全部',
      'filter.project': '项目',
      'filter.global': '全局',
      'search.label': '搜索工作流',
      'search.placeholder': '搜索工作流',
      'search.clear': '清除搜索',
      'list.label': '工作流列表',
      'list.loading': '正在加载工作流…',
      'list.error': '工作流加载失败',
      'list.empty.title': '还没有工作流',
      'list.empty.chat': '在对话里输入 /workflow 加上你的需求，Agent 会写好脚本并试跑，跑通后保存。',
      'list.empty.page': '或者在这里点「新建」，写清楚需求，会在项目的新会话里开始。',
      'list.empty.filter': '这个范围下还没有工作流。',
      'list.empty.search': '没有名字或说明包含「{query}」的工作流。',
      'list.invalid': '解析失败',
      'scope.project': '项目',
      'scope.global': '全局',
      'scope.project.hint': '项目级：只在这个项目里可用',
      'scope.global.hint': '全局：在所有项目里可用',
      'scope.shadowed': '被项目里的同名工作流覆盖：命令会优先用项目那一份，这里的「运行」和「删除」只作用于全局的这一份。',
      'detail.label': '工作流详情',
      'detail.close': '关闭详情',
      'detail.loading': '正在读取工作流…',
      'detail.error': '工作流详情加载失败',
      'detail.invalid': '这个文件的头部解析失败，修好之前不能运行。',
      'detail.description': '说明',
      'detail.whenToUse': '适用场景',
      'detail.noDescription': '（没有说明）',
      'detail.args': '参数',
      'detail.args.empty': '没有参数，直接运行即可。',
      'detail.path': '文件',
      'detail.updated': '更新时间',
      'detail.script': '脚本',
      'detail.script.lines': '{count} 行',
      'detail.script.hint': '只读。要修改，在对话里让 Agent 改写这个文件。',
      'detail.warnings': '文件头部的提醒',
      'detail.copy': '复制',
      'detail.copied': '已复制',
      'detail.copyFailed': '复制失败',
      'args.name': '名字',
      'args.type': '类型',
      'args.required': '必填',
      'args.default': '默认值',
      'args.description': '说明',
      'args.required.yes': '是',
      'args.required.no': '否',
      'args.none': '—',
      'actions.label': '操作',
      'action.run': '运行',
      'action.promote': '提升为全局',
      'action.delete': '删除',
      'action.cancel': '取消',
      'action.retry': '重试',
      'action.failed': '操作失败',
      'action.promote.done': '已复制到全局：{path}',
      'action.delete.done': '已删除 {name}',
      'delete.title': '删除工作流「{name}」？',
      'delete.body': '下面的文件会被删除，已有的运行记录会保留。这个操作不能撤销。',
      'delete.global': '这是全局的那一份；项目里的同名工作流不受影响。',
      'delete.confirm': '删除',
      'run.title': '运行「{name}」',
      'run.intro': '会在项目的新会话里运行，进度和结果都在那个会话里。',
      'run.global': '运行的是全局的那一份，项目里的同名工作流不会被用到。',
      'run.submit': '运行',
      'run.noArgs': '这个工作流没有参数，直接运行即可。',
      'run.required': '「{name}」是必填项',
      'run.number': '「{name}」必须是一个数字',
      'run.json': '「{name}」不是合法的 JSON',
      'run.invalid': '请先修正标红的参数。',
      'run.error': '启动失败',
      'run.startedId': '已启动，会话 ID：{id}',
      'create.new': '新建',
      'create.title': '新建工作流',
      'create.intro': '写下你要的工作流。Agent 会在项目的新会话里写好脚本并试跑，跑通后保存。',
      'create.label': '你想要什么工作流？',
      'create.placeholder': '例如：按给定的重点审查当前改动，把问题列成表',
      'create.submit': '开始',
      'create.required': '请先写下需求',
      'create.error': '没能启动新会话',
      'runs.label': '运行历史',
      'runs.title': '运行历史',
      'runs.loading': '正在加载运行记录…',
      'runs.error': '运行记录加载失败',
      'runs.empty': '还没有运行记录。',
      'runs.time': '时间',
      'runs.status': '状态',
      'runs.args': '参数',
      'runs.session': '会话',
      'runs.open': '打开会话',
      'runs.noArgs': '无参数',
      'runs.openFailed': '打不开会话：{message}',
      'runs.unavailable': '当前环境不能直接打开会话，先显示会话 ID',
      'runs.expand': '展开',
      'runs.collapse': '收起',
      'status.running': '运行中',
      'status.completed': '已完成',
      'status.failed': '失败',
      'status.cancelled': '已取消',
      'status.unknown': '未知',
      'time.locale': 'zh-CN',
      'time.justNow': '刚刚',
      'time.unknown': '未知时间',
      'error.network': '连不上服务：{message}',
      'error.shape': '服务返回了无法识别的数据',
      'dialog.close': '关闭对话框',
      'notice.started': '已启动',
      'notice.createStarted': '已交给 Agent',
      'notice.dismiss': '关闭提示',
      'integrated.tabs.label': '页面分区',
      'integrated.tab.workflows': '工作流',
    },
  };

  // Every colour is a `--dsw-alias-*` token (test/client/locale.test.js checks); geometry follows
  // the shipped Tasks page (TaskManagerPage.module.css) so both pages sit well together.
  const CSS = `
.dwf-page{position:relative;display:flex;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);font-size:14px;line-height:1.6}
.dwf-page :focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.dwf-input:focus-visible,.dwf-searchInput:focus-visible,.dwf-projectSelect:focus-visible{outline:none}
.dwf-listPane{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0}
.dwf-scroll{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable}
.dwf-content{box-sizing:border-box;max-width:960px;margin:0 auto;padding:0 clamp(24px,4vw,48px) 48px}
.dwf-heading{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;margin-bottom:24px;padding-top:28px}
[data-platform='darwin'] .dwf-heading{padding-top:calc(28px + var(--dsh-frame-top-clearance,0px))}
.dwf-title{flex:0 1 auto;min-width:0;max-width:100%;margin:0;font-size:20px;line-height:28px;font-weight:500}
.dwf-title:focus{outline:none}
.dwf-headingActions{display:flex;flex:none;align-items:center;gap:16px;white-space:nowrap}
.dwf-project{position:relative;display:inline-flex;align-items:center;max-width:260px;color:var(--dsw-alias-label-tertiary)}
.dwf-projectIcon,.dwf-projectChevron{position:absolute;display:flex;pointer-events:none}
.dwf-projectIcon{left:10px}
.dwf-projectChevron{right:10px}
.dwf-projectSelect{appearance:none;-webkit-appearance:none;width:100%;max-width:260px;height:32px;box-sizing:border-box;margin:0;padding:0 28px;border:.5px solid var(--dsw-alias-border-l3);border-radius:16px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;transition:border-color .15s}
@media (hover:hover){.dwf-projectSelect:hover{border-color:var(--dsw-alias-border-l2)}}
.dwf-projectSelect:focus-visible{border-color:var(--dsw-alias-state-business-primary)}
.dwf-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;box-sizing:border-box;height:32px;margin:0;padding:0 12px;border:0;border-radius:16px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;font-weight:500;white-space:nowrap;cursor:pointer;transition:background-color .15s,color .15s}
.dwf-btn--sm{height:28px;padding:0 10px;font-size:12px}
.dwf-btn--primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}
.dwf-btn--primary:hover{background:var(--dsw-alias-button-primary-hover)}
.dwf-btn--outline{border:.5px solid var(--dsw-alias-border-l3)}
.dwf-btn--outline:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}
.dwf-btn--ghost{color:var(--dsw-alias-label-secondary)}
.dwf-btn--ghost:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dwf-btn--danger{color:var(--dsw-alias-state-error-primary);border:.5px solid var(--dsw-alias-state-error-primary)}
.dwf-btn--danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger)}
.dwf-btn--dangerSolid{background:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary-foreground)}
.dwf-btn--icon{width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-tertiary)}
.dwf-btn--icon:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dwf-btn:disabled{opacity:.5;cursor:default;pointer-events:none}
.dwf-btn[aria-busy='true']{opacity:.7;cursor:progress}
.dwf-filters{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-bottom:14px}
.dwf-chip{display:inline-flex;flex:none;align-items:center;height:28px;margin:0;padding:0 10px;border:0;border-radius:14px;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:14px;line-height:22px;white-space:nowrap;cursor:pointer}
@media (hover:hover){.dwf-chip:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.dwf-chip[aria-pressed='true'],.dwf-chip[aria-pressed='true']:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dwf-search{display:flex;align-items:center;gap:8px;box-sizing:border-box;height:36px;margin:0 0 16px;padding:0 6px 0 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);color:var(--dsw-alias-label-tertiary);transition:border-color .15s}
@media (hover:hover){.dwf-search:hover{border-color:var(--dsw-alias-border-l2)}}
.dwf-search:focus-within{border-color:var(--dsw-alias-state-business-primary)}
.dwf-searchIcon{display:flex;flex:none}
.dwf-searchInput{flex:1;min-width:0;height:100%;margin:0;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px}
.dwf-searchInput::placeholder{color:var(--dsw-alias-label-caption)}
.dwf-searchClear{flex:none}
.dwf-rows{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.dwf-row{display:flex;align-items:flex-start;gap:12px;width:100%;box-sizing:border-box;margin:0;padding:8px;border:0;border-radius:var(--dsw-radius-md);background:transparent;color:inherit;font:inherit;text-align:left;white-space:normal;cursor:pointer}
@media (hover:hover){.dwf-row:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.dwf-row--selected,.dwf-row--selected:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dwf-rowIcon{display:flex;flex:none;width:16px;height:20px;margin-top:2px;color:var(--dsw-alias-label-tertiary)}
.dwf-row--selected .dwf-rowIcon{color:var(--dsw-alias-label-primary)}
.dwf-row--invalid .dwf-rowIcon,.dwf-row--invalid .dwf-rowTitle{color:var(--dsw-alias-state-error-primary)}
.dwf-rowBody{display:flex;flex:1;flex-direction:column;min-width:0}
.dwf-rowTitle{overflow:hidden;font-weight:500;line-height:23px;text-overflow:ellipsis;white-space:nowrap}
.dwf-rowSummary{display:flex;align-items:center;gap:6px;min-width:0;margin-top:2px;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:21px}
.dwf-rowText{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwf-row--invalid .dwf-rowText{color:var(--dsw-alias-state-error-primary);white-space:normal;overflow-wrap:anywhere}
.dwf-tag{display:inline-flex;flex:none;align-items:center;height:18px;padding:0 6px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;font-weight:500;white-space:nowrap}
.dwf-tag--project{background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-state-business-primary)}
.dwf-tag--invalid{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary)}
.dwf-state{display:flex;flex-direction:column;align-items:center;padding:48px 20px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:14px}
.dwf-stateBody{display:flex;flex-direction:column;align-items:center;max-width:100%}
.dwf-stateIcon{margin-bottom:12px;color:var(--dsw-alias-label-caption)}
.dwf-stateTitle{margin:0 0 8px;color:var(--dsw-alias-label-tertiary);font-size:14px;line-height:1.6;font-weight:400}
.dwf-stateBody p{max-width:44em;margin:0}
.dwf-stateBody p+p{margin-top:4px}
.dwf-stateDetail{color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere}
.dwf-state .dwf-btn{margin-top:16px}
.dwf-inlineState{display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:20px}
.dwf-spinner{display:inline-block;flex:none;width:14px;height:14px;box-sizing:border-box;border:2px solid var(--dsw-alias-border-l3);border-top-color:currentColor;border-radius:50%;animation:dwf-spin .8s linear infinite}
.dwf-state .dwf-spinner{width:20px;height:20px}
@keyframes dwf-spin{to{transform:rotate(360deg)}}
.dwf-errorBox{display:flex;flex-wrap:wrap;align-items:flex-start;gap:9px;margin:0 0 20px;padding:12px 14px;border-radius:10px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px}
.dwf-errorBox--compact{padding:8px 10px;margin-bottom:12px}
.dwf-errorBoxIcon{display:flex;flex:none;color:var(--dsw-alias-state-error-primary)}
.dwf-errorBoxBody{flex:1;min-width:0}
.dwf-errorBox p{margin:0}
.dwf-errorBoxTitle{color:var(--dsw-alias-label-primary);font-weight:500}
.dwf-errorBoxText{white-space:pre-wrap;overflow-wrap:anywhere}
.dwf-errorBoxCode{margin-left:6px;color:var(--dsw-alias-label-tertiary)}
.dwf-errorBox .dwf-btn{margin-left:auto}
.dwf-notice{display:flex;align-items:flex-start;gap:9px;margin:0 0 20px;padding:12px 14px;border-radius:10px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px}
.dwf-noticeIcon{display:flex;flex:none;color:var(--dsw-alias-label-tertiary)}
.dwf-noticeBody{flex:1;min-width:0}
.dwf-notice p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.dwf-notice p+p{margin-top:2px}
.dwf-noticeTitle{color:var(--dsw-alias-label-primary);font-weight:500}
.dwf-detail{--dwf-gutter:24px;display:flex;flex:0 0 47%;flex-direction:column;min-width:0;min-height:0;border-left:.5px solid var(--dsw-alias-border-l4);background:var(--dsw-alias-bg-base)}
.dwf-detail:focus{outline:none}
.dwf-detailBar{display:flex;flex-shrink:0;align-items:center;justify-content:space-between;gap:12px;min-height:44px;padding:0 var(--dwf-gutter);border-bottom:.5px solid var(--dsw-alias-border-l3)}
.dwf-detailName{display:flex;flex:1;align-items:center;gap:8px;min-width:0}
.dwf-detailName h2{min-width:0;margin:0;padding:2px 0;font-size:20px;line-height:28px;font-weight:500;overflow-wrap:anywhere}
.dwf-detailActions{display:flex;flex:none;align-items:center;margin-right:-8px}
.dwf-detailScroll{flex:1;min-height:0;overflow:auto;padding:24px var(--dwf-gutter) 28px;scrollbar-gutter:stable}
.dwf-section{margin:0 0 20px}
.dwf-section p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.dwf-sectionTitle{display:flex;align-items:center;gap:8px;margin:0 0 8px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;font-weight:500}
.dwf-sectionTitle--sub{margin-top:12px}
.dwf-count{color:var(--dsw-alias-label-tertiary);font-weight:400}
.dwf-actions{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 20px}
.dwf-meta{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 16px;margin:0;font-size:13px;line-height:20px}
.dwf-meta dt{color:var(--dsw-alias-label-tertiary)}
.dwf-meta dd{min-width:0;margin:0;overflow-wrap:anywhere}
.dwf-code{padding:0 4px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-markdown-inline-code);font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12px}
.dwf-tableWrap{overflow-x:auto}
.dwf-table{width:100%;border-collapse:collapse;font-size:13px;line-height:20px}
.dwf-table th{padding:6px 8px;border-bottom:.5px solid var(--dsw-alias-border-l3);color:var(--dsw-alias-label-tertiary);font-weight:500;text-align:left;white-space:nowrap}
.dwf-table td{padding:6px 8px;border-bottom:.5px solid var(--dsw-alias-border-l1);vertical-align:top;overflow-wrap:anywhere}
.dwf-table tr:last-child td{border-bottom:0}
.dwf-table .dwf-code{padding:0;background:transparent}
.dwf-optional{color:var(--dsw-alias-label-tertiary)}
.dwf-script{margin:0;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-markdown-code-block);overflow:hidden}
.dwf-scriptBar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 6px 4px 12px;border-bottom:.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:20px}
.dwf-script pre{max-height:360px;margin:0;padding:12px;overflow:auto;color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12px;line-height:20px;white-space:pre;tab-size:2}
.dwf-scriptHint{margin:-12px 0 20px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:20px}
.dwf-status{display:inline-flex;align-items:center;gap:6px;font-weight:500;white-space:nowrap}
.dwf-dot{flex:none;width:6px;height:6px;border-radius:50%;background:currentColor}
.dwf-status--running{color:var(--dsw-alias-state-business-primary)}
.dwf-status--completed{color:var(--dsw-alias-state-success-primary)}
.dwf-status--failed{color:var(--dsw-alias-state-error-primary)}
.dwf-status--cancelled,.dwf-status--unknown{color:var(--dsw-alias-label-tertiary)}
.dwf-status--running .dwf-dot{animation:dwf-pulse 1.2s ease-in-out infinite}
@keyframes dwf-pulse{50%{opacity:.35}}
.dwf-args{display:inline-block;max-width:260px;overflow:hidden;text-overflow:ellipsis;vertical-align:top;white-space:nowrap}
.dwf-runTime{white-space:nowrap}
.dwf-runRelative{margin-left:6px;color:var(--dsw-alias-label-tertiary)}
.dwf-summary{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px}
.dwf-summary p{display:-webkit-box;margin:0;overflow:hidden;white-space:pre-wrap;overflow-wrap:anywhere;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2}
.dwf-summary--open p{display:block;-webkit-line-clamp:none;line-clamp:none}
.dwf-summaryToggle{margin:2px 0 0 -6px;padding:1px 6px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:20px;cursor:pointer}
@media (hover:hover){.dwf-summaryToggle:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.dwf-overlay{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:20px;background:var(--dsw-alias-bg-mask-1);-webkit-app-region:no-drag}
.dwf-dialog{display:flex;flex-direction:column;width:min(520px,100%);max-height:calc(100vh - 40px);box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);box-shadow:0 12px 32px var(--dsw-alias-bg-mask-2);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);font-size:14px;line-height:1.6;outline:none}
.dwf-dialogHeader{display:flex;flex-shrink:0;align-items:flex-start;gap:12px;padding:20px 16px 0 24px}
.dwf-dialogHeading{flex:1;min-width:0}
.dwf-dialogTitle{margin:0;font-size:20px;line-height:28px;font-weight:500;overflow-wrap:anywhere}
.dwf-dialogIntro{margin:4px 0 0;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:20px}
.dwf-dialogBody{flex:1;min-height:0;padding:16px 24px;overflow:auto}
.dwf-dialogFooter{display:flex;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;gap:8px;padding:16px 24px 20px}
.dwf-dialog .dwf-errorBox{margin:0 0 16px}
.dwf-field{display:grid;gap:6px;margin:0 0 16px}
.dwf-label{display:flex;align-items:baseline;gap:6px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;font-weight:500}
.dwf-labelType{color:var(--dsw-alias-label-tertiary);font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12px;font-weight:400}
.dwf-required{color:var(--dsw-alias-state-error-primary)}
.dwf-input{box-sizing:border-box;width:100%;max-width:100%;margin:0;padding:5px 10px;border:.5px solid var(--dsw-alias-border-l3);border-radius:10px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;transition:border-color .15s}
@media (hover:hover){.dwf-input:hover{border-color:var(--dsw-alias-border-l2)}}
.dwf-input:focus{border-color:var(--dsw-alias-state-business-primary);outline:none}
.dwf-input::placeholder{color:var(--dsw-alias-label-caption)}
.dwf-input[aria-invalid='true']{border-color:var(--dsw-alias-state-error-primary)}
textarea.dwf-input{display:block;min-height:112px;max-height:320px;line-height:24px;resize:vertical}
select.dwf-input{cursor:pointer}
.dwf-fieldError,.dwf-formAlert{margin:0;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:20px}
.dwf-formAlert{margin:0 0 12px}
.dwf-hint{margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:20px}
.dwf-deletePath{display:block;margin:0;padding:10px 12px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-markdown-code-block);font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12px;line-height:20px;overflow-wrap:anywhere}
.dwf-toast{position:absolute;left:50%;bottom:24px;z-index:20;display:flex;align-items:center;gap:10px;box-sizing:border-box;max-width:calc(100% - 48px);padding:8px 8px 8px 14px;border-radius:16px;background:var(--dsw-alias-toast-bg);color:var(--dsw-alias-toast-label);font-size:13px;line-height:20px;box-shadow:0 4px 16px var(--dsw-alias-bg-mask-2);transform:translateX(-50%)}
.dwf-toast--error{background:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary-foreground)}
.dwf-toastText{min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}
.dwf-toast .dwf-btn--icon{color:inherit}
@media (max-width:1100px){.dwf-detail{--dwf-gutter:20px}}
@media (max-width:760px){
.dwf-page{flex-direction:column;overflow:auto}
.dwf-listPane{flex:none}
.dwf-scroll{flex:none;overflow:visible}
.dwf-detail{flex:none;border-left:0;border-top:.5px solid var(--dsw-alias-border-l4)}
.dwf-detailScroll{overflow:visible}
}
@media (prefers-reduced-motion:reduce){.dwf-spinner,.dwf-status--running .dwf-dot{animation:none}}
.dwf-input--code{min-height:84px;font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:13px;line-height:20px}
.dwf-tabs{display:inline-flex;flex:none;align-items:center}
.dwf-tab{margin:0;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:20px;line-height:28px;font-weight:500;white-space:nowrap;cursor:pointer}
.dwf-tab[aria-selected='true']{color:var(--dsw-alias-label-primary);cursor:default}
.dwf-integrated-slot{flex:1 1 auto;min-width:0;display:flex;align-items:center}
.dwf-integrated-heading{display:flex;flex:1 1 auto;min-width:0;align-items:center;gap:16px;white-space:nowrap}
.dwf-integrated-heading .dwf-headingActions{margin-left:auto}
[data-dwf-tab='workflows'] h1[data-dwf-title]{color:var(--dsw-alias-label-tertiary);cursor:pointer}
.dwf-body{color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.6}
.dwf-toast--floating{position:fixed}
[data-dwf-tab='workflows'] [data-dwf-official],[data-dwf-tab='workflows'] [data-dwf-official-actions]{display:none!important}
[data-dwf-slot='detail']{display:contents}
@media (max-width:760px){
[data-dwf-tab='workflows'][data-dwf-detail] [data-dwf-list-pane]{display:none}
[data-dwf-slot='detail']>.dwf-detail{flex-basis:100%;border-left:0}
}
`;

  window.__ModuleLoader__.load({
    id: PLUGIN_ID,
    factory(require) {
      const React = require('react');
      const ReactDOM = require('react-dom');
      const h = React.createElement;
      const { useState, useEffect, useMemo, useRef, useCallback } = React;

      const EMPTY = [];
      const cls = (...parts) => parts.filter(Boolean).join(' ');
      const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
      const sameItem = (left, right) => Boolean(left && right) && left.name === right.name && left.scope === right.scope;
      const identity = (key) => key;
      function basename(path) {
        const text = String(path || '').replace(/[\\/]+$/, '');
        return text.split(/[\\/]/).pop() || String(path || '');
      }

      // ------------------------------------------------------------------
      // Host routes (docs/CONTRACT.md §4). Every failure is an ApiError whose
      // message reaches the user as-is; `network` and `shape` are localized.
      // ------------------------------------------------------------------
      class ApiError extends Error {
        constructor(message, code, status) {
          super(message);
          this.name = 'ApiError';
          this.code = code;
          this.status = status;
        }
      }

      async function call(path, { query, body, signal } = {}) {
        let url = API + '/' + path;
        if (query) {
          const params = new URLSearchParams();
          for (const [key, value] of Object.entries(query)) {
            if (value !== undefined && value !== null && value !== '') params.set(key, value);
          }
          const text = params.toString();
          if (text) url += '?' + text;
        }
        let response;
        try {
          response = await fetch(url, {
            method: body ? 'POST' : 'GET',
            headers: body
              ? { accept: 'application/json', 'content-type': 'application/json' }
              : { accept: 'application/json' },
            body: body ? JSON.stringify(body) : undefined,
            signal,
            credentials: 'same-origin',
          });
        } catch (error) {
          if (error && error.name === 'AbortError') throw error;
          throw new ApiError(error && error.message ? error.message : String(error), 'network');
        }
        const text = await response.text();
        let data = null;
        if (text) {
          try { data = JSON.parse(text); } catch (error) { data = null; }
        }
        if (!response.ok) {
          const err = data && typeof data === 'object' && data.error && typeof data.error === 'object' ? data.error : null;
          const message = err && typeof err.message === 'string' && err.message
            ? err.message
            : (response.statusText || 'HTTP ' + response.status);
          throw new ApiError(message, err && typeof err.code === 'string' ? err.code : 'http_' + response.status, response.status);
        }
        return data;
      }

      function shape(data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ApiError('', 'shape');
        return data;
      }

      const api = {
        async list(cwd, signal) {
          const data = shape(await call('list', { query: { cwd }, signal }));
          if (!Array.isArray(data.items)) throw new ApiError('', 'shape');
          return data;
        },
        get: (cwd, name, scope, signal) => call('get', { query: { cwd, name, scope }, signal }).then(shape),
        async runs(name, signal) {
          const data = shape(await call('runs', { query: { name, limit: RUNS_LIMIT }, signal }));
          if (!Array.isArray(data.items)) throw new ApiError('', 'shape');
          return data;
        },
        // `scope` is sent only for a global workflow that a project one shadows (CONTRACT §4).
        run: (cwd, name, args, scope) => call('run', { body: { cwd, name, args, ...(scope ? { scope } : {}) } }).then(shape),
        create: (cwd, brief) => call('create', { body: { cwd, brief } }).then(shape),
        remove: (cwd, name, scope) => call('delete', { body: { cwd, name, ...(scope ? { scope } : {}) } }).then(shape),
        promote: (cwd, name) => call('promote', { body: { cwd, name } }).then(shape),
      };

      function errorText(error, t) {
        if (error instanceof ApiError) {
          if (error.code === 'network') return t('error.network', { message: error.message });
          if (error.code === 'shape') return t('error.shape');
          return error.message;
        }
        return error && error.message ? error.message : String(error);
      }
      // `network` and `shape` are this page's own codes: their text already says it all.
      const errorCode = (error) => (error instanceof ApiError && error.code && error.code !== 'network' && error.code !== 'shape' ? error.code : '');
      const isAbort = (error) => Boolean(error) && error.name === 'AbortError';

      // ------------------------------------------------------------------
      // Hooks
      // ------------------------------------------------------------------
      // One async read with loading / refreshing / error states. `key` names the identity being
      // loaded (cwd, workflow): a new key drops stale data at once, a plain retry keeps it.
      function useResource(load, { enabled = true, key = null } = {}) {
        const idle = () => ({ status: 'idle', data: undefined, error: undefined, key });
        const loading = () => ({ status: 'loading', data: undefined, error: undefined, key });
        const [state, setState] = useState(enabled ? loading : idle);
        const [attempt, setAttempt] = useState(0);
        const loadRef = useRef(load);
        loadRef.current = load;
        const generation = useRef(0);
        const keyRef = useRef(key);
        useEffect(() => {
          const id = ++generation.current;
          const changed = keyRef.current !== key;
          keyRef.current = key;
          // Disabled: no read, and the last data stays so a re-enable shows it at once and refreshes.
          if (!enabled) return undefined;
          const controller = new AbortController();
          let alive = true;
          setState((prev) => (changed || prev.data === undefined ? loading() : { status: 'refreshing', data: prev.data, error: undefined, key }));
          Promise.resolve()
            .then(() => loadRef.current(controller.signal))
            .then(
              (data) => { if (alive && id === generation.current) setState({ status: 'ready', data, error: undefined, key }); },
              (error) => {
                if (!alive || id !== generation.current || isAbort(error)) return;
                setState((prev) => ({ status: 'error', data: prev.data, error, key }));
              },
            );
          return () => { alive = false; controller.abort(); };
        }, [enabled, key, attempt]);
        const retry = useCallback(() => setAttempt((value) => value + 1), []);
        // The effect runs after render; this view already answers for a key it has not seen yet.
        const current = state.key === key ? state : (enabled ? loading() : idle());
        return useMemo(() => ({ ...current, retry }), [current, retry]);
      }

      function useInterval(ms, callback) {
        const callbackRef = useRef(callback);
        callbackRef.current = callback;
        useEffect(() => {
          if (ms == null) return undefined;
          const id = setInterval(() => callbackRef.current(), ms);
          return () => clearInterval(id);
        }, [ms]);
      }

      function useDocumentVisible() {
        const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
        useEffect(() => {
          const onChange = () => setVisible(document.visibilityState !== 'hidden');
          document.addEventListener('visibilitychange', onChange);
          return () => document.removeEventListener('visibilitychange', onChange);
        }, []);
        return visible;
      }

      // `Date.now()` re-sampled every `ms`, for relative time labels.
      function useTick(ms) {
        const [now, setNow] = useState(() => Date.now());
        useInterval(ms, () => setNow(Date.now()));
        return now;
      }

      const stampFormatters = new Map();
      const relativeFormatters = new Map();
      function stamp(iso, locale) {
        const ms = Date.parse(iso);
        if (!Number.isFinite(ms)) return null;
        let formatter = stampFormatters.get(locale);
        if (!formatter) {
          formatter = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
          stampFormatters.set(locale, formatter);
        }
        return formatter.format(new Date(ms));
      }
      function relative(iso, locale, t, now) {
        const ms = Date.parse(iso);
        if (!Number.isFinite(ms)) return '';
        const minutes = Math.round((now - ms) / 60000);
        if (minutes === 0) return t('time.justNow');
        const [unit, value] = Math.abs(minutes) < 60
          ? ['minute', minutes]
          : Math.abs(minutes) < 1440 ? ['hour', Math.round(minutes / 60)] : ['day', Math.round(minutes / 1440)];
        let formatter = relativeFormatters.get(locale);
        if (!formatter) {
          formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
          relativeFormatters.set(locale, formatter);
        }
        return formatter.format(-value, unit);
      }
      const displayDefault = (value) => (value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value));
      const compactJson = (value) => (value && typeof value === 'object' && Object.keys(value).length > 0 ? JSON.stringify(value) : null);

      function mainSessionId(list) {
        if (!list || !list.byId || typeof list.byId !== 'object') return undefined;
        const entry = Object.values(list.byId).find((session) => session && session.retainedBy && (session.retainedBy.mainView ?? 0) > 0);
        return entry ? entry.id : undefined;
      }
      const toProject = (workspace) => ({
        id: workspace.workspaceId,
        path: workspace.path,
        title: (workspace.title || '').trim() || basename(workspace.path) || workspace.path,
      });

      async function copyText(text) {
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(text);
            return true;
          }
        } catch (error) { /* fall through to the selection helper */ }
        try {
          const area = document.createElement('textarea');
          area.value = text;
          area.setAttribute('readonly', '');
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.select();
          const ok = document.execCommand('copy');
          area.remove();
          return Boolean(ok);
        } catch (error) {
          return false;
        }
      }

      // ------------------------------------------------------------------
      // Icons: 16px line glyphs drawn here (no Harness icon package).
      // ------------------------------------------------------------------
      function glyph(props, ...children) {
        return h('svg', {
          viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, ...props,
        }, ...children);
      }
      // Same geometry as icon.svg: one step fanning out into two branches.
      const flowGlyph = (props) => glyph(props,
        h('rect', { key: 'a', x: 5, y: 1.75, width: 6, height: 3.5, rx: 1.25 }),
        h('rect', { key: 'b', x: 1, y: 10.75, width: 6, height: 3.5, rx: 1.25 }),
        h('rect', { key: 'c', x: 9, y: 10.75, width: 6, height: 3.5, rx: 1.25 }),
        h('path', { key: 'd', d: 'M8 5.25v1.25a1.5 1.5 0 0 1-1.5 1.5h-1A1.5 1.5 0 0 0 4 9.5v1.25' }),
        h('path', { key: 'e', d: 'M8 6.5a1.5 1.5 0 0 0 1.5 1.5h1A1.5 1.5 0 0 1 12 9.5v1.25' }));
      const Glyph = {
        plus: () => glyph({}, h('path', { d: 'M8 3v10M3 8h10' })),
        close: () => glyph({}, h('path', { d: 'M4 4l8 8M12 4l-8 8' })),
        chevron: () => glyph({ width: 12, height: 12 }, h('path', { d: 'M4 6l4 4 4-4' })),
        folder: () => glyph({}, h('path', { d: 'M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.5 1.5h4.7A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z' })),
        search: () => glyph({}, h('circle', { cx: 7, cy: 7, r: 4.25 }), h('path', { d: 'M10.25 10.25L13.5 13.5' })),
        play: () => glyph({}, h('path', { d: 'M5.5 3.5v9l7-4.5z', fill: 'currentColor', stroke: 'none' })),
        copy: () => glyph({}, h('rect', { x: 5.5, y: 5.5, width: 8, height: 8, rx: 1.5 }), h('path', { d: 'M10.5 3.5v-1a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h1' })),
        check: () => glyph({}, h('path', { d: 'M3.5 8.5l3 3 6-7' })),
        warn: (props) => glyph(props, h('path', { d: 'M8 2.5l6 10.5H2z' }), h('path', { d: 'M8 6.5v3' }), h('path', { d: 'M8 11.25h.01' })),
        open: () => glyph({}, h('path', { d: 'M6.5 3.5h-3v9h9v-3' }), h('path', { d: 'M9.5 2.5h4v4M13.5 2.5l-6 6' })),
        up: () => glyph({}, h('path', { d: 'M4.5 9.5L8 6l3.5 3.5' })),
      };

      // ------------------------------------------------------------------
      // Controls
      // ------------------------------------------------------------------
      function Button({ variant = 'outline', size = 'md', busy, icon, className, children, disabled, ...rest }) {
        return h('button', {
          type: 'button',
          className: cls('dwf-btn', variant !== 'outline' && 'dwf-btn--' + variant, size === 'sm' && 'dwf-btn--sm', size === 'icon' && 'dwf-btn--icon', className),
          'aria-busy': busy || undefined,
          disabled: busy || disabled,
          ...rest,
        }, busy ? h('span', { className: 'dwf-spinner', key: 'busy' }) : icon, children);
      }

      function Tag({ kind, label, title }) {
        return h('span', { className: cls('dwf-tag', kind && 'dwf-tag--' + kind), title }, label);
      }
      const SCOPE_KEY = {
        project: { label: 'scope.project', hint: 'scope.project.hint' },
        global: { label: 'scope.global', hint: 'scope.global.hint' },
      };
      const scopeOf = (item) => (item.scope === 'project' ? 'project' : 'global');
      const ScopeTag = ({ scope, t }) => Tag({ kind: scope, label: t(SCOPE_KEY[scope].label), title: t(SCOPE_KEY[scope].hint) });

      function ErrorBox({ title, error, t, onRetry, compact }) {
        const code = errorCode(error);
        return h('div', { className: cls('dwf-errorBox', compact && 'dwf-errorBox--compact'), role: 'alert' },
          h('span', { className: 'dwf-errorBoxIcon' }, Glyph.warn({ width: compact ? 16 : 24, height: compact ? 16 : 24 })),
          h('div', { className: 'dwf-errorBoxBody' },
            h('p', { className: 'dwf-errorBoxTitle' }, title),
            h('p', { className: 'dwf-errorBoxText' }, errorText(error, t), code ? h('span', { className: 'dwf-errorBoxCode' }, code) : null)),
          onRetry ? h(Button, { variant: 'outline', size: 'sm', onClick: onRetry }, t('action.retry')) : null);
      }

      function State({ icon, title, children, action, role = 'status' }) {
        return h('div', { className: 'dwf-state' },
          icon,
          h('div', { className: 'dwf-stateBody', role }, title ? h('h2', { className: 'dwf-stateTitle' }, title) : null, children),
          action);
      }
      const Loading = ({ label }) => State({ icon: h('span', { className: 'dwf-spinner', 'aria-hidden': true }), children: label ? h('p', null, label) : null });
      const Blank = ({ size }) => flowGlyph({ width: size, height: size, className: 'dwf-stateIcon' });
      // A failed first read: centred like the other empty states, with the Host message and a retry.
      function ErrorState({ title, error, t, onRetry }) {
        const code = errorCode(error);
        return State({
          role: 'alert',
          icon: h('span', { className: 'dwf-stateIcon' }, Glyph.warn({ width: 24, height: 24 })),
          title,
          children: h('p', { className: 'dwf-stateDetail' }, errorText(error, t), code ? h('span', { className: 'dwf-errorBoxCode' }, code) : null),
          action: onRetry ? h(Button, { variant: 'outline', onClick: onRetry }, t('action.retry')) : null,
        });
      }

      const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
      const focusables = (root) => (root ? Array.from(root.querySelectorAll(FOCUSABLE)) : []);

      // Modal dialog portalled beside #root (after every window-drag row, like the shipped
      // Modal): focus moves in on open, Tab cycles inside, Escape closes, and focus returns to
      // `returnFocusTo()` (the control that opened it) or else to the previously focused element.
      function Dialog({ title, intro, onClose, busy, initialFocus, returnFocusTo, footer, children, t }) {
        const panelRef = useRef(null);
        const titleId = useMemo(() => 'dwf-dialog-title-' + Math.random().toString(36).slice(2), []);
        useEffect(() => {
          const previous = document.activeElement;
          const panel = panelRef.current;
          if (panel) {
            const target = (initialFocus && panel.querySelector(initialFocus)) || focusables(panel)[0] || panel;
            target.focus({ preventScroll: true });
          }
          return () => {
            let trigger = null;
            try { trigger = returnFocusTo ? returnFocusTo() : null; } catch (error) { trigger = null; }
            const target = trigger && trigger.isConnected ? trigger : previous;
            if (target && target.isConnected && typeof target.focus === 'function') target.focus({ preventScroll: true });
          };
        }, []); // once per dialog instance
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            if (busy) return;
            event.preventDefault();
            event.stopPropagation();
            onClose();
            return;
          }
          const panel = panelRef.current;
          if (event.key !== 'Tab' || !panel) return;
          const nodes = focusables(panel);
          if (nodes.length === 0) {
            event.preventDefault();
            panel.focus();
            return;
          }
          const first = nodes[0];
          const last = nodes[nodes.length - 1];
          const active = document.activeElement;
          if (event.shiftKey && (active === first || active === panel)) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && (active === last || active === panel)) {
            event.preventDefault();
            first.focus();
          }
        };
        return ReactDOM.createPortal(
          h('div', {
            className: 'dwf-overlay',
            onKeyDown,
            onMouseDown: (event) => { if (event.target === event.currentTarget && !busy) onClose(); },
          },
            h('div', { className: 'dwf-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, ref: panelRef, tabIndex: -1 },
              h('div', { className: 'dwf-dialogHeader' },
                h('div', { className: 'dwf-dialogHeading' },
                  h('h2', { id: titleId, className: 'dwf-dialogTitle' }, title),
                  intro ? h('p', { className: 'dwf-dialogIntro' }, intro) : null),
                h('button', { type: 'button', className: 'dwf-btn dwf-btn--icon', 'aria-label': t('dialog.close'), disabled: Boolean(busy), onClick: onClose }, Glyph.close())),
              h('div', { className: 'dwf-dialogBody' }, children),
              footer ? h('div', { className: 'dwf-dialogFooter' }, footer) : null)),
          document.body,
        );
      }

      // ------------------------------------------------------------------
      // Run dialog: a form generated from the argument declarations
      // ------------------------------------------------------------------
      function initialValues(specs) {
        const values = {};
        for (const [name, spec] of Object.entries(specs)) {
          if (!spec || spec.default === undefined) values[name] = '';
          else if (spec.type === 'json') values[name] = JSON.stringify(spec.default);
          else values[name] = String(spec.default);
        }
        return values;
      }

      // Converts the raw field text by the declared type. Empty optional fields are omitted so
      // the Host applies their default; every problem becomes a dictionary key for the field.
      function buildArgs(specs, values) {
        const args = {};
        const errors = {};
        for (const [name, spec] of Object.entries(specs)) {
          const type = (spec && spec.type) || 'string';
          const text = String(values[name] ?? '').trim();
          if (text === '') {
            if (spec && spec.required) errors[name] = 'run.required';
            continue;
          }
          if (type === 'number') {
            const value = Number(text);
            if (!Number.isFinite(value)) errors[name] = 'run.number';
            else args[name] = value;
          } else if (type === 'boolean') {
            args[name] = text === 'true';
          } else if (type === 'json') {
            try { args[name] = JSON.parse(text); } catch (error) { errors[name] = 'run.json'; }
          } else {
            args[name] = text;
          }
        }
        return { args, errors };
      }

      function Field({ name, spec, value, error, onChange }) {
        const id = 'dwf-arg-' + name;
        const type = (spec && spec.type) || 'string';
        const invalid = Boolean(error);
        const described = [spec && spec.description ? id + '-hint' : null, invalid ? id + '-error' : null].filter(Boolean).join(' ');
        const common = {
          id,
          name,
          className: 'dwf-input',
          value: value ?? '',
          'data-arg': name,
          'aria-invalid': invalid ? 'true' : undefined,
          'aria-describedby': described || undefined,
          onChange: (event) => onChange(name, event.target.value),
        };
        let control;
        if (type === 'boolean') {
          control = h('select', common, h('option', { value: '' }, '\u2014'), h('option', { value: 'true' }, 'true'), h('option', { value: 'false' }, 'false'));
        } else if (type === 'number') {
          control = h('input', { ...common, type: 'number', step: 'any' });
        } else if (type === 'json') {
          control = h('textarea', { ...common, className: 'dwf-input dwf-input--code', rows: 3, spellCheck: false });
        } else {
          control = h('input', { ...common, type: 'text' });
        }
        return h('div', { className: 'dwf-field' },
          h('label', { className: 'dwf-label', htmlFor: id },
            h('span', null, name),
            spec && spec.required ? h('span', { className: 'dwf-required', 'aria-hidden': true }, '*') : null,
            h('span', { className: 'dwf-labelType' }, type)),
          control,
          spec && spec.description ? h('p', { className: 'dwf-hint', id: id + '-hint' }, spec.description) : null,
          invalid ? h('p', { className: 'dwf-fieldError', id: id + '-error' }, error) : null);
      }

      function RunDialog({ t, workflow, onSubmit, onClose, returnFocusTo }) {
        const specs = workflow && workflow.args && typeof workflow.args === 'object' ? workflow.args : {};
        const names = Object.keys(specs);
        const [values, setValues] = useState(() => initialValues(specs));
        const [errors, setErrors] = useState({});
        const [submitting, setSubmitting] = useState(false);
        const [failure, setFailure] = useState(null);
        const alive = useRef(true);
        const formRef = useRef(null);
        useEffect(() => () => { alive.current = false; }, []);
        const change = (name, value) => {
          setValues((prev) => ({ ...prev, [name]: value }));
          setErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev));
        };
        const submit = async (event) => {
          event.preventDefault();
          if (submitting) return;
          const { args, errors: found } = buildArgs(specs, values);
          const firstBad = names.find((name) => found[name]);
          setErrors(found);
          if (firstBad) {
            const field = formRef.current && formRef.current.querySelector('[data-arg="' + firstBad + '"]');
            if (field) field.focus();
            return;
          }
          setSubmitting(true);
          setFailure(null);
          try {
            await onSubmit(args);
          } catch (error) {
            if (alive.current) setFailure(error);
          } finally {
            if (alive.current) setSubmitting(false);
          }
        };
        const shown = names.filter((name) => errors[name]);
        return Dialog({
          t,
          title: t('run.title', { name: workflow.name }),
          intro: workflow.shadowed ? t('run.global') : t('run.intro'),
          onClose,
          busy: submitting,
          initialFocus: '[data-arg]',
          returnFocusTo,
          footer: [
            h(Button, { key: 'cancel', disabled: submitting, onClick: onClose }, t('action.cancel')),
            h(Button, { key: 'run', variant: 'primary', busy: submitting, type: 'submit', form: 'dwf-run-form' }, Glyph.play(), t('run.submit')),
          ],
          children: h('form', { id: 'dwf-run-form', ref: formRef, noValidate: true, onSubmit: submit },
            failure ? h(ErrorBox, { key: 'failure', title: t('run.error'), error: failure, t, compact: true }) : null,
            shown.length ? h('p', { className: 'dwf-formAlert', role: 'alert' }, t('run.invalid')) : null,
            names.length === 0 ? h('p', { className: 'dwf-hint' }, t('run.noArgs')) : null,
            names.map((name) => h(Field, { key: name, name, spec: specs[name], value: values[name], error: errors[name] ? t(errors[name], { name }) : undefined, onChange: change }))),
        });
      }

      function CreateDialog({ t, onSubmit, onClose, returnFocusTo }) {
        const [brief, setBrief] = useState('');
        const [missing, setMissing] = useState(false);
        const [submitting, setSubmitting] = useState(false);
        const [failure, setFailure] = useState(null);
        const alive = useRef(true);
        useEffect(() => () => { alive.current = false; }, []);
        const submit = async (event) => {
          event.preventDefault();
          if (submitting) return;
          const text = brief.trim();
          if (text === '') {
            setMissing(true);
            return;
          }
          setSubmitting(true);
          setFailure(null);
          try {
            await onSubmit(text);
          } catch (error) {
            if (alive.current) setFailure(error);
          } finally {
            if (alive.current) setSubmitting(false);
          }
        };
        return Dialog({
          t,
          title: t('create.title'),
          intro: t('create.intro'),
          onClose,
          busy: submitting,
          initialFocus: 'textarea',
          returnFocusTo,
          footer: [
            h(Button, { key: 'cancel', disabled: submitting, onClick: onClose }, t('action.cancel')),
            h(Button, { key: 'start', variant: 'primary', busy: submitting, type: 'submit', form: 'dwf-create-form' }, Glyph.plus(), t('create.submit')),
          ],
          children: h('form', { id: 'dwf-create-form', noValidate: true, onSubmit: submit },
            failure ? h(ErrorBox, { key: 'failure', title: t('create.error'), error: failure, t, compact: true }) : null,
            h('div', { className: 'dwf-field' },
              h('label', { className: 'dwf-label', htmlFor: 'dwf-create-brief' }, t('create.label'), h('span', { className: 'dwf-required', 'aria-hidden': true }, '*')),
              h('textarea', {
                id: 'dwf-create-brief',
                className: 'dwf-input',
                value: brief,
                placeholder: t('create.placeholder'),
                'aria-invalid': missing ? 'true' : undefined,
                'aria-describedby': missing ? 'dwf-create-error' : undefined,
                onChange: (event) => { setBrief(event.target.value); setMissing(false); },
              }),
              missing ? h('p', { className: 'dwf-fieldError', id: 'dwf-create-error', role: 'alert' }, t('create.required')) : null)),
        });
      }

      function DeleteDialog({ t, workflow, pending, error, onConfirm, onClose, returnFocusTo }) {
        return Dialog({
          t,
          title: t('delete.title', { name: workflow.name }),
          onClose,
          busy: pending,
          initialFocus: '[data-dwf-cancel]',
          returnFocusTo,
          footer: [
            h(Button, { key: 'cancel', disabled: pending, onClick: onClose, 'data-dwf-cancel': '' }, t('action.cancel')),
            h(Button, { key: 'confirm', variant: 'dangerSolid', busy: pending, onClick: onConfirm }, t('delete.confirm')),
          ],
          children: [
            error ? h(ErrorBox, { key: 'failure', title: t('action.failed'), error, t, compact: true }) : null,
            h('p', { key: 'body', className: 'dwf-hint' }, t('delete.body')),
            workflow.shadowed ? h('p', { key: 'global', className: 'dwf-hint' }, t('delete.global')) : null,
            workflow.path ? h('code', { key: 'path', className: 'dwf-deletePath' }, workflow.path) : null,
          ],
        });
      }

      // ------------------------------------------------------------------
      // Detail pane pieces
      // ------------------------------------------------------------------
      function ScriptBlock({ script, t }) {
        const [copyState, setCopyState] = useState('idle');
        const alive = useRef(true);
        const timer = useRef(null);
        useEffect(() => () => {
          alive.current = false;
          if (timer.current) clearTimeout(timer.current);
        }, []);
        const lines = typeof script === 'string' ? script.replace(/\n$/, '').split('\n').length : 0;
        const copy = async () => {
          const ok = await copyText(script);
          if (!alive.current) return;
          setCopyState(ok ? 'done' : 'fail');
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => { if (alive.current) setCopyState('idle'); }, 2000);
        };
        const label = copyState === 'done' ? t('detail.copied') : copyState === 'fail' ? t('detail.copyFailed') : t('detail.copy');
        return h('div', { className: 'dwf-script' },
          h('div', { className: 'dwf-scriptBar' },
            h('span', null, t('detail.script'), lines ? ' \u00b7 ' + t('detail.script.lines', { count: lines }) : ''),
            h(Button, { size: 'sm', variant: 'ghost', onClick: copy, 'aria-label': t('detail.copy'), title: t('detail.copy'), icon: copyState === 'done' ? Glyph.check() : Glyph.copy() }, label)),
          h('pre', { tabIndex: 0, 'aria-label': t('detail.script') }, h('code', null, typeof script === 'string' ? script : '')));
      }

      function ArgsTable({ args, t }) {
        return h('table', { className: 'dwf-table' },
          h('thead', null, h('tr', null,
            h('th', { scope: 'col' }, t('args.name')), h('th', { scope: 'col' }, t('args.type')), h('th', { scope: 'col' }, t('args.required')),
            h('th', { scope: 'col' }, t('args.default')), h('th', { scope: 'col' }, t('args.description')))),
          h('tbody', null, Object.keys(args).map((name) => {
            const spec = args[name] || {};
            return h('tr', { key: name },
              h('td', null, h('code', { className: 'dwf-code' }, name)),
              h('td', null, h('code', { className: 'dwf-code' }, spec.type || 'string')),
              h('td', null, spec.required ? t('args.required.yes') : h('span', { className: 'dwf-optional' }, t('args.required.no'))),
              h('td', null, spec.default === undefined ? h('span', { className: 'dwf-optional' }, t('args.none')) : displayDefault(spec.default)),
              h('td', null, spec.description || h('span', { className: 'dwf-optional' }, t('args.none'))));
          })));
      }

      const STATUS_KEY = { running: 'status.running', completed: 'status.completed', failed: 'status.failed', cancelled: 'status.cancelled' };
      function StatusBadge({ status, t }) {
        const known = Boolean(STATUS_KEY[status]);
        return h('span', { className: cls('dwf-status', 'dwf-status--' + (known ? status : 'unknown')) },
          h('span', { className: 'dwf-dot', 'aria-hidden': true }),
          t(known ? STATUS_KEY[status] : 'status.unknown'));
      }

      function RunSummary({ text, t }) {
        const [open, setOpen] = useState(false);
        const long = text.length > 80 || text.includes('\n');
        return h('div', { className: cls('dwf-summary', open && 'dwf-summary--open') },
          h('p', null, text),
          long ? h('button', { type: 'button', className: 'dwf-summaryToggle', 'aria-expanded': open, onClick: () => setOpen((value) => !value) }, t(open ? 'runs.collapse' : 'runs.expand')) : null);
      }

      function RunsSection({ t, locale, runs, canOpen, onOpen, now }) {
        const items = (runs.data && Array.isArray(runs.data.items)) ? runs.data.items : EMPTY;
        let body;
        if (runs.status === 'loading' || runs.status === 'idle') {
          body = h('div', { className: 'dwf-inlineState', role: 'status' }, h('span', { className: 'dwf-spinner', 'aria-hidden': true }), t('runs.loading'));
        } else if (runs.status === 'error' && !runs.data) {
          body = h(ErrorBox, { title: t('runs.error'), error: runs.error, t, onRetry: runs.retry, compact: true });
        } else if (items.length === 0) {
          body = h('p', { className: 'dwf-optional' }, t('runs.empty'));
        } else {
          body = h('div', { className: 'dwf-tableWrap' }, h('table', { className: 'dwf-table' },
            h('thead', null, h('tr', null,
              h('th', { scope: 'col' }, t('runs.time')), h('th', { scope: 'col' }, t('runs.status')), h('th', { scope: 'col' }, t('runs.args')), h('th', { scope: 'col' }, t('runs.session')))),
            h('tbody', null, items.map((run) => {
              const started = run.startedAt ? stamp(run.startedAt, locale) : null;
              const argsText = compactJson(run.args) || t('runs.noArgs');
              return h('tr', { key: run.id },
                h('td', null, h('time', { className: 'dwf-runTime', dateTime: run.startedAt || undefined },
                  started || t('time.unknown'),
                  started ? h('span', { className: 'dwf-runRelative' }, relative(run.startedAt, locale, t, now)) : null)),
                h('td', null, h(StatusBadge, { status: run.status, t })),
                h('td', null, h('code', { className: 'dwf-code dwf-args', title: argsText }, argsText), run.summary ? h(RunSummary, { text: String(run.summary), t }) : null),
                h('td', null, canOpen
                  ? h(Button, { size: 'sm', variant: 'ghost', icon: Glyph.open(), onClick: () => onOpen(run) }, t('runs.open'))
                  : h('code', { className: 'dwf-code', title: t('runs.unavailable') }, run.sessionId || t('args.none'))));
            }))));
        }
        return h('section', { className: 'dwf-section', 'aria-label': t('runs.label'), 'aria-busy': runs.status === 'refreshing' || undefined },
          h('h3', { className: 'dwf-sectionTitle' }, t('runs.title'), runs.data ? h('span', { className: 'dwf-count' }, String(items.length)) : null),
          runs.error && runs.data ? h(ErrorBox, { title: t('runs.error'), error: runs.error, t, onRetry: runs.retry, compact: true }) : null,
          body);
      }

      function DetailPane({ t, locale, selected, detail, runs, canOpen, onOpenRun, onClose, onRun, onPromote, onDelete, promoteBusy, actionError, now, onKeyDown }) {
        const panelRef = useRef(null);
        useEffect(() => {
          if (panelRef.current) panelRef.current.focus({ preventScroll: true });
        }, []);
        const item = detail.data;
        let body;
        if (detail.status === 'loading' || !item) {
          body = detail.status === 'error'
            ? h(ErrorState, { title: t('detail.error'), error: detail.error, t, onRetry: detail.retry })
            : h(Loading, { label: t('detail.loading') });
        } else {
          const args = item.args && typeof item.args === 'object' ? item.args : {};
          const updated = item.updatedAt ? stamp(item.updatedAt, locale) : null;
          const runBlocked = !item.valid ? t('detail.invalid') : undefined;
          body = [
            !item.valid ? h('div', { key: 'invalid', className: 'dwf-errorBox', role: 'alert' },
              h('span', { className: 'dwf-errorBoxIcon' }, Glyph.warn({ width: 16, height: 16 })),
              h('div', { className: 'dwf-errorBoxBody' },
                h('p', { className: 'dwf-errorBoxTitle' }, t('detail.invalid')),
                item.error ? h('p', { className: 'dwf-errorBoxText' }, item.error) : null)) : null,
            item.shadowed ? h('div', { key: 'shadowed', className: 'dwf-notice', role: 'status' },
              h('span', { className: 'dwf-noticeIcon' }, Glyph.warn({ width: 16, height: 16 })),
              h('div', { className: 'dwf-noticeBody' }, h('p', null, t('scope.shadowed')))) : null,
            h('div', { key: 'actions', className: 'dwf-actions', role: 'group', 'aria-label': t('actions.label') },
              h(Button, { variant: 'primary', icon: Glyph.play(), disabled: !item.valid, title: runBlocked, onClick: onRun }, t('action.run')),
              item.scope === 'project' ? h(Button, { busy: promoteBusy, icon: Glyph.up(), disabled: !item.valid, onClick: onPromote }, t('action.promote')) : null,
              h(Button, { variant: 'danger', onClick: onDelete }, t('action.delete'))),
            actionError ? h(ErrorBox, { key: 'actionError', title: t('action.failed'), error: actionError, t, onRetry: onPromote, compact: true }) : null,
            h('div', { key: 'about', className: 'dwf-section' },
              h('h3', { className: 'dwf-sectionTitle' }, t('detail.description')),
              h('p', null, item.description || t('detail.noDescription')),
              item.whenToUse ? h('h3', { className: 'dwf-sectionTitle dwf-sectionTitle--sub' }, t('detail.whenToUse')) : null,
              item.whenToUse ? h('p', null, item.whenToUse) : null),
            h('div', { key: 'args', className: 'dwf-section' },
              h('h3', { className: 'dwf-sectionTitle' }, t('detail.args')),
              Object.keys(args).length === 0 ? h('p', { className: 'dwf-optional' }, t('detail.args.empty')) : h(ArgsTable, { args, t })),
            h('dl', { key: 'meta', className: 'dwf-meta dwf-section' },
              h('dt', null, t('detail.path')), h('dd', null, h('code', { className: 'dwf-code' }, item.path || '')),
              h('dt', null, t('detail.updated')), h('dd', null, updated ? h('time', { dateTime: item.updatedAt }, updated) : t('time.unknown'))),
            Array.isArray(item.warnings) && item.warnings.length > 0 ? h('div', { key: 'warnings', className: 'dwf-notice', role: 'status' },
              h('span', { className: 'dwf-noticeIcon' }, Glyph.warn({ width: 16, height: 16 })),
              h('div', { className: 'dwf-noticeBody' },
                h('p', { className: 'dwf-noticeTitle' }, t('detail.warnings')),
                item.warnings.map((warning, index) => h('p', { key: index }, warning)))) : null,
            h('div', { key: 'script', className: 'dwf-section' },
              h('h3', { className: 'dwf-sectionTitle' }, t('detail.script')),
              h(ScriptBlock, { script: item.script, t }),
              h('p', { className: 'dwf-scriptHint' }, t('detail.script.hint'))),
            h(RunsSection, { key: 'runs', t, locale, runs, canOpen, onOpen: onOpenRun, now }),
          ];
        }
        return h('aside', { className: 'dwf-detail', role: 'region', 'aria-label': t('detail.label'), ref: panelRef, tabIndex: -1, onKeyDown },
          h('div', { className: 'dwf-detailBar' },
            h('div', { className: 'dwf-detailName' },
              h('h2', null, item ? item.name : selected.name),
              item ? h(ScopeTag, { scope: scopeOf(item), t }) : null,
              item && !item.valid ? Tag({ kind: 'invalid', label: t('list.invalid') }) : null),
            h('div', { className: 'dwf-detailActions' },
              h('button', { type: 'button', className: 'dwf-btn dwf-btn--icon', 'aria-label': t('detail.close'), title: t('detail.close'), onClick: onClose }, Glyph.close()))),
          h('div', { className: 'dwf-detailScroll' }, body));
      }

      // ------------------------------------------------------------------
      // The workflows page: one controller, two hosts
      // ------------------------------------------------------------------
      const FILTERS = [['all', 'filter.all'], ['project', 'filter.project'], ['global', 'filter.global']];

      // Everything the page does, independent of where it is drawn. `active` gates the list read
      // (false while the host surface is not shown at all), `live` gates the detail and the run
      // history (false while the Tasks page is on its Automations tab).
      function useWorkflowsController(props, { active = true, live = true } = {}) {
        const t = props.t || identity;
        const { api, openSession, canOpenSession } = props;
        // Standard root hooks arrive as props. Their presence is fixed per registration, so the
        // conditional calls below are stable for a given composition.
        const useMaybe = (hook, selector) => (typeof hook === 'function' ? hook(selector) : undefined);
        const workspaces = useMaybe(props.useWorkspaces, (snapshot) => (snapshot && Array.isArray(snapshot.items) ? snapshot.items : EMPTY)) || EMPTY;
        const sessionList = useMaybe(props.useSessions, (snapshot) => snapshot);
        const locale = t('time.locale');

        const [pickedPath, setPickedPath] = useState(null);
        const [filter, setFilter] = useState('all');
        const [query, setQuery] = useState('');
        const [selected, setSelected] = useState(null); // { name, scope }
        const [dialog, setDialog] = useState(null); // { type: 'run' | 'create' | 'delete', trigger?, error? }
        const [notice, setNotice] = useState(null); // { tone: 'success' | 'error', id, text }
        const [promoteBusy, setPromoteBusy] = useState(false);
        const [deleteBusy, setDeleteBusy] = useState(false);
        const [actionError, setActionError] = useState(null);
        const rowRef = useRef(null); // the row that opened the detail; gets focus back on close
        const headingRef = useRef(null);
        const mounted = useRef(true);
        useEffect(() => () => { mounted.current = false; }, []);

        const currentSessionId = useMemo(() => mainSessionId(sessionList), [sessionList]);
        const projects = useMemo(() => workspaces.map(toProject), [workspaces]);
        const currentProject = useMemo(() => {
          const owner = workspaces.find((workspace) => currentSessionId && Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(currentSessionId));
          return owner ? toProject(owner) : null;
        }, [workspaces, currentSessionId]);
        // Explicit pick first, else the project of the current Session, else the first one.
        const project = projects.find((entry) => entry.path === pickedPath) || currentProject || projects[0] || null;
        const cwd = project ? project.path : null;

        const list = useResource((signal) => api.list(cwd, signal), { enabled: active && cwd !== null, key: cwd });
        const detail = useResource((signal) => api.get(cwd, selected.name, selected.scope, signal), { enabled: live && cwd !== null && selected !== null, key: selected ? cwd + '\n' + selected.scope + '/' + selected.name : null });
        const runs = useResource((signal) => api.runs(selected.name, signal), { enabled: live && selected !== null, key: selected ? selected.name : null });
        const visible = useDocumentVisible();
        const now = useTick(30000); // relative times ("3 min ago") stay honest without a per-second render

        const items = list.data && Array.isArray(list.data.items) ? list.data.items : EMPTY;
        const rows = useMemo(() => {
          const needle = query.trim().toLowerCase();
          return items.filter((item) => (filter === 'all' || scopeOf(item) === filter)
            && (needle === '' || String(item.name || '').toLowerCase().includes(needle) || String(item.description || '').toLowerCase().includes(needle)));
        }, [items, filter, query]);

        // A selection that vanished from the list (deleted elsewhere) closes the detail.
        useEffect(() => {
          if (selected && list.status === 'ready' && !items.some((item) => sameItem(item, selected))) setSelected(null);
        }, [items, list.status, selected]);
        // Poll run history only while a run is in progress and the page is visible; refresh on return.
        const running = live && Boolean(runs.data) && runs.data.items.some((run) => run && run.status === 'running');
        useInterval(running && visible ? POLL_MS : null, runs.retry);
        useEffect(() => {
          if (visible && running) runs.retry();
        }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

        const notify = useCallback((tone, text) => setNotice({ tone, text, id: Date.now() + Math.random() }), []);
        useEffect(() => {
          if (!notice || notice.tone !== 'success') return undefined;
          const id = setTimeout(() => setNotice(null), NOTICE_MS);
          return () => clearTimeout(id);
        }, [notice]);

        const select = (item, trigger) => {
          rowRef.current = trigger || null;
          setActionError(null);
          setSelected({ name: item.name, scope: scopeOf(item) });
        };
        const closeDetail = () => {
          setSelected(null);
          setActionError(null);
          const row = rowRef.current;
          rowRef.current = null;
          if (row && row.isConnected) row.focus();
          else if (headingRef.current) headingRef.current.focus();
        };
        const onPageKeyDown = (event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || dialog || !selected) return;
          event.preventDefault();
          event.stopPropagation();
          closeDetail();
        };
        // After a successful start the Host opened a Session: show the notice, then go there.
        const jumpTo = async (sessionId) => {
          if (typeof sessionId !== 'string' || sessionId === '') throw new ApiError('', 'shape');
          await delay(JUMP_DELAY_MS);
          if (!mounted.current) return;
          const opened = openSession(sessionId);
          if (opened && opened.ok) return;
          const message = opened && opened.error && opened.error.message ? opened.error.message : sessionId;
          const unavailable = Boolean(opened) && opened.reason === 'unavailable';
          setNotice({ tone: 'error', id: Date.now() + Math.random(), text: t(unavailable ? 'run.startedId' : 'runs.openFailed', unavailable ? { id: sessionId } : { message }) });
        };
        const handleRunSubmit = async (args) => {
          const result = await api.run(cwd, selected.name, args, selectedItem && selectedItem.shadowed ? 'global' : undefined);
          if (!mounted.current) return;
          setDialog(null);
          notify('success', t('notice.started'));
          await jumpTo(result ? result.sessionId : undefined);
        };
        const handleCreateSubmit = async (brief) => {
          const result = await api.create(cwd, brief);
          if (!mounted.current) return;
          setDialog(null);
          notify('success', t('notice.createStarted'));
          await jumpTo(result ? result.sessionId : undefined);
        };
        const handleDelete = async () => {
          if (deleteBusy) return;
          setDeleteBusy(true);
          try {
            await api.remove(cwd, selected.name, selectedItem && selectedItem.shadowed ? 'global' : undefined);
          } catch (error) {
            if (mounted.current) setDialog((prev) => ({ type: 'delete', error, trigger: prev ? prev.trigger : null }));
            return;
          } finally {
            if (mounted.current) setDeleteBusy(false);
          }
          if (!mounted.current) return;
          const name = selected.name;
          setDialog(null);
          setSelected(null);
          rowRef.current = null;
          list.retry();
          notify('success', t('action.delete.done', { name }));
          if (headingRef.current) headingRef.current.focus();
        };
        const handlePromote = async () => {
          if (promoteBusy) return;
          setPromoteBusy(true);
          setActionError(null);
          try {
            const result = await api.promote(cwd, selected.name);
            if (!mounted.current) return;
            notify('success', t('action.promote.done', { path: result && result.path ? result.path : '' }));
            list.retry();
          } catch (error) {
            if (mounted.current) setActionError(error);
          } finally {
            if (mounted.current) setPromoteBusy(false);
          }
        };
        const handleOpenRun = (run) => {
          const opened = openSession(run.sessionId);
          if (opened && opened.ok) return;
          const message = opened && opened.error && opened.error.message ? opened.error.message : run.sessionId;
          const unavailable = Boolean(opened) && opened.reason === 'unavailable';
          notify('error', t(unavailable ? 'run.startedId' : 'runs.openFailed', unavailable ? { id: run.sessionId } : { message }));
        };
        const onListKeyDown = (event) => {
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
          const nodes = Array.from(event.currentTarget.querySelectorAll('.dwf-row'));
          if (nodes.length === 0) return;
          const index = nodes.indexOf(document.activeElement);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? nodes.length - 1
            : event.key === 'ArrowDown' ? Math.min(nodes.length - 1, index + 1) : Math.max(0, index - 1);
          if (next === index) return;
          event.preventDefault();
          nodes[next].focus();
        };
        const newWorkflow = (event) => setDialog({ type: 'create', trigger: event ? event.currentTarget : null });
        const selectedItem = selected && detail.data ? detail.data : null;

        return {
          t, locale, now, project, projects, cwd, headingRef,
          filter, setFilter, query, setQuery, selected, dialog, setDialog, notice, setNotice, pickProject: setPickedPath,
          promoteBusy, deleteBusy, actionError, list, detail, runs, rows, items,
          select, closeDetail, onPageKeyDown, onListKeyDown, newWorkflow,
          handleRunSubmit, handleCreateSubmit, handleDelete, handlePromote, handleOpenRun,
          canOpen: canOpenSession(), selectedItem,
        };
      }

      // ---- pieces of the page, drawn from the controller -------------------------------
      function ProjectPicker({ c }) {
        const { t, projects, project, cwd } = c;
        if (projects.length === 0) return null;
        return h('span', { className: 'dwf-project' },
          h('span', { className: 'dwf-projectIcon' }, Glyph.folder()),
          h('select', {
            className: 'dwf-projectSelect', 'aria-label': t('project.label'), title: t('project.label'),
            value: project.path, onChange: (event) => c.pickProject(event.target.value),
          }, projects.map((entry) => h('option', { key: entry.id, value: entry.path }, entry.title || entry.path))),
          h('span', { className: 'dwf-projectChevron' }, Glyph.chevron()));
      }

      // `label` names the button: 'create.new' on the standalone page, 'create.title' in the Tasks page header.
      function HeaderActions({ c, label }) {
        return h('div', { className: 'dwf-headingActions' },
          h(ProjectPicker, { c }),
          h(Button, { variant: 'primary', icon: Glyph.plus(), disabled: c.cwd === null, onClick: c.newWorkflow }, c.t(label)));
      }

      function FiltersRow({ c }) {
        return h('div', { className: 'dwf-filters', role: 'group', 'aria-label': c.t('filter.label') },
          FILTERS.map(([value, key]) => h('button', { key: value, type: 'button', className: 'dwf-chip', 'aria-pressed': c.filter === value, onClick: () => c.setFilter(value) }, c.t(key))));
      }

      function SearchRow({ c }) {
        return h('div', { className: 'dwf-search' },
          h('span', { className: 'dwf-searchIcon', 'aria-hidden': true }, Glyph.search()),
          h('input', { className: 'dwf-searchInput', type: 'search', 'aria-label': c.t('search.label'), placeholder: c.t('search.placeholder'), value: c.query, onChange: (event) => c.setQuery(event.target.value) }),
          c.query ? h(Button, { size: 'icon', variant: 'ghost', className: 'dwf-searchClear', 'aria-label': c.t('search.clear'), onClick: () => c.setQuery('') }, Glyph.close()) : null);
      }

      function RowList({ c }) {
        if (c.rows.length === 0) return null;
        return h('ul', { className: 'dwf-rows', 'aria-label': c.t('list.label'), 'aria-busy': c.list.status === 'refreshing' || undefined, onKeyDown: c.onListKeyDown },
          c.rows.map((item) => {
            const invalid = item.valid === false;
            const current = sameItem(item, c.selected);
            const summary = invalid ? (item.error || '') : (item.description || c.t('detail.noDescription'));
            return h('li', { key: item.scope + '/' + item.name },
              h('button', {
                type: 'button',
                className: cls('dwf-row', current && 'dwf-row--selected', invalid && 'dwf-row--invalid'),
                'aria-current': current ? 'true' : undefined,
                onClick: (event) => c.select(item, event.currentTarget),
              },
                h('span', { className: 'dwf-rowIcon' }, flowGlyph({ width: 16, height: 16 })),
                h('span', { className: 'dwf-rowBody' },
                  h('span', { className: 'dwf-rowTitle' }, item.name),
                  h('span', { className: 'dwf-rowSummary' },
                    h(ScopeTag, { scope: scopeOf(item), t: c.t }),
                    invalid ? Tag({ kind: 'invalid', label: c.t('list.invalid') }) : null,
                    h('span', { className: 'dwf-rowText', title: summary }, summary)))));
          }));
      }

      // Loading, first-read failure and the two empty states; nothing once rows are on screen.
      function ListStates({ c }) {
        const { t, list, rows, items, cwd, query } = c;
        if (cwd === null && c.projects.length === 0) {
          return State({ icon: h(Blank, { size: 32 }), title: t('project.empty.title'), children: h('p', null, t('project.empty.body')) });
        }
        if (cwd !== null && list.status === 'loading') return Loading({ label: t('list.loading') });
        if (cwd !== null && list.status === 'error' && !list.data) return h(ErrorState, { title: t('list.error'), error: list.error, t, onRetry: list.retry });
        if (rows.length > 0 || list.status === 'error') return null;
        // Two ways to create: ask the Agent in a conversation, or describe it here.
        const empty = items.length === 0;
        const searched = query.trim();
        return State({
          icon: h(Blank, { size: 32 }),
          title: t('list.empty.title'),
          children: empty ? [h('p', { key: 'chat' }, t('list.empty.chat')), h('p', { key: 'page' }, t('list.empty.page'))]
            : h('p', null, t(searched ? 'list.empty.search' : 'list.empty.filter', searched ? { query: searched } : undefined)),
          action: empty ? h(Button, { variant: 'outline', icon: Glyph.plus(), onClick: c.newWorkflow }, t('create.new')) : null,
        });
      }

      function WorkflowsBody({ c }) {
        return [
          h(FiltersRow, { key: 'filters', c }),
          h(SearchRow, { key: 'search', c }),
          c.list.status === 'error' && c.list.data ? h(ErrorBox, { key: 'refreshError', title: c.t('list.error'), error: c.list.error, t: c.t, onRetry: c.list.retry, compact: true }) : null,
          h(RowList, { key: 'rows', c }),
          h(ListStates, { key: 'states', c }),
        ];
      }

      function DetailPaneFor({ c }) {
        const key = c.cwd + '\n' + c.selected.scope + '/' + c.selected.name;
        return h(DetailPane, {
          key,
          t: c.t, locale: c.locale, selected: c.selected, detail: c.detail, runs: c.runs, canOpen: c.canOpen, now: c.now,
          onOpenRun: c.handleOpenRun, onClose: c.closeDetail, onKeyDown: c.onPageKeyDown,
          onRun: (event) => c.setDialog({ type: 'run', trigger: event.currentTarget }),
          onPromote: c.handlePromote, promoteBusy: c.promoteBusy, actionError: c.actionError,
          onDelete: (event) => c.setDialog({ type: 'delete', trigger: event.currentTarget }),
        });
      }

      function Dialogs({ c }) {
        const { t, dialog, selectedItem } = c;
        const returnFocusTo = () => dialog && dialog.trigger; // the control that opened the dialog
        if (dialog && dialog.type === 'run' && selectedItem) {
          return h(RunDialog, { t, workflow: selectedItem, onSubmit: c.handleRunSubmit, onClose: () => c.setDialog(null), returnFocusTo });
        }
        if (dialog && dialog.type === 'create') {
          return h(CreateDialog, { t, onSubmit: c.handleCreateSubmit, onClose: () => c.setDialog(null), returnFocusTo });
        }
        if (dialog && dialog.type === 'delete' && selectedItem) {
          return h(DeleteDialog, { t, workflow: selectedItem, pending: c.deleteBusy, error: dialog.error || null, onConfirm: c.handleDelete, onClose: () => { if (!c.deleteBusy) c.setDialog(null); }, returnFocusTo });
        }
        return null;
      }

      function Toast({ c, floating }) {
        if (!c.notice) return null;
        const notice = c.notice;
        return h('div', { key: notice.id, className: cls('dwf-toast', floating && 'dwf-toast--floating', notice.tone === 'error' && 'dwf-toast--error'), role: notice.tone === 'error' ? 'alert' : 'status' },
          h('span', { className: 'dwf-toastText' }, notice.text),
          notice.tone === 'error' ? h('button', { type: 'button', className: 'dwf-btn dwf-btn--icon', 'aria-label': c.t('notice.dismiss'), onClick: () => c.setNotice(null) }, Glyph.close()) : null);
      }

      // The standalone page: a `main` panel of its own (key `workflows`), reached through the sidebar
      // when the Tasks page cannot host the tab, or by selecting the panel directly.
      function WorkflowsPage(props) {
        const c = useWorkflowsController(props, { active: true, live: true });
        return h('section', { className: 'dwf-page', 'aria-label': c.t('title'), onKeyDown: c.onPageKeyDown },
          h('div', { className: 'dwf-listPane' },
            h('div', { className: 'dwf-scroll' },
              h('div', { className: 'dwf-content' },
                h('div', { className: 'dwf-heading' },
                  h('h1', { className: 'dwf-title', ref: c.headingRef, tabIndex: -1 }, c.t('title')),
                  h(HeaderActions, { c, label: 'create.new' })),
                h(WorkflowsBody, { c })))),
          c.selected ? h(DetailPaneFor, { c }) : null,
          h(Dialogs, { c }),
          h(Toast, { c }));
      }


      // ------------------------------------------------------------------
      // Living inside the Tasks page ("自动化任务") as a second tab, the way ZCode's
      // Automations page carries its Workflows tab. DSH leaves no extension point in that
      // page, so this is a DOM integration with a way out: nothing is touched until the page's
      // header is found by the structure TaskManagerPage.tsx renders, every change is recorded
      // and undone, and when the header cannot be found the standalone page gets a sidebar entry.
      //
      // The official title stays exactly as it is and plays the first tab; the 工作流 tab sits
      // right beside it. On the workflows tab the title dims and becomes the way back.
      // ------------------------------------------------------------------
      const SCHEDULES_PANEL = 'schedules'; // the Tasks page's `main` key
      const SCHEDULES_PAGE = 'section[data-testid="task-manager-page"]'; // TaskManagerPage.tsx root
      const GRACE_MS = 2000; // how long the header may take before the fallback kicks in

      const sameSlots = (left, right) => Boolean(left && right)
        && left.slots.heading === right.slots.heading && left.slots.body === right.slots.body && left.slots.detail === right.slots.detail;

      // Imperative, idempotent edits to the Tasks page. `apply()` finds the page, tags the official
      // nodes it must hide, keeps three slot nodes in place for React portals and binds the title's
      // listeners; `dispose()` removes every listener, slot and attribute it set. React never
      // rewrites attributes it does not own, so `data-*` markers survive its re-renders; a
      // re-render that rebuilds a parent drops a slot, and the next apply() puts it back.
      function createIntegration() {
        const touched = new Map(); // node -> Set of attribute names set here
        const slots = { heading: null, body: null, detail: null };
        const handlers = { activateTitle: null, titleToTab: null };
        let boundTitle = null; // the h1 our listeners are on
        const remember = (node, name) => {
          if (!touched.has(node)) touched.set(node, new Set());
          touched.get(node).add(name);
        };
        const setAttribute = (node, name, value) => {
          node.setAttribute(name, value);
          remember(node, name);
        };
        const toggleAttribute = (node, name, on) => {
          if (on) setAttribute(node, name, '');
          else if (node.hasAttribute(name)) node.removeAttribute(name);
        };
        const mark = (node, name) => { if (node && !node.hasAttribute(name)) setAttribute(node, name, ''); };
        const ensureSlot = (kind, tag, parent, before) => {
          let node = parent.querySelector(':scope > [data-dwf-slot="' + kind + '"]');
          if (!node) {
            node = document.createElement(tag);
            node.setAttribute('data-dwf-slot', kind);
            parent.insertBefore(node, before || null);
          }
          slots[kind] = node;
          return node;
        };
        const onTitleClick = (event) => { if (handlers.activateTitle) handlers.activateTitle(event); };
        const onTitleKeyDown = (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (handlers.activateTitle) handlers.activateTitle(event);
          } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            if (handlers.titleToTab) handlers.titleToTab(event);
          }
        };
        const unbindTitle = () => {
          if (!boundTitle) return;
          boundTitle.removeEventListener('click', onTitleClick);
          boundTitle.removeEventListener('keydown', onTitleKeyDown);
          boundTitle = null;
        };
        const bindTitle = (heading) => {
          if (boundTitle === heading) return;
          unbindTitle();
          boundTitle = heading;
          heading.addEventListener('click', onTitleClick);
          heading.addEventListener('keydown', onTitleKeyDown);
        };

        function apply({ tab, detailOpen, activateTitle, titleToTab }) {
          const section = document.querySelector(SCHEDULES_PAGE);
          if (!section) return null;
          // TaskManagerPage.tsx: section > .listPane > .pageScroll > .pageContent > [.pageHeading > h1 + .creationActions, .filters, .searchTools, .list]
          const heading = section.querySelector('h1');
          const row = heading ? heading.parentElement : null;
          const content = row ? row.parentElement : null;
          const listPane = section.firstElementChild;
          if (!heading || !row || !content || !listPane || !listPane.contains(heading)) return null;
          const last = row.lastElementChild;
          const actions = last && last !== heading && !last.hasAttribute('data-dwf-slot') ? last : null;
          handlers.activateTitle = activateTitle || null;
          handlers.titleToTab = titleToTab || null;
          setAttribute(section, 'data-dwf-integrated', '');
          setAttribute(section, 'data-dwf-tab', tab);
          toggleAttribute(section, 'data-dwf-detail', Boolean(detailOpen));
          // The title is only marked (styled and clickable while the workflows tab is shown); its
          // text and markup stay React's.
          mark(heading, 'data-dwf-title');
          bindTitle(heading);
          const headingSlot = ensureSlot('heading', 'span', row, actions);
          headingSlot.className = 'dwf-integrated-slot';
          ensureSlot('body', 'div', content, null);
          ensureSlot('detail', 'div', section, null);
          for (const node of Array.from(content.children)) {
            if (node !== row && !node.hasAttribute('data-dwf-slot')) mark(node, 'data-dwf-official');
          }
          mark(actions, 'data-dwf-official-actions');
          mark(listPane, 'data-dwf-list-pane');
          for (const node of Array.from(section.children)) {
            if (node !== listPane && node.tagName === 'ASIDE') mark(node, 'data-dwf-official'); // TaskDetail
          }
          return { section, heading, row, content, listPane, actions, slots: { ...slots } };
        }

        function dispose() {
          unbindTitle();
          handlers.activateTitle = null;
          handlers.titleToTab = null;
          for (const node of Object.values(slots)) {
            if (node && node.parentNode) node.parentNode.removeChild(node);
          }
          for (const [node, names] of touched) {
            for (const name of names) node.removeAttribute(name);
          }
          touched.clear();
          for (const kind of Object.keys(slots)) slots[kind] = null;
        }

        return { apply, dispose };
      }

      // The 工作流 tab beside the page title. ArrowLeft steps back onto the title.
      function WorkflowsTab({ active, onSelect, onLeave, t, tabRef }) {
        return h('div', { className: 'dwf-tabs', role: 'tablist', 'aria-label': t('integrated.tabs.label') },
          h('button', {
            ref: tabRef,
            type: 'button',
            className: 'dwf-tab',
            role: 'tab',
            id: 'dwf-tab-workflows',
            'aria-selected': active,
            'aria-controls': active ? 'dwf-integrated-body' : undefined,
            tabIndex: 0,
            onClick: onSelect,
            onKeyDown: (event) => {
              if (event.key !== 'ArrowLeft') return;
              event.preventDefault();
              onLeave(event);
            },
          }, t('integrated.tab.workflows')));
      }

      // Resident in `shell.overlay`: reacts to the selected main panel through the panel-info hook
      // (no DOM polling for activation) and edits the Tasks page only while that panel is active.
      function SchedulesIntegrator(props) {
        const t = props.t || identity;
        const useMaybe = (hook, selector) => (typeof hook === 'function' ? hook(selector) : undefined);
        const activePanel = useMaybe(props.usePanelInfo, (info) => (info ? info.activePanelId : null));
        const active = activePanel === SCHEDULES_PANEL;
        const [tab, setTab] = useState('automations');
        const [anchors, setAnchors] = useState(null);
        const [mode, setMode] = useState('idle'); // idle | searching | integrated | standalone
        const modeRef = useRef('idle');
        const integration = useRef(null);
        const tabRef = useRef(null);
        if (!integration.current) integration.current = createIntegration();
        const live = active && tab === 'workflows';
        const c = useWorkflowsController(props, { active, live });
        const detailOpen = live && c.selected !== null;

        const enter = useCallback((next, reason) => {
          if (modeRef.current === next) return;
          modeRef.current = next;
          setMode(next);
          if (typeof props.onModeChange === 'function') props.onModeChange(next, reason || '');
        }, [props.onModeChange]);
        // Clicking (or pressing Enter on) the title goes back to the official page.
        const activateTitle = useCallback(() => setTab('automations'), []);
        // ArrowRight on the title opens the workflows tab and moves focus onto it.
        const titleToTab = useCallback(() => {
          setTab('workflows');
          const focus = () => { if (tabRef.current) tabRef.current.focus(); };
          if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focus);
          else setTimeout(focus, 0);
        }, []);
        // ArrowLeft on the tab goes back to the official page with focus on its title.
        const leaveToTitle = (event) => {
          setTab('automations');
          const title = anchors && anchors.heading;
          if (title && typeof title.focus === 'function') title.focus({ preventScroll: true });
        };
        const latest = useRef({});
        latest.current = { tab, detailOpen, activateTitle, titleToTab };

        useEffect(() => {
          if (!active) {
            integration.current.dispose();
            setAnchors(null);
            setTab('automations');
            enter('idle');
            return undefined;
          }
          let waited = 0; // poll intervals so far; the grace period is measured in them, not on the wall clock
          let timer = null;
          let observer = null;
          let stopped = false;
          const attempt = () => {
            const found = integration.current.apply(latest.current);
            if (!found) return false;
            setAnchors((prev) => (sameSlots(prev, found) ? prev : found));
            if (!observer) {
              // A Tasks-page re-render that rebuilds the heading, the content column or the page
              // root drops a slot: put it back as soon as that happens.
              observer = new MutationObserver(() => { if (!stopped) attempt(); });
              for (const node of [found.section, found.row, found.content]) observer.observe(node, { childList: true });
            }
            enter('integrated');
            return true;
          };
          if (!attempt()) {
            enter('searching');
            const poll = () => {
              if (stopped) return;
              if (attempt()) return;
              if (waited >= GRACE_MS) enter('standalone', 'tasks page header not found');
              const interval = modeRef.current === 'standalone' ? 1000 : 100;
              timer = setTimeout(poll, interval);
              waited += interval;
            };
            timer = setTimeout(poll, 100);
            waited = 100;
          }
          return () => {
            stopped = true;
            if (timer) clearTimeout(timer);
            if (observer) observer.disconnect();
            integration.current.dispose();
            enter('idle');
          };
        }, [active, enter]);

        // Tab and selection changes are written to the page straight away (only while the panel
        // is active: this effect also runs for the render that switches away).
        useEffect(() => {
          if (!anchors || !active) return;
          const found = integration.current.apply({ tab, detailOpen, activateTitle, titleToTab });
          if (found) setAnchors((prev) => (sameSlots(prev, found) ? prev : found));
        }, [anchors, active, tab, detailOpen, activateTitle, titleToTab]);

        if (!anchors) return null;
        const slots = anchors.slots;
        const children = [
          ReactDOM.createPortal(
            h('div', { className: 'dwf-integrated-heading' },
              h(WorkflowsTab, { active: live, onSelect: () => setTab('workflows'), onLeave: leaveToTitle, t, tabRef }),
              live ? h(HeaderActions, { c, label: 'create.title' }) : null),
            slots.heading),
        ];
        if (live) {
          children.push(ReactDOM.createPortal(
            h('div', { className: 'dwf-body', id: 'dwf-integrated-body', role: 'tabpanel', 'aria-labelledby': 'dwf-tab-workflows', onKeyDown: c.onPageKeyDown },
              h(WorkflowsBody, { c }),
              h(Toast, { c, floating: true })),
            slots.body));
          if (c.selected) children.push(ReactDOM.createPortal(h(DetailPaneFor, { c }), slots.detail));
          children.push(h(Dialogs, { c }));
        }
        return h(React.Fragment, null, ...children);
      }

      // Sidebar entry icon: the row owns the accessible label; this is the glyph at the size it asks for.
      function PanelIcon({ size = 16 }) {
        return flowGlyph({ width: size, height: size });
      }

      return {
        // uiWorkspace is optional: without it the page still works and shows Session ids instead of links.
        inject: ['slots', 'locale'],
        apply(ctx) {
          ctx.effect(() => ctx.locale.register(NS, DICTS), PLUGIN_ID + ': dictionaries');
          const t = ctx.locale.bind(NS);

          // Idempotent style injection: a stale tag from an HMR rebuild must not cascade with this one.
          for (const stale of document.head.querySelectorAll('style[data-plugin="' + PLUGIN_ID + '"]')) stale.remove();
          const style = document.createElement('style');
          style.textContent = CSS;
          style.setAttribute('data-plugin', PLUGIN_ID);
          document.head.appendChild(style);
          ctx.effect(() => () => style.remove(), PLUGIN_ID + ': styles');

          const services = { uiWorkspace: undefined };
          const workspaceService = () => services.uiWorkspace || (typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined);
          ctx.inject(['uiWorkspace'], (scope) => {
            services.uiWorkspace = scope.uiWorkspace;
            return () => { services.uiWorkspace = undefined; };
          });
          const canOpenSession = () => {
            const service = workspaceService();
            return Boolean(service && typeof service.openSession === 'function');
          };
          const openSession = (sessionId) => {
            const service = workspaceService();
            if (!service || typeof service.openSession !== 'function') return { ok: false, reason: 'unavailable' };
            try {
              service.openSession(sessionId);
              return { ok: true };
            } catch (error) {
              return { ok: false, reason: 'failed', error };
            }
          };

          // Which way the workflows surface is reachable: 'integrated' (a tab of the Tasks page),
          // 'standalone' (own sidebar entry, because the Tasks page header could not be found),
          // 'searching' or 'idle'. Readable through window.__dshWorkflows() for a live check.
          const diagnostics = { mode: 'idle', reason: '' };
          let sidebarEntry = null;
          const onModeChange = (mode, reason) => {
            diagnostics.mode = mode;
            diagnostics.reason = reason || '';
            if (mode === 'standalone' && !sidebarEntry) {
              sidebarEntry = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
                { name: 'sidebar.panellist', id: PANEL, order: 11, locale: NS, label: () => t('panel') },
                PanelIcon,
              ));
            } else if (mode !== 'standalone' && sidebarEntry) {
              const dispose = sidebarEntry;
              sidebarEntry = null;
              dispose();
            }
          };
          if (typeof window !== 'undefined') {
            Object.defineProperty(window, '__dshWorkflows', { configurable: true, enumerable: false, get: () => ({ ...diagnostics }) });
            ctx.effect(() => () => { delete window.__dshWorkflows; }, PLUGIN_ID + ': diagnostics');
          }

          const inject = () => ({ api, openSession, canOpenSession, onModeChange });
          // The standalone page stays registered as the fallback and for direct selection.
          ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL, locale: NS, inject }, WorkflowsPage));
          // The resident integrator; the overlay layer is always mounted and click-through.
          ctx.slots.inject('shell.overlay', () => ctx.slots.register(
            { name: 'shell.overlay', id: PLUGIN_ID + '-integrator', order: 100, locale: NS, inject },
            SchedulesIntegrator,
          ));
        },
      };
    },
  });
})();
