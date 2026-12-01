/** Workflow file name rule (CONTRACT.md section 2): `<name>.dwf.js`, lower-case kebab, at most 64 characters. */
export const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

/**
 * Windows device names: a file called `con.dwf.js` or `nul.dwf.js` cannot be written (or is a
 * device), whatever the extension, so such names are refused on every platform.
 */
export const RESERVED_NAME_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/

export function isReservedName(name) {
  return typeof name === 'string' && RESERVED_NAME_RE.test(name)
}

export function isValidName(name) {
  return typeof name === 'string' && NAME_RE.test(name) && !RESERVED_NAME_RE.test(name)
}

export const FILE_SUFFIX = '.dwf.js'
