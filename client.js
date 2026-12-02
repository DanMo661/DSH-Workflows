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
  const TIMELINE_POLL_MS = 2000; // run timeline refresh while the run is `running`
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
      'status.cancelled': 'Stopped',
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
      'runs.openTimeline': 'Show the timeline of this run',
      // @@extra-dict-en@@

      'card.run.label': 'Workflow run {name}',
      'card.status.running': 'Running',
      'card.status.completed': 'Completed',
      'card.status.stopped': 'Stopped',
      'card.status.failed': 'Failed',
      'card.status.interrupted': 'Interrupted',
      'card.status.pending': 'Not started',
      'card.count.phases': '{count} phases',
      'card.count.phaseOne': '1 phase',
      'card.count.agents': '{count} subagents',
      'card.count.agentOne': '1 subagent',
      'card.count.working': '{count} subagents working',
      'card.count.workingOne': '1 subagent working',
      'card.expand': 'Expand the workflow run',
      'card.collapse': 'Collapse the workflow run',
      'card.track.label': 'Workflow phases: press the left and right arrow keys to scroll',
      'card.track.empty': 'No subagent has started yet.',
      'card.phase.unassigned': 'Unassigned',
      'card.phase.empty': 'Untitled phase',
      'card.phase.progress': '{settled}/{total}',
      'card.more.one': '1 more',
      'card.more.other': '{count} more',
      'card.script.label': 'Script',
      'card.script.log': 'Script log',
      'card.script.logEmpty': 'The script has not logged anything yet.',
      'card.script.noTimeline': 'This run has no timeline data.',
      'card.script.failed': 'The timeline could not be loaded: {message}',
      'card.script.source': 'Script source',
      'card.script.for': 'Saved workflow: {name}',
      'card.script.show': 'Show the script source',
      'card.script.hide': 'Hide the script source',
      'card.script.lines': '{count} lines',
      'card.script.sourceFailed': 'The script could not be loaded: {message}',
      'card.retry': 'Retry',
      'card.run.started': 'Started',
      'card.run.duration': 'Duration',
      'card.agent.unnamed': 'Unnamed subagent',
      'card.agent.detailFor': 'Details of {name}',
      'card.agent.phase': 'Phase',
      'card.agent.status': 'Status',
      'card.agent.started': 'Started',
      'card.agent.duration': 'Duration',
      'card.agent.result': 'Result',
      'card.agent.runningFor': 'Running for {duration}',
      'card.agent.open': 'Open session',
      'card.agent.session': 'Session {id}',
      'card.agent.openFailed': 'Could not open the session: {message}',
      'card.agent.stop': 'Stop',
      'card.agent.stopFor': 'Stop {name}',
      'card.agent.stopping': 'Stopping',
      'card.agent.stopFailed': 'Could not stop {name}: {message}',
      'card.agent.stopUnknown': 'the Harness did not accept the request',
      'card.close': 'Close',
      'card.run.stop': 'Stop',
      'card.run.stopping': 'Stopping\u2026',
      'card.run.stopFailed': 'Could not stop the run: {message}',
      'card.run.stopPartial': 'Some subagents could not be stopped.',
      'card.figure.agents': 'Subagents',
      'card.figure.phases': 'Phases',
      'card.rerun': 'Run again',
      'card.revise': 'Revise in chat',
      'card.rerun.started': 'Started',
      'card.revise.started': 'Handed to the Agent',
      'card.jump.unavailable': 'Started. Session: {id}',
      'card.jump.failed': 'Could not open the session: {message}',
      'sidebar.title': 'Automations & Workflows',
      'timeline.label': 'Run timeline',
      'timeline.back': 'Back to workflow',
      'timeline.loading': 'Loading timeline\u2026',
      'timeline.error': 'Failed to load the timeline',
      'timeline.missing': 'This run has no timeline data',
      'timeline.missing.hint': 'No timeline was recorded for this run: the Agent started it on its own, the run record has been dropped (more than 200 runs ago), or it predates timelines being saved.',
      'timeline.started': 'Started',
      'timeline.duration': 'Duration',
      'timeline.runningFor': 'Running for {duration}',
      'timeline.duration.seconds': '{s}s',
      'timeline.duration.minutes': '{m}m {s}s',
      'timeline.duration.hours': '{h}h {m}m',
      'timeline.duration.days': '{d}d {h}h',
      'timeline.waiting': 'Waiting for the first phase\u2026',
      'timeline.unphased': 'Outside any phase',
      'timeline.openChild': 'Open the session of {label}',
      'timeline.log.title': 'Log',
      'timeline.log.empty': 'No log output yet',
      'timeline.log.showAll': 'Show all {count} lines',
      'timeline.log.showRecent': 'Show the last {count} lines',
      'run.handoff': 'The current mode needs approval, so the Agent runs it in that session',
      'integrated.tabs.label': 'Page sections',
      'integrated.tab.workflows': 'Workflows',
      'action.rerun': 'Run again',
      'action.revise': 'Revise in chat',
      'action.editMeta': 'Edit',
      'action.saveMeta': 'Save metadata',
      'action.discard': 'Discard changes',
      'action.saveMeta.done': 'Metadata saved',
      'meta.saveFailed': 'Could not save the metadata',
      'meta.unsaved': 'The metadata has unsaved changes.',
      'meta.descriptionRequired': 'The description cannot be empty',
      'meta.argNameRequired': 'The argument needs a name',
      'meta.argNameInvalid': '\u201c{name}\u201d is not a valid argument name: letters, digits, _ and - only, starting with a letter or _',
      'meta.argNameDuplicate': 'The argument name \u201c{name}\u201d is used twice',
      'meta.default.number': 'The default of \u201c{name}\u201d must be a number',
      'meta.default.json': 'The default of \u201c{name}\u201d is not valid JSON',
      'meta.addRow': 'Add argument',
      'meta.removeRow': 'Remove argument {name}',
      'runs.actions': 'Actions',
      'runs.rerunFor': 'Run again with the arguments of this run',
      'runs.reviseFor': 'Ask the Agent to revise the workflow',
      'detail.copyPath': 'Copy path',
      'detail.pathCopied': 'Path copied',
      'detail.copyPathFailed': 'Could not copy the path',
      'revise.title': 'Revise workflow \u201c{name}\u201d',
      'revise.intro': 'A new Session for the project opens and the Agent rewrites the file below. Add what should change; the first sentence goes either way.',
      'revise.label': 'What should change?',
      'revise.optional': 'optional',
      'revise.placeholder': 'e.g. add an argument that decides whether tests are skipped',
      'revise.preview': 'Sent to the Agent',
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
      'status.cancelled': '已停止',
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
      'runs.openTimeline': '查看这次运行的时间线',
      // @@extra-dict-zh@@

      'card.run.label': '工作流运行：{name}',
      'card.status.running': '运行中',
      'card.status.completed': '已完成',
      'card.status.stopped': '已停止',
      'card.status.failed': '失败',
      'card.status.interrupted': '已中断',
      'card.status.pending': '未开始',
      'card.count.phases': '{count} 个阶段',
      'card.count.phaseOne': '1 个阶段',
      'card.count.agents': '{count} 个子智能体',
      'card.count.agentOne': '1 个子智能体',
      'card.count.working': '{count} 个子智能体工作中',
      'card.count.workingOne': '1 个子智能体工作中',
      'card.expand': '展开工作流运行',
      'card.collapse': '收起工作流运行',
      'card.track.label': '工作流阶段：按左右方向键滚动',
      'card.track.empty': '还没有子智能体启动。',
      'card.phase.unassigned': '未分阶段',
      'card.phase.empty': '未命名阶段',
      'card.phase.progress': '{settled}/{total}',
      'card.more.one': '还有 1 个',
      'card.more.other': '还有 {count} 个',
      'card.script.label': '脚本',
      'card.script.log': '脚本日志',
      'card.script.logEmpty': '脚本还没有输出。',
      'card.script.noTimeline': '这次运行没有时间线数据。',
      'card.script.failed': '时间线加载失败：{message}',
      'card.script.source': '脚本原文',
      'card.script.for': '已保存的工作流：{name}',
      'card.script.show': '查看脚本原文',
      'card.script.hide': '收起脚本原文',
      'card.script.lines': '{count} 行',
      'card.script.sourceFailed': '脚本原文加载失败：{message}',
      'card.retry': '重试',
      'card.run.started': '开始时间',
      'card.run.duration': '耗时',
      'card.agent.unnamed': '未命名子智能体',
      'card.agent.detailFor': '{name} 的详情',
      'card.agent.phase': '所属阶段',
      'card.agent.status': '状态',
      'card.agent.started': '开始时间',
      'card.agent.duration': '耗时',
      'card.agent.result': '结果',
      'card.agent.runningFor': '已运行 {duration}',
      'card.agent.open': '打开会话',
      'card.agent.session': '会话 {id}',
      'card.agent.openFailed': '打不开会话：{message}',
      'card.agent.stop': '停止',
      'card.agent.stopFor': '停止 {name}',
      'card.agent.stopping': '停止中',
      'card.agent.stopFailed': '停止 {name} 失败：{message}',
      'card.agent.stopUnknown': 'DSH 没有接受这次请求',
      'card.close': '关闭',
      'card.run.stop': '停止',
      'card.run.stopping': '停止中\u2026',
      'card.run.stopFailed': '停止失败：{message}',
      'card.run.stopPartial': '部分子智能体未能停止',
      'card.figure.agents': '子智能体',
      'card.figure.phases': '阶段',
      'card.rerun': '再次运行',
      'card.revise': '在对话里修订',
      'card.rerun.started': '已启动',
      'card.revise.started': '已交给 Agent',
      'card.jump.unavailable': '已启动，会话 ID：{id}',
      'card.jump.failed': '打不开会话：{message}',
      'sidebar.title': '自动化与工作流',
      'timeline.label': '运行时间线',
      'timeline.back': '返回工作流详情',
      'timeline.loading': '正在加载时间线…',
      'timeline.error': '时间线加载失败',
      'timeline.missing': '这次运行没有时间线数据',
      'timeline.missing.hint': '这次运行没有留下时间线：它是 Agent 自己发起的、运行记录已被淘汰（超过 200 条）或早于时间线落盘的版本。',
      'timeline.started': '开始时间',
      'timeline.duration': '耗时',
      'timeline.runningFor': '已运行 {duration}',
      'timeline.duration.seconds': '{s} 秒',
      'timeline.duration.minutes': '{m} 分 {s} 秒',
      'timeline.duration.hours': '{h} 小时 {m} 分',
      'timeline.duration.days': '{d} 天 {h} 小时',
      'timeline.waiting': '等待第一个阶段…',
      'timeline.unphased': '未分阶段',
      'timeline.openChild': '打开 {label} 的会话',
      'timeline.log.title': '日志',
      'timeline.log.empty': '暂无日志输出',
      'timeline.log.showAll': '显示全部 {count} 行',
      'timeline.log.showRecent': '只看最近 {count} 行',
      'run.handoff': '当前模式需要审批，已交给 Agent 在那个会话里运行',
      'integrated.tabs.label': '页面分区',
      'integrated.tab.workflows': '工作流',
      'action.rerun': '再次运行',
      'action.revise': '在对话里修订',
      'action.editMeta': '编辑',
      'action.saveMeta': '保存元数据',
      'action.discard': '放弃更改',
      'action.saveMeta.done': '元数据已保存',
      'meta.saveFailed': '保存元数据失败',
      'meta.unsaved': '元数据有尚未保存的更改。',
      'meta.descriptionRequired': '说明不能为空',
      'meta.argNameRequired': '参数需要一个名字',
      'meta.argNameInvalid': '「{name}」不是合法的参数名：只能用字母、数字、_ 和 -，并以字母或 _ 开头',
      'meta.argNameDuplicate': '参数名「{name}」重复了',
      'meta.default.number': '「{name}」的默认值必须是数字',
      'meta.default.json': '「{name}」的默认值不是合法的 JSON',
      'meta.addRow': '添加参数',
      'meta.removeRow': '删除参数 {name}',
      'runs.actions': '操作',
      'runs.rerunFor': '用这次运行的参数再次运行',
      'runs.reviseFor': '让 Agent 修订这个工作流',
      'detail.copyPath': '复制路径',
      'detail.pathCopied': '已复制路径',
      'detail.copyPathFailed': '复制路径失败',
      'revise.title': '修订工作流「{name}」',
      'revise.intro': '会在项目的新会话里打开，由 Agent 改写下面的文件。补充想改什么；不填也可以，前半句会照发。',
      'revise.label': '要改什么？',
      'revise.optional': '可不填',
      'revise.placeholder': '例如：加一个参数决定是否跳过测试',
      'revise.preview': '发给 Agent 的内容',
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
.dwf-runRow{cursor:pointer}
@media (hover:hover){.dwf-runRow:hover td{background:var(--dsw-alias-interactive-bg-hover)}}
.dwf-runRow--open td,.dwf-runRow--open:hover td{background:var(--dsw-alias-interactive-bg-hover)}
.dwf-runLink{display:block;margin:-6px -8px;padding:6px 8px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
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
.dwf-runActions{display:flex;flex-wrap:wrap;gap:2px}
.dwf-scriptTools{display:flex;flex-shrink:0;align-items:center;gap:2px}
.dwf-metaForm{margin:0 0 20px}
.dwf-metaBar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 16px;padding:10px 12px;border-radius:10px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px}
.dwf-metaBarText{flex:1;min-width:0}
.dwf-metaForm .dwf-field{margin:0 0 12px}
.dwf-metaForm .dwf-label{margin:0 0 6px}
.dwf-argEdit td{padding:4px 4px}
.dwf-argEdit .dwf-input{padding:3px 8px;border-radius:8px;line-height:20px;font-size:13px}
.dwf-argEdit textarea.dwf-input{display:block;min-height:0;max-height:120px;width:140px;margin:0;padding:3px 8px;border-radius:8px;line-height:18px;resize:vertical}
.dwf-argEdit .dwf-code{margin-top:4px}
.dwf-briefPreview{display:block;margin:0 0 16px;padding:8px 10px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-markdown-code-block);color:var(--dsw-alias-label-secondary);font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12px;line-height:18px;white-space:pre-wrap;overflow-wrap:anywhere}
/* @@extra-css@@ */
/* @@card-css-begin@@ */
.dwf-rc{position:relative;box-sizing:border-box;max-width:100%;margin:6px 0;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);font-size:13px;line-height:20px}
.dwf-rc :focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.dwf-rc-head{display:flex;align-items:center;gap:8px;min-width:0;margin:-4px -6px 0;padding:4px 6px 0;border-radius:var(--dsw-radius-sm);cursor:pointer}
@media (hover:hover){.dwf-rc-head:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.dwf-rc-status-icon{display:flex;flex:none;align-items:center;justify-content:center;width:16px;height:16px;color:var(--dsw-alias-state-idle-primary)}
.dwf-rc[data-run-status=running] .dwf-rc-status-icon{color:var(--dsw-alias-state-business-primary)}
.dwf-rc[data-run-status=completed] .dwf-rc-status-icon{color:var(--dsw-alias-state-success-primary)}
.dwf-rc[data-run-status=failed] .dwf-rc-status-icon{color:var(--dsw-alias-state-error-primary)}
.dwf-rc[data-run-status=cancelled] .dwf-rc-status-icon,.dwf-rc[data-run-status=interrupted] .dwf-rc-status-icon{color:var(--dsw-alias-state-warn-primary)}
.dwf-rc-status{flex:none;color:var(--dsw-alias-label-secondary)}
.dwf-rc-name{flex:0 1 auto;min-width:0;overflow:hidden;font-weight:500;text-overflow:ellipsis;white-space:nowrap}
.dwf-rc-counts{flex:none;margin-left:auto;padding-left:8px;color:var(--dsw-alias-label-tertiary);font-size:12px;white-space:nowrap}
.dwf-rc-script{display:inline-flex;flex:none;align-items:center;gap:4px;height:24px;margin:0;padding:0 8px 0 7px;border:.5px solid var(--dsw-alias-border-l3);border-radius:12px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer;transition:background-color .15s,color .15s,border-color .15s}
@media (hover:hover){.dwf-rc-script:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.dwf-rc-script[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary)}
.dwf-rc-toggle{display:inline-flex;flex:none;align-items:center;justify-content:center;width:24px;height:24px;margin:0 -6px 0 0;padding:0;border:0;border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:background-color .15s,color .15s}
@media (hover:hover){.dwf-rc-toggle:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.dwf-rc-chevron{transition:transform .15s}
.dwf-rc-toggle[aria-expanded=true] .dwf-rc-chevron{transform:rotate(180deg)}
.dwf-rc-body{margin-top:8px}
.dwf-rc:not([data-open]) .dwf-rc-body{margin-top:4px}
.dwf-rc-track{position:relative;box-sizing:border-box;max-width:100%;overflow-x:auto;overscroll-behavior-x:contain;padding:4px 0 8px;scrollbar-width:none;mask-repeat:no-repeat;-webkit-mask-repeat:no-repeat}
.dwf-rc:not([data-open]) .dwf-rc-track{padding-bottom:4px}
.dwf-rc-track::-webkit-scrollbar{display:none}
.dwf-rc-track[data-fade~="left"]{-webkit-mask-image:linear-gradient(to right,transparent,black 40px);mask-image:linear-gradient(to right,transparent,black 40px)}
.dwf-rc-track[data-fade~="right"]{-webkit-mask-image:linear-gradient(to right,black calc(100% - 40px),transparent);mask-image:linear-gradient(to right,black calc(100% - 40px),transparent)}
.dwf-rc-track[data-fade~="left"][data-fade~="right"]{-webkit-mask-image:linear-gradient(to right,transparent,black 40px,black calc(100% - 40px),transparent);mask-image:linear-gradient(to right,transparent,black 40px,black calc(100% - 40px),transparent)}
.dwf-rc-cols{display:flex;align-items:flex-start}
.dwf-rc-col{display:flex;flex:0 0 168px;flex-direction:column;min-width:0}
.dwf-rc-node{display:flex;align-items:center;gap:8px;height:24px;min-width:0}
.dwf-rc-lamp{position:relative;flex:none;box-sizing:border-box;width:10px;height:10px;border:1.5px solid var(--dsw-alias-state-idle-primary);border-radius:50%}
.dwf-rc-col[data-status=completed] .dwf-rc-lamp{border:0;background:var(--dsw-alias-state-success-primary)}
.dwf-rc-col[data-status=failed] .dwf-rc-lamp,.dwf-rc-col[data-status=stopped] .dwf-rc-lamp{border:0;background:var(--dsw-alias-state-error-primary)}
.dwf-rc-col[data-status=running] .dwf-rc-lamp{border:0;background:var(--dsw-alias-state-warn-primary)}
.dwf-rc-lamp::after{content:'';position:absolute;inset:-4px;border-radius:50%;opacity:0;pointer-events:none}
.dwf-rc-col[data-status=failed] .dwf-rc-lamp::after,.dwf-rc-col[data-status=stopped] .dwf-rc-lamp::after{background:var(--dsw-alias-state-error-primary);opacity:.22}
.dwf-rc-col[data-status=running] .dwf-rc-lamp::after{background:var(--dsw-alias-state-warn-primary);animation:dwf-rc-pulse 1.6s ease-out infinite}
.dwf-rc-phase-name{flex:1 1 auto;min-width:0;overflow:hidden;color:var(--dsw-alias-label-secondary);text-overflow:ellipsis;white-space:nowrap}
.dwf-rc-col[data-status=running] .dwf-rc-phase-name,.dwf-rc-col[data-status=failed] .dwf-rc-phase-name{color:var(--dsw-alias-label-primary);font-weight:500}
.dwf-rc-phase-count{flex:none;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}
.dwf-rc-link{position:relative;flex:0 0 24px;height:24px}
.dwf-rc-link::before{content:'';position:absolute;top:11px;right:0;left:0;height:2px;border-radius:1px;background:var(--dsw-alias-border-l3)}
.dwf-rc-link[data-deep]::before{background:var(--dsw-alias-label-tertiary)}
.dwf-rc-link[data-flow]::before{background:linear-gradient(90deg,var(--dsw-alias-state-warn-primary) 0 6px,transparent 6px 12px);background-size:12px 2px;background-repeat:repeat;animation:dwf-rc-flow .5s linear infinite}
.dwf-rc-stack{display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0;margin-top:8px}
.dwf-rc-chip-wrap{position:relative;display:inline-flex;align-items:center;box-sizing:border-box;max-width:100%;height:32px;border:.5px solid var(--dsw-alias-border-l3);border-radius:16px;background:var(--dsw-alias-bg-layer-1)}
@media (hover:hover){.dwf-rc-chip-wrap:hover{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-interactive-bg-hover)}}
.dwf-rc-chip-wrap[data-selected]{border-color:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary)}
.dwf-rc-chip{display:inline-flex;flex:0 1 auto;align-items:center;gap:6px;min-width:0;height:100%;margin:0;padding:0 30px 0 6px;border:0;border-radius:16px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer}
.dwf-rc-chip-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwf-rc-tail{position:absolute;top:50%;right:6px;display:inline-flex;width:20px;height:20px;margin-top:-10px;pointer-events:none}
.dwf-rc-chip-state,.dwf-rc-chip-go{position:absolute;inset:0;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary);transition:opacity .15s}
.dwf-rc-chip-wrap[data-status=running] .dwf-rc-chip-state{color:var(--dsw-alias-state-warn-primary)}
.dwf-rc-chip-wrap[data-status=failed] .dwf-rc-chip-state,.dwf-rc-chip-wrap[data-status=cancelled] .dwf-rc-chip-state,.dwf-rc-chip-wrap[data-status=interrupted] .dwf-rc-chip-state,.dwf-rc-chip-wrap[data-status=stopped] .dwf-rc-chip-state{color:var(--dsw-alias-state-error-primary)}
.dwf-rc-chip-go{opacity:0}
.dwf-rc-chip:focus-visible .dwf-rc-chip-state{opacity:0}
.dwf-rc-chip:focus-visible .dwf-rc-chip-go{opacity:1}
.dwf-rc-spinner{width:12px;height:12px;border-width:1.5px;border-color:var(--dsw-alias-state-business-tertiary)}
.dwf-rc-chip-wrap[data-status=running] .dwf-rc-spinner{border-color:var(--dsw-alias-state-warn-tertiary)}
.dwf-rc-stop{position:absolute;top:50%;right:6px;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:20px;height:20px;margin:-10px 0 0;padding:0;border:.5px solid var(--dsw-alias-border-l2);border-radius:50%;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background-color .15s,color .15s,border-color .15s}
@media (hover:hover){.dwf-rc-stop:hover{background:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-on-color)}}
@media (hover:hover){.dwf-rc-stop{opacity:0;pointer-events:none}.dwf-rc-chip-wrap:hover .dwf-rc-stop,.dwf-rc-stop:focus-visible{opacity:1;pointer-events:auto}.dwf-rc-chip-wrap:hover .dwf-rc-chip-state{opacity:0}.dwf-rc-chip-wrap:hover .dwf-rc-chip-go{opacity:1}.dwf-rc-chip-wrap[data-stoppable]:hover .dwf-rc-chip-go{opacity:0}}
.dwf-rc-stop[aria-busy=true]{opacity:.5;cursor:progress}
.dwf-rc-avatar{position:relative;display:inline-flex;flex:none;align-items:center;justify-content:center;gap:4px;box-sizing:border-box;width:20px;height:20px;border-radius:6px;background:var(--dsw-alias-state-idle-primary);color:var(--dsw-alias-hovercard-bg)}
.dwf-rc-avatar[data-tone='0']{background:var(--dsw-alias-state-business-primary)}
.dwf-rc-avatar[data-tone='1']{background:var(--dsw-alias-state-success-primary)}
.dwf-rc-avatar[data-tone='2']{background:var(--dsw-alias-state-warn-primary)}
.dwf-rc-avatar[data-tone='3']{background:var(--dsw-alias-state-done-primary)}
.dwf-rc-avatar[data-tone='4']{background:var(--dsw-alias-json-tree-property)}
.dwf-rc-avatar[data-tone='5']{background:var(--dsw-alias-chart-messages)}
.dwf-rc-avatar[data-tone='6']{background:var(--dsw-alias-state-success-secondary)}
.dwf-rc-avatar[data-tone='7']{background:var(--dsw-alias-json-tree-keyword)}
.dwf-rc-avatar[data-tone='8']{background:var(--dsw-alias-state-warn-secondary)}
.dwf-rc-avatar[data-tone='0'],.dwf-rc-avatar[data-tone='3'],.dwf-rc-avatar[data-tone='4'],.dwf-rc-avatar[data-tone='7']{color:var(--dsw-alias-label-primary-foreground)}
.dwf-rc-eye{position:relative;display:inline-block;flex:none;width:3px;height:4px;border-radius:1.5px;background:currentColor;transform-origin:center}
.dwf-rc-avatar[data-face=running] .dwf-rc-eye{animation:dwf-rc-blink 2.4s ease-in-out infinite}
.dwf-rc-avatar[data-face=failed] .dwf-rc-eye{background:transparent}
.dwf-rc-eye::before,.dwf-rc-eye::after{content:'';position:absolute;top:1.25px;left:-1px;width:5px;height:1.5px;border-radius:1px;background:currentColor;opacity:0}
.dwf-rc-avatar[data-face=failed] .dwf-rc-eye::before,.dwf-rc-avatar[data-face=failed] .dwf-rc-eye::after{opacity:1}
.dwf-rc-avatar[data-face=failed] .dwf-rc-eye::before{transform:rotate(45deg)}
.dwf-rc-avatar[data-face=failed] .dwf-rc-eye::after{transform:rotate(-45deg)}
.dwf-rc-badge{position:absolute;left:-4px;bottom:-4px;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:11px;height:11px;border-radius:50%;background:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-label-on-color);box-shadow:0 0 0 1.5px var(--dsw-alias-bg-layer-1)}
.dwf-rc-avatar--mini{width:16px;height:16px;border-radius:5px;gap:3px}
.dwf-rc-avatar--mini .dwf-rc-eye{width:2px;height:3px}
.dwf-rc-avatar--mini .dwf-rc-eye::before,.dwf-rc-avatar--mini .dwf-rc-eye::after{top:1px;left:-1px;width:4px;height:1px}
.dwf-rc-avatar--mini .dwf-rc-badge{display:none}
.dwf-rc-more{display:inline-flex;align-items:center;gap:6px;height:24px;margin:0;padding:0 8px 0 2px;border:0;border-radius:12px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer}
@media (hover:hover){.dwf-rc-more:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.dwf-rc-more-faces{display:inline-flex;flex-direction:row-reverse;align-items:center}
.dwf-rc-more-faces .dwf-rc-avatar{box-shadow:0 0 0 1.5px var(--dsw-alias-bg-layer-1)}
.dwf-rc-more-faces .dwf-rc-avatar+.dwf-rc-avatar{margin-left:-7px}
.dwf-rc-empty{margin:2px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dwf-rc-alert{display:flex;align-items:flex-start;gap:4px;margin:6px 0 0;padding:4px 6px 4px 8px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.dwf-rc-alert-text{flex:1;min-width:0}
.dwf-rc-panel{margin-top:8px;padding:8px 10px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-module-platform);font-size:12px;line-height:18px}
.dwf-rc-panel-head{display:flex;align-items:center;gap:8px;min-width:0}
.dwf-rc-panel-icon{display:inline-flex;flex:none;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary)}
.dwf-rc-panel-title{min-width:0;overflow:hidden;font-weight:500;color:var(--dsw-alias-label-primary);text-overflow:ellipsis;white-space:nowrap}
.dwf-rc-panel-state{display:inline-flex;flex:none;align-items:center;gap:4px;color:var(--dsw-alias-label-secondary)}
.dwf-rc-panel-close{display:inline-flex;flex:none;align-items:center;justify-content:center;width:22px;height:22px;margin:0 -4px 0 auto;padding:0;border:0;border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
@media (hover:hover){.dwf-rc-panel-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.dwf-rc-facts{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 12px;margin:6px 0 0}
.dwf-rc-facts dt{color:var(--dsw-alias-label-secondary)}
.dwf-rc-facts dd{min-width:0;margin:0;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.dwf-rc-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px}
.dwf-rc-note{margin:6px 0 0;color:var(--dsw-alias-label-tertiary)}
.dwf-rc-error{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 0;color:var(--dsw-alias-state-error-primary)}
.dwf-rc-log{max-height:180px;margin:6px 0 0;padding:6px 8px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-markdown-code-block);color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12px;line-height:18px;list-style:none;overflow:auto}
.dwf-rc-log-time{margin-right:8px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dwf-rc-source-head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:8px;color:var(--dsw-alias-label-secondary)}
.dwf-rc-source{max-height:240px;margin:6px 0 0;padding:8px 10px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-markdown-code-block);color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12px;line-height:18px;white-space:pre;overflow:auto}
 .dwf-rc-runstop{display:inline-flex;flex:none;align-items:center;gap:4px;height:24px;margin:0;padding:0 8px 0 7px;border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:transparent;color:var(--dsw-alias-state-error-primary);font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer;transition:background-color .15s,color .15s,border-color .15s}
 @media (hover:hover){.dwf-rc-runstop:hover{background:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-on-color)}}
 .dwf-rc-runstop[aria-busy=true]{opacity:.55;cursor:progress}
 .dwf-rc-figure{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;margin-top:8px}
 .dwf-rc-fig{display:inline-flex;flex:none;flex-direction:column;min-width:0}
 .dwf-rc-fig-value{color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:18px;line-height:22px;font-variant-numeric:tabular-nums}
 .dwf-rc-fig-label{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:14px}
 .dwf-rc-acts{display:flex;flex:none;flex-wrap:wrap;align-items:center;gap:6px;margin-left:auto}
 .dwf-rc-alert[data-tone=warn]{background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-state-warn-primary)}
@keyframes dwf-rc-spin{to{transform:rotate(360deg)}}
@keyframes dwf-rc-pulse{0%{opacity:.55;transform:scale(.5)}70%,100%{opacity:0;transform:scale(1)}}
@keyframes dwf-rc-flow{to{background-position:12px 0}}
@keyframes dwf-rc-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
@media (prefers-reduced-motion:reduce){.dwf-rc-spinner,.dwf-rc-chevron{animation:none;transition:none}.dwf-rc-eye,.dwf-rc-lamp::after,.dwf-rc-link::before{animation:none}.dwf-rc-col[data-status=running] .dwf-rc-lamp::after{opacity:.22}.dwf-rc-link[data-flow]::before{background:var(--dsw-alias-state-warn-primary)}}
/* @@card-css-end@@ */
/* Sidebar row relabel (SidebarLabel): the official title span is hidden while ours, rendered
   through the slot right after it, takes its place. The slot is boxless, so our title is the
   flex item beside the icon with the geometry of the official title (SidebarRoot.module.css,
   .panelTitle: the font, weight and line-height come from the row button). It fades in like
   the official wide-only content when the sidebar expands. */
[data-dwf-sidebar-hide]{display:none!important}
[data-dwf-sidebar-slot]{display:contents}
.dwf-sidebar-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);animation:dwf-sidebar-in 200ms ease-in-out}
@keyframes dwf-sidebar-in{from{opacity:0}}
@media (prefers-reduced-motion:reduce){.dwf-sidebar-title{animation:none}}
.dwf-timeline .dwf-detailName h2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwf-timelineBack{flex:none;margin-left:-8px}
.dwf-timelineFacts{margin:0 0 20px}
.dwf-timelineMuted{margin:0;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:20px}
.dwf-timelinePhase{margin:0 0 20px}
.dwf-timelinePhaseHead{display:flex;align-items:center;gap:8px;margin:0 0 8px}
.dwf-timelinePhaseTitle{flex:1;min-width:0;margin:0;overflow:hidden;font-size:14px;line-height:22px;font-weight:500;text-overflow:ellipsis;white-space:nowrap}
.dwf-timelineTime{flex:none;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:20px;white-space:nowrap}
.dwf-timelineNodes{margin:0;padding:0;list-style:none}
.dwf-timelineNode{display:grid;grid-template-columns:16px minmax(0,1fr);column-gap:12px}
.dwf-timelineNodeBody{min-width:0;padding:0 0 16px}
.dwf-timelineNode:last-child .dwf-timelineNodeBody{padding-bottom:0}
.dwf-timelineRail{position:relative;align-self:stretch}
.dwf-timelineRail::before{content:'';position:absolute;top:0;bottom:0;left:50%;width:1px;margin-left:-.5px;background:var(--dsw-alias-border-l3)}
.dwf-timelineNode:first-child .dwf-timelineRail::before{top:7px}
.dwf-timelineNode:last-child .dwf-timelineRail::before{bottom:calc(100% - 15px)}
.dwf-timelineRail .dwf-dot{position:absolute;top:7px;left:50%;width:8px;height:8px;transform:translateX(-50%)}
.dwf-timelineNodeHead{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px;line-height:22px}
.dwf-timelineLabel{flex:0 1 auto;min-width:0;overflow-wrap:anywhere}
.dwf-timelineLink{flex:0 1 auto;min-width:0;max-width:100%;margin:-2px -6px;padding:2px 6px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-weight:500;text-align:left;overflow-wrap:anywhere;cursor:pointer}
@media (hover:hover){.dwf-timelineLink:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-state-business-primary)}}
.dwf-timelineNodeHead .dwf-timelineTime{margin-left:auto}
.dwf-timelineLogBar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.dwf-timelineLogBar .dwf-sectionTitle{margin-bottom:0}
.dwf-timelineLog{border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-markdown-code-block);overflow:hidden}
.dwf-timelineLogLines{max-height:320px;overflow:auto}
.dwf-timelineLogLine{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:12px;margin:0;padding:2px 12px;color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code,ui-monospace,Consolas,monospace);font-size:12px;line-height:20px}
.dwf-timelineLogTime{color:var(--dsw-alias-label-tertiary)}
.dwf-timelineLogMessage{min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}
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
        // Rewrites the header only (CONTRACT §9.1): `scope` names the exact copy shown.
        updateMeta: (cwd, name, scope, meta) => call('update-meta', { body: { cwd, name, ...(scope ? { scope } : {}), meta } }).then(shape),
        // Best-effort stop of a whole run (CONTRACT §9.1): the engine settles it afterwards.
        stop: (runId) => call('stop', { body: { runId } }).then(shape),
        // Timelines are kept in the Host (memory, backed by disk since v0.4): a run it never saw answers not_found.
        timeline: (runId, signal) => call('timeline', { query: { runId }, signal }).then(shape),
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
        pencil: () => glyph({}, h('path', { d: 'M9.5 3.5l3 3M3 13l.75-3.25 7-7a1.06 1.06 0 0 1 1.5 0l1 1a1.06 1.06 0 0 1 0 1.5l-7 7z' })),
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

      // The value a recorded run carried, as the field text of the declared type; undefined when
      // the record has nothing usable for that argument (then the default prefills as usual).
      function presetText(type, value) {
        if (value === undefined || value === null) return undefined;
        if (type === 'number') return Number.isFinite(Number(value)) ? String(Number(value)) : undefined;
        if (type === 'boolean') return value === true ? 'true' : value === false ? 'false' : undefined;
        if (type === 'json') { try { return JSON.stringify(value); } catch (error) { return undefined; } }
        return String(value);
      }

      // The declarations the form is built from: the workflow's own, plus one `string` field for
      // every name a recorded run carried that the file does not declare (CONTRACT §9.4 再次运行).
      function presetSpecs(specs, preset) {
        const extra = {};
        for (const name of Object.keys(preset && typeof preset === 'object' && !Array.isArray(preset) ? preset : {})) {
          if (!Object.prototype.hasOwnProperty.call(specs, name)) extra[name] = { type: 'string', required: false };
        }
        return { specs: { ...specs, ...extra }, extra: Object.keys(extra) };
      }

      function RunDialog({ t, workflow, preset, onSubmit, onClose, returnFocusTo }) {
        const declared = workflow && workflow.args && typeof workflow.args === 'object' ? workflow.args : {};
        const { specs } = presetSpecs(declared, preset);
        const names = Object.keys(specs);
        const [values, setValues] = useState(() => {
          const values = initialValues(specs);
          for (const [name, spec] of Object.entries(specs)) {
            const text = presetText((spec && spec.type) || 'string', preset && typeof preset === 'object' ? preset[name] : undefined);
            if (text !== undefined) values[name] = text;
          }
          return values;
        });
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

      // The brief of 在对话里修订 (CONTRACT §9.4): the fixed first sentence, then whatever the
      // user adds; a global workflow adds the sentence that keeps it global.
      const REVISE_GLOBAL = '它是全局工作流，保存时保持 scope: "global"。';
      function reviseBrief(workflow, supplement) {
        const head = '请修订工作流「' + workflow.name + '」（' + workflow.path + '）';
        const extra = String(supplement || '').trim();
        let brief = extra ? head + '：' + extra : head;
        if (workflow.scope === 'global') brief += '\n' + REVISE_GLOBAL;
        return brief;
      }

      function ReviseDialog({ t, workflow, onSubmit, onClose, returnFocusTo }) {
        const [text, setText] = useState('');
        const [submitting, setSubmitting] = useState(false);
        const [failure, setFailure] = useState(null);
        const alive = useRef(true);
        useEffect(() => () => { alive.current = false; }, []);
        const submit = async (event) => {
          event.preventDefault();
          if (submitting) return;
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
          title: t('revise.title', { name: workflow.name }),
          intro: t('revise.intro'),
          onClose,
          busy: submitting,
          initialFocus: 'textarea',
          returnFocusTo,
          footer: [
            h(Button, { key: 'cancel', disabled: submitting, onClick: onClose }, t('action.cancel')),
            h(Button, { key: 'start', variant: 'primary', busy: submitting, type: 'submit', form: 'dwf-revise-form' }, Glyph.pencil(), t('create.submit')),
          ],
          children: h('form', { id: 'dwf-revise-form', noValidate: true, onSubmit: submit },
            failure ? h(ErrorBox, { key: 'failure', title: t('create.error'), error: failure, t, compact: true }) : null,
            workflow.path ? h('code', { key: 'path', className: 'dwf-deletePath' }, workflow.path) : null,
            h('div', { className: 'dwf-field' },
              h('label', { className: 'dwf-label', htmlFor: 'dwf-revise-brief' }, t('revise.label'), h('span', { className: 'dwf-optional' }, t('revise.optional'))),
              h('textarea', {
                id: 'dwf-revise-brief',
                className: 'dwf-input',
                value: text,
                placeholder: t('revise.placeholder'),
                onChange: (event) => setText(event.target.value),
              })),
            h('div', { className: 'dwf-field' },
              h('span', { className: 'dwf-label' }, t('revise.preview')),
              h('code', { className: 'dwf-briefPreview' }, reviseBrief(workflow, text)))),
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
      function ScriptBlock({ script, path, t, onCopyPath }) {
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
            h('span', { className: 'dwf-scriptTools' },
              h(Button, { size: 'sm', variant: 'ghost', onClick: copy, 'aria-label': t('detail.copy'), title: t('detail.copy'), icon: copyState === 'done' ? Glyph.check() : Glyph.copy() }, label),
              // The file path is what the Agent needs to rewrite the file: one click copies it.
              onCopyPath && path ? h(Button, { size: 'sm', variant: 'ghost', onClick: onCopyPath, 'aria-label': t('detail.copyPath'), title: path }, t('detail.copyPath')) : null)),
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

      // ---- metadata editor (CONTRACT §9.4) ---------------------------------------------
      // The draft is local to the editor: description, whenToUse and the argument rows as plain
      // field text. It differs from what the file declares -> the save bar appears; saving posts
      // `update-meta` with the header only, the script is never touched from here.
      const ARG_TYPES = ['string', 'number', 'boolean', 'json'];
      const RESERVED_ARG_NAMES = ['__proto__', 'prototype', 'constructor']; // the Host's rule (lib/header.js)
      const validArgName = (name) => /^[A-Za-z_][A-Za-z0-9_-]*$/.test(name) && !RESERVED_ARG_NAMES.includes(name);

      // A declared default as the text of its field; an empty text means "no default".
      function defaultText(type, value) {
        if (value === undefined) return '';
        if (value === null) return 'null';
        if (type === 'json') { try { return JSON.stringify(value); } catch (error) { return ''; } }
        return typeof value === 'string' ? value : String(value);
      }

      function draftFrom(item) {
        const args = item.args && typeof item.args === 'object' ? item.args : {};
        return {
          description: typeof item.description === 'string' ? item.description : '',
          whenToUse: typeof item.whenToUse === 'string' ? item.whenToUse : '',
          args: Object.keys(args).map((name, index) => {
            const spec = args[name] && typeof args[name] === 'object' ? args[name] : {};
            return {
              id: 'row-' + index,
              name,
              type: ARG_TYPES.includes(spec.type) ? spec.type : 'string',
              required: spec.required === true,
              default: defaultText(spec.type, spec.default),
              description: typeof spec.description === 'string' ? spec.description : '',
            };
          }),
        };
      }

      // Everything that reaches the wire, so two drafts that would save the same header compare equal.
      function draftFingerprint(draft) {
        return JSON.stringify([draft.description.trim(), draft.whenToUse.trim(), draft.args.map((row) => [row.name.trim(), row.type, row.required, row.default, row.description.trim()])]);
      }

      // The `meta` of update-meta plus the field errors that stop it (dictionary keys per field).
      function buildMeta(draft) {
        const errors = {};
        const args = {};
        const description = draft.description.trim();
        if (description === '') errors.description = 'meta.descriptionRequired';
        const seen = new Set();
        for (const row of draft.args) {
          const name = row.name.trim();
          const text = row.default.trim();
          if (name === '') errors[row.id] = { name: 'meta.argNameRequired' };
          else if (!validArgName(name)) errors[row.id] = { name: 'meta.argNameInvalid' };
          else if (seen.has(name)) errors[row.id] = { name: 'meta.argNameDuplicate' };
          else {
            seen.add(name);
            const spec = { type: row.type, required: row.required };
            if (text !== '') {
              if (row.type === 'number') {
                const value = Number(text);
                if (!Number.isFinite(value)) errors[row.id] = { default: 'meta.default.number' };
                else spec.default = value;
              } else if (row.type === 'boolean') {
                spec.default = text === 'true';
              } else if (row.type === 'json') {
                try { spec.default = JSON.parse(text); } catch (error) { errors[row.id] = { default: 'meta.default.json' }; }
              } else {
                spec.default = text;
              }
            }
            if (row.description.trim() !== '') spec.description = row.description.trim();
            args[name] = spec;
          }
        }
        const meta = { description, ...(draft.whenToUse.trim() !== '' ? { whenToUse: draft.whenToUse.trim() } : {}), args };
        return { meta, errors };
      }

      // One argument row of the editor. Inputs carry data-meta-field so a test (and a future
      // screen reader hint) can name them; errors show under their field like the run form.
      function MetaArgRow({ row, index, error, t, onChange, onRemove, canRemove }) {
        const set = (field, value) => { onChange(row.id, { ...row, [field]: value }, field); }
        const common = (field) => ({
          className: 'dwf-input',
          value: row[field],
          'data-meta-field': field,
          'data-meta-row': String(index),
          'aria-label': t('args.' + field) + ' ' + String(index + 1),
          'aria-invalid': error && error[field] ? 'true' : undefined,
          onChange: (event) => set(field, event.target.value),
        });
        let control;
        if (row.type === 'boolean') {
          control = h('select', common('default'), h('option', { value: '' }, '\u2014'), h('option', { value: 'true' }, 'true'), h('option', { value: 'false' }, 'false'));
        } else if (row.type === 'number') {
          control = h('input', { ...common('default'), type: 'text', inputMode: 'decimal' });
        } else if (row.type === 'json') {
          control = h('textarea', { ...common('default'), className: 'dwf-input dwf-input--code', rows: 2, spellCheck: false });
        } else {
          control = h('input', { ...common('default'), type: 'text' });
        }
        return h('tr', null,
          h('td', null,
            h('input', { ...common('name'), type: 'text', required: true, 'aria-required': 'true' }),
            error && error.name ? h('p', { className: 'dwf-fieldError', role: 'alert' }, t(error.name, { name: row.name.trim() })) : null),
          h('td', null, h('select', common('type'), ARG_TYPES.map((type) => h('option', { key: type, value: type }, type)))),
          h('td', null, h('input', { type: 'checkbox', checked: row.required, 'data-meta-field': 'required', 'data-meta-row': String(index), 'aria-label': t('args.required') + ' ' + String(index + 1), onChange: (event) => set('required', event.target.checked) })),
          h('td', null, control, error && error.default ? h('p', { className: 'dwf-fieldError', role: 'alert' }, t(error.default, { name: row.name.trim() })) : null),
          h('td', null, h('input', { ...common('description'), type: 'text' })),
          h('td', null, canRemove ? h('button', { type: 'button', className: 'dwf-btn dwf-btn--icon', 'aria-label': t('meta.removeRow', { name: row.name.trim() || String(index + 1) }), title: t('meta.removeRow', { name: row.name.trim() || String(index + 1) }), onClick: () => onRemove(row.id) }, Glyph.close()) : null));
      }

      function MetaEditor({ t, item, busy, failure, onSubmit, onDiscard }) {
        const [draft, setDraft] = useState(() => draftFrom(item));
        const dirty = draftFingerprint(draft) !== draftFingerprint(draftFrom(item));
        const [errors, setErrors] = useState(null); // null until the first submit
        const formRef = useRef(null);
        // Typing a field clears its own error, the way the run form does.
        const clearError = (id, field) => setErrors((prev) => {
          if (!prev || !(id in prev)) return prev;
          const next = { ...prev };
          const entry = next[id];
          if (entry && typeof entry === 'object') {
            if (!entry[field]) return prev;
            const rest = { ...entry }; delete rest[field]; if (Object.keys(rest).length === 0) delete next[id]; else next[id] = rest;
          } else delete next[id];
          return next;
        });
        const patch = (key, value) => { if (key === 'description') clearError('description'); setDraft((prev) => ({ ...prev, [key]: value })); };
        const patchRow = (id, next, field) => { clearError(id, field); setDraft((prev) => ({ ...prev, args: prev.args.map((row) => (row.id === id ? next : row)) })); };
        const removeRow = (id) => setDraft((prev) => ({ ...prev, args: prev.args.filter((row) => row.id !== id) }));
        const addRow = () => setDraft((prev) => ({ ...prev, args: [...prev.args, { id: 'row-new-' + Date.now() + '-' + prev.args.length, name: '', type: 'string', required: false, default: '', description: '' }] }));
        const submit = async (event) => {
          event.preventDefault();
          if (busy) return;
          const { meta, errors: found } = buildMeta(draft);
          setErrors(found);
          const keys = Object.keys(found);
          if (keys.length > 0) {
            const field = formRef.current && formRef.current.querySelector('[aria-invalid="true"]');
            if (field) field.focus();
            return;
          }
          await onSubmit(meta);
        };
        const rowError = (row) => (errors && errors[row.id]) || null;
        // A dirty editor keeps Escape for itself: the first one would otherwise throw the edits away.
        const onKeyDown = (event) => { if (event.key === 'Escape' && dirty) event.stopPropagation(); };
        return h('form', { id: 'dwf-meta-form', className: 'dwf-metaForm', ref: formRef, noValidate: true, onSubmit: submit, onKeyDown, 'aria-busy': busy || undefined },
          dirty ? h('div', { key: 'bar', className: 'dwf-metaBar', role: 'group', 'aria-label': t('action.saveMeta') },
            h('span', { className: 'dwf-metaBarText', role: 'status' }, t('meta.unsaved')),
            h(Button, { disabled: busy, onClick: onDiscard }, t('action.discard')),
            h(Button, { variant: 'primary', busy, type: 'submit' }, t('action.saveMeta'))) : null,
          failure ? h(ErrorBox, { key: 'failure', title: t('meta.saveFailed'), error: failure, t, compact: true }) : null,
          h('div', { className: 'dwf-field' },
            h('label', { className: 'dwf-label', htmlFor: 'dwf-meta-description' }, t('detail.description'), h('span', { className: 'dwf-required', 'aria-hidden': true }, '*')),
            h('textarea', { id: 'dwf-meta-description', className: 'dwf-input', value: draft.description, 'data-meta-field': 'description', required: true, 'aria-required': 'true', 'aria-invalid': errors && errors.description ? 'true' : undefined, 'aria-describedby': errors && errors.description ? 'dwf-meta-description-error' : undefined, onChange: (event) => patch('description', event.target.value) }),
            errors && errors.description ? h('p', { className: 'dwf-fieldError', id: 'dwf-meta-description-error', role: 'alert' }, t(errors.description)) : null),
          h('div', { className: 'dwf-field' },
            h('label', { className: 'dwf-label', htmlFor: 'dwf-meta-when' }, t('detail.whenToUse')),
            h('textarea', { id: 'dwf-meta-when', className: 'dwf-input', value: draft.whenToUse, 'data-meta-field': 'whenToUse', onChange: (event) => patch('whenToUse', event.target.value) })),
          h('div', { className: 'dwf-field' },
            h('span', { className: 'dwf-label' }, t('detail.args')),
            draft.args.length === 0 ? h('p', { className: 'dwf-hint' }, t('detail.args.empty')) : null,
            h('div', { className: 'dwf-tableWrap' }, h('table', { className: 'dwf-table dwf-argEdit' },
              h('thead', null, h('tr', null,
                h('th', { scope: 'col' }, t('args.name')), h('th', { scope: 'col' }, t('args.type')), h('th', { scope: 'col' }, t('args.required')),
                h('th', { scope: 'col' }, t('args.default')), h('th', { scope: 'col' }, t('args.description')), h('th', { scope: 'col' }, h('span', { className: 'dwf-optional' }, t('runs.actions'))))),
              h('tbody', null, draft.args.map((row, index) => h(MetaArgRow, { key: row.id, row, index, error: rowError(row), t, onChange: patchRow, onRemove: removeRow, canRemove: true }))))),
            h(Button, { size: 'sm', icon: Glyph.plus(), onClick: addRow }, t('meta.addRow'))));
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

      function RunsSection({ t, locale, runs, canOpen, onOpen, onRerun, onRevise, now, onSelect, openId }) {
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
              h('th', { scope: 'col' }, t('runs.time')), h('th', { scope: 'col' }, t('runs.status')), h('th', { scope: 'col' }, t('runs.args')),
              // The two per-run entries of CONTRACT §9.4; 打开会话 stays the last cell.
              h('th', { scope: 'col' }, t('runs.actions')), h('th', { scope: 'col' }, t('runs.session')))),
            h('tbody', null, items.map((run) => {
              const started = run.startedAt ? stamp(run.startedAt, locale) : null;
              const argsText = compactJson(run.args) || t('runs.noArgs');
              const open = Boolean(onSelect);
              // The whole row opens the run's timeline; the time cell is the keyboard entry to it.
              return h('tr', {
                key: run.id,
                className: cls(open && 'dwf-runRow', open && openId === run.id && 'dwf-runRow--open'),
                onClick: open ? (event) => { if (!event.target.closest('button:not(.dwf-runLink)')) onSelect(run, event.target.closest('.dwf-runLink') || event.currentTarget); } : undefined,
              },
                h('td', null, open
                  ? h('button', { type: 'button', className: 'dwf-runLink', 'aria-label': t('runs.openTimeline'), 'aria-pressed': openId === run.id },
                    h('time', { className: 'dwf-runTime', dateTime: run.startedAt || undefined }, started || t('time.unknown')),
                    started ? h('span', { className: 'dwf-runRelative' }, relative(run.startedAt, locale, t, now)) : null)
                  : h('time', { className: 'dwf-runTime', dateTime: run.startedAt || undefined },
                    started || t('time.unknown'),
                    started ? h('span', { className: 'dwf-runRelative' }, relative(run.startedAt, locale, t, now)) : null)),
                h('td', null, h(StatusBadge, { status: run.status, t })),
                h('td', null, h('code', { className: 'dwf-code dwf-args', title: argsText }, argsText), run.summary ? h(RunSummary, { text: String(run.summary), t }) : null),
                h('td', null, h('span', { className: 'dwf-runActions' },
                  h(Button, { size: 'sm', variant: 'ghost', icon: Glyph.play(), disabled: !onRerun, title: t('runs.rerunFor'), onClick: (event) => onRerun(run, event.currentTarget) }, t('action.rerun')),
                  h(Button, { size: 'sm', variant: 'ghost', disabled: !onRevise, title: t('runs.reviseFor'), onClick: (event) => onRevise(run, event.currentTarget) }, t('action.revise')))),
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

      function DetailPane({ t, locale, selected, detail, runs, canOpen, onOpenRun, onSelectRun, openRunId, onClose, onRun, onRerun, onRevise, onEdit, editing, metaBusy, metaFailure, metaWarnings, metaEpoch, onMetaSubmit, onMetaDiscard, onCopyPath, onPromote, onDelete, promoteBusy, actionError, now, onKeyDown }) {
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
              // CONTRACT §9.4: the last run's arguments prefilled; the file rewritten by the Agent.
              h(Button, { icon: Glyph.play(), disabled: !item.valid || editing, title: runBlocked, onClick: (event) => onRerun(null, event.currentTarget) }, t('action.rerun')),
              h(Button, { disabled: editing, onClick: onRevise }, t('action.revise')),
              item.scope === 'project' ? h(Button, { busy: promoteBusy, icon: Glyph.up(), disabled: !item.valid, onClick: onPromote }, t('action.promote')) : null,
              // A file whose header does not parse is repaired in a conversation, not edited here.
              item.valid ? h(Button, { icon: Glyph.pencil(), disabled: !item.valid, 'aria-pressed': editing || undefined, onClick: onEdit }, t('action.editMeta')) : null,
              h(Button, { variant: 'danger', onClick: onDelete }, t('action.delete'))),
            actionError ? h(ErrorBox, { key: 'actionError', title: t('action.failed'), error: actionError, t, onRetry: onPromote, compact: true }) : null,
            metaWarnings.length > 0 ? h('div', { key: 'saveWarnings', className: 'dwf-notice', role: 'status' },
              h('span', { className: 'dwf-noticeIcon' }, Glyph.warn({ width: 16, height: 16 })),
              h('div', { className: 'dwf-noticeBody' },
                h('p', { className: 'dwf-noticeTitle' }, t('detail.warnings')),
                metaWarnings.map((warning, index) => h('p', { key: index }, warning)))) : null,
            editing && item.valid
              ? h(MetaEditor, { key: 'editor-' + metaEpoch, t, item, busy: metaBusy, failure: metaFailure, onSubmit: onMetaSubmit, onDiscard: onMetaDiscard })
              : h('div', { key: 'about', className: 'dwf-section' },
                h('h3', { className: 'dwf-sectionTitle' }, t('detail.description')),
                h('p', null, item.description || t('detail.noDescription')),
                item.whenToUse ? h('h3', { className: 'dwf-sectionTitle dwf-sectionTitle--sub' }, t('detail.whenToUse')) : null,
                item.whenToUse ? h('p', null, item.whenToUse) : null),
            editing && item.valid ? null : h('div', { key: 'args', className: 'dwf-section' },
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
              h(ScriptBlock, { script: item.script, path: item.path, t, onCopyPath }),
              h('p', { className: 'dwf-scriptHint' }, t('detail.script.hint'))),
            h(RunsSection, { key: 'runs', t, locale, runs, canOpen, onOpen: onOpenRun, onRerun: editing ? null : onRerun, onRevise: editing ? null : onRevise, onSelect: onSelectRun, openId: openRunId, now }),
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
        const [runView, setRunView] = useState(null); // id of the run whose timeline replaces the detail
        const [dialog, setDialog] = useState(null); // { type: 'run' | 'create' | 'delete', trigger?, error? }
        const [notice, setNotice] = useState(null); // { tone: 'success' | 'error', id, text }
        const [promoteBusy, setPromoteBusy] = useState(false);
        const [deleteBusy, setDeleteBusy] = useState(false);
        const [actionError, setActionError] = useState(null);
        // The metadata editor (CONTRACT §9.4): open or closed, and its save in flight / refused.
        const [metaEditing, setMetaEditing] = useState(false);
        const [metaBusy, setMetaBusy] = useState(false);
        const [metaFailure, setMetaFailure] = useState(null);
        const [metaWarnings, setMetaWarnings] = useState(EMPTY); // what the last save answered
        const [metaEpoch, setMetaEpoch] = useState(0); // bumps to remount the editor with the file's text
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
        // The timeline of one run, shown in place of the workflow detail (CONTRACT §4 `timeline`).
        // The run whose timeline is shown, as the run history knows it (arguments, session).
        const runRecord = runView === null || !runs.data || !Array.isArray(runs.data.items) ? undefined : runs.data.items.find((run) => run && run.id === runView);
        // The Host keeps a timeline under the run id the engine gave (Timeline.runId), which the
        // history record carries as its own runId; a record without one has only its id to offer.
        const engineRunId = runRecord && runRecord.runId ? runRecord.runId : runView;
        const timeline = useResource((signal) => api.timeline(engineRunId, signal), { enabled: live && runView !== null, key: runView });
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
        // While the open timeline's run is still going, refresh it every two seconds.
        const timelineRunning = live && runView !== null && Boolean(timeline.data) && timeline.data.status === 'running';
        useInterval(timelineRunning && visible ? TIMELINE_POLL_MS : null, timeline.retry);

        const notify = useCallback((tone, text) => setNotice({ tone, text, id: Date.now() + Math.random() }), []);
        useEffect(() => {
          if (!notice || notice.tone !== 'success') return undefined;
          const id = setTimeout(() => setNotice(null), NOTICE_MS);
          return () => clearTimeout(id);
        }, [notice]);

        const select = (item, trigger) => {
          rowRef.current = trigger || null;
          setActionError(null);
          setRunView(null);
          setMetaEditing(false);
          setMetaFailure(null);
          setMetaWarnings(EMPTY);
          setSelected({ name: item.name, scope: scopeOf(item) });
        };
        // A run-history row opens that run's timeline in the detail area; `back` returns to the workflow.
        const runRowRef = useRef(null);
        const openRun = (run, trigger) => {
          runRowRef.current = trigger || null;
          setRunView(run.id);
        };
        const closeRun = () => {
          setRunView(null);
          const row = runRowRef.current;
          runRowRef.current = null;
          if (row && row.isConnected) row.focus();
        };
        const closeDetail = () => {
          const row = rowRef.current;
          setSelected(null);
          setRunView(null);
          setActionError(null);
          setMetaEditing(false);
          setMetaFailure(null);
          setMetaWarnings(EMPTY);
          rowRef.current = null;
          runRowRef.current = null;
          if (row && row.isConnected) row.focus();
          else if (headingRef.current) headingRef.current.focus();
        };
        const onPageKeyDown = (event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || dialog || !selected) return;
          event.preventDefault();
          event.stopPropagation();
          // Escape in the editor leaves it first (a dirty editor swallows the key itself); the
          // second one closes the detail.
          if (metaEditing) { setMetaEditing(false); setMetaFailure(null); setMetaWarnings(EMPTY); return; }
          if (runView !== null) closeRun();
          else closeDetail();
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
          // The approval fallback (CONTRACT §4 run): { ok, handoff, sessionId } names no run
          // of its own; the Agent of that session runs it. Same jump, another notice.
          notify('success', t(result && result.handoff ? 'run.handoff' : 'notice.started'));
          await jumpTo(result ? result.sessionId : undefined);
        };
        const handleCreateSubmit = async (brief) => {
          const result = await api.create(cwd, brief);
          if (!mounted.current) return;
          setDialog(null);
          notify('success', t('notice.createStarted'));
          await jumpTo(result ? result.sessionId : undefined);
        };
        // ---- CONTRACT §9.4: 再次运行, 在对话里修订, 复制路径, the metadata editor ---------------
        // `preset` is the recorded run's args: the run dialog prefills from them, and adds a
        // string field for any name the file no longer declares. No record -> the plain form.
        const rerun = (run, trigger) => setDialog({ type: 'run', preset: run && run.args && typeof run.args === 'object' ? run.args : null, trigger: trigger || null });
        const rerunLatest = (trigger) => {
          const latest = runs.data && Array.isArray(runs.data.items) ? runs.data.items[0] : null; // newest first
          rerun(latest || {}, trigger);
        };
        const revise = (trigger) => setDialog({ type: 'revise', trigger: trigger || null });
        const handleReviseSubmit = async (text) => {
          const workflow = selectedItem || selected;
          const result = await api.create(cwd, reviseBrief({ name: selected.name, path: workflow.path, scope: selected.scope }, text));
          if (!mounted.current) return;
          setDialog(null);
          notify('success', t('notice.createStarted'));
          await jumpTo(result ? result.sessionId : undefined);
        };
        const leaveMetaEdit = () => { setMetaEditing(false); setMetaFailure(null); setMetaWarnings(EMPTY); };
        const toggleMetaEdit = () => {
          if (metaBusy) return;
          setMetaEditing((value) => !value);
          setMetaFailure(null);
        };
        // 放弃更改 keeps the editor open and gives it a fresh draft from the file.
        const discardMeta = () => {
          if (metaBusy) return;
          setMetaFailure(null);
          setMetaWarnings(EMPTY);
          setMetaEpoch((value) => value + 1);
        };
        // `meta.args` is always sent: an omitted `args` would keep the file's table (CONTRACT §9.1).
        const handleMetaSubmit = async (meta) => {
          if (metaBusy) return;
          setMetaBusy(true);
          setMetaFailure(null);
          let result = null;
          try {
            result = await api.updateMeta(cwd, selected.name, selected.scope, meta);
          } catch (error) {
            if (mounted.current) setMetaFailure(error);
            return;
          } finally {
            if (mounted.current) setMetaBusy(false);
          }
          if (!mounted.current) return;
          setMetaEditing(false);
          // The Host drops a default that does not fit its type and says so in `warnings`.
          setMetaWarnings(result && Array.isArray(result.warnings) ? result.warnings.filter((text) => typeof text === 'string' && text) : EMPTY);
          notify('success', t('action.saveMeta.done'));
          detail.retry(); // the header just written, read back
          list.retry(); // the list line shows the description
        };
        const copyPath = async () => {
          const path = selectedItem ? selectedItem.path : '';
          const ok = path ? await copyText(path) : false;
          if (!mounted.current) return;
          notify(ok ? 'success' : 'error', t(ok ? 'detail.pathCopied' : 'detail.copyPathFailed'));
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
          filter, setFilter, query, setQuery, selected, runView, dialog, setDialog, notice, setNotice, pickProject: setPickedPath,
          promoteBusy, deleteBusy, actionError, list, detail, runs, timeline, runRecord, rows, items,
          select, openRun, closeRun, closeDetail, onPageKeyDown, onListKeyDown, newWorkflow,
          handleRunSubmit, handleCreateSubmit, handleDelete, handlePromote, handleOpenRun,
          metaEditing, metaBusy, metaFailure, metaWarnings, metaEpoch, toggleMetaEdit, discardMeta, handleMetaSubmit, copyPath,
          rerun, rerunLatest, revise, handleReviseSubmit,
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
          onOpenRun: c.handleOpenRun, onSelectRun: c.openRun, openRunId: c.runView, onClose: c.closeDetail, onKeyDown: c.onPageKeyDown,
          onRun: (event) => c.setDialog({ type: 'run', trigger: event.currentTarget }),
          // The detail button passes no run: the newest record prefills. The history rows pass theirs.
          onRerun: (run, trigger) => (run ? c.rerun(run, trigger) : c.rerunLatest(trigger)),
          onRevise: (trigger) => c.revise(trigger),
          onEdit: c.toggleMetaEdit, editing: c.metaEditing, metaBusy: c.metaBusy, metaFailure: c.metaFailure, metaWarnings: c.metaWarnings, metaEpoch: c.metaEpoch, onMetaSubmit: c.handleMetaSubmit, onMetaDiscard: c.discardMeta,
          onCopyPath: c.copyPath,
          onPromote: c.handlePromote, promoteBusy: c.promoteBusy, actionError: c.actionError,
          onDelete: (event) => c.setDialog({ type: 'delete', trigger: event.currentTarget }),
        });
      }

      // The detail area: the run's timeline while one is open, else the selected workflow.
      function DetailFor({ c }) {
        if (!c.selected) return null;
        if (c.runView === null) return h(DetailPaneFor, { c });
        return h(RunTimeline, {
          key: 'run:' + c.runView,
          t: c.t, locale: c.locale, now: c.now, run: c.runRecord, timeline: c.timeline, canOpen: c.canOpen,
          onOpenSession: c.handleOpenRun, onClose: c.closeRun, onKeyDown: c.onPageKeyDown,
        });
      }

      function Dialogs({ c }) {
        const { t, dialog, selectedItem } = c;
        const returnFocusTo = () => dialog && dialog.trigger; // the control that opened the dialog
        if (dialog && dialog.type === 'run' && selectedItem) {
          return h(RunDialog, { t, workflow: selectedItem, preset: dialog.preset, onSubmit: c.handleRunSubmit, onClose: () => c.setDialog(null), returnFocusTo });
        }
        if (dialog && dialog.type === 'create') {
          return h(CreateDialog, { t, onSubmit: c.handleCreateSubmit, onClose: () => c.setDialog(null), returnFocusTo });
        }
        if (dialog && dialog.type === 'revise' && selectedItem) {
          return h(ReviseDialog, { t, workflow: selectedItem, onSubmit: c.handleReviseSubmit, onClose: () => c.setDialog(null), returnFocusTo });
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
          c.selected ? h(DetailFor, { c }) : null,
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
            // A dialog left open on this panel does not come back with it.
            c.setDialog(null);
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
              // A Tasks-page re-render that rebuilds the heading, the content column, the page
              // root or what holds it drops a slot: put it back as soon as that happens.
              observer = new MutationObserver(() => { if (!stopped) attempt(); });
              for (const node of [found.section.parentNode, found.section, found.row, found.content]) {
                if (node) observer.observe(node, { childList: true });
              }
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
          if (c.selected) children.push(ReactDOM.createPortal(h(DetailFor, { c }), slots.detail));
          children.push(h(Dialogs, { c }));
        }
        return h(React.Fragment, null, ...children);
      }

      // @@card-section@@
      // ------------------------------------------------------------------
      // Workflow run card (docs/CONTRACT.md §6.1): the conversation timeline's keyed
      // `workflow-run` node, drawn after ZCode's workflow instance panel. A status header and a
      // horizontal track of phase columns: the node on top, the subagents of that phase stacked
      // right under it. The node carries the durable facts (name, status, phases, members); the
      // Host's in-memory timeline adds phases that were only declared, start and end times, and
      // the script's log() output.
      // ------------------------------------------------------------------
      const CARD_SLOT = 'conversation.chat.node';
      const CARD_KEY = 'workflow-run';
      // Keyed slots elect the entry with the numerically smallest priority; the official node
      // registers with the default 0, so -1 takes its seat (the way dsh-zui takes turn-trigger)
      const CARD_PRIORITY = -1;
      const CARD_POLL_MS = TIMELINE_POLL_MS; // timeline refresh while the run is live
      const CARD_TICK_MS = 1000; // running durations re-read the clock this often
      const CARD_ENDING = new Set(['completed', 'failed', 'cancelled']);
      // The states that show the figure row under the header (CONTRACT §9.4): the ended ones and a
      // run the Host lost at a fork boundary. Only a completed or failed run can be run again.
      const CARD_FIGURE = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
      const CARD_AGAIN = new Set(['completed', 'failed']);
      const CARD_JUMP_MS = 250; // lets the "started" note paint before the session opens
      const CARD_NOTICE_MS = 5000; // notes that need no answer dismiss themselves
      const CARD_DASH = '\u2014';
      const CARD_EMPTY = {};
      const CARD_STATUS_KEY = {
        running: 'card.status.running',
        completed: 'card.status.completed',
        failed: 'card.status.failed',
        cancelled: 'card.status.stopped',
        interrupted: 'card.status.interrupted',
        pending: 'card.status.pending',
        stopped: 'card.status.stopped',
      };
      // Avatar colours: nine Host theme tokens (see .dwf-rc-avatar[data-tone] in CARD_CSS). Each
      // subagent takes the next one in the order of first appearance, so it keeps its colour in
      // every phase it shows up in. No red or error tone: a colour never reads as a status.
      const CARD_TONES = 9;
      const CARD_PINNED = 5; // the chips a crowded phase keeps in view
      const CARD_FOLD_FROM = 7; // a phase with more than six chips keeps five and folds the rest away
      const CARD_STEP = 192; // one column of the track: 168 wide, 24 apart

      

      // ---- facts of one run ----------------------------------------------------------------

      const cardText = (value) => (typeof value === 'string' ? value : '');

      // The engine's run id: the node's `id` (String(runId) in workflow-definition.ts), else its key.
      function cardRunId(node) {
        if (!node || typeof node !== 'object') return '';
        if (typeof node.id === 'string' && node.id) return node.id;
        return typeof node.key === 'string' ? node.key : '';
      }

      // The status of a phase from its members; a phase without members follows the run.
      function cardPhaseStatus(members, run, isLast, closed) {
        if (members.some((member) => member.status === 'failed')) return 'failed';
        if (members.some((member) => member.status === 'running')) return 'running';
        if (members.some((member) => member.status === 'cancelled' || member.status === 'interrupted')) return 'stopped';
        if (members.length) return 'completed';
        if (run.status === 'running') return closed ? 'completed' : 'pending';
        if (run.status === 'completed' || !isLast) return 'completed';
        return run.status === 'failed' ? 'failed' : 'stopped';
      }

      function cardPhases(nodePhases, timelinePhases, looseAgents, run) {
        const entries = new Map();
        const bucket = (title) => {
          const id = title === null ? null : 'p:' + title;
          let entry = entries.get(id);
          if (!entry) {
            entry = { key: title === null ? '\u0000' : id, title, startedAt: '', endedAt: '', members: new Map() };
            entries.set(id, entry);
          }
          return entry;
        };
        // A member seen by both sources: the node's status is the durable one (it alone knows
        // `interrupted`), except that a member the Host saw settle is settled even before the
        // Session log catches up; a label or child id one of them lacks comes from the other.
        const put = (entry, member) => {
          const prev = entry.members.get(member.seq);
          if (!prev) {
            entry.members.set(member.seq, { ...member });
            return;
          }
          const settled = prev.status !== 'running' && member.status === 'running';
          entry.members.set(member.seq, { ...prev, ...member, status: settled ? prev.status : member.status, label: member.label || prev.label, childId: member.childId || prev.childId });
        };
        const fromTimeline = (agent) => ({
          seq: agent.seq,
          label: cardText(agent.label),
          childId: cardText(agent.childId),
          status: agent.status,
          startedAt: cardText(agent.startedAt),
          endedAt: cardText(agent.endedAt),
          detail: cardText(agent.detail),
        });
        for (const phase of timelinePhases) {
          if (!phase || typeof phase !== 'object') continue;
          const entry = bucket(cardText(phase.title));
          entry.startedAt = entry.startedAt || cardText(phase.startedAt);
          entry.endedAt = entry.endedAt || cardText(phase.endedAt);
          for (const agent of Array.isArray(phase.agents) ? phase.agents : []) put(entry, fromTimeline(agent));
        }
        if (looseAgents.length) {
          const loose = bucket(null);
          for (const agent of looseAgents) put(loose, fromTimeline(agent));
        }
        for (const phase of nodePhases) {
          if (!phase || typeof phase !== 'object') continue;
          const entry = bucket(phase.phase === null || phase.phase === undefined ? null : String(phase.phase));
          for (const member of Array.isArray(phase.members) ? phase.members : []) {
            put(entry, { seq: member.seq, label: cardText(member.label), childId: cardText(member.childId), status: member.status });
          }
        }
        const kept = [...entries.values()].filter((entry) => entry.title !== null || entry.members.size > 0);
        return kept.map((entry, index) => {
          const members = [...entry.members.values()].sort((left, right) => Number(left.seq) - Number(right.seq));
          return {
            key: entry.key,
            title: entry.title,
            startedAt: entry.startedAt,
            endedAt: entry.endedAt,
            members,
            total: members.length,
            settled: members.filter((member) => member.status !== 'running').length,
            status: cardPhaseStatus(members, run, index === kept.length - 1, Boolean(entry.endedAt)),
          };
        });
      }

      // One run as the card shows it: the node's facts, completed by the timeline when the Host
      // still has it (it lives in memory, so most old runs answer not_found and stand alone).
      function cardRun(data, live) {
        const has = Boolean(live) && typeof live === 'object';
        const nodeStatus = data && CARD_STATUS_KEY[data.status] ? data.status : 'running';
        // The Host hears the engine before the Session log reaches the browser: an ended timeline wins.
        const status = has && CARD_ENDING.has(live.status) ? live.status : nodeStatus;
        const run = {
          status,
          name: cardText(data && data.name) || (has ? cardText(live.name) : ''),
          startedAt: has ? cardText(live.startedAt) : '',
          endedAt: has ? cardText(live.endedAt) : '',
          log: has && Array.isArray(live.log) ? live.log.filter((line) => line && typeof line.message === 'string') : [],
        };
        run.phases = cardPhases(
          data && Array.isArray(data.phases) ? data.phases : [],
          has && Array.isArray(live.phases) ? live.phases : [],
          has && Array.isArray(live.agents) ? live.agents : [],
          run,
        );
        // One colour and one count per subagent (CONTRACT §6.1): a subagent is known by its child
        // session id, else by its label, and takes the next colour of the palette in the order of
        // first appearance. The header counts the distinct ones, and how many of those run now.
        const tones = new Map();
        const running = new Set();
        let order = 0;
        for (const phase of run.phases) {
          for (const member of phase.members) {
            const key = cardMemberKey(member);
            const byLabel = member.childId && member.label ? 'l:' + member.label : '';
            if (!tones.has(key)) {
              // Seen by its label before its id showed up: that is the same subagent.
              if (byLabel && tones.has(byLabel)) tones.set(key, tones.get(byLabel));
              else {
                tones.set(key, order % CARD_TONES);
                order += 1;
              }
            }
            if (byLabel && !tones.has(byLabel)) tones.set(byLabel, tones.get(key));
            if (member.status === 'running') running.add(key);
          }
        }
        run.tones = tones;
        run.agents = order;
        run.working = running.size;
        return run;
      }

      const cardPhaseLabel = (phase, t) => (phase.title === null ? t('card.phase.unassigned') : phase.title === '' ? t('card.phase.empty') : phase.title);
      const cardStatusLabel = (status, t) => t(CARD_STATUS_KEY[status] || 'card.status.running');
      const cardProjections = (sessions) => (sessions && typeof sessions.projectionsBySession === 'object' && sessions.projectionsBySession !== null ? sessions.projectionsBySession : CARD_EMPTY);
      // The Session's own folder, from the Session list: the fallback for the owner prop `cwd`.
      const cardSessionCwd = (sessions, sessionId) => (sessions && sessions.byId && sessions.byId[sessionId] ? cardText(sessions.byId[sessionId].cwd) : '');

      // "N phases · M subagents", or while some run: "N phases · M subagents working" (M distinct).
      function cardCounts(run, t) {
        const phases = run.phases.length === 1 ? t('card.count.phaseOne') : t('card.count.phases', { count: run.phases.length });
        const working = run.working > 0;
        const count = working ? run.working : run.agents;
        const agents = working
          ? (count === 1 ? t('card.count.workingOne') : t('card.count.working', { count }))
          : (count === 1 ? t('card.count.agentOne') : t('card.count.agents', { count }));
        return phases + ' \u00b7 ' + agents;
      }

      // What makes a subagent the same one across phases: its child session id, else its label,
      // else (an unnamed one without a session yet) its seq.
      function cardMemberKey(member) {
        if (!member || typeof member !== 'object') return '';
        if (member.childId) return 'c:' + member.childId;
        if (member.label) return 'l:' + member.label;
        return 's:' + String(member.seq);
      }

      // The colour of a subagent in a run: its tone index of .dwf-rc-avatar[data-tone], from the
      // run's own order of first appearance (see cardRun); the first colour when the run does not know it.
      function cardAvatar(run, member) {
        const tone = run && run.tones instanceof Map ? run.tones.get(cardMemberKey(member)) : undefined;
        return Number.isInteger(tone) ? tone % CARD_TONES : 0;
      }

      // Stop-watch text: m:ss, or h:mm:ss from an hour up.
      function cardDuration(ms) {
        const total = Math.max(0, Math.floor(ms / 1000));
        const pad = (value) => (value < 10 ? '0' : '') + value;
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        return hours ? hours + ':' + pad(minutes) + ':' + pad(total % 60) : minutes + ':' + pad(total % 60);
      }

      // The duration of a finished run, ZCode's figure style: seconds under a minute, minutes and
      // seconds under an hour, hours and minutes from there ("4m 12s").
      function cardSpan(ms) {
        if (!Number.isFinite(ms) || ms < 0) return '';
        const total = Math.round(ms / 1000);
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const seconds = total % 60;
        if (hours) return hours + 'h ' + minutes + 'm';
        if (minutes) return minutes + 'm ' + seconds + 's';
        return seconds + 's';
      }

      // The figure row of an ended run (CONTRACT §9.4): duration, distinct subagents, phases. Every
      // number comes from the timeline-backed run; a field that is not known is the dash, never a
      // made-up zero. Without a timeline the row is all dashes: the node alone cannot say how many
      // phases the script declared or when the run ended.
      function cardFigures(run, hasTimeline) {
        const start = Date.parse(run.startedAt || '');
        const end = Date.parse(run.endedAt || '');
        const duration = hasTimeline && Number.isFinite(start) && Number.isFinite(end) ? cardSpan(end - start) : '';
        const known = Boolean(hasTimeline);
        return {
          duration: duration || CARD_DASH,
          agents: known ? String(run.agents) : CARD_DASH,
          phases: known ? String(run.phases.length) : CARD_DASH,
        };
      }

      // This run's record among the saved runs of its name: by the engine's runId, else by the
      // record's own id (what POST /stop accepts too). null when no record is this run.
      function cardRecord(items, runId) {
        if (!runId || !Array.isArray(items)) return null;
        return items.find((item) => item && typeof item === 'object' && (String(item.runId) === runId || String(item.id) === runId)) || null;
      }

      const cardClocks = new Map();
      function cardClock(iso, lang) {
        const ms = Date.parse(iso);
        if (!Number.isFinite(ms)) return '';
        let formatter = cardClocks.get(lang);
        if (!formatter) {
          formatter = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
          cardClocks.set(lang, formatter);
        }
        return formatter.format(new Date(ms));
      }

      // ---- glyphs and small parts ----------------------------------------------------------

      const CARD_GLYPH = {
        chevron: (props) => glyph(props, h('path', { d: 'M4 6l4 4 4-4' })),
        check: (props) => glyph(props, h('path', { d: 'M3.5 8.5l3 3 6-7' })),
        cross: (props) => glyph(props, h('path', { d: 'M5 5l6 6M11 5l-6 6' })),
        stop: (props) => glyph(props, h('rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.5, fill: 'currentColor', stroke: 'none' })),
        close: (props) => glyph(props, h('path', { d: 'M4 4l8 8M12 4l-8 8' })),
        open: (props) => glyph(props, h('path', { d: 'M6.5 3.5h-3v9h9v-3' }), h('path', { d: 'M9.5 2.5h4v4M13.5 2.5l-6 6' })),
        script: (props) => glyph(props, h('path', { d: 'M4.5 2.5h5.5l2.5 2.5v8a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5z' }), h('path', { d: 'M6 8.5h4M6 10.5h4' })),
        // The arrow that stands for "this opens something".
        go: (props) => glyph(props, h('path', { d: 'M5.5 10.5l5-5' }), h('path', { d: 'M6.5 5.5h4v4' })),
        // Run again: the play mark of the page's Run button.
        play: (props) => glyph(props, h('path', { d: 'M5.5 3.5v9l7-4.5z', fill: 'currentColor', stroke: 'none' })),
        pencil: (props) => glyph(props, h('path', { d: 'M9.5 3.5l3 3M3 13l.75-3.25 7-7a1.06 1.06 0 0 1 1.5 0l1 1a1.06 1.06 0 0 1 0 1.5l-7 7z' })),
      };

      // The mark of a status, at the caller's colour (running spins).
      function cardStateIcon(status) {
        if (status === 'completed') return CARD_GLYPH.check({});
        if (status === 'failed') return CARD_GLYPH.cross({});
        if (status === 'cancelled' || status === 'interrupted' || status === 'stopped') return CARD_GLYPH.stop({});
        if (status === 'running') return h('span', { className: 'dwf-spinner dwf-rc-spinner', 'aria-hidden': true });
        return null;
      }

      const cardIsFailed = (status) => status === 'failed' || status === 'cancelled' || status === 'interrupted' || status === 'stopped';

      // The mark at the tail of a chip: a spinner while the subagent runs, a red cross once it
      // failed or was stopped, nothing once it completed (its avatar wears the green badge then).
      function cardTailMark(status) {
        if (status === 'running') return h('span', { className: 'dwf-spinner dwf-rc-spinner', 'aria-hidden': true });
        if (cardIsFailed(status)) return CARD_GLYPH.cross({ width: 10, height: 10, strokeWidth: 2 });
        return null;
      }

      // The avatar of a subagent: its colour from the run, two eyes that follow its status (a
      // blink while it runs, crosses once it failed), and a green badge once it completed.
      function CardAvatar({ member, run, mini }) {
        return h('span', {
          className: mini ? 'dwf-rc-avatar dwf-rc-avatar--mini' : 'dwf-rc-avatar',
          'data-tone': cardAvatar(run, member), 'data-face': cardIsFailed(member.status) ? 'failed' : member.status, 'aria-hidden': true,
        },
          h('span', { className: 'dwf-rc-eye' }),
          h('span', { className: 'dwf-rc-eye' }),
          member.status === 'completed' ? h('span', { className: 'dwf-rc-badge' }, CARD_GLYPH.check({ width: 7, height: 7, strokeWidth: 2.5 })) : null);
      }

      function cardFacts(pairs) {
        const rows = [];
        for (const [label, value] of pairs) {
          if (!value) continue;
          rows.push(h('dt', { key: 'l' + rows.length }, label), h('dd', { key: 'v' + rows.length }, value));
        }
        return rows.length ? h('dl', { className: 'dwf-rc-facts' }, rows) : null;
      }

      // ---- the track: one column per phase, its chips right under its node -------------------

      // Smooth, unless the user asked the system for less motion.
      function cardMotion() {
        return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      }

      // Scrolls the track by `left` pixels (a column for the arrow keys). Never throws: an engine
      // without element scrolling keeps its place.
      function cardScrollBy(track, left) {
        if (!track) return;
        try {
          if (typeof track.scrollBy === 'function') track.scrollBy({ left, behavior: cardMotion() });
          else track.scrollLeft += left;
        } catch (error) { /* nothing to scroll */ }
      }

      // Brings one column of the track into view when it is not there; the page itself never moves.
      function cardReveal(track, column) {
        const box = track.getBoundingClientRect();
        const rect = column.getBoundingClientRect();
        const left = rect.left - box.left + track.scrollLeft;
        const right = left + rect.width;
        const view = track.scrollLeft + track.clientWidth;
        if (left >= track.scrollLeft && right <= view) return;
        try {
          track.scrollTo({ left: Math.max(0, right > view ? right - track.clientWidth : left), behavior: cardMotion() });
        } catch (error) { /* nothing to scroll */ }
      }

      // The chips a crowded phase keeps in view: running first, then failed, then stopped, the rest
      // in their own order (CONTRACT §6.1).
      const CARD_RANK = { running: 0, failed: 1, cancelled: 2, interrupted: 2, stopped: 2 };
      function cardPinned(members) {
        return members
          .map((member, index) => ({ member, index, rank: member.status in CARD_RANK ? CARD_RANK[member.status] : 3 }))
          .sort((left, right) => left.rank - right.rank || left.index - right.index)
          .slice(0, CARD_PINNED)
          .map((item) => item.member);
      }

      function AgentChip({ member, run, selected, stopping, canStop, onPick, onStop, t }) {
        const name = member.label || t('card.agent.unnamed');
        const state = cardStatusLabel(member.status, t);
        // Stop is offered in the tail, while the chip is hovered, for a running subagent with a
        // session to interrupt: it never shares the tail with the red cross of a settled chip.
        const stoppable = Boolean(canStop && member.status === 'running' && member.childId);
        return h('span', { className: 'dwf-rc-chip-wrap', 'data-status': member.status, 'data-selected': selected ? '' : undefined, 'data-stoppable': stoppable ? '' : undefined },
          h('button', { type: 'button', className: 'dwf-rc-chip', 'aria-pressed': selected, title: name + ' \u00b7 ' + state, onClick: onPick },
            h(CardAvatar, { member, run }),
            h('span', { className: 'dwf-rc-chip-name' }, name),
            h('span', { className: 'dwf-rc-tail' },
              h('span', { className: 'dwf-rc-chip-state' }, cardTailMark(member.status)),
              h('span', { className: 'dwf-rc-chip-go' }, CARD_GLYPH.go({ width: 12, height: 12 })))),
          stoppable
            ? h('button', {
              type: 'button', className: 'dwf-rc-stop', 'aria-busy': stopping, disabled: stopping,
              'aria-label': t('card.agent.stopFor', { name }), title: t('card.agent.stop'), onClick: onStop,
            }, CARD_GLYPH.stop({ width: 10, height: 10 }))
            : null);
      }

      // The chips a phase folded away: the first three of them stacked face over face, and how
      // many there are. One click unfolds the whole phase in place.
      function MoreRow({ members, run, onUnfold, t }) {
        const faces = members.slice(0, 3).reverse();
        return h('button', { type: 'button', className: 'dwf-rc-more', onClick: onUnfold },
          h('span', { className: 'dwf-rc-more-faces' }, faces.map((member) => h(CardAvatar, { key: member.seq, member, run, mini: true }))),
          h('span', null, t(members.length === 1 ? 'card.more.one' : 'card.more.other', { count: members.length })));
      }

      function PhaseTrack({ run, open, panel, stopping, canStop, unfolded, onUnfold, onPick, onStop, t, trackRef, fade, onScroll, onKeyDown }) {
        const rows = [];
        const started = (phase) => phase.status !== 'pending';
        run.phases.forEach((phase, index) => {
          // The line between two nodes: deeper once both ends have started, flowing amber into
          // the node that runs now.
          if (index) {
            rows.push(h('span', {
              key: 'link' + index, className: 'dwf-rc-link', 'aria-hidden': true,
              'data-deep': started(run.phases[index - 1]) && started(phase) ? '' : undefined,
              'data-flow': phase.status === 'running' ? '' : undefined,
            }));
          }
          const members = phase.members;
          const folded = open && members.length >= CARD_FOLD_FROM && !unfolded.has(phase.key);
          const shown = folded ? cardPinned(members) : members;
          const label = cardPhaseLabel(phase, t);
          rows.push(h('div', { key: phase.key, className: 'dwf-rc-col', 'data-status': phase.status },
            // The node states its phase; it is no control.
            h('div', { className: 'dwf-rc-node', title: label },
              h('span', { className: 'dwf-rc-lamp', 'aria-hidden': true }),
              h('span', { className: 'dwf-rc-phase-name' }, label),
              phase.total ? h('span', { className: 'dwf-rc-phase-count' }, t('card.phase.progress', { settled: phase.settled, total: phase.total })) : null),
            open
              ? h('div', { className: 'dwf-rc-stack' },
                shown.map((member) => h(AgentChip, {
                  key: member.seq, member, run, t,
                  selected: panel === member.seq, stopping: stopping.has(member.seq), canStop,
                  onPick: () => onPick(member), onStop: () => onStop(member),
                })),
                folded ? h(MoreRow, {
                  key: 'more', run, t, onUnfold: () => onUnfold(phase.key),
                  members: members.filter((member) => !shown.includes(member)),
                }) : null)
              : null));
        });
        return h('div', {
          className: 'dwf-rc-track', role: 'group', 'aria-label': t('card.track.label'), tabIndex: 0,
          ref: trackRef, 'data-fade': fade || undefined, onScroll, onKeyDown,
        }, h('div', { className: 'dwf-rc-cols' }, rows));
      }

      function AgentPanel({ member, run, phase, now, lang, canOpen, canStop, stopping, openError, onOpen, onStop, onClose, t }) {
        const name = member.label || t('card.agent.unnamed');
        const start = Date.parse(member.startedAt || '');
        const end = Date.parse(member.endedAt || '');
        const duration = Number.isFinite(start)
          ? cardDuration((member.status === 'running' || !Number.isFinite(end) ? now : end) - start)
          : '';
        return h('div', { className: 'dwf-rc-panel', role: 'region', 'aria-label': t('card.agent.detailFor', { name }) },
          h('div', { className: 'dwf-rc-panel-head' },
            h(CardAvatar, { member, run }),
            h('span', { className: 'dwf-rc-panel-title' }, name),
            h('span', { className: 'dwf-rc-panel-state' }, cardStateIcon(member.status), cardStatusLabel(member.status, t)),
            h('button', { type: 'button', className: 'dwf-rc-panel-close', 'aria-label': t('card.close'), onClick: onClose }, CARD_GLYPH.close({ width: 12, height: 12 }))),
          cardFacts([
            [t('card.agent.phase'), phase ? cardPhaseLabel(phase, t) : t('card.phase.unassigned')],
            [t('card.agent.status'), cardStatusLabel(member.status, t)],
            [t('card.agent.started'), Number.isFinite(start) ? stamp(member.startedAt, lang) : ''],
            [t('card.agent.duration'), duration && member.status === 'running' ? t('card.agent.runningFor', { duration }) : duration],
            [t('card.agent.result'), member.detail || ''],
          ]),
          member.childId || (canStop && member.status === 'running') || openError
            ? h('div', { className: 'dwf-rc-actions' },
              member.childId && canOpen
                ? h('button', { type: 'button', className: 'dwf-btn dwf-btn--sm dwf-btn--outline', onClick: onOpen }, CARD_GLYPH.open({ width: 12, height: 12 }), t('card.agent.open'))
                : null,
              member.childId && !canOpen ? h('span', { className: 'dwf-rc-note' }, t('card.agent.session', { id: member.childId })) : null,
              canStop && member.status === 'running' && member.childId
                ? h('button', {
                  type: 'button', className: 'dwf-btn dwf-btn--sm dwf-btn--outline', 'aria-busy': stopping, disabled: stopping, onClick: onStop,
                }, CARD_GLYPH.stop({ width: 12, height: 12 }), stopping ? t('card.agent.stopping') : t('card.agent.stop'))
                : null,
              openError ? h('span', { className: 'dwf-rc-alert', role: 'alert' }, openError) : null)
            : null);
      }

      // The run's log() lines, with the saved workflow's source when its name still resolves. The
      // read of the saved workflow is the card's (`source`): the ended-run actions share it.
      function ScriptPanel({ run, timeline, source, now, t, getLang, onClose }) {
        const name = run.name;
        const [showSource, setShowSource] = useState(false);
        const lang = getLang();
        const missing = timeline.status === 'error' && !timeline.data;
        const notFound = missing && timeline.error && timeline.error.code === 'not_found';
        const script = source.status === 'ready' && source.data && typeof source.data.script === 'string' ? source.data.script : '';
        const start = Date.parse(run.startedAt || '');
        const end = Date.parse(run.endedAt || '');
        return h('div', { className: 'dwf-rc-panel', role: 'region', 'aria-label': t('card.script.log') },
          h('div', { className: 'dwf-rc-panel-head' },
            h('span', { className: 'dwf-rc-panel-icon' }, CARD_GLYPH.script({})),
            h('span', { className: 'dwf-rc-panel-title' }, t('card.script.log')),
            h('button', { type: 'button', className: 'dwf-rc-panel-close', 'aria-label': t('card.close'), onClick: onClose }, CARD_GLYPH.close({ width: 12, height: 12 }))),
          cardFacts([
            [t('card.run.started'), Number.isFinite(start) ? stamp(run.startedAt, lang) : ''],
            [t('card.run.duration'), Number.isFinite(start)
              ? (run.status === 'running' ? t('card.agent.runningFor', { duration: cardDuration(now - start) }) : cardDuration((Number.isFinite(end) ? end : now) - start))
              : ''],
          ]),
          missing && !notFound
            ? h('p', { className: 'dwf-rc-error', role: 'alert' },
              t('card.script.failed', { message: errorText(timeline.error, t) }),
              h('button', { type: 'button', className: 'dwf-btn dwf-btn--sm dwf-btn--ghost', onClick: timeline.retry }, t('card.retry')))
            : null,
          notFound ? h('p', { className: 'dwf-rc-note' }, t('card.script.noTimeline')) : null,
          !missing && !run.log.length
            ? h('p', { className: 'dwf-rc-note' }, timeline.status === 'loading' ? h('span', { className: 'dwf-spinner', 'aria-hidden': true }) : t('card.script.logEmpty'))
            : null,
          run.log.length
            ? h('ol', { className: 'dwf-rc-log' }, run.log.map((line, index) => h('li', { key: index }, h('span', { className: 'dwf-rc-log-time' }, cardClock(line.t, lang)), line.message)))
            : null,
          script
            ? h(React.Fragment, { key: 'source' },
              h('div', { className: 'dwf-rc-source-head' },
                h('span', { className: 'dwf-rc-panel-title' }, t('card.script.for', { name })),
                h('span', null, t('card.script.lines', { count: script.split('\n').length })),
                h('button', { type: 'button', className: 'dwf-btn dwf-btn--sm dwf-btn--ghost', 'aria-expanded': showSource, onClick: () => setShowSource((value) => !value) }, showSource ? t('card.script.hide') : t('card.script.show'))),
              showSource ? h('pre', { className: 'dwf-rc-source', 'aria-label': t('card.script.source') }, script) : null)
            : null,
          source.status === 'error' && !(source.error && source.error.code === 'not_found')
            ? h('p', { className: 'dwf-rc-error', role: 'alert' },
              t('card.script.sourceFailed', { message: errorText(source.error, t) }),
              h('button', { type: 'button', className: 'dwf-btn dwf-btn--sm dwf-btn--ghost', onClick: source.retry }, t('card.retry')))
            : null);
      }

      function WorkflowRunCard(props) {
        const node = props.node;
        const data = node && typeof node === 'object' && node.data && typeof node.data === 'object' ? node.data : null;
        if (!data) return null;
        // One state per run: a node that turns into another run remounts.
        return h(RunCardBody, { ...props, key: cardRunId(node) || node.key || 'run' });
      }

      function RunCardBody(props) {
        const { node, sessionId, t, memory, stopState, stopSubagent, openSession, getLang } = props;
        const data = node.data;
        const runId = cardRunId(node);
        const useSessions = typeof props.useSessions === 'function' ? props.useSessions : null;
        const projections = useSessions ? useSessions(cardProjections) : CARD_EMPTY;
        // The saved workflow is read for the Session's folder: the owner prop `cwd` when the Chat
        // flow passes it, else what the Session list knows about this Session.
        const sessionCwd = useSessions ? useSessions((sessions) => cardSessionCwd(sessions, sessionId)) : '';
        const canStop = stopState ? Boolean(React.useSyncExternalStore(stopState.subscribe, stopState.getSnapshot)) : false;
        // The Host's timeline for this run: node facts alone while it loads, or for good after a 404.
        const timeline = useResource((signal) => api.timeline(runId, signal), { enabled: Boolean(runId), key: runId });
        const live = timeline.data && typeof timeline.data === 'object' ? timeline.data : null;
        const run = useMemo(() => cardRun(data, live), [data, live]);
        const running = run.status === 'running';
        const visible = useDocumentVisible();
        const now = useTick(running ? CARD_TICK_MS : null);
        const lang = typeof getLang === 'function' ? getLang() : 'en';
        const bodyId = React.useId();
        // Every two seconds while the run is live, and once more whenever its status changes. A run
        // the Host keeps no timeline for answers not_found (the model started it itself): it is not
        // polled; only a change of the node's own status makes the card look again.
        const notFound = timeline.status === 'error' && Boolean(timeline.error) && timeline.error.code === 'not_found';
        const missing = useRef(false); // stays on across the reload a status change asks for, until a timeline arrives
        if (notFound) missing.current = true;
        else if (timeline.status === 'ready') missing.current = false;
        const retry = timeline.retry;
        const statusSeen = useRef(run.status);
        useEffect(() => {
          if (statusSeen.current === run.status) return;
          statusSeen.current = run.status;
          retry();
        }, [run.status, retry]);
        useInterval(running && visible && !missing.current ? CARD_POLL_MS : null, retry);

        // Expanded while running by default; afterwards the user's choice stands, and the choice
        // is remembered for this node in this Session across remounts (CONTRACT §6.1).
        const memoryKey = String(sessionId || '') + '\n' + runId;
        const [openState, setOpenState] = useState(() => memory.get(memoryKey) || { open: running, chosen: false });
        const toggleOpen = useCallback(() => {
          setOpenState((prev) => {
            const next = { open: !prev.open, chosen: true };
            memory.set(memoryKey, next);
            return next;
          });
        }, [memoryKey]);
        const [panel, setPanel] = useState(null); // null | 'script' | the seq of a member
        const pick = useCallback((value) => setPanel((prev) => (prev === value ? null : value)), []);

        // ---- stopping and opening --------------------------------------------------------
        const alive = useRef(true);
        useEffect(() => {
          alive.current = true;
          return () => { alive.current = false; };
        }, []);
        const [stopping, setStopping] = useState(() => new Set());
        const [stopErrors, setStopErrors] = useState(() => new Map());
        const [openError, setOpenError] = useState('');
        const members = useMemo(() => run.phases.flatMap((phase) => phase.members), [run.phases]);
        // A member that settles drops its pending stop and its failure message.
        useEffect(() => {
          const liveSeqs = new Set(members.filter((member) => member.status === 'running').map((member) => member.seq));
          setStopping((prev) => ([...prev].every((seq) => liveSeqs.has(seq)) ? prev : new Set([...prev].filter((seq) => liveSeqs.has(seq)))));
          setStopErrors((prev) => ([...prev.keys()].every((seq) => liveSeqs.has(seq)) ? prev : new Map([...prev].filter(([seq]) => liveSeqs.has(seq)))));
        }, [members]);
        const stop = useCallback(async (member) => {
          const seq = member.seq;
          setStopping((prev) => new Set(prev).add(seq));
          const attempt = async () => {
            try {
              return await stopSubagent(sessionId, member.childId);
            } catch (error) {
              return { ok: false, message: error && error.message ? error.message : '' };
            }
          };
          // CONTRACT §6.1: a stop that fails is retried once before it is reported.
          let result = await attempt();
          if (!result || result.ok !== true) result = await attempt();
          if (!alive.current) return;
          setStopping((prev) => { const next = new Set(prev); next.delete(seq); return next; });
          if (!result || result.ok !== true) {
            setStopErrors((prev) => new Map(prev).set(seq, (result && result.message) || t('card.agent.stopUnknown')));
          }
        }, [stopSubagent, sessionId, t]);
        const openChild = useCallback((member) => {
          if (typeof openSession !== 'function') return;
          // The official panel navigates with the child's subagent mode when the Session list knows it.
          const identity = projections[member.childId] && projections[member.childId].values && projections[member.childId].values.subagent;
          let result;
          try {
            result = openSession({ parentSessionId: sessionId, childSessionId: member.childId, mode: identity && typeof identity.mode === 'string' ? identity.mode : 'unknown' });
          } catch (error) {
            result = { ok: false, error };
          }
          setOpenError(result && result.ok ? '' : t('card.agent.openFailed', { message: result && result.error && result.error.message ? result.error.message : t('card.agent.stopUnknown') }));
        }, [openSession, projections, sessionId, t]);
        const dismissStopError = useCallback((seq) => setStopErrors((prev) => {
          if (!prev.has(seq)) return prev;
          const next = new Map(prev);
          next.delete(seq);
          return next;
        }), []);
        const closePanel = useCallback(() => { setPanel(null); setOpenError(''); }, []);
        // Opening a child session needs the workspace service; without it the card shows the id only.
        const canOpen = typeof openSession === 'function' && (typeof props.canOpenSession !== 'function' || props.canOpenSession() !== false);

        // ---- stopping the whole run, and running it again (CONTRACT §9.4) ------------------
        // The saved workflow of the run's name, read for the Session's folder once the card has a
        // reason to (the Script panel open, or a run that can be run again).
        const cwd = props.cwd || sessionCwd;
        const again = CARD_AGAIN.has(run.status);
        const canLoad = Boolean(cwd && run.name);
        const needsSource = again || panel === 'script';
        const source = useResource((signal) => api.get(cwd, run.name, undefined, signal), { enabled: canLoad && needsSource, key: canLoad ? cwd + '\n' + run.name : null });
        // This run's record, among the last fifty of its name: what 再次运行 prefills from.
        const records = useResource((signal) => api.runs(run.name, signal), { enabled: canLoad && again, key: canLoad ? 'runs\n' + run.name : null });
        const record = useMemo(() => {
          if (!again || records.status !== 'ready' || !records.data) return null;
          return cardRecord(records.data.items, runId);
        }, [again, records.status, records.data, runId]);
        // The two entries need the saved workflow to resolve and a record to be this run.
        const saved = source.status === 'ready' && source.data && typeof source.data === 'object' && cardText(source.data.name) ? source.data : null;
        const canAgain = Boolean(again && record && saved);
        const [dialog, setDialog] = useState(null); // null | 'run' | 'revise'
        const [dialogTrigger, setDialogTrigger] = useState(null);
        // A note under the header: a stop the Host could only partly do, a start, or a failure to open.
        const [runNote, setRunNote] = useState(null); // null | { tone: 'warn' | 'error' | 'ok', text }
        const [runStopping, setRunStopping] = useState(false);
        const stopAsked = useRef(false); // a stop the Host accepted: not offered again for this run
        useEffect(() => {
          if (!runNote || runNote.tone === 'error') return undefined;
          const timer = setTimeout(() => setRunNote(null), CARD_NOTICE_MS);
          return () => clearTimeout(timer);
        }, [runNote]);
        // A note belongs to the status it was raised in.
        const noteStatus = useRef(run.status);
        useEffect(() => {
          if (noteStatus.current === run.status) return;
          noteStatus.current = run.status;
          setRunNote(null);
        }, [run.status]);
        // Stop is offered while the run is live and the Host has a timeline for it (CONTRACT §9.4):
        // the first level, jobs.kill, needs no subagent, so a run that just started, sits between
        // phases, or never calls agent() can be stopped all the same. A run the Host lost the
        // timeline of (not_found) has nothing the route could act on.
        const runStoppable = running && !missing.current;
        const stopRun = useCallback(async () => {
          setRunStopping(true);
          let result = null;
          let failure = null;
          try {
            result = await api.stop(runId);
          } catch (error) {
            failure = error;
          }
          if (!alive.current) return;
          setRunStopping(false);
          if (failure || !result || result.ok !== true) {
            setRunNote({ tone: 'error', text: t('card.run.stopFailed', { message: failure ? errorText(failure, t) : t('card.agent.stopUnknown') }) });
            return;
          }
          stopAsked.current = true;
          // Best effort (CONTRACT §9.1): the engine settles the run; the poll shows it. A subagent
          // the Host could not interrupt is said here; so is a note from the Host (no subagent was
          // in flight, the job alone was killed).
          const note = cardText(result.note).trim();
          if (Array.isArray(result.failed) && result.failed.length) setRunNote({ tone: 'warn', text: t('card.run.stopPartial') });
          else if (note) setRunNote({ tone: 'ok', text: note });
          retry();
        }, [runId, retry, t]);
        // After a successful start the Host opened a Session: say so, then go there.
        const jumpTo = async (sessionId, text) => {
          setDialog(null);
          setDialogTrigger(null);
          setRunNote({ tone: 'ok', text });
          if (typeof sessionId !== 'string' || sessionId === '') return;
          await new Promise((resolve) => { setTimeout(resolve, CARD_JUMP_MS); });
          if (!alive.current) return;
          let opened = null;
          try {
            if (typeof openSession !== 'function') opened = { ok: false, reason: 'unavailable' };
          else opened = openSession(sessionId);
          } catch (error) {
            opened = { ok: false, error };
          }
          if (opened && opened.ok) return;
          const message = opened && opened.error && opened.error.message ? opened.error.message : sessionId;
          const unavailable = Boolean(opened) && opened.reason === 'unavailable';
          setRunNote({ tone: 'error', text: t(unavailable ? 'card.jump.unavailable' : 'card.jump.failed', unavailable ? { id: sessionId } : { message }) });
        };
        const handleRerunSubmit = async (args) => {
          const result = await api.run(cardText(record.cwd) || cwd, saved.name, args, saved.shadowed ? 'global' : undefined);
          if (!alive.current) return;
          await jumpTo(result ? result.sessionId : undefined, t(result && result.handoff ? 'card.revise.started' : 'card.rerun.started'));
        };
        const handleReviseSubmit = async (text) => {
          const result = await api.create(cwd || cardText(record.cwd), reviseBrief({ name: saved.name, path: saved.path, scope: saved.scope }, text));
          if (!alive.current) return;
          await jumpTo(result ? result.sessionId : undefined, t('card.revise.started'));
        };
        const openDialog = (kind, trigger) => { setDialogTrigger(trigger); setDialog(kind); };
        const closeDialog = useCallback(() => { setDialog(null); setDialogTrigger(null); }, []);
        const returnFocusTo = useCallback(() => dialogTrigger, [dialogTrigger]);
        const dialogProps = { t, onClose: closeDialog, returnFocusTo };

        // ---- what is on display ----------------------------------------------------------
        const all = members;
        const selected = typeof panel === 'number' ? all.find((member) => member.seq === panel) || null : null;
        const selectedPhase = selected ? run.phases.find((phase) => phase.members.some((member) => member.seq === selected.seq)) || null : null;
        const nameOf = (seq) => {
          const member = all.find((item) => item.seq === seq);
          return (member && member.label) || t('card.agent.unnamed');
        };
        const open = Boolean(openState.open);
        const figure = useMemo(() => cardFigures(run, Boolean(live)), [run, live]);
        // The chips a phase folded away open in place, per phase, for as long as the card is mounted.
        const [unfolded, setUnfolded] = useState(() => new Set());
        const onUnfold = useCallback((key) => setUnfolded((prev) => {
          const next = new Set(prev);
          next.add(key);
          return next;
        }), []);
        // The track says which of its sides overflows (the stylesheet fades those), and brings the
        // column that runs now into view whenever that changes.
        const trackRef = useRef(null);
        const [fade, setFade] = useState('');
        const readFade = useCallback(() => {
          const track = trackRef.current;
          if (!track) return;
          const left = track.scrollLeft > 1;
          const right = track.scrollLeft + track.clientWidth < track.scrollWidth - 1;
          const next = left && right ? 'left right' : left ? 'left' : right ? 'right' : '';
          setFade((prev) => (prev === next ? prev : next));
        }, []);
        const runningAt = run.phases.findIndex((phase) => phase.status === 'running');
        const hasTrack = run.phases.length > 0;
        useEffect(() => {
          const track = trackRef.current;
          if (!track) return undefined;
          readFade();
          // A track that grows or shrinks overflows on other sides.
          if (typeof ResizeObserver !== 'function') return undefined;
          const observer = new ResizeObserver(readFade);
          observer.observe(track);
          return () => observer.disconnect();
        }, [readFade, hasTrack]);
        useEffect(readFade, [readFade, run.phases, open]);
        useEffect(() => {
          const track = trackRef.current;
          const column = track ? track.querySelectorAll('.dwf-rc-col')[runningAt] : null;
          if (track && column) cardReveal(track, column);
        }, [runningAt]);
        const onTrackKey = (event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          cardScrollBy(trackRef.current, event.key === 'ArrowLeft' ? -CARD_STEP : CARD_STEP);
        };
        const onKeyDown = (event) => {
          if (event.key !== 'Escape' || panel === null) return;
          setPanel(null);
          event.preventDefault();
        };
        // The header folds the card as a whole; its own buttons keep their clicks, and a drag that
        // only selected text is no click.
        const pressedAt = useRef(null);
        const onHeadClick = (event) => {
          const down = pressedAt.current;
          pressedAt.current = null;
          if (event.target.closest('button')) return;
          if (down && Math.abs(event.clientX - down[0]) + Math.abs(event.clientY - down[1]) > 6) return;
          toggleOpen();
        };

        return h('section', { className: 'dwf-rc', 'data-run-status': run.status, 'data-open': open ? '' : undefined, 'data-dwf-run': runId || undefined, 'aria-label': t('card.run.label', { name: run.name }), onKeyDown },
          h('div', { className: 'dwf-rc-head', onClick: onHeadClick, onPointerDown: (event) => { pressedAt.current = [event.clientX, event.clientY]; } },
            h('span', { className: 'dwf-rc-status-icon' }, cardStateIcon(run.status)),
            h('span', { className: 'dwf-rc-status' }, cardStatusLabel(run.status, t)),
            h('span', { className: 'dwf-rc-name', title: run.name }, run.name),
            h('span', { className: 'dwf-rc-counts' }, cardCounts(run, t)),
            // Stop the whole run: while it runs and the Host has its timeline, and not once the
            // Host accepted a stop.
            runStoppable && !stopAsked.current
              ? h('button', {
                type: 'button', className: 'dwf-rc-runstop', 'aria-busy': runStopping, disabled: runStopping,
                onClick: stopRun,
              }, CARD_GLYPH.stop({ width: 10, height: 10 }), runStopping ? t('card.run.stopping') : t('card.run.stop'))
              : null,
            h('button', { type: 'button', className: 'dwf-rc-script', 'aria-pressed': panel === 'script', onClick: () => pick('script') },
              CARD_GLYPH.script({ width: 12, height: 12 }), t('card.script.label')),
            h('button', {
              type: 'button', className: 'dwf-rc-toggle', 'aria-expanded': open, 'aria-controls': bodyId,
              'aria-label': open ? t('card.collapse') : t('card.expand'), onClick: toggleOpen,
            }, CARD_GLYPH.chevron({ className: 'dwf-rc-chevron' }))),
          // The figure row of an ended run, with the two entries of a completed or failed one.
          CARD_FIGURE.has(run.status)
            ? h('div', { className: 'dwf-rc-figure' },
              [['card.run.duration', 'duration'], ['card.figure.agents', 'agents'], ['card.figure.phases', 'phases']].map(([key, field]) => h('span', { key: field, className: 'dwf-rc-fig' },
                h('span', { className: 'dwf-rc-fig-value' }, figure[field]),
                h('span', { className: 'dwf-rc-fig-label' }, t(key)))),
              canAgain
                ? h('span', { className: 'dwf-rc-acts' },
                  h('button', { type: 'button', className: 'dwf-btn dwf-btn--sm dwf-btn--outline', onClick: (event) => { const trigger = event.currentTarget; openDialog('run', trigger); } }, CARD_GLYPH.play({ width: 12, height: 12 }), t('card.rerun')),
                  h('button', { type: 'button', className: 'dwf-btn dwf-btn--sm dwf-btn--outline', onClick: (event) => { const trigger = event.currentTarget; openDialog('revise', trigger); } }, CARD_GLYPH.pencil({ width: 12, height: 12 }), t('card.revise')))
                : null)
            : null,
          runNote
            ? (runNote.tone === 'ok'
              ? h('p', { key: 'note', className: 'dwf-rc-note', role: 'status' }, runNote.text)
              : h('p', { key: 'note', className: 'dwf-rc-alert', role: runNote.tone === 'error' ? 'alert' : 'status', 'data-tone': runNote.tone === 'warn' ? 'warn' : undefined },
                h('span', { className: 'dwf-rc-alert-text' }, runNote.text),
                h('button', { type: 'button', className: 'dwf-rc-panel-close', 'aria-label': t('card.close'), onClick: () => setRunNote(null) }, CARD_GLYPH.close({ width: 12, height: 12 }))))
            : null,
          h('div', { className: 'dwf-rc-body', id: bodyId },
            run.phases.length
              ? h(PhaseTrack, {
                run, open, panel, stopping, canStop, unfolded, onUnfold, t, trackRef, fade,
                onScroll: readFade, onKeyDown: onTrackKey, onPick: (member) => pick(member.seq), onStop: stop,
              })
              : h('p', { className: 'dwf-rc-empty' }, t('card.track.empty')),
            [...stopErrors].map(([seq, message]) => h('p', { key: seq, className: 'dwf-rc-alert', role: 'alert' },
              h('span', { className: 'dwf-rc-alert-text' }, t('card.agent.stopFailed', { name: nameOf(seq), message })),
              h('button', { type: 'button', className: 'dwf-rc-panel-close', 'aria-label': t('card.close'), onClick: () => dismissStopError(seq) }, CARD_GLYPH.close({ width: 12, height: 12 })))),
            panel === 'script' ? h(ScriptPanel, { run, timeline, source, now, t, getLang, onClose: closePanel }) : null,
            selected ? h(AgentPanel, {
              key: selected.seq, member: selected, run, phase: selectedPhase, now, lang, t,
              canOpen, canStop, stopping: stopping.has(selected.seq), openError,
              onOpen: () => openChild(selected), onStop: () => stop(selected), onClose: closePanel,
            }) : null),
          // The page's dialogs, over the timeline (they portal to the body).
          dialog === 'run' && canAgain
            ? h(RunDialog, { ...dialogProps, workflow: saved, preset: record.args && typeof record.args === 'object' ? record.args : null, onSubmit: handleRerunSubmit })
            : null,
          dialog === 'revise' && canAgain
            ? h(ReviseDialog, { ...dialogProps, workflow: saved, onSubmit: handleReviseSubmit })
            : null);
      }

      // A render that throws gives the seat back to the official node instead of an empty row.
      class RunCardBoundary extends React.Component {
        constructor(props) {
          super(props);
          this.state = { failed: false };
        }

        static getDerivedStateFromError() {
          return { failed: true };
        }

        componentDidCatch(error) {
          this.props.abdicate(error);
        }

        render() {
          return this.state.failed ? null : this.props.children;
        }
      }

      // Registers the card. Nothing is registered (and the official node stays) when the slot
      // cannot be taken; a card that fails to render withdraws the same way.
      function installRunCard(ctx, deps) {
        const services = { subagents: undefined };
        const listeners = new Set();
        // Whether Stop can be offered. `remote.subagents` is a cordis service: a read on it is checked
        // against the inject of whoever reads, so the snapshot taken at render time is guarded too.
        const canInterrupt = () => {
          const subagents = services.subagents;
          return Boolean(subagents && (typeof subagents.interruptByUser === 'function' || typeof subagents.interruptByParent === 'function'));
        };
        const stopState = {
          // Never throws at render time: a service that cannot be read answers null, which is no Stop.
          getSnapshot: () => {
            try {
              return canInterrupt();
            } catch (error) {
              return null;
            }
          },
          subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        };
        // The subagents namespace of an injected scope, or undefined when there is none. Never throws.
        const subagentsOf = (scope) => {
          try {
            const remote = scope.remote;
            return remote ? remote.subagents : undefined;
          } catch (error) {
            console.warn('[' + PLUGIN_ID + '] remote.subagents cannot be read; the run card offers no Stop button', error);
            return undefined;
          }
        };
        let remoteFiber = null;
        if (typeof ctx.inject === 'function') {
          // `remote.subagents` is a service of its own (one per Remote namespace) and optional: while
          // it is not there, or once it goes, the cards simply offer no Stop button.
          remoteFiber = ctx.inject(['remote', 'remote.subagents'], (scope) => {
            services.subagents = subagentsOf(scope);
            for (const listener of [...listeners]) listener();
            return () => {
              services.subagents = undefined;
              for (const listener of [...listeners]) listener();
            };
          });
        }
        // Lets the Remote subscription go. ctx.inject answers a Fiber (cordis 4), which is released
        // through dispose() and settles on its own; a plain disposer is simply called.
        const releaseRemote = () => {
          const handle = remoteFiber;
          remoteFiber = null;
          if (!handle) return;
          try {
            const settled = typeof handle.dispose === 'function' ? handle.dispose() : (typeof handle === 'function' ? handle() : undefined);
            if (settled && typeof settled.catch === 'function') {
              settled.catch((error) => { console.warn('[' + PLUGIN_ID + '] the remote subscription did not release', error); });
            }
          } catch (error) {
            console.warn('[' + PLUGIN_ID + '] the remote subscription did not release', error);
          }
        };
        // Stop one running subagent of this run. Never throws; answers `{ ok: true }` or `{ ok: false, message }`.
        const stopSubagent = async (sessionId, childId) => {
          let subagents = null;
          let result = null;
          try {
            subagents = services.subagents || null;
            // DSH 0.2.2-rc.5 answers `{ accepted: true }`; earlier Hosts only know interruptByParent.
            if (subagents && typeof subagents.interruptByUser === 'function') result = await subagents.interruptByUser(childId);
            else if (subagents && typeof subagents.interruptByParent === 'function') result = await subagents.interruptByParent(childId, sessionId, 'continuable');
            else return { ok: false, message: '' };
          } catch (error) {
            return { ok: false, message: error && error.message ? error.message : '' };
          }
          if (result && result.ok !== false && result.accepted !== false) return { ok: true };
          return { ok: false, message: result && result.message ? String(result.message) : (result && result.error && result.error.message) || '' };
        };
        const memory = new Map(); // node -> the user's expand choice, for the life of the page
        const inject = () => ({
          memory,
          stopState,
          stopSubagent,
          openSession: deps.openSession,
          canOpenSession: deps.canOpenSession,
          getLang: () => (ctx.locale && typeof ctx.locale.getLocale === 'function' && ctx.locale.getLocale().active) || 'en',
        });
        let dispose = null;
        let abdicated = false;
        const abdicate = (error) => {
          if (abdicated) return;
          abdicated = true;
          console.warn('[' + PLUGIN_ID + '] workflow run card failed; the official node takes over', error);
          if (dispose) dispose();
          dispose = null;
        };
        const component = (props) => h(RunCardBoundary, { abdicate }, h(WorkflowRunCard, props));
        // Who holds our seat: the entry an outlet renders for our key (null when nobody does), or
        // undefined when the registry cannot say (no such query, or it throws).
        const seatHolder = () => {
          try {
            if (!ctx.slots || typeof ctx.slots.entriesOfSlot !== 'function') return undefined;
            const winners = ctx.slots.entriesOfSlot(CARD_SLOT) || [];
            return winners.find((entry) => entry && entry.options && entry.options.key === CARD_KEY) || null;
          } catch (error) {
            return undefined;
          }
        };
        try {
          dispose = ctx.slots.inject(CARD_SLOT, () => {
            const before = seatHolder();
            const unregister = ctx.slots.register(
              { name: CARD_SLOT, key: CARD_KEY, priority: CARD_PRIORITY, locale: NS, inject },
              component,
            );
            // A keyed slot renders one entry per key. One that was there first and keeps the seat (a
            // smaller priority) would leave ours registered but never drawn: stand back instead.
            const after = seatHolder();
            if (after && after === before && after.component !== component && after.inject !== inject) {
              unregister();
              console.warn('[' + PLUGIN_ID + '] ' + CARD_SLOT + '/' + CARD_KEY + ' is held by another entry; the workflow run card stands back');
              return () => {};
            }
            return unregister;
          });
        } catch (error) {
          // The slot is gone or refuses the key: nothing is registered and the official node stays.
          console.warn('[' + PLUGIN_ID + '] ' + CARD_SLOT + ' is not available for the workflow run card', error);
          releaseRemote();
          return undefined;
        }
        return () => {
          if (dispose) dispose();
          releaseRemote();
        };
      }
      // @@end-card-section@@

      // @@timeline-section@@
      // ------------------------------------------------------------------
      // Run timeline: what the detail area shows while one run of the history is
      // open (CONTRACT §4 `timeline`). A header with the facts of the run, one section
      // per phase with a row per sub-agent on a connecting line, then the script log.
      // The payload is read defensively: a malformed one may leave the arrays out.
      // ------------------------------------------------------------------
      const TIMELINE_LOG_LINES = 50; // lines shown before "show all" (the Host keeps at most 200)
      const DURATION_KEY = {
        seconds: 'timeline.duration.seconds',
        minutes: 'timeline.duration.minutes',
        hours: 'timeline.duration.hours',
        days: 'timeline.duration.days',
      };

      // A span of time in words, in the two units that matter for its size.
      function durationText(ms, t) {
        if (!Number.isFinite(ms)) return '';
        const seconds = Math.max(0, Math.floor(ms / 1000));
        if (seconds < 60) return t(DURATION_KEY.seconds, { s: seconds });
        if (seconds < 3600) return t(DURATION_KEY.minutes, { m: Math.floor(seconds / 60), s: seconds % 60 });
        if (seconds < 86400) return t(DURATION_KEY.hours, { h: Math.floor(seconds / 3600), m: Math.floor((seconds % 3600) / 60) });
        return t(DURATION_KEY.days, { d: Math.floor(seconds / 86400), h: Math.floor((seconds % 86400) / 3600) });
      }

      // How long a step took, or how long it has been running: an open step of a running
      // run counts on from `now`.
      function spanText(startedAt, endedAt, running, now, t) {
        const start = Date.parse(startedAt);
        if (!Number.isFinite(start)) return '';
        if (endedAt) return durationText(Date.parse(endedAt) - start, t);
        if (!running) return '';
        const elapsed = durationText(now - start, t);
        return elapsed ? t('timeline.runningFor', { duration: elapsed }) : '';
      }

      const clockFormatters = new Map();
      // Time of day for a log line; the Host's own text when its stamp does not parse.
      function clockText(iso, locale) {
        const ms = Date.parse(iso);
        if (!Number.isFinite(ms)) return typeof iso === 'string' ? iso : '';
        let formatter = clockFormatters.get(locale);
        if (!formatter) {
          formatter = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
          clockFormatters.set(locale, formatter);
        }
        return formatter.format(new Date(ms));
      }

      // Only well-formed entries of an array, and an empty list for anything else.
      const timelineRecords = (value) => (Array.isArray(value) ? value.filter((entry) => entry && typeof entry === 'object') : EMPTY);
      const orderNumber = (value) => (value === undefined || value === null ? Infinity : Number(value));
      const bySeq = (left, right) => (orderNumber(left.seq) - orderNumber(right.seq)) || 0;
      const byStart = (left, right) => (orderNumber(Date.parse(left.startedAt)) - orderNumber(Date.parse(right.startedAt))) || 0;
      // A phase closes with its own `endedAt`; one still open when the run ended takes the
      // run's outcome, and while the run is going it is running.
      const phaseStatus = (phase, runStatus) => (phase.endedAt ? 'completed' : STATUS_KEY[runStatus] && runStatus !== 'running' ? runStatus : 'running');
      const timelineBackGlyph = () => glyph({}, h('path', { d: 'M9.5 3.5L5 8l4.5 4.5' }));

      // The run-history row that opened a timeline goes away with the workflow detail, so
      // when the detail comes back there is nothing left for the controller to focus. Find
      // that row's button again (by the run's start time, the only mark the row carries)
      // and focus it, once the detail is rendered.
      function refocusHistoryRow(startedAt) {
        if (!startedAt) return;
        setTimeout(() => {
          const stamps = Array.from(document.querySelectorAll('.dwf-runRow time'));
          const stampNode = stamps.find((node) => node.dateTime === startedAt);
          const link = stampNode && stampNode.closest('.dwf-runLink');
          if (link) link.focus({ preventScroll: true });
        }, 0);
      }

      function TimelineFacts({ run, data, now, t, locale, canOpen, onOpenSession }) {
        // The timeline knows the run best; the history record stands in before it answers.
        const source = data || run;
        const args = compactJson(run && run.args);
        const startedAt = source ? source.startedAt : undefined;
        const started = startedAt ? stamp(startedAt, locale) : null;
        const duration = source ? spanText(source.startedAt, source.endedAt, source.status === 'running', now, t) : '';
        const sessionId = run && run.sessionId ? String(run.sessionId) : '';
        return h('dl', { className: 'dwf-meta dwf-timelineFacts' },
          h('dt', null, t('runs.args')),
          h('dd', null, args ? h('code', { className: 'dwf-code', title: args }, args) : t('args.none')),
          h('dt', null, t('timeline.started')),
          h('dd', null, started ? h('time', { dateTime: startedAt }, started) : t('time.unknown')),
          h('dt', null, t('timeline.duration')),
          h('dd', null, duration || t('args.none')),
          h('dt', null, t('runs.session')),
          h('dd', null,
            canOpen && sessionId
              ? h(Button, { size: 'sm', variant: 'ghost', icon: Glyph.open(), onClick: () => onOpenSession(run) }, t('runs.open'))
              : h('code', { className: 'dwf-code', title: canOpen ? undefined : t('runs.unavailable') }, sessionId || t('args.none'))));
      }

      // One sub-agent: a status dot on the connecting line, then its label, duration and result.
      function TimelineNode({ node, now, t, canOpen, onOpenSession }) {
        const status = STATUS_KEY[node.status] ? node.status : 'unknown';
        const childId = typeof node.childId === 'string' ? node.childId : '';
        const label = String(node.label ?? '');
        // A node with a child Session is a link; without uiWorkspace the id is shown as text.
        const linked = canOpen && childId !== '';
        const span = spanText(node.startedAt, node.endedAt, node.status === 'running', now, t);
        return h('li', { className: 'dwf-timelineNode' },
          h('span', { className: cls('dwf-timelineRail', 'dwf-status--' + status), 'aria-hidden': true }, h('span', { className: 'dwf-dot' })),
          h('div', { className: 'dwf-timelineNodeBody' },
            h('div', { className: 'dwf-timelineNodeHead' },
              linked
                ? h('button', {
                  type: 'button',
                  className: 'dwf-timelineLink',
                  title: childId,
                  'aria-label': t('timeline.openChild', { label }),
                  onClick: () => onOpenSession({ sessionId: childId }),
                }, label)
                : h('span', { className: 'dwf-timelineLabel' }, label),
              childId !== '' && !linked ? h('code', { className: 'dwf-code' }, childId) : null,
              span ? h('span', { className: 'dwf-timelineTime' }, span) : null),
            node.detail ? h(RunSummary, { text: String(node.detail), t }) : null));
      }

      // One phase: its status, title and duration, then its sub-agents in `seq` order.
      function TimelinePhase({ title, status, startedAt, endedAt, nodes, now, t, canOpen, onOpenSession }) {
        return h('section', { className: 'dwf-timelinePhase', role: 'group', 'aria-label': title },
          h('div', { className: 'dwf-timelinePhaseHead' },
            status ? h(StatusBadge, { status, t }) : null,
            h('h3', { className: 'dwf-timelinePhaseTitle', title }, title),
            h('span', { className: 'dwf-timelineTime' }, spanText(startedAt, endedAt, status === 'running', now, t))),
          nodes.length > 0 ? h('ol', { className: 'dwf-timelineNodes' },
            nodes.map((node, index) => h(TimelineNode, { key: index + ':' + (node.seq ?? ''), node, now, t, canOpen, onOpenSession }))) : null);
      }

      // The script's log() output: the last lines by default, all of them on request.
      function TimelineLog({ log, locale, t }) {
        const [all, setAll] = useState(false);
        const lines = all ? log : log.slice(-TIMELINE_LOG_LINES);
        const more = log.length > TIMELINE_LOG_LINES;
        return h('section', { className: 'dwf-section', 'aria-label': t('timeline.log.title') },
          h('div', { className: 'dwf-timelineLogBar' },
            h('h3', { className: 'dwf-sectionTitle' }, t('timeline.log.title'), log.length > 0 ? h('span', { className: 'dwf-count' }, String(log.length)) : null),
            more ? h(Button, { size: 'sm', variant: 'ghost', 'aria-expanded': all, onClick: () => setAll((value) => !value) },
              all ? t('timeline.log.showRecent', { count: TIMELINE_LOG_LINES }) : t('timeline.log.showAll', { count: log.length })) : null),
          log.length === 0
            ? h('p', { className: 'dwf-timelineMuted' }, t('timeline.log.empty'))
            : h('div', { className: 'dwf-timelineLog' },
              h('div', { className: 'dwf-timelineLogLines' },
                lines.map((entry, index) => h('div', { key: index + ':' + entry.t, className: 'dwf-timelineLogLine' },
                  h('time', { className: 'dwf-timelineLogTime', dateTime: entry.t || undefined }, clockText(entry.t, locale)),
                  h('span', { className: 'dwf-timelineLogMessage' }, entry.message))))));
      }

      function RunTimeline({ t, locale, now, run, timeline, canOpen, onOpenSession, onClose, onKeyDown }) {
        const panelRef = useRef(null);
        useEffect(() => {
          if (panelRef.current) panelRef.current.focus({ preventScroll: true });
        }, []);
        const data = timeline && timeline.data && typeof timeline.data === 'object' ? timeline.data : undefined;
        const status = timeline ? timeline.status : 'idle';
        const error = timeline ? timeline.error : undefined;
        const retry = timeline ? timeline.retry : undefined;
        // The Host keeps no timeline for this run (not started by the plugin, or its record was
        // dropped): it answers 404 not_found. That is an empty state, not a failure, so there is
        // nothing to retry.
        const missing = !data && status === 'error' && Boolean(error) && (error.status === 404 || error.code === 'not_found');
        const name = (run && run.name) || (data && data.name) || '';
        const close = () => {
          const startedAt = run && run.startedAt;
          onClose();
          refocusHistoryRow(startedAt);
        };
        // Escape goes back to the workflow and no further; other keys stay with the page.
        const handleKeyDown = (event) => {
          if (event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            event.stopPropagation();
            close();
            return;
          }
          if (onKeyDown) onKeyDown(event);
        };

        let body;
        if (!data) {
          body = status !== 'error'
            ? h(Loading, { label: t('timeline.loading') })
            : missing
              ? State({ icon: h(Blank, { size: 32 }), title: t('timeline.missing'), children: h('p', null, t('timeline.missing.hint')) })
              : h(ErrorState, { title: t('timeline.error'), error, t, onRetry: retry });
        } else {
          const phases = timelineRecords(data.phases).sort(byStart);
          const agents = timelineRecords(data.agents).sort(bySeq);
          const log = timelineRecords(data.log).map((entry) => ({
            t: typeof entry.t === 'string' ? entry.t : '',
            message: entry.message === undefined || entry.message === null ? '' : String(entry.message),
          }));
          const step = { now, t, canOpen, onOpenSession };
          const waiting = data.status === 'running' && phases.length === 0 && agents.length === 0;
          body = [
            error ? h(ErrorBox, { key: 'refreshError', title: t('timeline.error'), error, t, onRetry: retry, compact: true }) : null,
            h('div', { key: 'phases' },
              waiting ? h('p', { className: 'dwf-timelineMuted' }, t('timeline.waiting')) : null,
              phases.map((phase, index) => h(TimelinePhase, {
                key: index + ':' + (phase.key || ''),
                title: phase.title || phase.key || '',
                status: phaseStatus(phase, data.status),
                startedAt: phase.startedAt,
                endedAt: phase.endedAt,
                nodes: timelineRecords(phase.agents).sort(bySeq),
                ...step,
              })),
              agents.length > 0 ? h(TimelinePhase, { key: 'loose', title: t('timeline.unphased'), nodes: agents, ...step }) : null),
            h(TimelineLog, { key: 'log', log, locale, t }),
          ];
        }
        return h('aside', {
          className: 'dwf-detail dwf-timeline',
          role: 'region',
          'aria-label': t('timeline.label'),
          ref: panelRef,
          tabIndex: -1,
          'aria-busy': status === 'refreshing' || undefined,
          onKeyDown: handleKeyDown,
        },
          h('div', { className: 'dwf-detailBar' },
            h(Button, { variant: 'ghost', size: 'sm', className: 'dwf-timelineBack', icon: timelineBackGlyph(), onClick: close }, t('timeline.back')),
            h('div', { className: 'dwf-detailName' },
              h('h2', { title: name }, name),
              data ? h(StatusBadge, { status: data.status, t }) : null)),
          h('div', { className: 'dwf-detailScroll' },
            run || data ? h(TimelineFacts, { key: 'facts', run, data, now, t, locale, canOpen, onOpenSession }) : null,
            body));
      }
      // @@end-timeline-section@@
      // @@sidebar-section@@
      // ------------------------------------------------------------------
      // The sidebar row of the Tasks page reads 自动化与工作流 / "Automations & Workflows": the
      // Workflows tab lives on that page, and the name should say so. The label is the Host's,
      // with no hook to change it, so this is a DOM integration with the discipline of the
      // Tasks-page integrator above. SidebarRoot.tsx renders each panel as
      //   div.panelEntry > button[type=button].panelRow[aria-label={label}] >
      //     span.panelGlyph[aria-hidden=true] > svg   (the icon)
      //     span.panelTitle {label}                    (wide sidebar only; the rail is the icon alone)
      // and the class names are hashed at build time, so the row is found by structure: the
      // button whose accessible name is the Tasks page title in the current UI language (the
      // schedule.manager dictionary, the shipped spellings as fallbacks) and which carries the
      // icon. Wide, the official title span is hidden through a marker, our title renders through
      // a portal right after it and the accessible name follows; the rail is left alone.
      // ------------------------------------------------------------------
      const SIDEBAR_TITLES = ['自动化任务', 'Automation tasks']; // schedule.manager `title` as shipped
      const SIDEBAR_HIDE = 'data-dwf-sidebar-hide'; // marks the official title span while ours is shown
      const SIDEBAR_SLOT = 'data-dwf-sidebar-slot'; // our node, right after the official title span
      const SIDEBAR_POLL_MS = 1000; // looks again for the row while there is none (the sidebar may mount late)

      // Every spelling the Tasks page row may carry right now: the Host dictionary first.
      function scheduleTitles(resolveTitle) {
        let official = null;
        if (typeof resolveTitle === 'function') {
          try { official = resolveTitle(); } catch (error) { official = null; }
        }
        return new Set([official, ...SIDEBAR_TITLES].filter((title) => typeof title === 'string' && title !== ''));
      }

      // Imperative, idempotent edits to the sidebar row, for the resident SidebarLabel. `apply()`
      // finds the row and, while it shows a title, hides the official one, keeps a slot node in
      // place for our React portal and rewrites the accessible name; `release()` undoes exactly
      // that and `dispose()` also stops watching. React never rewrites what it does not own, so
      // the marker and the slot survive its in-place re-renders; a re-render that drops or
      // rebuilds the title (wide and rail forms, a language switch, a remount) is caught by the
      // observer on the list and applied again. `notify` runs one microtask after a change, so
      // the row is set right before the frame paints.
      function createSidebarIntegration(notify) {
        let found = null; // { button, nav }: the row located last
        let row = null; // { button, title, slot, had, value, mine }: what is relabelled, and what it was
        let watched = null; // the nav the observer is on
        let queued = false;
        let disposed = false;
        const schedule = () => {
          if (queued || disposed) return;
          queued = true;
          Promise.resolve().then(() => { queued = false; if (!disposed) notify(); });
        };
        const observer = new MutationObserver(schedule);

        function release() {
          if (!row) return;
          const { button, title, slot, had, value, mine } = row;
          row = null;
          if (slot && slot.parentNode) slot.parentNode.removeChild(slot);
          if (title && title.hasAttribute(SIDEBAR_HIDE)) title.removeAttribute(SIDEBAR_HIDE);
          // Only our own value is put back: one React wrote since (a language switch in the same
          // commit as our unmount) is the Host's and stays.
          if (button.getAttribute('aria-label') === mine) {
            if (had) button.setAttribute('aria-label', value);
            else button.removeAttribute('aria-label');
          }
        }

        // The glyph is the first span child holding an svg; the title is the first span after it
        // that is not ours (nothing, in the rail form). null when there is no glyph: not a row.
        const parts = (button) => {
          const children = Array.from(button.children);
          const glyph = children.findIndex((child) => child.tagName === 'SPAN' && child.querySelector('svg'));
          if (glyph === -1) return null;
          const title = children.slice(glyph + 1).find((child) => child.tagName === 'SPAN' && !child.hasAttribute(SIDEBAR_SLOT)) || null;
          return { title };
        };

        // A row we relabel keeps its identity through React's in-place re-renders although its
        // accessible name is ours by now; any other row is known by the official title only.
        function locate(titles) {
          if (row && row.button.isConnected) {
            const nav = row.button.closest('nav');
            if (nav) return { button: row.button, nav, ...parts(row.button) };
          }
          for (const button of Array.from(document.querySelectorAll('button[aria-label]'))) {
            if (!titles.has(button.getAttribute('aria-label'))) continue;
            const nav = button.closest('nav');
            const shape = parts(button);
            if (nav && shape) return { button, nav, ...shape };
          }
          return null;
        }

        function watch(nav) {
          if (watched === nav) return;
          observer.disconnect();
          watched = nav;
          // The list re-renders often: its subtree, and the one attribute of theirs we follow.
          observer.observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label'] });
        }

        // Our node right after the official title; one that exists moves along with its portal.
        function placeSlot(button, title) {
          let node = Array.from(button.children).find((child) => child.hasAttribute(SIDEBAR_SLOT));
          if (!node) {
            node = document.createElement('span');
            node.setAttribute(SIDEBAR_SLOT, '');
          }
          if (node !== title.nextElementSibling) button.insertBefore(node, title.nextSibling);
          return node;
        }

        // Returns the state to show and report: { mode: integrated, slot }, { mode: narrow }
        // (the rail shows the icon alone and the Host's tooltip names it) or { mode: missing }.
        function apply({ label, titles }) {
          if (disposed) return { mode: 'idle' };
          const located = locate(titles);
          if (!located) {
            release();
            found = null;
            return { mode: 'missing', reason: 'no panel row titled ' + Array.from(titles).join(' / ') };
          }
          const { button, nav, title } = located;
          found = located;
          watch(nav);
          if (!title) {
            release();
            return { mode: 'narrow' };
          }
          if (!row || row.button !== button) {
            // First seen, or rebuilt by React: the accessible name on it right now is the Host's.
            release();
            const value = button.getAttribute('aria-label');
            row = { button, title: null, slot: null, had: value !== null, value, mine: null };
          } else if (titles.has(button.getAttribute('aria-label'))) {
            row.value = button.getAttribute('aria-label'); // React rewrote it (a language switch): the new original
          }
          if (row.title && row.title !== title && row.title.hasAttribute(SIDEBAR_HIDE)) row.title.removeAttribute(SIDEBAR_HIDE);
          row.title = title;
          if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
          row.mine = label;
          if (!title.hasAttribute(SIDEBAR_HIDE)) title.setAttribute(SIDEBAR_HIDE, '');
          row.slot = placeSlot(button, title);
          return { mode: 'integrated', slot: row.slot };
        }

        // Once a second while mounted: a list that mounts after we do, or is rebuilt elsewhere
        // (an observer on the old one hears nothing of that).
        function tick() {
          if (found && found.button.isConnected) return;
          schedule();
        }

        function dispose() {
          disposed = true;
          observer.disconnect();
          watched = null;
          release();
          found = null;
        }

        return { apply, tick, release, dispose };
      }

      // Resident in `shell.overlay` and at work on every panel (the sidebar is visible
      // everywhere). It holds the slot node our title renders into and reports what it sees
      // through reportSidebar: integrated, narrow, missing, released (the Tasks page is in the
      // fallback mode, which shows no tab, so the row keeps the Host's name), and idle once it
      // unmounts.
      const NO_MODE = { getSnapshot: () => 'idle', subscribe: () => () => {} };
      function SidebarLabel(props) {
        const t = props.t || identity;
        const label = t('sidebar.title');
        const [slot, setSlot] = useState(null); // the node our title renders into; null in the rail form
        const integration = useRef(null);
        const reported = useRef(''); // the last state sent to the diagnostics
        // The integrator's mode, live: 自动化与工作流 promises a tab, so in the fallback (standalone)
        // the row is the Host's again.
        const modeSource = props.integratorMode || NO_MODE;
        const standalone = React.useSyncExternalStore(modeSource.subscribe, modeSource.getSnapshot) === 'standalone';
        // What the DOM work reads, always from the render on screen (a language switch re-renders us).
        const latest = useRef({});
        latest.current = {
          label, standalone,
          titles: scheduleTitles(props.officialTitle),
          report: typeof props.reportSidebar === 'function' ? props.reportSidebar : null,
        };
        const sync = useCallback(() => {
          const current = latest.current;
          if (current.standalone) {
            integration.current.release();
            setSlot(null);
            const state = 'released';
            if (!current.report || reported.current === state) return;
            reported.current = state;
            current.report('released', 'the Tasks page is in the fallback mode');
            return;
          }
          const outcome = integration.current.apply(current);
          const node = outcome.slot || null;
          setSlot((prev) => (prev === node ? prev : node));
          const state = outcome.mode + ' ' + (outcome.reason || '');
          if (!current.report || reported.current === state) return;
          reported.current = state;
          current.report(outcome.mode, outcome.reason);
        }, []);

        useEffect(() => {
          integration.current = createSidebarIntegration(sync);
          const timer = setInterval(integration.current.tick, SIDEBAR_POLL_MS);
          sync();
          return () => {
            clearInterval(timer);
            integration.current.dispose();
            integration.current = null;
            reported.current = '';
            if (latest.current.report) latest.current.report('idle', '');
          };
        }, [sync]);
        // Our own copy may change without the Host touching the row (a dictionary reload), and so
        // may the integrator's mode.
        useEffect(() => { if (integration.current) sync(); }, [label, standalone, sync]);

        if (!slot) return null;
        return ReactDOM.createPortal(h('span', { className: 'dwf-sidebar-title' }, label), slot);
      }
      // @@end-sidebar-section@@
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

          // The workflow run card in the conversation timeline (CONTRACT §6.1; section spliced at
          // its marker, nothing is registered without it). Optional services are its own business.
          if (typeof installRunCard === 'function') {
            ctx.effect(() => installRunCard(ctx, { openSession, canOpenSession }) || (() => {}), PLUGIN_ID + ': run card');
          }
          // Which way the workflows surface is reachable: 'integrated' (a tab of the Tasks page),
          // 'standalone' (own sidebar entry, because the Tasks page header could not be found),
          // 'searching' or 'idle'. Readable through window.__dshWorkflows() for a live check.
          const diagnostics = { mode: 'idle', reason: '', sidebar: { mode: 'idle', reason: '' } };
          // How long the sidebar may lack the Tasks row before the workflows page gets an entry of
          // its own: without the Automations page that panel never activates, so the integrator
          // stays idle and nothing would open the page.
          const SIDEBAR_GRACE_MS = 5000;
          const modeListeners = new Set();
          // The integrator's mode as it changes (a useSyncExternalStore source for the sidebar label).
          const integratorMode = {
            getSnapshot: () => diagnostics.mode,
            subscribe(listener) { modeListeners.add(listener); return () => { modeListeners.delete(listener); }; },
          };
          let sidebarEntry = null; // what withdraws our own sidebar row
          let entryWhy = ''; // 'standalone': the integrator gave up on the Tasks page header; 'missing': the sidebar has no Tasks row
          let sidebarMissing = false; // the sidebar label's last word was that there is no Tasks row
          let missingTimer = null;
          const clearMissingTimer = () => {
            if (missingTimer) clearTimeout(missingTimer);
            missingTimer = null;
          };
          ctx.effect(() => () => clearMissingTimer(), PLUGIN_ID + ': sidebar entry');
          const addSidebarEntry = (why) => {
            entryWhy = why;
            if (sidebarEntry) return;
            sidebarEntry = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
              { name: 'sidebar.panellist', id: PANEL, order: 11, locale: NS, label: () => t('panel') },
              PanelIcon,
            ));
          };
          const removeSidebarEntry = () => {
            const dispose = sidebarEntry;
            sidebarEntry = null;
            entryWhy = '';
            if (dispose) dispose();
          };
          const onModeChange = (mode, reason) => {
            diagnostics.mode = mode;
            diagnostics.reason = reason || '';
            for (const listener of [...modeListeners]) listener();
            if (mode === 'standalone') {
              addSidebarEntry('standalone');
            } else if (mode === 'integrated') {
              // Only a Tasks page that shows the tab makes the entry redundant. `idle` (our own page
              // is showing, or a conversation) and `searching` keep it, so that the row does not flicker.
              removeSidebarEntry();
            } else if (entryWhy === 'missing' && !sidebarMissing) {
              removeSidebarEntry(); // it stood in for the Tasks row, and the row is back
            }
          };
          const reportSidebar = (mode, reason) => {
            diagnostics.sidebar = { mode, reason: reason || '' };
            if (mode !== 'idle') sidebarMissing = mode === 'missing';
            if (!sidebarMissing) {
              clearMissingTimer();
              if (entryWhy === 'missing' && mode !== 'idle' && diagnostics.mode !== 'standalone') removeSidebarEntry();
              return;
            }
            if (!missingTimer) {
              missingTimer = setTimeout(() => {
                missingTimer = null;
                addSidebarEntry('missing');
              }, SIDEBAR_GRACE_MS);
            }
          };
          if (typeof window !== 'undefined') {
            const ownGetter = () => ({ ...diagnostics });
            Object.defineProperty(window, '__dshWorkflows', { configurable: true, enumerable: false, get: ownGetter });
            ctx.effect(() => () => {
              // After a hot reload a newer instance owns the field: only our own getter is removed.
              const current = Object.getOwnPropertyDescriptor(window, '__dshWorkflows');
              if (current && current.get === ownGetter) delete window.__dshWorkflows;
            }, PLUGIN_ID + ': diagnostics');
          }

          // The sidebar label reads the Tasks page's own row name (the key its sidebar entry is
          // registered with) through the Host's dictionary, so it finds the row whatever the UI
          // language; null when that dictionary is not reachable.
          const officialTitle = () => {
            try {
              const resolved = ctx.locale.bind('schedule.manager')('panel');
              return typeof resolved === 'string' && resolved && resolved !== 'panel' ? resolved : null;
            } catch (error) {
              return null;
            }
          };
          const inject = () => ({ api, openSession, canOpenSession, onModeChange, reportSidebar, officialTitle, integratorMode });
          // The standalone page stays registered as the fallback and for direct selection.
          ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL, locale: NS, inject }, WorkflowsPage));
          // The resident integrator; the overlay layer is always mounted and click-through.
          ctx.slots.inject('shell.overlay', () => ctx.slots.register(
            { name: 'shell.overlay', id: PLUGIN_ID + '-integrator', order: 100, locale: NS, inject },
            SchedulesIntegrator,
          ));
          // The sidebar row label (section spliced at the marker; nothing is registered without it).
          if (typeof SidebarLabel === 'function') {
            ctx.slots.inject('shell.overlay', () => ctx.slots.register(
              { name: 'shell.overlay', id: PLUGIN_ID + '-sidebar', order: 101, locale: NS, inject },
              SidebarLabel,
            ));
          }
        },
      };
    },
  });
})();
