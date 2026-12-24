const test = require("node:test");
const assert = require("node:assert/strict");
const {
  readSettings,
  currentValues,
  unmatchedPatterns,
  editsFor,
} = require("../src/settings");

function setHidden(text, patterns, hidden) {
  let result = text;
  const edits = editsFor(readSettings(text), patterns, hidden);
  for (const { offset, length, text: word } of edits.reverse()) {
    result = result.slice(0, offset) + word + result.slice(offset + length);
  }
  return result;
}

const SAMPLE = `{
    // "LICENSE": true is mentioned in this comment
    "files.exclude": {

        // Always hidden
        ".venv":   true, // "uv.lock": true
        "**/__pycache__": true,

        /* Sometimes useful */
        "uv.lock": true,
        // "pyproject.toml": true,
        "LICENSE" : true,
    },
    "files.readonlyInclude": { "LICENSE": true },
    "selectiveFilesExclude.toggle": ["uv.lock", "LICENSE"],
}
`;

const SAMPLE_SHOWN = SAMPLE
  .replace('        "uv.lock": true', '        "uv.lock": false')
  .replace('"LICENSE" : true', '"LICENSE" : false');

test("changes only the listed values and keeps comments and spacing", () => {
  const { toggle } = readSettings(SAMPLE);
  assert.deepEqual(toggle, ["uv.lock", "LICENSE"]);
  assert.notEqual(SAMPLE_SHOWN, SAMPLE);
  assert.equal(setHidden(SAMPLE, toggle, false), SAMPLE_SHOWN);
});

test("showing then hiding restores the exact text", () => {
  const { toggle } = readSettings(SAMPLE);
  assert.equal(setHidden(SAMPLE_SHOWN, toggle, true), SAMPLE);
});

test("keeps Windows line endings", () => {
  const crlf = SAMPLE.replaceAll("\n", "\r\n");
  const expected = SAMPLE_SHOWN.replaceAll("\n", "\r\n");
  assert.equal(setHidden(crlf, ["uv.lock", "LICENSE"], false), expected);
});

test("makes no edits when everything is already in the wanted state", () => {
  assert.deepEqual(editsFor(readSettings(SAMPLE), ["uv.lock"], true), []);
});

test("a mixed state can be hidden in one go", () => {
  const text = '{"files.exclude": {"a": true, "b": false, "c": false}}';
  const settings = readSettings(text);
  assert.deepEqual([...currentValues(settings, ["a", "b"])], [["a", true], ["b", false]]);
  assert.equal(
    setHidden(text, ["a", "b"], true),
    '{"files.exclude": {"a": true, "b": true, "c": false}}',
  );
});

test("matches patterns exactly, including globs and escapes", () => {
  const text = String.raw`{"files.exclude": {"**/*.{png,jpg}": true, "a\u0062": true, "**/dist": true}}`;
  assert.equal(
    setHidden(text, ["**/*.{png,jpg}", "ab", "dist"], false),
    String.raw`{"files.exclude": {"**/*.{png,jpg}": false, "a\u0062": false, "**/dist": true}}`,
  );
});

test("reports unmatched patterns once, but not conditional ones", () => {
  const text = '{"files.exclude": {"a": true, "**/*.js": {"when": "$(basename).ts"}}}';
  const settings = readSettings(text);
  assert.deepEqual(unmatchedPatterns(settings, ["a", "typo", "typo", "**/*.js"]), ["typo"]);
});

test("leaves conditional entries alone", () => {
  const text = '{"files.exclude": {"**/*.js": {"when": "$(basename).ts"}}}';
  const settings = readSettings(text);
  assert.deepEqual(editsFor(settings, ["**/*.js"], false), []);
  assert.equal(currentValues(settings, ["**/*.js"]).size, 0);
});

test("repeated keys: the last one counts, as in VS Code", () => {
  const text = '{"files.exclude": {"a": true}, "files.exclude": {"a": true, "a": false}}';
  assert.equal(currentValues(readSettings(text), ["a"]).get("a"), false);
  assert.equal(
    setHidden(text, ["a"], true),
    '{"files.exclude": {"a": true}, "files.exclude": {"a": true, "a": true}}',
  );
});

test("files without the relevant settings give empty results", () => {
  for (const text of ["", "// just a comment\n", "{}", '{"files.exclude": null}']) {
    assert.deepEqual(readSettings(text), { entries: [], conditional: [], toggle: [] }, text);
  }
});

test("ignores toggle list items that aren't strings", () => {
  const text = '{"selectiveFilesExclude.toggle": ["a", 1, null, ["b"]]}';
  assert.deepEqual(readSettings(text).toggle, ["a"]);
  assert.deepEqual(readSettings('{"selectiveFilesExclude.toggle": "a"}').toggle, []);
});

test("refuses broken files", () => {
  for (const text of ['{"files.exclude": {"a": true', '{"files.exclude": {"a" true}}', "[]"]) {
    assert.equal(readSettings(text), null, text);
  }
});
