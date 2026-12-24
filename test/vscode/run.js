// Runs suite.js inside real VS Code windows, using temporary folders and a
// temporary profile, so the developer's own setup is never touched.
// Set VSCODE_PATH if VS Code isn't in the default macOS location, and
// ONLY=single or ONLY=multi to run one scenario.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const VSCODE =
  process.env.VSCODE_PATH ?? "/Applications/Visual Studio Code.app/Contents/MacOS/Code";
const TIMEOUT_MS = 50_000;

const USER_SETTINGS = {
  "selectiveFilesExclude.toggle": ["LICENSE"],
  // These would change other lines if the extension saved through an editor.
  "editor.formatOnSave": true,
  "files.trimTrailingWhitespace": true,
  "files.insertFinalNewline": true,
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "workbench.startupEditor": "none",
};

function runScenario(name) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sfe-")));
  const profile = path.join(root, "p");
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };

  write("p/User/settings.json", JSON.stringify(USER_SETTINGS));
  for (const folder of ["one", "two"]) {
    for (const file of ["LICENSE", "uv.lock", "secret.txt", "main.py"]) {
      write(`${folder}/${file}`, "");
    }
  }
  write("w.code-workspace", JSON.stringify({ folders: [{ path: "one" }, { path: "two" }] }));

  const args = [
    path.join(root, name === "multi" ? "w.code-workspace" : "one"),
    `--extensionDevelopmentPath=${path.join(__dirname, "..", "..")}`,
    `--extensionTestsPath=${path.join(__dirname, "suite.js")}`,
    `--user-data-dir=${profile}`,
    `--extensions-dir=${path.join(root, "e")}`,
    "--disable-workspace-trust",
    "--skip-welcome",
    "--skip-release-notes",
  ];
  const env = { ...process.env, SFE_SCENARIO: name, SFE_ROOT: root };
  delete env.ELECTRON_RUN_AS_NODE;

  return new Promise((resolve) => {
    const child = spawn(VSCODE, args, { env });
    let log = "";
    child.stdout.on("data", (data) => (log += data));
    child.stderr.on("data", (data) => (log += data));
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    child.on("error", (error) => (log += error.message));
    child.on("close", (code) => {
      clearTimeout(timer);
      const results = path.join(root, "results.txt");
      const report = fs.existsSync(results) ? fs.readFileSync(results, "utf8") : log;
      console.log(`${name}: ${code === 0 ? "passed" : `failed (exit ${code})`}\n${report}`);
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      resolve(code === 0);
    });
  });
}

Promise.all((process.env.ONLY ?? "single,multi").split(",").map(runScenario)).then((passed) => {
  process.exitCode = passed.every(Boolean) ? 0 : 1;
});
