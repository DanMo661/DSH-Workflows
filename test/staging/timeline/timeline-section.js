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
