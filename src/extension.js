const vscode = require("vscode");
const {
  TOGGLE_KEY,
  readSettings,
  currentValues,
  unmatchedPatterns,
  editsFor,
} = require("./settings");

const NAME = "Selective Files Exclude";
const BOM = "\uFEFF";

// Everything runs one at a time, so quick key presses can't overlap.
let queue = Promise.resolve();
// Unmatched patterns already warned about in this window.
const warned = new Set();

function activate(context) {
  const refresh = () => enqueue(updateContext);
  const set = (hidden) => () =>
    enqueue(async () => {
      await setHidden(hidden);
      await updateContext();
    });

  // VS Code tolerates some syntax errors that this extension doesn't, so fixing
  // one may not count as a configuration change. Watching the file covers that.
  const watcher = vscode.workspace.createFileSystemWatcher("**/.vscode/settings.json");

  context.subscriptions.push(
    watcher,
    watcher.onDidChange(refresh),
    vscode.commands.registerCommand("selectiveFilesExclude.hide", set(true)),
    vscode.commands.registerCommand("selectiveFilesExclude.show", set(false)),
    vscode.workspace.onDidChangeWorkspaceFolders(refresh),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("files.exclude") || event.affectsConfiguration(TOGGLE_KEY)) {
        refresh();
      }
    }),
  );
  return refresh();
}

function enqueue(task) {
  queue = queue.then(task).catch((error) => {
    vscode.window.showErrorMessage(`${NAME}: ${error.message}`);
  });
  return queue;
}

async function setHidden(hidden) {
  const files = await readFolders();

  // Check every file before changing any, so a toggle is never left half done.
  const unsaved = files.find((file) => isUnsaved(file.uri));
  if (unsaved) {
    warn(`${label(unsaved)} has unsaved changes. Save or revert it, then try again.`);
    return;
  }
  const broken = files.find((file) => !file.settings);
  if (broken) {
    warn(`${label(broken)} has a syntax error. Fix it, then try again.`);
    return;
  }

  if (!files.some((file) => currentValues(file.settings, file.patterns).size > 0)) {
    warn(nothingToToggle(files));
    return;
  }

  for (const file of files) {
    const edits = editsFor(file.settings, file.patterns, hidden);
    if (edits.length > 0) await writeEdits(file, edits);
  }
  warnUnmatched(files);
}

/** Reads .vscode/settings.json in each open folder that has one. */
async function readFolders() {
  const userPatterns = vscode.workspace.getConfiguration().inspect(TOGGLE_KEY)?.globalValue;
  const files = [];
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const uri = vscode.Uri.joinPath(folder.uri, ".vscode", "settings.json");
    const raw = await readText(uri);
    if (raw === undefined) continue;
    const bom = raw.startsWith(BOM) ? BOM : "";
    const text = raw.slice(bom.length);
    const settings = readSettings(text);
    const patterns = [
      ...(Array.isArray(userPatterns) ? userPatterns : []),
      ...(settings?.toggle ?? []),
    ];
    files.push({ uri, bom, text, settings, patterns });
  }
  return files;
}

async function readText(uri) {
  let bytes;
  try {
    bytes = await vscode.workspace.fs.readFile(uri);
  } catch (error) {
    if (error.code === "FileNotFound") return undefined;
    throw error;
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}

/**
 * Writes straight to disk. Saving through an editor would run the user's
 * format-on-save and whitespace settings, which could change other lines.
 */
async function writeEdits({ uri, bom, text }, edits) {
  let result = text;
  for (const { offset, length, text: word } of edits.toReversed()) {
    result = result.slice(0, offset) + word + result.slice(offset + length);
  }
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(bom + result));
}

/** Sets the context keys that the icon and keybindings depend on. */
async function updateContext() {
  const values = (await readFolders())
    .filter((file) => file.settings)
    .flatMap((file) => [...currentValues(file.settings, file.patterns).values()]);
  const available = values.length > 0;
  const setContext = (key, value) =>
    vscode.commands.executeCommand("setContext", `selectiveFilesExclude.${key}`, value);
  await setContext("available", available);
  await setContext("isHidden", available && values.every(Boolean));
}

function isUnsaved(uri) {
  return vscode.workspace.textDocuments.some(
    (document) => document.isDirty && document.uri.toString() === uri.toString(),
  );
}

function nothingToToggle(files) {
  if (!vscode.workspace.workspaceFolders?.length) return "Open a folder first.";
  if (files.length === 0) return "This folder has no .vscode/settings.json.";
  if (files.every((file) => file.patterns.length === 0)) {
    return `Nothing to toggle. List some patterns in "${TOGGLE_KEY}".`;
  }
  return `Nothing to toggle. None of the patterns in "${TOGGLE_KEY}" has a true or false entry in this folder's "files.exclude".`;
}

/** Only checks the repo's own list, as user-level patterns won't suit every repo. */
function warnUnmatched(files) {
  for (const file of files) {
    const patterns = unmatchedPatterns(file.settings, file.settings.toggle).filter(
      (pattern) => !warned.has(`${file.uri} ${pattern}`),
    );
    if (patterns.length === 0) continue;
    for (const pattern of patterns) warned.add(`${file.uri} ${pattern}`);
    const names = patterns.map((pattern) => `"${pattern}"`).join(", ");
    warn(`Not in "files.exclude" in ${label(file)}, so not toggled: ${names}.`);
  }
}

function label({ uri }) {
  return vscode.workspace.asRelativePath(uri);
}

function warn(message) {
  vscode.window.showWarningMessage(`${NAME}: ${message}`);
}

module.exports = { activate };
