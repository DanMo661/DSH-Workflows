'use strict';
// Timelines of docs/CONTRACT.md §4 for the run-timeline suite, keyed by the engine run id the
// Host keeps them under: `RunRecord.runId` (the `run-*` of fixtures.cjs), which is what the
// page asks for once a run-history row is clicked. A running fixture is built against a clock
// so its "running for" labels come out in whole seconds; finished ones use fixed stamps.
const ago = (now, seconds) => new Date(now - seconds * 1000).toISOString();

/**
 * The wall clock. Build a running fixture with it right before the page mounts: the view
 * samples `now` when it mounts, a moment later, so anything the fixture dates "N seconds ago"
 * then reads as exactly N seconds for the first second.
 */
const clock = () => Date.now();

/** A run in progress: 3m 12s old. Phases and nodes arrive out of order on purpose. */
function timelineRunning(now = clock()) {
  return {
    runId: 'run-3', name: 'code-review', status: 'running', startedAt: ago(now, 192),
    phases: [
      { key: 'fix', title: '修复', startedAt: ago(now, 50), agents: [
        { seq: 4, label: 'planner', status: 'running', startedAt: ago(now, 30) },
        { seq: 3, label: 'fixer', childId: 'child-fixer', status: 'running', startedAt: ago(now, 45) },
      ] },
      { key: 'review', title: '审查', startedAt: ago(now, 190), endedAt: ago(now, 60), agents: [
        { seq: 2, label: 'reviewer-api', childId: 'child-api', status: 'completed', startedAt: ago(now, 120), endedAt: ago(now, 60), detail: 'Found 2 issues in the auth module.' },
        { seq: 1, label: 'reviewer-auth', childId: 'child-auth', status: 'completed', startedAt: ago(now, 190), endedAt: ago(now, 130), detail: 'No blocking issues; one nit: rename fetchUser to loadUser.' },
      ] },
    ],
    agents: [{ seq: 5, label: 'notifier', childId: 'child-notifier', status: 'running', startedAt: ago(now, 10) }],
    log: [
      { t: ago(now, 190), message: '开始审查：focus=auth' },
      { t: ago(now, 150), message: 'reviewer-auth 完成' },
      { t: ago(now, 60), message: '审查结束：2 个问题' },
      { t: ago(now, 45), message: '开始修复' },
    ],
  };
}

/** A failed run (12 minutes): the open phase takes the run's outcome, a node fails with a long error. */
function timelineFailed() {
  return {
    runId: 'run-2', name: 'code-review', status: 'failed',
    startedAt: '2026-11-29T18:30:00.000Z', endedAt: '2026-11-29T18:42:00.000Z',
    phases: [
      { key: 'review', title: '审查', startedAt: '2026-11-29T18:30:00.000Z', endedAt: '2026-11-29T18:38:00.000Z', agents: [
        { seq: 1, label: 'reviewer', childId: 'child-reviewer', status: 'completed', startedAt: '2026-11-29T18:30:00.000Z', endedAt: '2026-11-29T18:38:00.000Z', detail: 'Report: 3 findings.' },
      ] },
      { key: 'fix', title: '修复', startedAt: '2026-11-29T18:38:30.000Z', agents: [
        { seq: 2, label: 'fixer', childId: 'child-fixer', status: 'failed', startedAt: '2026-11-29T18:38:30.000Z', endedAt: '2026-11-29T18:41:00.000Z',
          detail: 'Error: AGENT_START provider not registered\n    at start (dsh-workflow-ptc/lib/index.js:412:19)\n    at Object.start (dsh-workflow/src/index.ts:158:30)' },
        { seq: 3, label: 'verifier', status: 'cancelled', startedAt: '2026-11-29T18:41:00.000Z' },
      ] },
    ],
    agents: [],
    log: [{ t: '2026-11-29T18:38:31.000Z', message: 'fixer failed, stopping' }],
  };
}

/** A completed run (5 minutes) without any log output; its node has no `detail` at all. */
function timelineCompleted() {
  return {
    runId: 'run-1', name: 'code-review', status: 'completed',
    startedAt: '2026-11-28T08:00:00.000Z', endedAt: '2026-11-28T08:05:00.000Z',
    phases: [{ key: 'review', title: '审查', startedAt: '2026-11-28T08:00:00.000Z', endedAt: '2026-11-28T08:03:00.000Z', agents: [
      { seq: 1, label: 'reviewer', childId: 'child-reviewer', status: 'completed', startedAt: '2026-11-28T08:00:10.000Z', endedAt: '2026-11-28T08:02:40.000Z' },
    ] }],
    agents: [],
    log: [],
  };
}

/** A cancelled run (30 seconds) whose only phase never closed. */
function timelineCancelled() {
  return {
    runId: 'run-0', name: 'code-review', status: 'cancelled',
    startedAt: '2026-11-27T08:00:00.000Z', endedAt: '2026-11-27T08:00:30.000Z',
    phases: [{ key: 'review', title: '审查', startedAt: '2026-11-27T08:00:00.000Z', agents: [] }],
    agents: [],
    log: [],
  };
}

/** A run that just started: 5 seconds old, no phase, no sub-agent, no log yet. */
function timelineEmpty(now = clock()) {
  return { runId: 'run-3', name: 'code-review', status: 'running', startedAt: ago(now, 5), phases: [], agents: [], log: [] };
}

/** `count` log lines, one per second, numbered from 1 (what the Host keeps is capped at 200). */
function timelineLongLog(count, now = clock()) {
  return {
    runId: 'run-1', name: 'code-review', status: 'running', startedAt: ago(now, count + 10), phases: [], agents: [],
    log: Array.from({ length: count }, (unused, index) => ({ t: ago(now, count - index), message: 'line ' + (index + 1) })),
  };
}

/** A payload with the arrays missing or full of junk: the view shows what is there and nothing breaks. */
function timelineMalformed(now = clock()) {
  return {
    runId: 'run-3', name: 'code-review', status: 'running', startedAt: ago(now, 5),
    phases: [{ key: 'orphan', title: '孤儿阶段', startedAt: ago(now, 3) }, null, 'junk'],
    log: [null, { t: 'not-a-date', message: 'ok' }, { message: 42 }],
  };
}

/**
 * A `timeline` route answering `table[runId]` the way the Host does: a Timeline as JSON, or a
 * function returning a route spec (a promise to hold the answer, an error, ...). Any other run
 * answers 404 not_found, as after a restart (or for a record with no engine run id at all).
 */
function timelineRoute(table) {
  return (record) => {
    const runId = record.query.get('runId');
    const answer = Object.prototype.hasOwnProperty.call(table, runId) ? table[runId] : undefined;
    if (answer === undefined) return { status: 404, json: { error: { code: 'not_found', message: 'timeline not found: ' + runId } } };
    return typeof answer === 'function' ? answer(record) : { json: answer };
  };
}

/** `POST /run` answers: a run of its own, or the approval fallback that hands it to the session's Agent. */
const runAnswers = {
  ok: { json: { ok: true, runId: 'run-9', jobId: 'job-9', sessionId: 's-new' } },
  handoff: { json: { ok: true, handoff: true, sessionId: 's-new' } },
};

module.exports = {
  clock, timelineRunning, timelineFailed, timelineCompleted, timelineCancelled, timelineEmpty, timelineLongLog, timelineMalformed, timelineRoute, runAnswers,
};
