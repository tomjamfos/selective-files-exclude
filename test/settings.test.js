const test = require("node:test");
const assert = require("node:assert/strict");
const { readSettings, currentValues, editsFor } = require("../src/settings");

function setHidden(text, hidden) {
  let result = text;
  for (const { offset, length, text: word } of editsFor(readSettings(text), hidden).reverse()) {
    result = result.slice(0, offset) + word + result.slice(offset + length);
  }
  return result;
}

const patterns = (text) => readSettings(text).entries.map((entry) => entry.pattern);

const SAMPLE = `{
    // @toggle outside files.exclude means nothing
    "files.exclude": {

        // Always hidden
        ".venv":   true, // "uv.lock": true
        "**/__pycache__": true,

        // @toggle Sometimes useful
        "uv.lock": true,
        // "pyproject.toml": true,
        "LICENSE" : true,

        // Also always hidden
        "dist": true,

        /* @toggle */
        "docs": true,
    },
    "files.readonlyInclude": { "LICENSE": true },
}
`;

const SAMPLE_SHOWN = SAMPLE
  .replace('        "uv.lock": true', '        "uv.lock": false')
  .replace('"LICENSE" : true', '"LICENSE" : false')
  .replace('"docs": true', '"docs": false');

test("changes only the marked values and keeps comments and spacing", () => {
  assert.deepEqual(patterns(SAMPLE), ["uv.lock", "LICENSE", "docs"]);
  assert.deepEqual(readSettings(SAMPLE).unusedMarkers, []);
  assert.equal(setHidden(SAMPLE, false), SAMPLE_SHOWN);
});

test("showing then hiding restores the exact text", () => {
  assert.equal(setHidden(SAMPLE_SHOWN, true), SAMPLE);
});

test("keeps Windows line endings", () => {
  const crlf = (text) => text.replaceAll("\n", "\r\n");
  assert.deepEqual(patterns(crlf(SAMPLE)), ["uv.lock", "LICENSE", "docs"]);
  assert.equal(setHidden(crlf(SAMPLE), false), crlf(SAMPLE_SHOWN));
});

test("makes no edits when everything is already in the wanted state", () => {
  assert.deepEqual(editsFor(readSettings(SAMPLE), true), []);
});

test("a mixed state can be hidden in one go", () => {
  const text = '{"files.exclude": {"c": false,\n// @toggle\n"a": true, "b": false}}';
  assert.deepEqual([...currentValues(readSettings(text))], [["a", true], ["b", false]]);
  assert.equal(
    setHidden(text, true),
    '{"files.exclude": {"c": false,\n// @toggle\n"a": true, "b": true}}',
  );
});

test("a line of only spaces ends a group", () => {
  const text = '{"files.exclude": {\n// @toggle\n"a": true,\n  \t\n"b": true}}';
  assert.deepEqual(patterns(text), ["a"]);
});

test("an ordinary comment doesn't end a group", () => {
  const text = '{"files.exclude": {\n// @toggle\n"a": true,\n// Docs\n"b": true}}';
  assert.deepEqual(patterns(text), ["a", "b"]);
});

test("a second marker in the same block changes nothing", () => {
  const text = '{"files.exclude": {\n// @toggle\n"a": true,\n// @toggle\n"b": true}}';
  assert.deepEqual(patterns(text), ["a", "b"]);
  assert.deepEqual(readSettings(text).unusedMarkers, []);
});

test("only an exact @toggle at the start of a comment counts", () => {
  for (const comment of ["// toggle", "// @toggled", "// @toggle-x", "// use @toggle", "// @Toggle"]) {
    const text = `{"files.exclude": {\n${comment}\n"a": true}}`;
    assert.deepEqual(readSettings(text), { entries: [], unusedMarkers: [] }, comment);
  }
  for (const comment of ["//@toggle", "//  @toggle", "// @toggle: docs", "/* @toggle */"]) {
    assert.deepEqual(patterns(`{"files.exclude": {\n${comment}\n"a": true}}`), ["a"], comment);
  }
});

test("marker text inside a string is not a marker", () => {
  const text = '{"files.exclude": {\n"// @toggle": true,\n"a": true}}';
  assert.deepEqual(readSettings(text), { entries: [], unusedMarkers: [] });
});

test("reports markers that do nothing, by line number", () => {
  const text = `{"files.exclude": {
    // @toggle

    "a": true, // @toggle
    "b": true,

    // @toggle
    "c": true

    // @toggle
}}`;
  assert.deepEqual(patterns(text), ["c"]);
  assert.deepEqual(readSettings(text).unusedMarkers, [2, 4, 10]);
});

test("leaves conditional entries alone", () => {
  const text = '{"files.exclude": {\n// @toggle\n"**/*.js": {"when": "$(basename).ts"}, "a": true}}';
  assert.deepEqual(patterns(text), ["a"]);
});

test("a repeated files.exclude: the last one counts, as in VS Code", () => {
  const text =
    '{"files.exclude": {\n// @toggle\n"a": true}, "files.exclude": {\n// @toggle\n"b": true}}';
  assert.deepEqual(patterns(text), ["b"]);
});

test("files without the relevant settings give empty results", () => {
  for (const text of ["", "// @toggle\n", "{}", '{"files.exclude": null}', '{"files.exclude": {}}']) {
    assert.deepEqual(readSettings(text), { entries: [], unusedMarkers: [] }, text);
  }
});

test("refuses broken files", () => {
  for (const text of ['{"files.exclude": {"a": true', '{"files.exclude": {"a" true}}', "[]"]) {
    assert.equal(readSettings(text), null, text);
  }
});
