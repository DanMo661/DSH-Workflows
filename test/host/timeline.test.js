import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CLAIM_GRACE_MS, MAX_LOG_LINES, MAX_TIMELINES, TIMELINE_EVENTS,
  agentStatusOf, applyTimelineEvent, clipDetail, createTimelineStore,
} from '../../lib/timeline.js'

const T0 = Date.UTC(2026, 11, 2, 0, 0, 0)
const at = (seconds) => new Date(T0 + seconds * 1000).toISOString()
const info = (id = 'run-1', name = 'review') => ({ id, meta: { name, description: 'd' } })
/** Emit one event for run-1, `seconds` after T0. */
const emit = (timeline, name, extra, seconds = 0, runInfo = info()) => applyTimelineEvent(timeline, name, runInfo, extra, T0 + seconds * 1000)
const started = (seconds = 0) => emit(undefined, 'workflow/start', undefined, seconds)

/** Fake timers: `setTimer` records its callback, `fire()` runs them all. */
function fakeTimers() {
  const timers = new Set()
  const delays = []
  return {
    delays,
    setTimer: (fn, delay) => { const timer = { fn, cancelled: false }; timers.add(timer); delays.push(delay); return timer },
    clearTimer: (timer) => { if (timer) { timer.cancelled = true; timers.delete(timer) } },
    fire: () => { for (const timer of [...timers]) { timers.delete(timer); timer.fn() } },
    pending: () => timers.size,
  }
}

test('timeline: a run goes through the six engine events and comes out as a timeline', () => {
  let tl = started(0)
  assert.deepEqual(tl, { runId: 'run-1', name: 'review', status: 'running', startedAt: at(0), phases: [], agents: [], log: [] })
  tl = emit(tl, 'workflow/phase', '审查', 1)
  tl = emit(tl, 'workflow/log', 'starting', 2)
  tl = emit(tl, 'workflow/agent-start', { seq: 1, label: 'reviewer', phase: '审查', childId: 'child-1' }, 3)
  tl = emit(tl, 'workflow/agent-end', { seq: 1, label: 'reviewer', phase: '审查', childId: 'child-1', outcome: 'completed' }, 4)
  tl = emit(tl, 'workflow/phase', '汇总', 5)
  tl = emit(tl, 'workflow/end', { stopReason: 'completed', agentsStarted: 1 }, 6)
  assert.deepEqual(tl, {
    runId: 'run-1',
    name: 'review',
    status: 'completed',
    startedAt: at(0),
    endedAt: at(6),
    phases: [
      { key: 'phase-1', title: '审查', startedAt: at(1), endedAt: at(5), agents: [{ seq: 1, label: 'reviewer', childId: 'child-1', status: 'completed', startedAt: at(3), endedAt: at(4) }] },
      { key: 'phase-2', title: '汇总', startedAt: at(5), endedAt: at(6), agents: [] },
    ],
    agents: [],
    log: [{ t: at(2), message: 'starting' }],
  })
})

test('timeline: phases open in order and close when the next one starts or the run ends', () => {
  let tl = started()
  tl = emit(tl, 'workflow/phase', 'A', 1)
  assert.deepEqual(tl.phases, [{ key: 'phase-1', title: 'A', startedAt: at(1), agents: [] }])
  // Repeating the current phase is not a new phase.
  assert.equal(emit(tl, 'workflow/phase', 'A', 2), tl)
  tl = emit(tl, 'workflow/phase', 'B', 3)
  assert.deepEqual(tl.phases.map((phase) => [phase.key, phase.title, phase.endedAt]), [['phase-1', 'A', at(3)], ['phase-2', 'B', undefined]])
  // Coming back to an earlier title opens a third phase with its own key.
  tl = emit(tl, 'workflow/phase', 'A', 4)
  assert.deepEqual(tl.phases.map((phase) => [phase.key, phase.title]), [['phase-1', 'A'], ['phase-2', 'B'], ['phase-3', 'A']])
  tl = emit(tl, 'workflow/end', { stopReason: 'error', error: 'boom', agentsStarted: 0 }, 9)
  assert.ok(tl.phases.every((phase) => phase.endedAt !== undefined))
  assert.equal(tl.phases[2].endedAt, at(9))
  assert.equal(tl.status, 'failed')
  assert.equal(tl.endedAt, at(9))
})

test('timeline: an agent joins the phase it names, or stands alone without one', () => {
  let tl = started()
  // No phase() call and no phase option: a top-level node.
  tl = emit(tl, 'workflow/agent-start', { seq: 1, label: 'free', childId: 'c1' }, 1)
  assert.deepEqual(tl.agents, [{ seq: 1, label: 'free', childId: 'c1', status: 'running', startedAt: at(1) }])
  // An agent naming a phase the script never entered gets an entry for it.
  tl = emit(tl, 'workflow/agent-start', { seq: 2, label: 'named', phase: 'later' }, 2)
  assert.deepEqual(tl.phases, [{ key: 'phase-1', title: 'later', startedAt: at(2), agents: [{ seq: 2, label: 'named', status: 'running', startedAt: at(2) }] }])
  // A later agent with the same title joins that phase, not a new one.
  tl = emit(tl, 'workflow/agent-start', { seq: 3, label: 'named too', phase: 'later', childId: 'c3' }, 3)
  assert.deepEqual(tl.phases[0].agents.map((node) => node.seq), [2, 3])
  // End events find their node wherever it lives and map the outcome.
  tl = emit(tl, 'workflow/agent-end', { seq: 1, label: 'free', childId: 'c1', outcome: 'failed' }, 4)
  tl = emit(tl, 'workflow/agent-end', { seq: 2, label: 'named', phase: 'later', outcome: 'cancelled' }, 5)
  assert.deepEqual(tl.agents, [{ seq: 1, label: 'free', childId: 'c1', status: 'failed', startedAt: at(1), endedAt: at(4) }])
  assert.deepEqual(tl.phases[0].agents.map((node) => [node.seq, node.status, node.endedAt]), [[2, 'cancelled', at(5)], [3, 'running', undefined]])
  // An end for an unknown seq changes nothing; a run end settles what is still running.
  assert.equal(emit(tl, 'workflow/agent-end', { seq: 99, outcome: 'completed' }, 6), tl)
  tl = emit(tl, 'workflow/end', { stopReason: 'cancelled', agentsStarted: 3 }, 7)
  assert.deepEqual(tl.phases[0].agents[1], { seq: 3, label: 'named too', childId: 'c3', status: 'cancelled', startedAt: at(3), endedAt: at(7) })
  assert.equal(tl.status, 'cancelled')
})

test('timeline: end events carry no result text, so detail stays unset unless one shows up', () => {
  let tl = started()
  tl = emit(tl, 'workflow/agent-start', { seq: 1, label: 'a' }, 1)
  tl = emit(tl, 'workflow/agent-end', { seq: 1, label: 'a', outcome: 'completed' }, 2)
  assert.equal('detail' in tl.agents[0], false)
  tl = emit(tl, 'workflow/agent-start', { seq: 2, label: '' }, 3)
  tl = emit(tl, 'workflow/agent-end', { seq: 2, label: 'late label', outcome: 'failed', error: 'x'.repeat(600) }, 4)
  assert.equal(tl.agents[1].label, 'late label')
  assert.equal(tl.agents[1].detail.length, 501)
  assert.equal(tl.agents[1].detail.endsWith('…'), true)
  assert.equal(agentStatusOf('completed'), 'completed')
  assert.equal(agentStatusOf('cancelled'), 'cancelled')
  assert.equal(agentStatusOf('failed'), 'failed')
  assert.equal(agentStatusOf('something-else'), 'failed')
  assert.equal(clipDetail(undefined), undefined)
  assert.equal(clipDetail(''), undefined)
})

test('timeline: the log keeps the newest lines only', () => {
  let tl = started()
  for (let i = 0; i < MAX_LOG_LINES + 20; i += 1) tl = emit(tl, 'workflow/log', `line ${i}`, i + 1)
  assert.equal(tl.log.length, MAX_LOG_LINES)
  assert.equal(tl.log[0].message, 'line 20')
  assert.equal(tl.log.at(-1).message, `line ${MAX_LOG_LINES + 19}`)
  assert.equal(tl.log.at(-1).t, at(MAX_LOG_LINES + 20))
})

test('timeline: events that arrive before workflow/start are buffered, and nothing is mutated', () => {
  const first = emit(undefined, 'workflow/log', 'early', 1)
  assert.equal(first.runId, 'run-1')
  assert.equal(first.name, '')
  const frozen = Object.freeze(started())
  const next = emit(frozen, 'workflow/phase', 'A', 1)
  assert.equal(frozen.phases.length, 0)
  assert.equal(next.phases.length, 1)
  assert.deepEqual(emit(frozen, 'something/else', 1, 1), frozen)
  // start after a buffered event fills in the name and keeps the event.
  const late = emit(first, 'workflow/start', undefined, 2)
  assert.equal(late.name, 'review')
  assert.equal(late.log.length, 1)
})

test('timeline: the store buffers every run, keeps claimed ones and forgets the rest', () => {
  const timers = fakeTimers()
  let clock = T0
  const store = createTimelineStore({ now: () => clock, setTimer: timers.setTimer, clearTimer: timers.clearTimer })
  // The model's own run: observed, never claimed.
  store.onEvent('workflow/start', info('model-run', 'theirs'), undefined)
  store.onEvent('workflow/log', info('model-run', 'theirs'), 'not ours')
  assert.equal(store.buffered(), 1)
  assert.equal(store.get('model-run'), undefined)
  assert.deepEqual(timers.delays, [CLAIM_GRACE_MS])
  // Our run: events arrive while tools.execute is still pending, then the runner claims the id.
  store.onEvent('workflow/start', info('ours', 'echo'), undefined)
  store.onEvent('workflow/log', info('ours', 'echo'), 'echo run')
  assert.equal(store.get('ours'), undefined)
  store.claim('ours', { name: 'echo' })
  assert.equal(store.size(), 1)
  assert.equal(store.buffered(), 1)
  const tl = store.get('ours')
  assert.equal(tl.name, 'echo')
  assert.deepEqual(tl.log, [{ t: at(0), message: 'echo run' }])
  // Later events keep flowing into the claimed timeline.
  clock = T0 + 1000
  store.onEvent('workflow/end', info('ours', 'echo'), { stopReason: 'completed', agentsStarted: 0 })
  assert.equal(store.get('ours').status, 'completed')
  assert.equal(store.get('ours').endedAt, at(1))
  // get() hands out a copy.
  tl.log.push('forged')
  assert.equal(store.get('ours').log.length, 1)
  // The unclaimed one is dropped when its grace timer fires; a claimed one has no timer.
  timers.fire()
  assert.equal(store.buffered(), 0)
  assert.equal(store.size(), 1)
})

test('timeline: a run whose start was never seen still gets a timeline, and only the newest are kept', () => {
  const timers = fakeTimers()
  const store = createTimelineStore({ now: () => T0, max: 3, setTimer: timers.setTimer, clearTimer: timers.clearTimer })
  const claimed = store.claim('unseen', { name: 'quiet' })
  assert.deepEqual(claimed, { runId: 'unseen', name: 'quiet', status: 'running', startedAt: at(0), phases: [], agents: [], log: [] })
  store.onEvent('workflow/log', info('unseen', 'quiet'), 'late event')
  assert.equal(store.get('unseen').log.length, 1)
  for (const id of ['b', 'c', 'd']) store.claim(id)
  assert.equal(store.size(), 3)
  assert.equal(store.get('unseen'), undefined)
  assert.deepEqual(['b', 'c', 'd'].map((id) => store.get(id)?.runId), ['b', 'c', 'd'])
  // Claiming the same run twice keeps what is there.
  store.onEvent('workflow/log', info('d', ''), 'one')
  store.claim('d')
  assert.equal(store.get('d').log.length, 1)
  // More unclaimed runs than the cap: the oldest are dropped at once.
  for (let i = 0; i < 25; i += 1) store.onEvent('workflow/start', info(`m${i}`, ''), undefined)
  assert.equal(store.buffered(), 20)
  assert.equal(timers.delays.length, 25)
  store.dispose()
  assert.equal(store.buffered(), 0)
  assert.equal(store.size(), 0)
  assert.equal(timers.pending(), 0)
  assert.equal(MAX_TIMELINES, 50)
  assert.deepEqual(TIMELINE_EVENTS, ['workflow/start', 'workflow/phase', 'workflow/log', 'workflow/agent-start', 'workflow/agent-end', 'workflow/end'])
})
