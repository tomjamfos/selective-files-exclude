const { parseTree } = require("jsonc-parser");

const EXCLUDE_KEY = "files.exclude";
const TOGGLE_KEY = "selectiveFilesExclude.toggle";

/**
 * Reads the parts of a settings.json text that toggling needs.
 *
 * `entries` holds the true/false entries of files.exclude with their positions
 * in the text. `conditional` holds the patterns with any other value, such as
 * `{ "when": ... }`, which are never edited.
 *
 * Returns null if the text is not valid JSON with comments, because positions
 * in a broken file can't be trusted.
 */
function readSettings(text) {
  const errors = [];
  const root = parseTree(text, errors, {
    allowTrailingComma: true,
    allowEmptyContent: true,
  });
  if (errors.length > 0) return null;

  const settings = { entries: [], conditional: [], toggle: [] };
  if (!root) return settings;
  if (root.type !== "object") return null;

  for (const [pattern, node] of properties(findValue(root, EXCLUDE_KEY))) {
    if (node.type === "boolean") {
      const { value, offset, length } = node;
      settings.entries.push({ pattern, value, offset, length });
    } else {
      settings.conditional.push(pattern);
    }
  }

  const list = findValue(root, TOGGLE_KEY);
  if (list?.type === "array") {
    settings.toggle = list.children
      .filter((node) => node.type === "string")
      .map((node) => node.value);
  }
  return settings;
}

/** The current value of each listed pattern that has a true/false entry. */
function currentValues(settings, patterns) {
  const listed = new Set(patterns);
  const values = new Map();
  // If a pattern is repeated, VS Code uses the last one, and so does the Map.
  for (const { pattern, value } of settings.entries) {
    if (listed.has(pattern)) values.set(pattern, value);
  }
  return values;
}

/** The listed patterns that files.exclude doesn't contain at all. */
function unmatchedPatterns(settings, patterns) {
  const known = new Set([
    ...settings.entries.map((entry) => entry.pattern),
    ...settings.conditional,
  ]);
  return [...new Set(patterns)].filter((pattern) => !known.has(pattern));
}

/** The replacements that set every listed pattern to `hidden`. */
function editsFor(settings, patterns, hidden) {
  const listed = new Set(patterns);
  return settings.entries
    .filter(({ pattern, value }) => listed.has(pattern) && value !== hidden)
    .map(({ offset, length }) => ({ offset, length, text: String(hidden) }));
}

function findValue(root, key) {
  // As above, the last of any repeated keys is the one VS Code uses.
  return properties(root).findLast(([name]) => name === key)?.[1];
}

function properties(node) {
  if (node?.type !== "object") return [];
  return node.children.map(({ children: [key, value] }) => [key.value, value]);
}

module.exports = {
  TOGGLE_KEY,
  readSettings,
  currentValues,
  unmatchedPatterns,
  editsFor,
};
