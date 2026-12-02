// The workflow run card of the conversation timeline (docs/CONTRACT.md §6.1), staged as one
// independent section. Nothing here touches client.js until the splice (test/staging/card-splice.cjs:
// a staged copy by default, client.js itself only with --write and the lead's go; --replace swaps
// an earlier cut of the card for this one).
//
// Everything between the two markers is inserted verbatim into the factory body of client.js,
// next to the timeline and sidebar sections, and may use what that scope already has: React,
// ReactDOM, h, the hooks, glyph(), and the Host-route helpers (api, useResource, useInterval,
// useDocumentVisible, useTick, stamp, errorText, TIMELINE_POLL_MS, NS, PLUGIN_ID).
// test/staging/card-loader.cjs evaluates exactly this text against the real helpers, so the
// tests run what will ship. The splice makes four edits, each at an anchor client.js already has:
//   - the card's en / zh entries right after the `@@extra-dict-en` / `@@extra-dict-zh` markers
//     (one dictionary, CONTRACT §6);
//   - CARD_CSS right after the `@@extra-css` marker, inside the `@@card-css-begin` / `-end` markers;
//   - the section's code (minus its two data blocks) between its own `@@card-section` /
//     `@@end-card-section` markers, ahead of the timeline section;
//   - one call in apply(), right after the openSession helper and guarded by
//     `typeof installRunCard === 'function'`, inside ctx.effect so it is undone with the plugin.
// One consequence for the page guards: locale.test.js lists slot names it does not treat as copy
// (NOT_KEYS), and it needs 'conversation.chat.node' there, as it has 'shell.overlay'.
//
// The layout is ZCode's run summary card. One horizontal track of phase columns in script order,
// 168 wide and 24 apart, joined by a line each. A column is its node on top (the lamp, the phase
// name, settled/observed) and the chips of that phase's own subagents stacked right under it, 32
// high and 6 apart. The header carries the status, the name, the counts, the Script chip and the
// fold; folded, only the track stays.
//
// Evidence for the seat (DSH 0.2.2-rc.5, @deepseek-ai/dsh-client-ui-workflow-run):
//   - the official node registers { name: 'conversation.chat.node', key: 'workflow-run' } with
//     no priority; keyed slots elect the numerically smallest priority, so -1 replaces it;
//   - the node is { key, kind, id, data: { name, status, phases: [{ key, phase, members }] } }
//     where `id` is String(runId) of the engine events (workflow-definition.ts: match -> id);
//   - `status` also has `interrupted` (a Turn closed by a crash or at a fork boundary);
//   - the timeline's phase keys are `phase-N` and never equal the node's `value:<n>:<title>`,
//     so phases are joined by title, and members without a phase share one bucket.
//
// CONTRACT §9.4 adds: a Stop for the whole run in the header (POST /stop, shown while the run is
// live and the Host has a timeline for it: jobs.kill needs no subagent), a figure row under the header once the run ended (duration, subagents,
// phases; a dash for whatever the timeline does not say), and, for a completed or failed run whose
// saved workflow and record are both found, 再次运行 / 在对话里修订, which open the page's own
// RunDialog / ReviseDialog and jump to the new Session the way the page's jumpTo does.
      // @@card-section-begin@@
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

      const CARD_DICTS = {
        en: {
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
        },
        zh: {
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
        },
      };

      const CARD_CSS = `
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
`;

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
// @@card-section-end@@
