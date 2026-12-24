const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vscode = require("vscode");

const ROOT = process.env.SFE_ROOT;
const context = {};
const messages = [];

const settingsPath = (folder) => path.join(ROOT, folder, ".vscode", "settings.json");
const read = (folder) => fs.readFileSync(settingsPath(folder), "utf8");
const hide = () => vscode.commands.executeCommand("selectiveFilesExclude.hide");
const show = () => vscode.commands.executeCommand("selectiveFilesExclude.show");

function write(folder, text) {
  fs.mkdirSync(path.dirname(settingsPath(folder)), { recursive: true });
  fs.writeFileSync(settingsPath(folder), text);
}

/** Includes VS Code's own view, to tell a missed file event from a bug here. */
function state() {
  const folder = vscode.Uri.file(path.join(ROOT, "one"));
  const exclude = vscode.workspace.getConfiguration("files", folder).inspect("exclude");
  return JSON.stringify({ context, messages, vscodeSees: exclude.workspaceFolderValue });
}

async function until(check, what) {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    if (Date.now() > deadline) {
      assert.fail(`Timed out waiting for ${what}. State: ${state()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Waits until VS Code itself, going by files.exclude, sees exactly these files. */
async function untilVisible(folder, expected) {
  let names;
  const pattern = new vscode.RelativePattern(path.join(ROOT, folder), "*");
  await until(async () => {
    names = (await vscode.workspace.findFiles(pattern)).map((uri) => path.basename(uri.path));
    return names.sort().join() === [...expected].sort().join();
  }, `${folder} to show ${expected}`).catch((error) => {
    throw new Error(`${error.message}, last saw ${names}`);
  });
}

const untilContext = (available, isHidden) =>
  until(
    () => context.available === available && context.isHidden === isHidden,
    `available=${available} isHidden=${isHidden}`,
  );

// No final newline and trailing spaces, to prove that save settings don't run.
const SETTINGS = `{
    "files.exclude": {
        // Always hidden
        "secret.txt": true,   

        // Sometimes useful
        "uv.lock":   true,
        "LICENSE": true, // from the user's list
    },
    "selectiveFilesExclude.toggle": ["uv.lock"]
}`;
const SHOWN = SETTINGS.replace('"uv.lock":   true', '"uv.lock":   false').replace(
  '"LICENSE": true',
  '"LICENSE": false',
);

const single = {
  async "no settings.json: says so and creates nothing"() {
    await untilContext(false, false);
    await hide();
    assert.match(messages.pop(), /no \.vscode\/settings\.json/);
    assert.equal(fs.existsSync(settingsPath("one")), false);
  },
  async "the icon state follows edits made by hand"() {
    write("one", SETTINGS);
    await untilContext(true, true);
    await untilVisible("one", ["main.py"]);
  },
  async "show reveals the listed files only, from both lists"() {
    await show();
    assert.equal(read("one"), SHOWN);
    await untilContext(true, false);
    await untilVisible("one", ["LICENSE", "main.py", "uv.lock"]);
  },
  async "hide restores the exact original text"() {
    await hide();
    assert.equal(read("one"), SETTINGS);
    await untilContext(true, true);
    await untilVisible("one", ["main.py"]);
    assert.deepEqual(messages, []);
  },
  async "overlapping presses run in order"() {
    await Promise.all([show(), hide(), show(), hide(), show()]);
    assert.equal(read("one"), SHOWN);
    await hide();
  },
  async "a mixed state counts as shown, so the next press hides"() {
    write("one", SETTINGS.replace('"LICENSE": true', '"LICENSE": false'));
    await untilContext(true, false);
    await hide();
    assert.equal(read("one"), SETTINGS);
  },
  async "unsaved edits: changes nothing"() {
    const document = await vscode.workspace.openTextDocument(settingsPath("one"));
    const editor = await vscode.window.showTextDocument(document);
    await editor.edit((edit) => edit.insert(new vscode.Position(0, 1), " "));
    assert.equal(document.isDirty, true);
    await show();
    assert.match(messages.pop(), /unsaved changes/);
    assert.equal(read("one"), SETTINGS);
    await vscode.commands.executeCommand("workbench.action.files.revert");
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  },
  async "an unmatched repo pattern is named once, and the rest still toggle"() {
    const text = SETTINGS.replace('["uv.lock"]', '["uv.lock", "typo"]');
    write("one", text);
    await show();
    assert.match(messages.pop(), /not toggled: "typo"/);
    assert.match(read("one"), /"uv\.lock": {3}false/);
    await hide();
    assert.deepEqual(messages, []);
    assert.equal(read("one"), text);
  },
  async "a broken file: changes nothing"() {
    const text = SETTINGS.slice(0, -1);
    write("one", text);
    await show();
    assert.match(messages.pop(), /syntax error/);
    assert.equal(read("one"), text);
  },
  async "the icon comes back once a broken file is fixed"() {
    // Let events from the previous test pass, so they can't cause the refresh.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await untilContext(false, false);
    const document = await vscode.workspace.openTextDocument(settingsPath("one"));
    await until(() => document.getText() === SETTINGS.slice(0, -1), "the editor to load");
    const editor = await vscode.window.showTextDocument(document);
    const end = document.positionAt(document.getText().length);
    await editor.edit((edit) => edit.insert(end, "}"));
    await document.save();
    await untilContext(true, true);
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  },
  async "nothing listed matches: says so"() {
    write("one", '{"files.exclude": {"secret.txt": true}}');
    await untilContext(false, false);
    await show();
    assert.match(messages.pop(), /Nothing to toggle/);
  },
  async "VS Code uses the last of a repeated key"() {
    write("one", '{"files.exclude": {"uv.lock": true, "uv.lock": false}}');
    await until(() => {
      const value = vscode.workspace.getConfiguration("files").get("exclude");
      return value["uv.lock"] === false && !("secret.txt" in value);
    }, "the last value to win");
  },
};

const multi = {
  async "toggles every folder, and skips one without settings.json"() {
    write("one", SETTINGS);
    await untilContext(true, true);
    await show();
    assert.equal(read("one"), SHOWN);
    assert.equal(fs.existsSync(settingsPath("two")), false);

    write("two", SETTINGS);
    await hide();
    await show();
    assert.equal(read("one"), SHOWN);
    assert.equal(read("two"), SHOWN);
    await untilVisible("two", ["LICENSE", "main.py", "uv.lock"]);
  },
  async "one folder's list doesn't affect another"() {
    write("two", '{"files.exclude": {"uv.lock": true, "LICENSE": true}}');
    await hide();
    await show();
    assert.equal(read("two"), '{"files.exclude": {"uv.lock": true, "LICENSE": false}}');
  },
  async "a problem in one folder stops the toggle in all of them"() {
    write("one", SETTINGS);
    write("two", "{");
    await show();
    assert.match(messages.pop(), /two.*syntax error/);
    assert.equal(read("one"), SETTINGS);
  },
};

exports.run = async function run() {
  // The extension under test shares this vscode object, so these see its calls.
  const { executeCommand } = vscode.commands;
  vscode.commands.executeCommand = (command, ...args) => {
    if (command === "setContext") context[args[0].split(".")[1]] = args[1];
    return executeCommand(command, ...args);
  };
  for (const name of ["showWarningMessage", "showErrorMessage"]) {
    vscode.window[name] = async (message) => void messages.push(message);
  }

  const lines = [];
  let failed = 0;
  const extension = vscode.extensions.getExtension("local.selective-files-exclude");
  await extension.activate();
  await vscode.commands.executeCommand("selectiveFilesExclude.hide");
  messages.length = 0;

  for (const [name, body] of Object.entries(process.env.SFE_SCENARIO === "multi" ? multi : single)) {
    try {
      await body();
      lines.push(`  ok    ${name}`);
    } catch (error) {
      failed++;
      lines.push(`  FAIL  ${name}\n${error.stack}`);
    }
  }
  fs.writeFileSync(path.join(ROOT, "results.txt"), `${lines.join("\n")}\n`);
  if (failed > 0) throw new Error(`${failed} failed`);
};
