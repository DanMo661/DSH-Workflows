// The workflow run card of the conversation timeline (docs/CONTRACT.md §6.1), staged as one
// independent section. Nothing here touches client.js until the splice (test/staging/card-splice.cjs:
// a staged copy by default, client.js itself only with --write and the lead's go).
//
// Everything between the two markers is inserted verbatim into the factory body of client.js,
// next to the timeline and sidebar sections, and may use what that scope already has: React,
// ReactDOM, h, the hooks, glyph(), and the Host-route helpers (api, useResource, useInterval,
// useDocumentVisible, useTick, stamp, errorText, TIMELINE_POLL_MS, NS, PLUGIN_ID).
// test/staging/card-loader.cjs evaluates exactly this text against the real helpers, so the
// tests run what will ship. The splice makes four edits, each at an anchor client.js already has:
//   - the card's en / zh entries right after the `@@extra-dict-en` / `@@extra-dict-zh` markers
//     (one dictionary, CONTRACT §6);
//   - CARD_CSS right after the `@@extra-css` marker;
//   - the section's code (minus its two data blocks) between its own `@@card-section` /
//     `@@end-card-section` markers, ahead of the timeline section;
//   - one call in apply(), right after the openSession helper and guarded by
//     `typeof installRunCard === 'function'`, inside ctx.effect so it is undone with the plugin.
// One consequence for the page guards: locale.test.js lists slot names it does not treat as copy
// (NOT_KEYS), and it needs 'conversation.chat.node' there, as it has 'shell.overlay'.
//
// Evidence for the seat (DSH 0.2.2-rc.5, @deepseek-ai/dsh-client-ui-workflow-run):
//   - the official node registers { name: 'conversation.chat.node', key: 'workflow-run' } with
//     no priority; keyed slots elect the numerically smallest priority, so -1 replaces it;
//   - the node is { key, kind, id, data: { name, status, phases: [{ key, phase, members }] } }
//     where `id` is String(runId) of the engine events (workflow-definition.ts: match -> id);
//   - `status` also has `interrupted` (a Turn closed by a crash or at a fork boundary);
//   - the timeline's phase keys are `phase-N` and never equal the node's `value:<n>:<title>`,
//     so phases are joined by title, and members without a phase share one bucket.
// @@card-section-begin@@
      // ------------------------------------------------------------------
      // Workflow run card (docs/CONTRACT.md §6.1): the conversation timeline's keyed
      // `workflow-run` node, drawn after ZCode's workflow instance panel. A status header, a
      // horizontal phase track, and one chip per subagent. The node carries the durable facts
      // (name, status, phases, members); the Host's in-memory timeline adds phases that were
      // only declared, start and end times, and the script's log() output.
      // ------------------------------------------------------------------
      const CARD_SLOT = 'conversation.chat.node';
      const CARD_KEY = 'workflow-run';
      // Keyed slots elect the entry with the numerically smallest priority; the official node
      // registers with the default 0, so -1 takes its seat (the way dsh-zui takes turn-trigger).
      const CARD_PRIORITY = -1;
      const CARD_POLL_MS = TIMELINE_POLL_MS; // timeline refresh while the run is live
      const CARD_TICK_MS = 1000; // running durations re-read the clock this often
      const CARD_ENDING = new Set(['completed', 'failed', 'cancelled']);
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
      // Avatar colours: eight Host theme tokens (see .dwf-rc-avatar[data-tone] in CARD_CSS), picked
      // by a hash of the child session id so a subagent keeps its colour wherever it appears. No
      // red or error tone: a colour never reads as a status.
      const CARD_TONES = 8;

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
          'card.expand': 'Expand the workflow run',
          'card.collapse': 'Collapse the workflow run',
          'card.track.label': 'Phases',
          'card.track.empty': 'No subagent has started yet.',
          'card.track.filter': 'Show only the subagents of this phase',
          'card.track.clear': 'All subagents',
          'card.phase.unassigned': 'Unassigned',
          'card.phase.empty': 'Untitled phase',
          'card.phase.progress': '{settled}/{total}',
          'card.agents.label': 'Subagents',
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
          'card.count.agents': '{count} 个子代理',
          'card.count.agentOne': '1 个子代理',
          'card.expand': '展开工作流运行',
          'card.collapse': '收起工作流运行',
          'card.track.label': '阶段',
          'card.track.empty': '还没有子智能体启动。',
          'card.track.filter': '只看这个阶段的子智能体',
          'card.track.clear': '全部子智能体',
          'card.phase.unassigned': '未分阶段',
          'card.phase.empty': '未命名阶段',
          'card.phase.progress': '{settled}/{total}',
          'card.agents.label': '子智能体',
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
        },
      };

      const CARD_CSS = `
.dwf-rc{position:relative;box-sizing:border-box;max-width:100%;margin:6px 0;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family);font-size:13px;line-height:20px}
.dwf-rc :focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.dwf-rc-head{display:flex;align-items:center;gap:8px;min-width:0}
.dwf-rc-status-icon{display:flex;flex:none;align-items:center;justify-content:center;width:16px;height:16px;color:var(--dsw-alias-state-idle-primary)}
.dwf-rc[data-run-status=running] .dwf-rc-status-icon{color:var(--dsw-alias-state-business-primary)}
.dwf-rc[data-run-status=completed] .dwf-rc-status-icon{color:var(--dsw-alias-state-success-primary)}
.dwf-rc[data-run-status=failed] .dwf-rc-status-icon{color:var(--dsw-alias-state-error-primary)}
.dwf-rc[data-run-status=cancelled] .dwf-rc-status-icon,.dwf-rc[data-run-status=interrupted] .dwf-rc-status-icon{color:var(--dsw-alias-state-warn-primary)}
.dwf-rc-status{flex:none;color:var(--dsw-alias-label-secondary)}
.dwf-rc-name{min-width:0;overflow:hidden;font-weight:500;text-overflow:ellipsis;white-space:nowrap}
.dwf-rc-counts{flex:none;margin-left:auto;padding-left:8px;color:var(--dsw-alias-label-tertiary);font-size:12px;white-space:nowrap}
.dwf-rc-toggle{display:inline-flex;flex:none;align-items:center;justify-content:center;width:24px;height:24px;margin:0 -4px 0 0;padding:0;border:0;border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:background-color .15s,color .15s}
@media (hover:hover){.dwf-rc-toggle:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.dwf-rc-chevron{transition:transform .15s}
.dwf-rc-toggle[aria-expanded=true] .dwf-rc-chevron{transform:rotate(180deg)}
.dwf-rc-body{margin-top:8px}
.dwf-rc-track{display:flex;align-items:flex-start;padding:2px 0 2px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin}
.dwf-rc-link{flex:1 1 32px;min-width:24px;max-width:72px;height:2px;margin-top:9px;background:var(--dsw-alias-border-l3)}
.dwf-rc-link[data-done]{background:var(--dsw-alias-state-success-primary)}
.dwf-rc-phase{display:flex;flex:0 0 auto;flex-direction:column;align-items:center;min-width:104px;max-width:168px;margin:0;padding:0 8px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
@media (hover:hover){.dwf-rc-phase:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.dwf-rc-phase[aria-pressed=true]{background:var(--dsw-alias-interactive-bg-active)}
.dwf-rc-phase-dot{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:20px}
.dwf-rc-phase-dot::before,.dwf-rc-phase-dot::after{content:'';position:absolute;height:2px;background:var(--dsw-alias-border-l3)}
.dwf-rc-phase-dot::before{right:50%;left:0}
.dwf-rc-phase-dot::after{right:0;left:50%}
.dwf-rc-phase[data-reach] .dwf-rc-phase-dot::before,.dwf-rc-phase[data-status=completed] .dwf-rc-phase-dot::after{background:var(--dsw-alias-state-success-primary)}
.dwf-rc-phase:first-child .dwf-rc-phase-dot::before,.dwf-rc-phase:last-child .dwf-rc-phase-dot::after{display:none}
.dwf-rc-dot{position:relative;display:flex;align-items:center;justify-content:center;flex:none;box-sizing:border-box;width:18px;height:18px;border:2px solid var(--dsw-alias-border-l4);border-radius:50%;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-on-color)}
.dwf-rc-phase[data-status=completed] .dwf-rc-dot{border-color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-state-success-primary)}
.dwf-rc-phase[data-status=failed] .dwf-rc-dot{border-color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-state-error-primary)}
.dwf-rc-phase[data-status=stopped] .dwf-rc-dot{border-color:var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-state-warn-primary)}
.dwf-rc-phase[data-status=running] .dwf-rc-dot{border-color:var(--dsw-alias-state-business-tertiary);border-top-color:var(--dsw-alias-state-business-primary);animation:dwf-rc-spin .8s linear infinite}
.dwf-rc-phase-name{display:block;max-width:100%;margin-top:4px;overflow:hidden;color:var(--dsw-alias-label-primary);text-overflow:ellipsis;white-space:nowrap}
.dwf-rc-phase[data-status=pending] .dwf-rc-phase-name,.dwf-rc-phase[data-status=completed] .dwf-rc-phase-name{color:var(--dsw-alias-label-secondary)}
.dwf-rc-phase[aria-pressed=true] .dwf-rc-phase-name{color:var(--dsw-alias-state-business-primary)}
.dwf-rc-phase-count{display:block;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}
.dwf-rc-empty{margin:2px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dwf-rc-agents{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px}
.dwf-rc-chip-wrap{display:inline-flex;align-items:center;box-sizing:border-box;height:26px;border:.5px solid var(--dsw-alias-border-l3);border-radius:13px;background:var(--dsw-alias-bg-layer-1)}
@media (hover:hover){.dwf-rc-chip-wrap:hover{border-color:var(--dsw-alias-border-l2)}}
.dwf-rc-chip-wrap[data-selected]{border-color:var(--dsw-alias-state-business-primary);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary)}
.dwf-rc-chip{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:220px;height:100%;margin:0;padding:0 9px 0 8px;border:0;border-radius:13px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.dwf-rc-avatar{display:inline-block;flex:none;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
.dwf-rc-avatar[data-tone='0']{background:var(--dsw-alias-state-business-primary)}
.dwf-rc-avatar[data-tone='1']{background:var(--dsw-alias-state-success-primary)}
.dwf-rc-avatar[data-tone='2']{background:var(--dsw-alias-state-warn-primary)}
.dwf-rc-avatar[data-tone='3']{background:var(--dsw-alias-state-done-primary)}
.dwf-rc-avatar[data-tone='4']{background:var(--dsw-alias-chart-messages)}
.dwf-rc-avatar[data-tone='5']{background:var(--dsw-alias-json-tree-keyword)}
.dwf-rc-avatar[data-tone='6']{background:var(--dsw-alias-state-success-secondary)}
.dwf-rc-avatar[data-tone='7']{background:var(--dsw-alias-state-warn-secondary)}
.dwf-rc-avatar--large{width:10px;height:10px}
.dwf-rc-chip-icon,.dwf-rc-chip-state{display:inline-flex;flex:none;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary)}
.dwf-rc-chip-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwf-rc-chip-wrap[data-status=running] .dwf-rc-chip-state{color:var(--dsw-alias-state-business-primary)}
.dwf-rc-chip-wrap[data-status=completed] .dwf-rc-chip-state{color:var(--dsw-alias-state-success-primary)}
.dwf-rc-chip-wrap[data-status=failed] .dwf-rc-chip-state{color:var(--dsw-alias-state-error-primary)}
.dwf-rc-chip-wrap[data-status=cancelled] .dwf-rc-chip-state,.dwf-rc-chip-wrap[data-status=interrupted] .dwf-rc-chip-state{color:var(--dsw-alias-state-warn-primary)}
.dwf-rc-spinner{width:12px;height:12px;border-width:1.5px;border-color:var(--dsw-alias-state-business-tertiary)}
.dwf-rc-status-icon .dwf-spinner{width:14px;height:14px}
.dwf-rc-stop{display:inline-flex;flex:none;align-items:center;justify-content:center;width:20px;height:20px;margin:0 3px 0 0;padding:0;border:.5px solid var(--dsw-alias-border-l3);border-radius:50%;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background-color .15s,color .15s,border-color .15s}
@media (hover:hover){.dwf-rc-stop:hover{background:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-on-color)}}
.dwf-rc-stop[aria-busy=true]{opacity:.5;cursor:progress}
.dwf-rc-clear{height:24px;margin:0;padding:0 8px;border:0;border-radius:12px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
@media (hover:hover){.dwf-rc-clear:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}
.dwf-rc-alert{display:flex;flex-basis:100%;align-items:flex-start;gap:4px;margin:0;padding:4px 6px 4px 8px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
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
@keyframes dwf-rc-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.dwf-rc-dot,.dwf-rc-spinner,.dwf-rc-chevron{animation:none;transition:none}}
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
        run.agents = run.phases.reduce((count, phase) => count + phase.members.length, 0);
        return run;
      }

      const cardPhaseLabel = (phase, t) => (phase.title === null ? t('card.phase.unassigned') : phase.title === '' ? t('card.phase.empty') : phase.title);
      const cardStatusLabel = (status, t) => t(CARD_STATUS_KEY[status] || 'card.status.running');
      const cardProjections = (sessions) => (sessions && typeof sessions.projectionsBySession === 'object' && sessions.projectionsBySession !== null ? sessions.projectionsBySession : CARD_EMPTY);
      // The Session's own folder, from the Session list: the fallback for the owner prop `cwd`.
      const cardSessionCwd = (sessions, sessionId) => (sessions && sessions.byId && sessions.byId[sessionId] ? cardText(sessions.byId[sessionId].cwd) : '');

      function cardCounts(run, t) {
        const phases = run.phases.length === 1 ? t('card.count.phaseOne') : t('card.count.phases', { count: run.phases.length });
        const agents = run.agents === 1 ? t('card.count.agentOne') : t('card.count.agents', { count: run.agents });
        return phases + ' \u00b7 ' + agents;
      }

      // A fixed colour per subagent: by child session id, else by its seq (CONTRACT §6.1).
      // Answers the tone index of .dwf-rc-avatar[data-tone].
      function cardAvatar(member) {
        const key = member.childId ? 'c:' + member.childId : 's:' + String(member.seq);
        let hash = 2166136261;
        for (let index = 0; index < key.length; index += 1) {
          hash ^= key.charCodeAt(index);
          hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0) % CARD_TONES;
      }

      // Stop-watch text: m:ss, or h:mm:ss from an hour up.
      function cardDuration(ms) {
        const total = Math.max(0, Math.floor(ms / 1000));
        const pad = (value) => (value < 10 ? '0' : '') + value;
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        return hours ? hours + ':' + pad(minutes) + ':' + pad(total % 60) : minutes + ':' + pad(total % 60);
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
      };

      // The mark of a status, at the caller's colour (running spins).
      function cardStateIcon(status) {
        if (status === 'completed') return CARD_GLYPH.check({});
        if (status === 'failed') return CARD_GLYPH.cross({});
        if (status === 'cancelled' || status === 'interrupted' || status === 'stopped') return CARD_GLYPH.stop({});
        if (status === 'running') return h('span', { className: 'dwf-spinner dwf-rc-spinner', 'aria-hidden': true });
        return null;
      }

      function cardFacts(pairs) {
        const rows = [];
        for (const [label, value] of pairs) {
          if (!value) continue;
          rows.push(h('dt', { key: 'l' + rows.length }, label), h('dd', { key: 'v' + rows.length }, value));
        }
        return rows.length ? h('dl', { className: 'dwf-rc-facts' }, rows) : null;
      }

      // ---- the card ------------------------------------------------------------------------

      function PhaseTrack({ phases, filter, onPick, t }) {
        if (!phases.length) return h('p', { className: 'dwf-rc-empty' }, t('card.track.empty'));
        const rows = [];
        phases.forEach((phase, index) => {
          // The track is green up to and through every phase that settled cleanly.
          const reached = index > 0 && phases[index - 1].status === 'completed';
          if (index) rows.push(h('span', { key: 'link' + index, className: 'dwf-rc-link', 'data-done': reached ? '' : undefined, 'aria-hidden': true }));
          const mark = phase.status === 'completed' ? CARD_GLYPH.check({ width: 10, height: 10, strokeWidth: 2.25 })
            : phase.status === 'failed' ? CARD_GLYPH.cross({ width: 10, height: 10, strokeWidth: 2.25 })
              : phase.status === 'stopped' ? CARD_GLYPH.stop({ width: 10, height: 10 }) : null;
          const progress = t('card.phase.progress', { settled: phase.settled, total: phase.total });
          rows.push(h('button', {
            key: phase.key,
            type: 'button',
            className: 'dwf-rc-phase',
            'data-status': phase.status,
            'data-reach': reached ? '' : undefined,
            'aria-pressed': filter === phase.key,
            'aria-label': cardPhaseLabel(phase, t) + ', ' + cardStatusLabel(phase.status, t) + ', ' + progress,
            title: t('card.track.filter'),
            onClick: () => onPick(phase.key),
          },
          h('span', { className: 'dwf-rc-phase-dot' }, h('span', { className: 'dwf-rc-dot' }, mark)),
          h('span', { className: 'dwf-rc-phase-name' }, cardPhaseLabel(phase, t)),
          h('span', { className: 'dwf-rc-phase-count' }, progress)));
        });
        return h('div', { className: 'dwf-rc-track', role: 'group', 'aria-label': t('card.track.label') }, rows);
      }

      function AgentChip({ member, selected, stopping, canStop, onPick, onStop, t }) {
        const name = member.label || t('card.agent.unnamed');
        const state = cardStatusLabel(member.status, t);
        return h('span', { className: 'dwf-rc-chip-wrap', 'data-status': member.status, 'data-selected': selected ? '' : undefined },
          h('button', { type: 'button', className: 'dwf-rc-chip', 'aria-pressed': selected, title: name + ' \u00b7 ' + state, onClick: onPick },
            h('span', { className: 'dwf-rc-avatar', 'data-tone': cardAvatar(member), 'aria-hidden': true }),
            h('span', { className: 'dwf-rc-chip-name' }, name),
            h('span', { className: 'dwf-rc-chip-state' }, cardStateIcon(member.status))),
          canStop && member.status === 'running' && member.childId
            ? h('button', {
              type: 'button', className: 'dwf-rc-stop', 'aria-busy': stopping, disabled: stopping,
              'aria-label': t('card.agent.stopFor', { name }), title: t('card.agent.stop'), onClick: onStop,
            }, CARD_GLYPH.stop({ width: 12, height: 12 }))
            : null);
      }

      function AgentPanel({ member, phase, now, lang, canOpen, canStop, stopping, openError, onOpen, onStop, onClose, t }) {
        const name = member.label || t('card.agent.unnamed');
        const start = Date.parse(member.startedAt || '');
        const end = Date.parse(member.endedAt || '');
        const duration = Number.isFinite(start)
          ? cardDuration((member.status === 'running' || !Number.isFinite(end) ? now : end) - start)
          : '';
        return h('div', { className: 'dwf-rc-panel', role: 'region', 'aria-label': t('card.agent.detailFor', { name }) },
          h('div', { className: 'dwf-rc-panel-head' },
            h('span', { className: 'dwf-rc-avatar dwf-rc-avatar--large', 'data-tone': cardAvatar(member), 'aria-hidden': true }),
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

      // The run's log() lines, with the saved workflow's source when its name still resolves.
      function ScriptPanel({ run, timeline, cwd, now, t, getLang, onClose }) {
        const name = run.name;
        const canLoad = Boolean(cwd && name);
        const source = useResource((signal) => api.get(cwd, name, undefined, signal), { enabled: canLoad, key: canLoad ? cwd + '\n' + name : null });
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
        const [filter, setFilter] = useState(null); // the key of the one phase whose members are shown
        const pick = useCallback((value) => setPanel((prev) => (prev === value ? null : value)), []);
        const pickPhase = useCallback((key) => {
          setFilter((prev) => (prev === key ? null : key));
          setPanel(null);
        }, []);
        const activeFilter = run.phases.some((phase) => phase.key === filter) ? filter : null;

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

        // ---- what is on display ----------------------------------------------------------
        const all = members;
        const shown = activeFilter === null ? all : (run.phases.find((phase) => phase.key === activeFilter) || { members: [] }).members;
        const selected = typeof panel === 'number' ? all.find((member) => member.seq === panel) || null : null;
        const selectedPhase = selected ? run.phases.find((phase) => phase.members.some((member) => member.seq === selected.seq)) || null : null;
        const nameOf = (seq) => {
          const member = all.find((item) => item.seq === seq);
          return (member && member.label) || t('card.agent.unnamed');
        };
        const open = Boolean(openState.open);
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return;
          if (panel !== null) { setPanel(null); event.preventDefault(); return; }
          if (activeFilter !== null) { setFilter(null); event.preventDefault(); }
        };

        return h('section', { className: 'dwf-rc', 'data-run-status': run.status, 'data-dwf-run': runId || undefined, 'aria-label': t('card.run.label', { name: run.name }), onKeyDown },
          h('div', { className: 'dwf-rc-head' },
            h('span', { className: 'dwf-rc-status-icon' }, cardStateIcon(run.status)),
            h('span', { className: 'dwf-rc-status' }, cardStatusLabel(run.status, t)),
            h('span', { className: 'dwf-rc-name', title: run.name }, run.name),
            h('span', { className: 'dwf-rc-counts' }, cardCounts(run, t)),
            h('button', {
              type: 'button', className: 'dwf-rc-toggle', 'aria-expanded': open, 'aria-controls': open ? bodyId : undefined,
              'aria-label': open ? t('card.collapse') : t('card.expand'), onClick: toggleOpen,
            }, CARD_GLYPH.chevron({ className: 'dwf-rc-chevron' }))),
          open
            ? h('div', { className: 'dwf-rc-body', id: bodyId },
              h(PhaseTrack, { phases: run.phases, filter: activeFilter, onPick: pickPhase, t }),
              h('div', { className: 'dwf-rc-agents', role: 'group', 'aria-label': t('card.agents.label') },
                h('span', { className: 'dwf-rc-chip-wrap', 'data-selected': panel === 'script' ? '' : undefined },
                  h('button', { type: 'button', className: 'dwf-rc-chip', 'aria-pressed': panel === 'script', onClick: () => pick('script') },
                    h('span', { className: 'dwf-rc-chip-icon' }, CARD_GLYPH.script({ width: 12, height: 12 })),
                    h('span', { className: 'dwf-rc-chip-name' }, t('card.script.label')))),
                shown.map((member) => h(AgentChip, {
                  key: member.seq, member, t,
                  selected: panel === member.seq, stopping: stopping.has(member.seq), canStop,
                  onPick: () => pick(member.seq), onStop: () => stop(member),
                })),
                activeFilter !== null ? h('button', { type: 'button', className: 'dwf-rc-clear', onClick: () => setFilter(null) }, t('card.track.clear')) : null,
                [...stopErrors].map(([seq, message]) => h('p', { key: seq, className: 'dwf-rc-alert', role: 'alert' },
                  h('span', { className: 'dwf-rc-alert-text' }, t('card.agent.stopFailed', { name: nameOf(seq), message })),
                  h('button', { type: 'button', className: 'dwf-rc-panel-close', 'aria-label': t('card.close'), onClick: () => dismissStopError(seq) }, CARD_GLYPH.close({ width: 12, height: 12 })))),
              ),
              panel === 'script' ? h(ScriptPanel, { run, timeline, cwd: props.cwd || sessionCwd, now, t, getLang, onClose: closePanel }) : null,
              selected ? h(AgentPanel, {
                key: selected.seq, member: selected, phase: selectedPhase, now, lang, t,
                canOpen, canStop, stopping: stopping.has(selected.seq), openError,
                onOpen: () => openChild(selected), onStop: () => stop(selected), onClose: closePanel,
              }) : null)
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
