/**
 * The plugin's one error type: a machine-readable `code` plus user-facing text.
 * Routes turn it into `{ error: { code, message } }` with the matching HTTP status;
 * the command turns it into `{ kind: 'error', text }`.
 */

/** HTTP status for every error code the routes return. */
export const ERROR_STATUS = {
  invalid_name: 400,
  bad_request: 400,
  invalid_args: 400,
  forbidden_path: 403,
  not_found: 404,
  exists: 409,
  not_running: 409,
  invalid_workflow: 422,
  unavailable: 503,
  internal: 500,
}

export class DwfError extends Error {
  /**
   * @param {string} code - one of the keys of {@link ERROR_STATUS}
   * @param {string} message - user-facing text
   */
  constructor(code, message) {
    super(message)
    this.name = 'DwfError'
    this.code = code
  }
}

export const statusOf = (code) => ERROR_STATUS[code] ?? 500

/** One line of text for any thrown value (Errors with an empty message get their class name). */
export function describeError(error) {
  if (error === undefined || error === null) return 'unknown error'
  if (typeof error !== 'object') return String(error)
  const message = typeof error.message === 'string' ? error.message : ''
  if (message === '' && Array.isArray(error.errors) && error.errors.length > 0) return describeError(error.errors[0])
  const name = typeof error.name === 'string' && error.name !== 'Error' ? `${error.name}: ` : ''
  return name + (message || String(error))
}
