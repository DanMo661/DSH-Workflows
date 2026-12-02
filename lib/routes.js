/**
 * HTTP routes under `/api/dsh-workflows` (CONTRACT.md section 4).
 *
 * Registered through `ctx.connection.fetch.register` when the Web composition is present; the
 * carrier applies the Host/Origin fence and owner authentication before `fetch` runs. Request and
 * response bodies are JSON; failures are `{ error: { code, message } }` with a 4xx or 500 status.
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { resolveArgObject } from './args.js'
import { bindT } from './i18n.js'
import { createSession } from './sessions.js'
import { createWorkflowMessage, runContextMessage, sessionTitle } from './messages.js'
import { updateMeta } from './metaeditor.js'
import { stopRun } from './stop.js'
import { assertValidName } from './store.js'
import { DwfError, describeError, statusOf } from './errors.js'

export const API_BASE = '/api/dsh-workflows'

/** `[method, path suffix, handler name]` for every route of the contract. */
export const ROUTES = [
  ['GET', '/health', 'health'],
  ['GET', '/list', 'list'],
  ['GET', '/get', 'get'],
  ['GET', '/runs', 'runs'],
  ['GET', '/timeline', 'timeline'],
  ['POST', '/run', 'run'],
  ['POST', '/create', 'create'],
  ['POST', '/delete', 'remove'],
  ['POST', '/promote', 'promote'],
  ['POST', '/update-meta', 'updateMeta'],
  ['POST', '/stop', 'stop'],
]

export const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
})

const warnOnce = (ctx) => {
  try { ctx.logger?.info?.('dsh-workflows: no connection service; the /api/dsh-workflows routes are not served') } catch { /* optional */ }
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * An absolute path to an existing directory, or `bad_request`.
 * DSH creates a session's `cwd` with `mkdir -p`, so a path that does not exist must never get through.
 */
function requireCwd(cwd, t) {
  if (typeof cwd !== 'string' || cwd.trim() === '' || !path.isAbsolute(cwd)) throw new DwfError('bad_request', t('err.cwdAbsolute'))
  const resolved = path.resolve(cwd)
  let stat
  try { stat = fs.statSync(resolved) } catch { stat = undefined }
  if (stat === undefined || !stat.isDirectory()) throw new DwfError('bad_request', t('err.cwdMissing', { cwd: resolved }))
  return resolved
}

function requireName(name, t) {
  if (name === undefined || name === null || name === '') throw new DwfError('bad_request', t('err.nameRequired'))
  assertValidName(name, t)
  return name
}

/**
 * Compile a workflow script the way the engine does, without running it.
 * @returns the thrown `SyntaxError`, or `null` when the script compiles.
 */
export function scriptSyntaxError(script) {
  try {
    new vm.Script(`(async () => {\n${script}\n})()`)
    return null
  } catch (error) {
    return error
  }
}

async function readJsonBody(request, t) {
  let body
  try { body = await request.json() } catch {
    throw new DwfError('bad_request', t('err.badRequest', { message: 'the body is not JSON' }))
  }
  if (!isObject(body)) throw new DwfError('bad_request', t('err.badRequest', { message: 'the body must be a JSON object' }))
  return body
}

function query(request) {
  return new URL(request.url).searchParams
}

/**
 * The route handlers, bound to the plugin's services.
 * @param {object} deps - `{ ctx, store, runs, runner, timeline, lang, version }`
 */
export function createHandlers({ ctx, store, runs, runner, timeline, lang, version }) {
  /** Load and validate `{ cwd, name, args, scope? }` for a run, before any session exists. */
  function prepareRun(body, tr) {
    const cwd = requireCwd(body.cwd, tr)
    const name = requireName(body.name, tr)
    // `scope` narrows the lookup to one directory, so a shadowed global workflow can be run on its own.
    const workflow = store.get(cwd, name, body.scope)
    if (!workflow.valid) throw new DwfError('invalid_workflow', tr('err.invalidHeader', { name, error: workflow.error ?? '' }))
    const syntax = scriptSyntaxError(workflow.script)
    if (syntax !== null) throw new DwfError('invalid_workflow', tr('err.scriptSyntax', { name, message: describeError(syntax) }))
    const resolved = resolveArgObject(workflow.args, body.args, tr)
    if (!resolved.ok) throw new DwfError('invalid_args', resolved.errors.join('\n'))
    return { cwd, name, workflow, args: resolved.args }
  }

  return {
    async health() {
      return { ok: true, version }
    },

    async list(request) {
      const cwd = requireCwd(query(request).get('cwd') ?? undefined, bindT(lang.current))
      const { projectRoot, globalDir, items } = store.list(cwd)
      return { projectRoot, globalRoot: globalDir, items }
    },

    async get(request) {
      const params = query(request)
      const tr = bindT(lang.current)
      const cwd = requireCwd(params.get('cwd') ?? undefined, tr)
      const name = requireName(params.get('name') ?? undefined, tr)
      // `scope` narrows the lookup to one directory; the store rejects any other value.
      const workflow = store.get(cwd, name, params.get('scope') ?? undefined)
      const shadowed = workflow.scope === 'global'
        && store.list(cwd).items.some((item) => item.name === name && item.scope === 'global' && item.shadowed === true)
      return { ...workflow, shadowed }
    },

    async runs(request) {
      const params = query(request)
      const tr = bindT(lang.current)
      const rawLimit = params.get('limit')
      let limit = 50
      if (rawLimit !== null && rawLimit !== '') {
        const parsed = Number(rawLimit)
        if (!Number.isInteger(parsed) || parsed < 1) throw new DwfError('bad_request', tr('err.badRequest', { message: 'limit must be a positive integer' }))
        limit = Math.min(parsed, 200)
      }
      const name = params.get('name')
      return { items: runs.list({ name: name === null || name === '' ? undefined : name, limit }) }
    },

    /** The timeline of one plugin-started run: memory first, then the file kept from before a restart (9.2). */
    async timeline(request) {
      const tr = bindT(lang.current)
      const runId = query(request).get('runId')
      if (runId === null || runId.trim() === '') throw new DwfError('bad_request', tr('err.runIdRequired'))
      const found = timeline?.get(runId.trim()) ?? timeline?.read?.(runId.trim())
      if (found === undefined) throw new DwfError('not_found', tr('err.timelineMissing'))
      return found
    },

    /** Run in a new session at `cwd` (ZCode's "run in a new project session"). */
    async run(request) {
      const tr = bindT(lang.current)
      const body = await readJsonBody(request, tr)
      // Everything that can be checked without an Agent is checked first, so a bad request leaves no empty session behind.
      const { cwd, name, workflow, args } = prepareRun(body, tr)
      const { sessionId, agent } = await createSession(ctx, { cwd, title: sessionTitle(lang.current, name), t: tr })
      const created = (code, message) => new DwfError(code, `${message}${tr('err.sessionCreated', { sessionId })}`)
      let outcome
      try {
        // The run belongs to the background job, not to this HTTP request: it outlives the response.
        outcome = await runner.start({ agent, signal: new AbortController().signal, workflow, args, sessionId, cwd })
      } catch (error) {
        if (!(error instanceof DwfError)) throw error
        throw created(error.code, error.message)
      }
      // The mode needs an approval the route cannot raise: the new session's Agent was asked to run
      // the workflow itself, so the request succeeds and the page can jump to that session.
      if (outcome.handedOff) return { ok: true, handoff: true, sessionId }
      if (!outcome.ok) throw created(outcome.code ?? 'internal', outcome.message)
      // Context for the model when the job settlement wakes it; `inject` does not wake the Agent.
      // A run that already finished (background runs disabled) has no settlement coming, so nothing is injected.
      if (!outcome.foreground) agent.inject(runContextMessage(lang.current, name, args))
      return { ok: true, runId: outcome.runId, jobId: outcome.jobId, sessionId }
    },
    /** Hand the request to a new session's Agent, which writes and test-runs the workflow. */
    async create(request) {
      const tr = bindT(lang.current)
      const body = await readJsonBody(request, tr)
      const cwd = requireCwd(body.cwd, tr)
      const brief = typeof body.brief === 'string' ? body.brief.trim() : ''
      if (brief === '') throw new DwfError('bad_request', tr('err.badRequest', { message: 'brief must be a non-empty string' }))
      const { sessionId, agent } = await createSession(ctx, { cwd, t: tr })
      // The draft directory is created on first use; the Agent could create it too, so a failure here is only logged.
      try { store.ensureDraftsDir(cwd) } catch (error) { ctx.logger?.warn?.(`dsh-workflows: the drafts directory was not created: ${describeError(error)}`) }
      agent.followup(createWorkflowMessage(brief, store.draftsDirFor(cwd), store.projectDirFor(cwd)))
      return { ok: true, sessionId }
    },

    /** Rewrite only the header block of a saved workflow (9.1); the script stays byte for byte. */
    async updateMeta(request) {
      const tr = bindT(lang.current)
      const body = await readJsonBody(request, tr)
      const cwd = requireCwd(body.cwd, tr)
      const name = requireName(body.name, tr)
      return updateMeta({ store, cwd, name, scope: body.scope, meta: body.meta, t: tr })
    },

    /** Best-effort stop of a running workflow: cancel its job, else interrupt its subagents (9.1). */
    async stop(request) {
      const tr = bindT(lang.current)
      const body = await readJsonBody(request, tr)
      const runId = typeof body.runId === 'string' ? body.runId.trim() : ''
      if (runId === '') throw new DwfError('bad_request', tr('err.runIdRequired'))
      return stopRun({ ctx, runs, timeline, runId, t: tr })
    },

    async remove(request) {
      const tr = bindT(lang.current)
      const body = await readJsonBody(request, tr)
      const cwd = requireCwd(body.cwd, tr)
      const name = requireName(body.name, tr)
      // `scope` names the one directory to delete from; without it the project copy goes first.
      const { path, scope } = store.delete(cwd, name, body.scope)
      return { ok: true, path, scope }
    },

    async promote(request) {
      const tr = bindT(lang.current)
      const body = await readJsonBody(request, tr)
      const cwd = requireCwd(body.cwd, tr)
      const name = requireName(body.name, tr)
      // Promoting always copies the project workflow; a `scope` in the body is ignored.
      return { ok: true, path: store.promote(cwd, name).path }
    },
  }
}

/** Wrap one handler: JSON out, `{ error }` for `DwfError` (4xx/500) and for unexpected throws (500). */
export function wrapHandler(handler, lang) {
  return async (request) => {
    try {
      return json(200, await handler(request))
    } catch (error) {
      if (error instanceof DwfError) return json(statusOf(error.code), { error: { code: error.code, message: error.message } })
      return json(500, { error: { code: 'internal', message: bindT(lang.current)('err.internal', { message: describeError(error) }) } })
    }
  }
}

/**
 * Register every route on the connection service.
 * Call it from a context that can see `connection` (for example inside `ctx.inject(['connection'], …)`).
 * @returns {() => Promise<void> | undefined} disposer, or `undefined` when no connection service exists.
 */
export function registerRoutes(ctx, deps) {
  const connection = ctx.get('connection')
  if (connection === undefined || typeof connection.fetch?.register !== 'function') {
    warnOnce(ctx)
    return undefined
  }
  const handlers = createHandlers(deps)
  const disposers = []
  for (const [method, suffix, name] of ROUTES) {
    disposers.push(connection.fetch.register({
      path: `${API_BASE}${suffix}`,
      methods: [method],
      requestBody: 'buffered',
      fetch: wrapHandler(handlers[name], deps.lang),
    }))
  }
  return async () => { await Promise.all(disposers.map((dispose) => dispose())) }
}
