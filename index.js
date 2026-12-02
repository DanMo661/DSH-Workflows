/**
 * DSH-Workflows — Host side.
 *
 * Registers the `/workflow` command, the `/api/dsh-workflows` routes and the `workflow/*`
 * listeners, keeps the run records under `<DSH_HOME>/dsh-workflows/runs.json`, the live
 * timelines of the runs it started in memory and a snapshot of each on disk (9.2).
 *
 * Composition notes (see docs/HOST-NOTES.md for the evidence):
 * - `inject` names only services every composition has (`commands`, `tools`). `workflowEngine`
 *   never appears here: on Desktop it lives inside each Agent preset and a root `inject` for it
 *   never activates. Optional services (`connection`, `sessionController`, `jobs`, `settings`,
 *   `workspaceRegistry`, `sessionTitle`, `remote`) are read with `ctx.get()` and checked before use.
 * - Runs always go through `ctx.tools.execute` (background, no `log`), never the engine directly.
 */
import path from 'node:path'
import { createRequire } from 'node:module'
import { createStore } from './lib/store.js'
import { MAX_RUNS, RunStore } from './lib/runs.js'
import { createRunner } from './lib/runner.js'
import { createTimelineStore, TIMELINE_EVENTS } from './lib/timeline.js'
import { createTimelinePersister, TIMELINES_DIR_NAME } from './lib/timeline-store.js'
import { createCommandHandler } from './lib/command.js'
import { registerRoutes } from './lib/routes.js'
import { createLang } from './lib/locale.js'
import { bindT } from './lib/i18n.js'

const require = createRequire(import.meta.url)
const { version } = require('./package.json')

export const name = 'dsh-workflows'
export const inject = ['commands', 'tools']

const warn = (ctx, message) => {
  try { ctx.logger?.warn?.(`dsh-workflows: ${message}`) } catch { /* logging is best effort */ }
}

export function apply(ctx) {
  const lang = createLang(ctx)
  const text = (key, params) => bindT(lang.current)(key, params)

  // The harness home in use (profile home, else $DSH_HOME, else ~/.dsh) holds the global workflows and the run records.
  let home
  try { home = ctx.get('profileContext')?.home } catch { home = undefined }
  const store = createStore({ home, t: text })
  // One file per run under `<DSH_HOME>/dsh-workflows/timelines/`; a failed write is logged, nothing more.
  const persister = createTimelinePersister({ dir: path.join(store.dataDir, TIMELINES_DIR_NAME), warn: (message) => warn(ctx, message) })
  const runs = new RunStore({
    dir: store.dataDir, interruptedSummary: text('runs.interrupted'), warn: (message) => warn(ctx, message),
    // A record dropped by the cap takes its timeline file with it (9.2). runs.js stays free of timeline knowledge.
    onEvict: (records) => { for (const record of records) if (record.runId !== undefined) persister.remove(String(record.runId)) },
  })
  // Runs whose owning process is gone can never settle: mark them failed; this process's own keep running.
  runs.load()
  // Every timeline file must have a record that explains it. After a quarantine that is none of
  // them; otherwise it is every run id in runs.json, and the rest are orphans.
  const kept = runs.quarantined ? [] : runs.list({ limit: MAX_RUNS }).map((record) => record.runId).filter((runId) => typeof runId === 'string' && runId !== '')
  const swept = persister.sweep(kept)
  if (swept > 0) warn(ctx, `${swept} timeline file(s) removed as orphans${runs.quarantined ? ' after runs.json was quarantined' : ''}`)

  // Every workflow run in the process reports these six events, the model's own included.
  // `end` settles the run record; all of them build the timeline of the runs the plugin started.
  // Every change of a kept timeline is reported to the persister: debounced while the run goes on,
  // written at once when it ends.
  const timeline = createTimelineStore({
    storage: persister,
    onChange: (runId, snapshot, { final }) => (final ? persister.writeNow(runId, snapshot) : persister.schedule(runId, snapshot)),
  })
  const runner = createRunner({ ctx, runs, t: text, timeline, lang })
  for (const event of TIMELINE_EVENTS) {
    if (event === 'workflow/end') {
      ctx.on(event, (info, result) => {
        timeline.onEvent(event, info, result)
        return runner.onEnd(info, result)
      })
    } else {
      ctx.on(event, (info, extra) => timeline.onEvent(event, info, extra))
    }
  }
  // On unload (a hot reload included) the pending run records and timeline snapshots are written,
  // the retry timer cancelled and the buffered timelines dropped (they are per process anyway).
  ctx.effect(() => async () => {
    await runs.flush()
    runs.close()
    persister.flush()
    timeline.dispose()
  }, 'dsh-workflows: flush run records and timelines')

  ctx.effect(() => ctx.commands.register({
    name: 'workflow',
    description: text('cmd.description'),
    input: { hint: text('cmd.hint') },
    // recordInput keeps its default (true): the input text is written to the session log.
    handler: createCommandHandler({ ctx, store, runner, lang }),
  }), 'dsh-workflows: /workflow command')

  // The routes need the Web composition's `connection`, which may activate after this plugin
  // (and is absent in headless profiles): `ctx.inject` runs the callback once it exists.
  ctx.inject(['connection'], (web) => {
    registerRoutes(web, { ctx: web, store, runs, runner, timeline, lang, version })
  })
}
