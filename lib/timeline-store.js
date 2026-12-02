/**
 * Timeline files (CONTRACT.md section 9.2): one JSON snapshot per run under
 * `<DSH_HOME>/dsh-workflows/timelines/<runId>.json`, the same `Timeline` shape the route returns.
 *
 * `lib/timeline.js` keeps the live timelines in memory and reports every change through
 * `onChange`; this module turns those reports into writes. Writes are debounced (at most one per
 * run per `debounceMs`), atomic, and synchronous on the final (`workflow/end`) snapshot and on
 * `flush()`. A failed write is logged and otherwise ignored: memory stays the source of truth.
 *
 * The run id comes from a query string, so it is checked against a strict pattern before it
 * becomes a file name.
 */
import fs from 'node:fs'
import path from 'node:path'
import { writeAtomic } from './store.js'

export const TIMELINES_DIR_NAME = 'timelines'
/** Upper bound of the write debounce. */
export const DEBOUNCE_MS = 500
/** Engine run ids are opaque strings; anything that is not a plain token has no file. */
const RUN_ID_RE = /^[A-Za-z0-9_-]{1,200}$/

const messageOf = (error) => String(error?.message ?? error)

/**
 * @param {object} options
 * @param {string} options.dir - `<DSH_HOME>/dsh-workflows/timelines`
 * @param {(message: string) => void} [options.warn]
 * @param {number} [options.debounceMs]
 * @param {typeof setTimeout} [options.setTimer] - replaceable in tests
 * @param {typeof clearTimeout} [options.clearTimer]
 * @param {typeof fs} [options.io] - filesystem, replaceable in tests
 */
export function createTimelinePersister({ dir, warn = () => {}, debounceMs = DEBOUNCE_MS, setTimer = setTimeout, clearTimer = clearTimeout, io = fs } = {}) {
  /** Pending writes: run id -> `{ timeline, timer }`. */
  const pending = new Map()

  const fileFor = (runId) => (typeof runId === 'string' && RUN_ID_RE.test(runId) ? path.join(dir, `${runId}.json`) : undefined)

  const write = (runId, timeline) => {
    const file = fileFor(runId)
    if (file === undefined) return false
    try {
      io.mkdirSync(dir, { recursive: true })
      writeAtomic(file, JSON.stringify(timeline, null, 2), io)
      return true
    } catch (error) {
      warn(`the timeline of run ${runId} could not be written: ${messageOf(error)}`)
      return false
    }
  }

  const cancel = (entry) => {
    if (entry?.timer !== undefined) clearTimer(entry.timer)
  }

  return {
    dir,
    fileFor,

    /** Write the snapshot after `debounceMs` unless a newer one replaces it first. */
    schedule(runId, timeline) {
      if (fileFor(runId) === undefined) return
      cancel(pending.get(runId))
      const entry = { timeline }
      entry.timer = setTimer(() => {
        pending.delete(runId)
        write(runId, entry.timeline)
      }, debounceMs)
      entry.timer?.unref?.()
      pending.set(runId, entry)
    },

    /** Write the snapshot now, replacing any pending one. */
    writeNow(runId, timeline) {
      const entry = pending.get(runId)
      if (entry !== undefined) {
        cancel(entry)
        pending.delete(runId)
      }
      return write(runId, timeline)
    },

    /** The stored timeline, or `undefined` when there is none (or it is unreadable). */
    read(runId) {
      const file = fileFor(runId)
      if (file === undefined) return undefined
      let text
      try { text = io.readFileSync(file, 'utf8') } catch { return undefined }
      try {
        const parsed = JSON.parse(text)
        if (parsed === null || typeof parsed !== 'object' || typeof parsed.runId !== 'string' || !Array.isArray(parsed.log)) return undefined
        return parsed
      } catch { return undefined }
    },

    /** Remove the file of a run whose record was evicted; a missing file is not an error. */
    remove(runId) {
      const entry = pending.get(runId)
      if (entry !== undefined) {
        cancel(entry)
        pending.delete(runId)
      }
      const file = fileFor(runId)
      if (file === undefined) return false
      try { io.unlinkSync(file); return true } catch { return false }
    },

    /** Run ids with a write still pending. */
    pending: () => [...pending.keys()],

    /** Write every pending snapshot now (the process is going away). Returns how many were attempted. */
    flush() {
      const entries = [...pending.entries()]
      for (const [runId, entry] of entries) { cancel(entry); pending.delete(runId) }
      for (const [runId, entry] of entries) write(runId, entry.timeline)
      return entries.length
    },
  }
}
