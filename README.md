# Selective Files Exclude

A VS Code extension that hides and shows chosen `files.exclude` patterns with one key, while the rest stay hidden.

Some files should never clutter the Explorer, such as `.venv` and `__pycache__`. Others are only in the way most of the time, such as `uv.lock` and `LICENSE`. This extension toggles the second kind and leaves the first kind alone.

## Setup

In your project's `.vscode/settings.json`, write `files.exclude` as usual, then list the patterns that should toggle:

```jsonc
{
    "files.exclude": {
        // Always hidden
        ".venv": true,
        "**/__pycache__": true,

        // Sometimes useful
        "uv.lock": true,
        "LICENSE": true
    },
    "selectiveFilesExclude.toggle": ["uv.lock", "LICENSE"]
}
```

Each listed pattern must be written exactly as it is in `files.exclude`.

To toggle the same patterns in every project, put `selectiveFilesExclude.toggle` in your user settings too. The two lists are combined. A pattern still only toggles in projects whose own `files.exclude` contains it.

## Use

Click the eye in the Explorer header, or run one of these from the Command Palette:

- **Selective Files Exclude: Hide Selected Files**
- **Selective Files Exclude: Show Selected Files**

An open eye means at least one listed pattern is showing. A closed eye means they are all hidden. The eye is greyed out when there is nothing to toggle.

VS Code only shows the Explorer's header buttons while the mouse is over it or it has focus. To keep them visible, set `"workbench.view.alwaysShowHeaderActions": true`.

### Keyboard shortcut

There is no default shortcut. To use one key for both directions, add this to your `keybindings.json` with a key of your choice:

```json
{
    "key": "shift+cmd+=",
    "command": "selectiveFilesExclude.hide",
    "when": "!selectiveFilesExclude.isHidden"
},
{
    "key": "shift+cmd+=",
    "command": "selectiveFilesExclude.show",
    "when": "selectiveFilesExclude.isHidden"
}
```

`shift+cmd+=` normally zooms in on macOS, so this replaces that.

## Good to know

- **Your formatting is safe.** Toggling changes only the words `true` and `false`. Comments, order and spacing stay as they are.
- **Search is affected too.** VS Code also applies `files.exclude` to search and Quick Open.
- **Toggling edits a file.** If `.vscode/settings.json` is tracked in git, a toggle shows up as a change until you toggle back.
- **Unsaved or broken settings are left alone.** If the file has unsaved changes or a syntax error, nothing is changed and a message says why.
- **With several folders open,** they all toggle together.

## Limitations

- Only `files.exclude` entries in a folder's `.vscode/settings.json` can toggle. Entries in user settings or in a `.code-workspace` file never change.
- Entries with a `when` condition can't toggle.

## Install

The extension isn't on the Marketplace yet. To install it from source, you need [Node.js](https://nodejs.org) and the `code` command:

```bash
npm install
npx @vscode/vsce package --allow-missing-repository
code --install-extension selective-files-exclude-0.1.0.vsix
```

## Development

The extension is plain JavaScript with no build step.

- `npm test` runs the tests for the settings editing.
- `npm run test:vscode` runs the extension in real VS Code windows with a temporary profile. If VS Code isn't in `/Applications`, set `VSCODE_PATH` to its executable.

## Licence

MIT
