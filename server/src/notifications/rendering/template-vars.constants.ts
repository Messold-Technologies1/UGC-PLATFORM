/**
 * The one source of truth for what a template may reference.
 *
 * Both the save-time validator and the custom-variable admin service read
 * these, so "what names are reserved" and "what the renderer injects" cannot
 * drift between the two.
 */

/** Variables the renderer always injects, so a template may use them un-declared. */
export const AMBIENT_VARS = [
  'platformName',
  'logoUrl',
  'frontendUrl',
  'body',
  'stepIndex',
  'stepOffsetMinutes',
] as const;

/**
 * Helpers a template may use. `concat` builds an interpolated string for a
 * partial's hash argument; the rest are built-in block helpers.
 */
export const ALLOWED_HELPERS = new Set([
  'concat',
  'if',
  'unless',
  'each',
  'with',
  'log',
  'lookup',
  'blockHelperMissing',
  'helperMissing',
]);

/** Partials registered by the renderer and available to every template. */
export const ALLOWED_PARTIALS = new Set(['actionButton']);

/**
 * A custom variable name must be a safe Handlebars top-level identifier: the
 * AST walk keys on `parts[0]`, so a name has to be a bare word with no dots,
 * dashes or spaces, starting with a letter.
 */
export const CUSTOM_VAR_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/;

/**
 * Names a custom variable may not take, because they already mean something to
 * the renderer or the validator — an ambient variable, a helper or a partial.
 * (A collision with an *event* variable is allowed: the event's value wins at
 * render time, since customs are injected at the lowest precedence.)
 */
export const RESERVED_VAR_NAMES = new Set<string>([
  ...AMBIENT_VARS,
  ...ALLOWED_HELPERS,
  ...ALLOWED_PARTIALS,
]);
