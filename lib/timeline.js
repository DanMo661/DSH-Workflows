/**
 * In-memory run timelines (CONTRACT.md section 4, `GET /timeline`), shaped like ZCode's run panel:
 * phases in order, one node per subagent, the script's `log()` lines.
 *
 * The engine reports every workflow run in the process through six events:
 *   workflow/start (info), workflow/phase (info, title), workflow/log (info, message),
 *   workflow/agent-start (info, agent), workflow/agent-end (info, agent), workflow/end (info, result)
 * with `info = { id, meta }` (dsh-workflow/src/types.ts) and
 * `agent = { seq, label, childId, phase? }` plus `outcome` on the end
 * (dsh-workflow-ptc/src/host.ts, `agentInfo`). The events carry no timestamps, so receipt time is used,
 * and no per-agent result text, so `AgentNode.detail` stays unset.
 *
 * `workflow/start` fires synchronously inside `engine.start()`, before the caller learns the run id,
 * so events are buffered by run id and the timeline is kept only once the runner claims that id.
 * Timelines of runs the plugin did not start (the model's own) are dropped after a grace period.
 *
 * Persistence (section 9.2) is kept out of this module: `onChange` reports every change of a kept
 * timeline to whoever writes it to disk, and `storage.read` is asked when memory has nothing.
 */
import { statusOfStop } from './runs.js'

export const MAX_TIMELINES = 50
export const MAX_LOG_LINES = 200
export const DETAIL_MAX_CHARS = 500
/** An observed but unclaimed timeline (a run the plugin did not start) is dropped after this long. */
export const CLAIM_GRACE_MS = 60_000
const MAX_UNCLAIMED = 20

/** The engine events a timeline is built from. */
export const TIMELINE_EVENTS = ['workflow/start', 'workflow/phase', 'workflow/log', 'workflow/agent-start', 'workflow/agent-end', 'workflow/end']

const iso = (time) => new Date(time).toISOString()

/** `WorkflowAgentEndInfo.outcome` -> `AgentNode.status`; anything unknown counts as failed. */
export function agentStatusOf(outcome) {
  switch (outcome) {
    case 'completed': return 'completed'
    case 'cancelled': return 'cancelled'
    default: return 'failed'
  }
}

/** The first characters of a result or error text (`AgentNode.detail`). */
export function clipDetail(text) {
  if (typeof text !== 'string' || text === '') return undefined
  return text.length > DETAIL_MAX_CHARS ? `${text.slice(0, DETAIL_MAX_CHARS)}…` : text
}

function emptyTimeline(runId, at, name = '') {
  return { runId, name, status: 'running', startedAt: at, phases: [], agents: [], log: [] }
}

/** Give every phase that is still open the same end time. */
function closePhases(phases, at) {
  return phases.map((phase) => (phase.endedAt === undefined ? { ...phase, endedAt: at } : phase))
}

/** Update the node with this `seq` wherever it lives (inside a phase or at the top level). */
function updateNode(timeline, seq, update) {
  for (let p = 0; p < timeline.phases.length; p += 1) {
    const phase = timeline.phases[p]
    const index = phase.agents.findIndex((node) => node.seq === seq)
    if (index < 0) continue
    return { ...timeline, phases: timeline.phases.map((item, i) => (i === p ? { ...item, agents: item.agents.map((node, j) => (j === index ? update(node) : node)) } : item)) }
  }
  if (!timeline.agents.some((node) => node.seq === seq)) return timeline
  return { ...timeline, agents: timeline.agents.map((node) => (node.seq === seq ? update(node) : node)) }
}

/**
 * Fold one engine event into a timeline. Pure: the timeline is never mutated.
 * @param {object|undefined} timeline - the timeline so far, or `undefined` before `workflow/start`.
 * @param {string} name - event name (`workflow/…`).
 * @param {{ id: string, meta?: object }} info - the run identity carried by every event.
 * @param {unknown} extra - the title, the log message, the agent info or the result, per event.
 * @param {number} time - receipt time in epoch milliseconds.
 * @returns the next timeline (the same object when the event changes nothing).
 */
export function applyTimelineEvent(timeline, name, info, extra, time) {
  const runId = String(info?.id)
  const at = iso(time)
  const current = timeline ?? emptyTimeline(runId, at)
  switch (name) {
    case 'workflow/start':
      return { ...current, name: String(info?.meta?.name ?? ''), startedAt: at }

    case 'workflow/phase': {
      const title = String(extra ?? '')
      const phases = closePhases(current.phases, at)
      const last = phases.at(-1)
      // Calling phase() again with the current title does not open a second phase.
      if (last !== undefined && current.phases.at(-1).endedAt === undefined && last.title === title) return current
      return { ...current, phases: [...phases, { key: `phase-${phases.length + 1}`, title, startedAt: at, agents: [] }] }
    }

    case 'workflow/log': {
      const log = [...current.log, { t: at, message: String(extra ?? '') }]
      return { ...current, log: log.length > MAX_LOG_LINES ? log.slice(log.length - MAX_LOG_LINES) : log }
    }

    case 'workflow/agent-start': {
      const agent = extra ?? {}
      const node = {
        seq: agent.seq,
        label: String(agent.label ?? ''),
        ...(agent.childId === undefined || agent.childId === null ? {} : { childId: String(agent.childId) }),
        status: 'running',
        startedAt: at,
      }
      // An agent belongs to the phase it names (its `phase` option, else the current phase() title);
      // a phase the script only named in an option gets an entry of its own. Without one it stands alone.
      if (typeof agent.phase !== 'string' || agent.phase === '') return { ...current, agents: [...current.agents, node] }
      const phases = [...current.phases]
      let index = -1
      for (let i = phases.length - 1; i >= 0; i -= 1) {
        if (phases[i].title === agent.phase) { index = i; break }
      }
      if (index < 0) {
        phases.push({ key: `phase-${phases.length + 1}`, title: agent.phase, startedAt: at, agents: [] })
        index = phases.length - 1
      }
      phases[index] = { ...phases[index], agents: [...phases[index].agents, node] }
      return { ...current, phases }
    }

    case 'workflow/agent-end': {
      const agent = extra ?? {}
      const detail = clipDetail(agent.error ?? agent.result ?? agent.detail)
      return updateNode(current, agent.seq, (node) => ({
        ...node,
        status: agentStatusOf(agent.outcome),
        endedAt: at,
        ...(node.childId === undefined && agent.childId ? { childId: String(agent.childId) } : {}),
        ...(node.label === '' && agent.label !== undefined ? { label: String(agent.label) } : {}),
        ...(detail === undefined ? {} : { detail }),
      }))
    }

    case 'workflow/end': {
      const status = statusOfStop(extra?.stopReason)
      const settle = (node) => (node.status === 'running' ? { ...node, status: 'cancelled', endedAt: at } : node)
      return {
        ...current,
        status,
        endedAt: at,
        phases: closePhases(current.phases, at).map((phase) => ({ ...phase, agents: phase.agents.map(settle) })),
        agents: current.agents.map(settle),
      }
    }

    default:
      return current
  }
}

/**
 * Timeline store: buffers engine events by run id, keeps the timelines of claimed (plugin-started)
 * runs, at most `max` of the most recent, and forgets unclaimed ones after `graceMs`.
 * @param {object} [options] - `{ now, max, graceMs, setTimer, clearTimer }`, replaceable in tests;
 *   `onChange(runId, timeline, { final })` is called after every change of a kept timeline
 *   (`final` on `workflow/end`); `storage.read(runId)` returns a timeline kept elsewhere, or `undefined`.
 */
export function createTimelineStore({
  now = Date.now, max = MAX_TIMELINES, graceMs = CLAIM_GRACE_MS, setTimer = setTimeout, clearTimer = clearTimeout,
  onChange = () => {}, storage,
} = {}) {
  /** Claimed timelines, in start order (the first key is the oldest). */
  const runs = new Map()
  /** Observed but unclaimed: run id -> `{ timeline, timer }`. */
  const unclaimed = new Map()

  const forgetLater = (key) => setTimer(() => { unclaimed.delete(key) }, graceMs)

  const onEvent = (name, info, extra) => {
    const id = info?.id
    if (id === undefined || id === null) return
    const key = String(id)
    const time = now()
    if (runs.has(key)) {
      runs.set(key, applyTimelineEvent(runs.get(key), name, info, extra, time))
      onChange(key, runs.get(key), { final: name === 'workflow/end' })
      return
    }
    const buffered = unclaimed.get(key)
    if (buffered !== undefined) {
      buffered.timeline = applyTimelineEvent(buffered.timeline, name, info, extra, time)
      return
    }
    unclaimed.set(key, { timeline: applyTimelineEvent(undefined, name, info, extra, time), timer: forgetLater(key) })
    unclaimed.get(key).timer?.unref?.()
    while (unclaimed.size > MAX_UNCLAIMED) {
      const oldest = unclaimed.keys().next().value
      clearTimer(unclaimed.get(oldest).timer)
      unclaimed.delete(oldest)
    }
  }

  return {
    onEvent,

    /**
     * Keep the timeline of a run the plugin started. Events already buffered for it are kept;
     * a run whose `workflow/start` was never seen gets an empty timeline so the route can answer.
     */
    claim(runId, { name = '' } = {}) {
      const key = String(runId)
      if (runs.has(key)) return runs.get(key)
      const buffered = unclaimed.get(key)
      let timeline
      if (buffered !== undefined) {
        clearTimer(buffered.timer)
        unclaimed.delete(key)
        timeline = buffered.timeline
      } else {
        timeline = emptyTimeline(key, iso(now()), name)
      }
      runs.set(key, timeline)
      // The oldest timelines go; one still `running` would otherwise stay "running" on disk for
      // ever, so it is settled (cancelled) and written once more before it is forgotten.
      while (runs.size > max) {
        const [evictedId, evicted] = runs.entries().next().value
        runs.delete(evictedId)
        if (evicted.status === 'running') onChange(evictedId, applyTimelineEvent(evicted, 'workflow/end', { id: evictedId }, { stopReason: 'cancelled' }, now()), { final: true })
      }
      onChange(key, timeline, { final: timeline.status !== 'running' })
      return timeline
    },

    /** A copy of the timeline, or `undefined` when the run is unknown, evicted or from before a restart. */
    get(runId) {
      const timeline = runs.get(String(runId))
      return timeline === undefined ? undefined : structuredClone(timeline)
    },

    /** A kept timeline that is no longer in memory (from before a restart), or `undefined`. */
    read(runId) {
      if (typeof storage?.read !== 'function') return undefined
      return storage.read(String(runId))
    },

    size() { return runs.size },
    buffered() { return unclaimed.size },

    dispose() {
      for (const entry of unclaimed.values()) clearTimer(entry.timer)
      unclaimed.clear()
      runs.clear()
    },
  }
}
