/**
 * `POST /update-meta` (CONTRACT.md section 9.1): rewrite only the header block of a saved
 * workflow. The new header is rendered from the request's `meta` with the rules of `save`; the
 * text after the closing star-slash is the script and is copied byte for byte. *
 * Validation happens before anything is written, so a bad request never touches the file; the
 * rendered file is parsed once before the write and once after it, and a file that does not read
 * back is restored to its previous content.
 */
import { ARG_FIELDS, ARG_TYPES, TOP_KEYS, fitDefault, isValidArgName, locateHeader, parseHeader, renderHeader } from './header.js'
import { DwfError } from './errors.js'

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Check the `args` table of the request and bring it to the shape `renderHeader` takes.
 * A default that does not fit its type is dropped with a warning, exactly as the parser does;
 * unknown fields of an argument are ignored with a warning.
 */
function normalizeArgs(args, existing, t) {
  if (args === undefined) return { args: existing, warnings: [] }
  if (!isObject(args)) throw new DwfError('bad_request', t('err.badRequest', { message: 'meta.args must be an object' }))
  const warnings = []
  const result = {}
  for (const [name, spec] of Object.entries(args)) {
    if (!isValidArgName(name)) throw new DwfError('bad_request', t('header.argName', { name }))
    if (!isObject(spec)) throw new DwfError('bad_request', t('err.badRequest', { message: `meta.args.${name} must be an object` }))
    const type = spec.type === undefined ? 'string' : spec.type
    if (!ARG_TYPES.includes(type)) throw new DwfError('bad_request', t('header.badType', { name, value: String(spec.type) }))
    if (spec.required !== undefined && typeof spec.required !== 'boolean') {
      throw new DwfError('bad_request', t('header.badRequired', { name, value: String(spec.required) }))
    }
    if (spec.description !== undefined && typeof spec.description !== 'string') {
      throw new DwfError('bad_request', t('err.badRequest', { message: `meta.args.${name}.description must be a string` }))
    }
    const next = { type, required: spec.required === true }
    if (spec.default !== undefined) {
      // Only plain JSON data can be written: a function or a cyclic object has no header representation.
      let plain
      try { plain = JSON.parse(JSON.stringify(spec.default)) } catch { plain = undefined }
      const fitted = plain === undefined ? undefined : fitDefault(type, plain)
      if (fitted === undefined) warnings.push(t('args.badDefault', { type, name }))
      else next.default = fitted
    }
    if (typeof spec.description === 'string' && spec.description !== '') next.description = spec.description
    for (const field of Object.keys(spec)) {
      if (!ARG_FIELDS.includes(field)) warnings.push(t('header.unknownField', { name, field }))
    }
    result[name] = next
  }
  return { args: result, warnings }
}

/**
 * Rewrite the header of one saved workflow.
 * @param {object} deps - `{ store, cwd, name, scope?, meta, t }`
 * @returns {{ ok: true, path: string, scope: string, warnings: string[] }}
 * @throws {DwfError} `bad_request`, `not_found`, `invalid_workflow`, `internal`
 */
export function updateMeta({ store, cwd, name, scope, meta, t }) {
  if (!isObject(meta)) throw new DwfError('bad_request', t('err.metaRequired'))
  if (typeof meta.description !== 'string' || meta.description.trim() === '') throw new DwfError('bad_request', t('err.metaDescription'))
  for (const key of Object.keys(meta)) {
    if (!TOP_KEYS.includes(key)) throw new DwfError('bad_request', t('err.metaUnknownKey', { key }))
  }
  if (meta.whenToUse !== undefined && typeof meta.whenToUse !== 'string') {
    throw new DwfError('bad_request', t('err.badRequest', { message: 'meta.whenToUse must be a string' }))
  }
  // An omitted `args` keeps the arguments the file declares; `{}` removes them all.
  const workflow = store.get(cwd, name, scope)
  if (!workflow.valid) throw new DwfError('invalid_workflow', t('err.invalidHeader', { name, error: workflow.error ?? '' }))
  const { args, warnings: argWarnings } = normalizeArgs(meta.args, workflow.args, t)
  const header = {
    description: meta.description.trim(),
    ...(meta.whenToUse === undefined || meta.whenToUse.trim() === '' ? {} : { whenToUse: meta.whenToUse.trim() }),
    args,
  }

  // Only the block comment is replaced: whatever precedes it and whatever follows the closing
  // star-slash is kept as it is, down to the last byte (no trailing-newline normalising here).
  const location = locateHeader(workflow.script)
  if (location === undefined || location.close < 0) throw new DwfError('invalid_workflow', t('err.invalidHeader', { name, error: t('header.notWorkflow') }))
  const source = `${workflow.script.slice(0, location.start)}${renderHeader(header)}${workflow.script.slice(location.close + 2)}`
  const check = parseHeader(source, t)
  if (!check.ok) throw new DwfError('internal', t('err.metaBroken', { error: check.error }))

  const info = store.save(cwd, name, source, workflow.scope)
  // The warnings of the request (a dropped default, an unknown field) are not in the file any more, so they are merged in.
  if (info.valid) return { ok: true, path: info.path, scope: workflow.scope, warnings: [...new Set([...argWarnings, ...info.warnings])] }
  // The file on disk does not read back: put the previous content back before saying so.
  const restored = store.save(cwd, name, workflow.script, workflow.scope)
  throw new DwfError('internal', t('err.metaBroken', { error: `${info.error ?? ''}${restored.valid ? '' : ` (${t('err.metaRestoreFailed', { path: restored.path })})`}` }))
}
