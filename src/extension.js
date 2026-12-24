const vscode = require("vscode");
const { readSettings, currentValues, editsFor } = require("./settings");

const NAME = "Selective Files Exclude";
const BOM = "\uFEFF";

// Everything runs one at a time, so quick key presses can't overlap.
let queue = Promise.resolve();
// Files whose unused markers were already warned about in this window.
const warned = new Set();

function activate(context) {
  const refresh = () => enqueue(updateContext);
  const set = (hidden) => () =>
    enqueue(async () => {
      await setHidden(hidden);
      await updateContext();
    });

  // Moving a comment or fixing a syntax error can matter here without counting
  // as a configuration change, so the file itself is watched too.
  const watcher = vscode.workspace.createFileSystemWatcher("**/.vscode/settings.json");

  context.subscriptions.push(
    watcher,
    watcher.onDidCreate(refresh),
    watcher.onDidChange(refresh),
    watcher.onDidDelete(refresh),
    vscode.commands.registerCommand("selectiveFilesExclude.hide", set(true)),
    vscode.commands.registerCommand("selectiveFilesExclude.show", set(false)),
    vscode.workspace.onDidChangeWorkspaceFolders(refresh),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("files.exclude")) refresh();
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

  if (!files.some((file) => file.settings.entries.length > 0)) {
    warn(nothingToToggle(files));
    return;
  }

  for (const file of files) {
    const edits = editsFor(file.settings, hidden);
    if (edits.length > 0) await writeEdits(file, edits);
  }
  warnUnusedMarkers(files);
}

/** Reads .vscode/settings.json in each open folder that has one. */
async function readFolders() {
  const files = [];
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const uri = vscode.Uri.joinPath(folder.uri, ".vscode", "settings.json");
    const raw = await readText(uri);
    if (raw === undefined) continue;
    const bom = raw.startsWith(BOM) ? BOM : "";
    const text = raw.slice(bom.length);
    files.push({ uri, bom, text, settings: readSettings(text) });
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
    .flatMap((file) => [...currentValues(file.settings).values()]);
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
  return 'Nothing to toggle. In "files.exclude", put a "// @toggle" comment on its own line, directly above the entries that should toggle.';
}

function warnUnusedMarkers(files) {
  for (const file of files) {
    const lines = file.settings.unusedMarkers;
    if (lines.length === 0 || warned.has(file.uri.toString())) continue;
    warned.add(file.uri.toString());
    warn(
      `In ${label(file)}, the "@toggle" comment on line ${lines.join(" and ")} does nothing. It needs its own line, with entries directly below it.`,
    );
  }
}

function label({ uri }) {
  return vscode.workspace.asRelativePath(uri);
}

function warn(message) {
  vscode.window.showWarningMessage(`${NAME}: ${message}`);
}

module.exports = { activate };
