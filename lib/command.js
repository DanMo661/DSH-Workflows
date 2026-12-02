/**
 * The `/workflow` command handler (CONTRACT.md section 3).
 *
 * The handler never waits for a run: `run` starts a background job and returns at once,
 * `create` queues a message for the Agent and returns at once. Everything is local and
 * synchronous except the `tools.execute` round trip, so the handler stays short.
 * Whatever is thrown inside ends as `{ kind: 'error' }`, never as a rejected handler.
 */
import path from 'node:path'
import { formatArgs, resolveArgTokens } from './args.js'
import { composeWorkflowFile, parseHeader, readWorkflowFile } from './header.js'
import { bindT } from './i18n.js'
import { createImportMessage, createWorkflowMessage } from './messages.js'
import { inferArgSpecs, lastSuccessfulWorkflowCall } from './savelog.js'
import { assertValidName } from './store.js'
import { parseInput } from './grammar.js'
import { DwfError, describeError } from './errors.js'
import { sessionCwd } from './sessions.js'

const success = (text) => ({ kind: 'success', text })
const error = (text) => ({ kind: 'error', text })

/** Text of `/workflow list`: project first, then global, each with its one-line description, then the usage. */
export function renderList({ items }, t) {
  if (items.length === 0) return t('list.empty')
  const lines = [t('list.title')]
  for (const item of items) {
    const tag = item.shadowed ? t('list.shadowed') : t(item.scope === 'project' ? 'list.project' : 'list.global')
    const text = item.valid ? item.description : `${t('list.invalid')}：${item.error}`
    lines.push(`- ${item.name} — ${text}  [${tag}]`)
  }
  lines.push(t('list.usage'))
  return lines.join('\n')
}

/**
 * Write the last successful workflow call to `<name>.dwf.js` in the project directory (3.3).
 * An existing project workflow is refused unless `force`; the rendered file is parsed back
 * before it is written, so a file that would be broken is never saved.
 * @returns {{ ok: true, path: string, overwritten: boolean } | { ok: false, code: string, message: string }}
 */
export function saveWorkflowFile({ store, cwd, name, call, force = false, t }) {
  assertValidName(name, t)
  const existing = store.list(cwd).items.find((item) => item.scope === 'project' && item.name === name)
  if (existing !== undefined && !force) {
    return { ok: false, code: 'exists', message: t('err.saveExists', { name, path: existing.path }) }
  }
  const header = {
    description: typeof call.meta.description === 'string' && call.meta.description.trim() !== '' ? call.meta.description : name,
    ...(typeof call.meta.whenToUse === 'string' && call.meta.whenToUse !== '' ? { whenToUse: call.meta.whenToUse } : {}),
    args: inferArgSpecs(call.args),
  }
  const source = composeWorkflowFile(header, call.script)
  const check = parseHeader(source, t)
  if (!check.ok) return { ok: false, code: 'invalid_workflow', message: t('err.saveBroken', { error: check.error }) }
  const info = store.save(cwd, name, source)
  if (!info.valid) return { ok: false, code: 'invalid_workflow', message: t('err.saveBroken', { error: info.error ?? '' }) }
  return { ok: true, path: info.path, overwritten: existing !== undefined }
}

/**
 * Build the command handler.
 * @param {object} deps - `{ ctx, store, runner, lang }`
 */
export function createCommandHandler({ ctx, store, runner, lang }) {
  return async ({ agent, rawInput, signal }) => {
    const tr = bindT(lang.current)
    const cwd = sessionCwd(ctx, agent)
    const parsed = parseInput(rawInput)
    try {
      switch (parsed.kind) {
        case 'list':
          return success(renderList(store.list(cwd), tr))

        case 'run': {
          // Resolve and validate everything before touching the Agent.
          let workflow
          try {
            workflow = store.get(cwd, parsed.name)
          } catch (thrown) {
            if (thrown instanceof DwfError && thrown.code === 'not_found') {
              return error(`${thrown.message}${tr('err.notFoundHint')}`)
            }
            throw thrown
          }
          if (!workflow.valid) return error(tr('err.invalidHeader', { name: parsed.name, error: workflow.error ?? '' }))
          const resolved = resolveArgTokens(workflow.args, parsed.pairs, tr)
          if (!resolved.ok) return error(resolved.errors.join('\n'))
          const outcome = await runner.start({ agent, signal, workflow, args: resolved.args, sessionId: agent.id, cwd })
          // Approval needed with no turn open: the Agent runs it instead; the card says so and that is a success.
          if (outcome.handedOff) return success(outcome.message)
          if (!outcome.ok) return error(outcome.message)
          // With background runs disabled the workflow already ran to the end: show its value.
          if (outcome.foreground) return success(tr('ok.finished', { name: parsed.name, result: formatArgs(outcome.result) }))
          return success(tr('ok.started', { name: parsed.name }))
        }

        case 'delete': {
          const { path } = store.delete(cwd, parsed.name)
          return success(tr('ok.deleted', { path }))
        }

        case 'save': {
          assertValidName(parsed.name, tr)
          const call = lastSuccessfulWorkflowCall(agent.session?.snapshotEvents?.() ?? [])
          if (call === undefined) return error(tr('err.saveUnavailable'))
          const saved = saveWorkflowFile({ store, cwd, name: parsed.name, call, force: parsed.force, t: tr })
          if (!saved.ok) return error(saved.message)
          return success(`${tr('ok.saved', { name: parsed.name, path: saved.path })}${saved.overwritten ? tr('ok.overwritten') : ''}`)
        }

        case 'error':
          return error(tr(parsed.code, parsed.params))

        case 'create': {
          // The request goes to the current session's Agent as a user message; the Agent writes a
          // draft into `.dsh/workflow-drafts` and test-runs it (9.3). The directory is created on
          // first use so its `.gitignore` exists before anything lands there; failing to create it
          // only matters if the Agent cannot create it either, so the handoff goes ahead regardless.
          const draftsDir = store.draftsDirFor(cwd)
          try { store.ensureDraftsDir(cwd) } catch (thrown) { ctx.logger?.warn?.(`dsh-workflows: the drafts directory was not created: ${describeError(thrown)}`) }
          agent.followup(createWorkflowMessage(parsed.brief, draftsDir, store.projectDirFor(cwd)))
          return success(tr('ok.handedOff'))
        }

        case 'import': {
          // `/workflow import <absolute path>` (9.6): read the file, parse its header here, and hand the
          // port to the current session's Agent with the parsed meta and the fallback list. No TS→JS
          // translation is done by the plugin. The port lands in the drafts directory like `create`.
          if (!path.isAbsolute(parsed.path)) return error(tr('err.importPathAbsolute', { path: parsed.path }))
          const file = await readWorkflowFile(parsed.path, tr)
          if (!file.ok) return error(file.reason)
          const draftsDir = store.draftsDirFor(cwd)
          try { store.ensureDraftsDir(cwd) } catch (thrown) { ctx.logger?.warn?.(`dsh-workflows: the drafts directory was not created: ${describeError(thrown)}`) }
          agent.followup(createImportMessage(parsed.path, file.meta, { draftsDir, savedDir: store.projectDirFor(cwd) }, lang.current))
          return success(tr('ok.importHandedOff', { path: parsed.path }))
        }

        default:
          return error(tr('err.internal', { message: `unknown input kind ${String(parsed.kind)}` }))
      }
    } catch (thrown) {
      return error(thrown instanceof DwfError ? thrown.message : tr('err.internal', { message: describeError(thrown) }))
    }
  }
}
