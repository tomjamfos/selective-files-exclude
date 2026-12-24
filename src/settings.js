const { parseTree, visit } = require("jsonc-parser");

const EXCLUDE_KEY = "files.exclude";
const MARKER = /^\/[/*]\s*@toggle(?![\w-])/;
const BLANK_LINE = /\n[ \t]*\r?\n/g;
const PARSE_OPTIONS = { allowTrailingComma: true, allowEmptyContent: true };

/**
 * Reads the parts of a settings.json text that toggling needs.
 *
 * `entries` holds the entries of files.exclude that can toggle, with the
 * positions of their true/false values in the text. An entry can toggle if it
 * is between a `// @toggle` comment and the next blank line. Entries with any
 * other value, such as `{ "when": ... }`, are never included.
 *
 * `unusedMarkers` holds the line numbers of `@toggle` comments that do nothing,
 * because they have no entries below them or share a line with something else.
 *
 * Returns null if the text is not valid JSON with comments, because positions
 * in a broken file can't be trusted.
 */
function readSettings(text) {
  const errors = [];
  const root = parseTree(text, errors, PARSE_OPTIONS);
  if (errors.length > 0) return null;
  if (root && root.type !== "object") return null;

  const settings = { entries: [], unusedMarkers: [] };
  // If a key is repeated, VS Code uses the last one.
  const exclude = properties(root).findLast(([key]) => key.value === EXCLUDE_KEY)?.[1];
  if (exclude?.type !== "object") return settings;

  const groups = findGroups(text, exclude);
  for (const [key, node] of properties(exclude)) {
    const group = groups.find(({ start, end }) => key.offset >= start && key.offset < end);
    if (!group) continue;
    group.used = true;
    if (node.type !== "boolean") continue;
    const { value, offset, length } = node;
    settings.entries.push({ pattern: key.value, value, offset, length });
  }
  settings.unusedMarkers = groups
    .filter((group) => !group.used)
    .map((group) => group.line)
    .sort((a, b) => a - b);
  return settings;
}

/** The current value of each pattern that can toggle. */
function currentValues(settings) {
  return new Map(settings.entries.map(({ pattern, value }) => [pattern, value]));
}

/** The replacements that set every pattern that can toggle to `hidden`. */
function editsFor(settings, hidden) {
  return settings.entries
    .filter(({ value }) => value !== hidden)
    .map(({ offset, length }) => ({ offset, length, text: String(hidden) }));
}

/** The range of text that each `@toggle` comment inside `node` applies to. */
function findGroups(text, node) {
  const nodeEnd = node.offset + node.length;
  const groups = [];
  const onComment = (offset, length, startLine) => {
    if (offset < node.offset || offset >= nodeEnd) return;
    if (!MARKER.test(text.slice(offset, offset + length))) return;

    const start = offset + length;
    const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
    const lineEnd = text.indexOf("\n", start);
    const alone =
      text.slice(lineStart, offset).trim() === "" &&
      text.slice(start, lineEnd === -1 ? undefined : lineEnd).trim() === "";

    BLANK_LINE.lastIndex = start;
    const end = Math.min(BLANK_LINE.exec(text)?.index ?? nodeEnd, nodeEnd);
    groups.push({ start, end: alone ? end : start, line: startLine + 1, used: false });
  };
  visit(text, { onComment }, PARSE_OPTIONS);
  // Where groups overlap, the nearest marker above an entry is the one in use.
  return groups.reverse();
}

function properties(node) {
  if (node?.type !== "object") return [];
  return node.children.map(({ children: [key, value] }) => [key, value]);
}

module.exports = { readSettings, currentValues, editsFor };
