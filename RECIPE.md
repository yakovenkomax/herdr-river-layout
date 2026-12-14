# River

River is a Herdr app layout for working on one task per git worktree. The sidebar lists your projects with their tasks and agents, or the file tree, and under it the files the agent changed. A changed file opens as a tab with its diff, where you comment on lines; one button sends every comment to the task's agent as a single message.

![River](preview.png)

This file is the brief: enough to build River from an empty folder. The files next to it are one build of it. If they don't work on your Herdr, or you want it different, build it again from here.

## What you see

Two columns fill the window; there is no title bar. Colors come from the person's theme (`paper` in light mode, `atom-one-dark` in dark mode), so they are named by theme key below. Only the diff and code colors are fixed.

**The sidebar**, on the window's `chrome` color, top to bottom:

- **Top bar**, 46px, which drags the window. On macOS it stays empty for the window buttons and a 28px row under it holds the controls; elsewhere the controls sit in the top bar and that row is hidden. The controls:
  - A search field (28px high, rounded 7, `hover` background) with the Herdr logo, "Search or run" at 12.5px and the command palette's shortcut.
  - A two-button switch (24px buttons, 14px icons) between "Tasks" and "File tree".
- **Upper list**, one of two:
  - **Tasks.** Projects and, nested under each, its tasks.
    - A project row is 34px: an 18px circled first letter of its name, then the name.
    - A task row is 32px: a 12px diamond, then the name.
    - The selected one sits on a rounded-8 `selected` block, shows its branch under the name at 11.5px, and lists its agents below it in 30px rows: program icon, name, time since the last status change ("<1m", "5m", "2h", "3d"), status.
    - Hovering a project row shows a `+` button, "New task".
  - **File tree.** A "Find files" field (32px) over the tree.
    - Rows are 28px, indented 18px per level, with a chevron and a folder or file icon.
    - A file with uncommitted changes has a colored name: new `ansi2`, modified `ansi4`, deleted `ansi1`.
- **Local changes**, under a 1px divider you can drag. It is hidden while the checkout has no changes and no comments.
  - A "Local changes" heading (11.5px, `dim`).
  - One 28px row per changed file: a file icon, the file's name in the same three colors, and a rounded count of its comments.
  - A 40px footer: "2 comments" and a "Send to agent" button.
- **Footer**, 32px: Herdr's own machine switcher and Settings button.

**The work area**, the rest of the window:

- **Tab bar**, 46px, which also drags the window. It sits on the `chrome` color like the sidebar; the two together are the window's chrome.
  - Tabs are 35px high with rounded top corners (9px), bottom-aligned. The active tab takes the sheet's color and joins it with two 9px fillets.
  - A tab shows a 14px program icon, or a file icon for a file tab (a diff icon when the file has changes), then its name (170px at most; a changed file's name in its status color), then its status.
  - A close button appears on the active or hovered tab.
  - After the tabs comes a 28px `+` button. Tabs that don't fit scroll sideways under a 28px fade.
  - Linux and Windows get minimize, maximize and close buttons on the right.
- **The sheet**: the active tab's panes on the `background` color, with 11px rounded corners and an 8px margin on the right and the bottom. Panes are 1px apart.
  - Every pane has a 32px header: program icon, name, folder with `~` and " · branch", status.
  - Hovering the header shows split right, split down, zoom and close.
  - A pane without focus is veiled at 15%.
  - A full-screen program's own background color continues into the header and the active tab.

Text is 13px in the lists and 12.5px in tabs and pane headers. The diff uses the terminal font at 12.5px with 20px lines.

**A file tab** shows the file with its uncommitted changes against `HEAD`:

- Unified mode: old and new line numbers (44px each), a sign column (18px) and the code.
- Side-by-side mode: two halves with a 1px divider.
- Added lines are tinted `#3fb950` and removed lines `#f85149`, at 15% opacity.
- Runs of more than 3 unchanged lines fold into a 26px "12 unchanged lines" row, keeping 3 lines of context on each side.
- A file without changes shows as plain numbered text.
- Code is colored by Shiki, which reads each language's full grammar, in a JetBrains-style dark palette: keywords `#cf8e6d`, strings `#6aab73`, comments `#7a7e85`, numbers `#2aacb8`, functions `#56a8f5`, properties `#c77dbb`, tags `#d5b778`. A simpler built-in tokenizer colors the lines first, so a diff never waits for Shiki.

**The overlays:**

| Overlay | Opens with | Size | What it shows |
|---|---|---|---|
| New task | `cmd-n`, a project's `+`, the `+` menu | dialog, 600×454 | Title, Branch, Base branch, "Run .river/setup.sh", and "Open tabs": Terminal and one box per installed agent |
| Close | closing a project or task | dialog, 460×280 | "Close task name?", an "Also delete the associated worktree and branch." box, and what would be lost |
| Go to | `cmd-p` | popup at the top, 640 wide | Every tab grouped by project or task, with a filter field |
| Command palette | `cmd-shift-p`, the search field | popup at the top, 640 wide | Commands in groups, recent ones first |
| Keys | `cmd-/` | dialog, 560 wide | The key bindings in groups, with a filter field |
| Find in Files | `cmd-shift-f` | dialog, 75% × 85% of the window | A query field with match case, whole word, regex and path filters; the hits; an 11-line preview of the selected hit |
| `+` menu | the tab bar's `+` | popup, 250 wide | Terminal, the agents, Open project, New task (worktree) |
| Right-click menus | sidebar rows, tabs | 200px card | Rename, Icon color, Close and, for tabs, Close other tabs / to the right / to the left |

## How it behaves

**Agent status** shows in five places:

| Status | Sidebar agent row | Unselected project or task row | Tab | Pane header | Go to |
|---|---|---|---|---|---|
| working | 12px spinner in `working`, one turn per 900ms | 11px spinner | 12px spinner | 12px spinner | 12px spinner |
| blocked | "Needs you" pill in `blocked` | 7px `blocked` dot | 6px `blocked` dot | "Needs you" pill | "●" and "needs you" in `blocked` |
| done | 7px `done` dot | 7px `done` dot | 6px `done` dot | 7px `done` dot | "●" and "finished" in `done` |
| idle | 7px hollow circle | 7px hollow circle | nothing | nothing | "○" |

**Projects and tasks.** Herdr calls what holds a folder and its tabs a space. River shows a space whose folder is a linked git worktree as a task, and any other space as a project. A task is listed under the project that owns its repository. A task whose project is closed is listed above the projects, with the repository's name beside it.

- Click a row to switch to it. Drag a row onto another to reorder it; a 2px `accent` line marks the drop.
- Right-click a project or task for New task, Rename, Icon color (seven theme colors) and Close. Right-click an agent for Rename and Close, and the empty area for Open project.
- Click an agent to focus its pane. The app's "next agent" keys follow the sidebar's order.
- Narrower than 160px, the sidebar becomes a rail: one numbered 32×26 cell per project or task, with a status dot.
- With more than one machine, each machine gets a foldable heading above its projects.

**New task.** The dialog makes a git worktree and opens it as a task.

- Branch is the title in kebab-case until you type over it. A branch that exists is checked out; a new one starts from the base.
- Base branch is prefilled with the default remote's default branch, else `init.defaultBranch`, `main` or `master`, else the current branch. A base that begins with a remote's name is fetched first; if the fetch fails, the task starts from the last fetched commit and a warning says so.
- The worktree goes to `~/.herdr/worktrees/<repository>/<branch>`.
- If the main checkout has `.river/setup.sh` and its box is ticked, the first tab runs it in the new worktree with `$RIVER_MAIN` set to the main checkout. The other tabs wait for it. If it fails, they stay on a shell. Without the script, a link opens an agent with a prompt to write it.
- Open tabs: a terminal and any of the installed agents, one tab each, the terminal first. With nothing ticked the task still gets a terminal. The choice is remembered per project.

**Closing.** Closing a task asks whether to delete its worktree and branch too.

- The box starts ticked unless that would lose uncommitted changes, commits that are on no remote and no other branch, or unpushed submodule commits. The dialog lists those.
- The deletion runs in the sidebar, not in the dialog. The task stays in the list at 50% opacity with a spinner until it is done. A failure arrives as a notification.
- Closing a project leaves its folder alone, closes its open tasks with it and can delete their worktrees and branches the same way.
- The same dialog opens when a project's or task's last tab or pane is closed from the tab bar, the pane header, `cmd-w` or `cmd-shift-w`.

**Local changes.**

- The list follows the active project or task and refreshes every 5 seconds.
- Click a file to open it as a tab, or to go to its tab if it is open. An open file tab refreshes every 4 seconds and opens scrolled to its first change.
- Hovering a file tab's pane header shows the Unified / Side by side switch. The choice applies to every file tab.
- A file tab whose file is deleted from disk closes itself, unless it is the last tab.

**Comments.**

- Click a line in a diff to select it; shift-click extends the selection. A form opens under the diff: type and press Enter (Shift+Enter for a new line).
- The first row of a diff, "Add a file comment", comments on the whole file.
- A comment shows as a card under its last line. Click the card to edit or delete it.
- Only files in a repository that have changes take comments.
- "Send to agent" sends all comments of the checkout to the focused agent of that project or task, else its first one, then clears them and focuses the agent. The message:

  ```
  Review comments (2):

  ### src/app.js:12-14
  Use the helper here.

  ### src/old.js:3 (removed lines, numbered as before the change)
  Why was this removed?
  ```

- In a diff you can also drag to select text, double-click a word, triple-click a line, and use `cmd-a` and `cmd-c`.

**File tree.**

- Click a folder to fold it (250ms) or a file to open it as a tab. The tree follows the active tab's file.
- "Find files" (`cmd-shift-o` focuses it) filters by words in the path and lists up to 200 results.
- Right-click offers "Add to agent (@)", which pastes `@path` into the active terminal, three copy commands and "Reveal in Finder".

**Tabs.**

- Click selects, double-click renames, dragging onto another tab reorders.
- An agent's tab follows its live terminal title unless you named the tab.
- `+` opens the menu; there, `1` to `9` start the installed agents.

**Find in Files.** Typing searches after 150ms. `↑` `↓` select a hit, Enter opens its file as a tab, Esc closes. `⌥⌘C`, `⌥⌘B` and `⌥⌘R` toggle match case, whole word and regex; `⇧⌘J` shows the include and exclude fields. The query and options are remembered.

**Go to** lists projects and tasks with active agents first, blocked ones on top; the rest fold under "earlier". Enter goes to the tab, `ctrl-d` closes it.

## Built from

**The layout file** (`layouts/river.json`): a root `row` with `"titlebar": "none"`, `"background": "chrome"`, `"traffic_lights": [12, 16]`, `"terminal_padding": [14, 12]` and `"theme": { "light": "paper", "dark": "atom-one-dark" }`. Its tree:

```
root (row)
├─ sidebar (column, 333px to start, min 44, max 480, not resizable)
│  ├─ brand            river-chrome                       46px, window_drag
│  ├─ sidebar-search   river-chrome { part: "search" }    28px
│  ├─ sidebar-lists (column, divider 1px border, accent on hover and drag)
│  │  ├─ sidebar-top (stack, active "tasks", weight 1.05, min 90)
│  │  │  ├─ tasks      river-tasks
│  │  │  └─ files      river-files
│  │  └─ sidebar-changes  river-changes                   weight 0.88, min 90
│  └─ sidebar-footer   sheet-side { part: "foot" }        32px
└─ work (column)
   ├─ tabs             river-tabs                         46px, window_drag
   ├─ work-body (row)
   │  ├─ sheet-left-margin   empty, 8px, hidden
   │  ├─ sheet (row, background "background", corners radii 11, outside "chrome")
   │  │  └─ main       { tab: "active", pane: { … } }, background "border"
   │  └─ sheet-right-margin  empty, 8px
   └─ work-bottom      empty, 8px
```

The `pane` of `main`: `header: { content: { mod: "river-pane" }, program_background: true, height: 32 }`, `background: "background"`, `border: { width: 1, color: "background" }`, `focus: { width: 1, color: "accent" }`, `focus_lone: false`, `veil: 0.15`, `gap: 1`, `lone: true`. The 1px gap over the block's `border` background draws the line between panes.

**Fourteen mods**, all with `"place": "none"`. Each keeps its icons in `icons/`, third-party code in `vendor/` and the licenses of what it borrows in `licenses/`. No mod loads a file from another mod's folder; Herdr does not allow importing code across mod folders.

| Mod | Draws | Started from |
|---|---|---|
| `river-chrome` | the search field and the Tasks / File tree switch; `props().part === "search"` is the row under the top bar | Herdr's `workspace-chrome` |
| `river-tasks` | the Tasks list; carries out worktree deletions | Herdr's `spaces` |
| `river-task-menu` | the right-click menus, picked by `props().kind`: `project`, `task`, `agent`, `empty`, `tab` | Herdr's `menu` |
| `river-create-task` | the New task dialog; `props().space`, or `folder` and `machine` | Herdr's `worktree` |
| `river-close` | the Close dialog; `props().space` and `kind` | Herdr's `worktree` |
| `river-new-menu` | the `+` menu | Herdr's `new-menu` |
| `river-tabs` | the tab bar | herdr-annotator's tab bar by jakub-tucek, itself from Herdr's `tabs` |
| `river-pane` | the pane header; `props().pane` | Herdr's `pane` |
| `river-changes` | the Local changes list, and the file tab when `props().role === "file"` (`file`, `root`, `on`) | own; the line tokenizer in `vendor/` is under herdr-reviewer's MIT license |
| `river-files` | the file tree; `props().role` is `menu` for its right-click menu and `preview` for its own file preview | Herdr's `files`, with parts of Files Plus by linziyanleo |
| `river-find` | the Find in Files dialog | Find in Files by napalmpapalam |
| `river-picker` | Go to | Herdr's `picker` |
| `river-palette` | the command palette, without Herdr's Space entries and its Keys entry, plus every mod's `palette` entries | Herdr's `palette` |
| `river-help` | the keys list, with River's names for the actions | Herdr's `help` |

**Shipped mods it uses:** `sheet-side` for the sidebar footer, which loads its icons from `workspace-chrome`, and `prompt` for the rename dialogs.

**Shared state.** No mod names another mod's internals; they meet through these keys. The first three are what any file viewer has to provide to replace `river-changes`.

| Key | Value | Written by | Read by |
|---|---|---|---|
| `river.viewer` | name of the mod that shows files | `river-changes` | `river-files`, `river-find`, `river-picker` |
| `river.views` | `{ [pane id]: { file, on, path, hasChanges, status } }`, one entry per open file tab; `status` is `"A"`, `"M"`, `"D"` or `null` | `river-changes` | `river-tabs`, `river-pane`, `river-files`, `river-picker` |
| `river.diff-mode` | `"unified"` or `"split"` | `river-pane` | `river-changes` |
| `river.task-colors` | `{ [space id]: theme color name }`; no entry is `dim` | `river-task-menu` | `river-tasks`, `river-picker` |
| `river.kinds` | `{ [space id]: "project" \| "task" }` | `river-tasks` | `river-files`, `river-picker` |
| `river.close-jobs` | `[{ id, on, main, tasks: [{ space, top, branch, force }], then }]`, the deletions asked for and not finished | `river-close` adds; `river-tasks` does them and removes them | `river-tasks`, `river-close` |
| `river.closing` | `[worktree path]`, the worktrees being deleted right now | `river-tasks` | `river-changes`, `river-files` |
| `river.task-agents` | `{ [machine]: agents }` | `river-create-task` | `river-create-task` |
| `river.task-defaults` | `{ [machine + main checkout]: { agents, terminal } }` | `river-create-task` | `river-create-task` |
| `river-changes.comments` | `{ [repository root]: [{ id, path, side, from, to, body }] }`; `side` is `"new"`, `"old"` or `"file"` | `river-changes` | `river-changes` |
| `river-files.focus-search` | a timestamp; the file tree focuses its search field | `river-tabs` | `river-files` |
| `sidebar.width`, `sidebar.collapsed` | the sidebar's width before it became a rail | `river-tasks`, `river-tabs` | `river-tasks`, `river-tabs` |

A file is opened with `tab.new { mod: <river.viewer>, props: { role: "file", file, root, on } }`. Without a viewer, `river-files` opens files in its own preview and `river-find` opens them in `$EDITOR`.

**Data:** `spaces()`, `panes()`, `agents()`, `machines()`, `terminals()`, `knownAgents()`, `keys()`, `commands()`, `layouts()`, `themes()`, `settings()`, `theme()`, `layout()`, `window()`, `focused()`, `home()`, `appHome()`, `readTextFile()`, `watchFolder()`.

**Commands run:** `space.new`, `space.select`, `space.move`, `space.rename`, `space.close`, `tab.new`, `tab.select`, `tab.move`, `tab.rename`, `tab.close`, `pane.focus`, `pane.split`, `pane.zoom`, `pane.close`, `terminal.paste`, `layout.select`, `layout.show`, `layout.hide`, `layout.resize`, `mod.open`, `app.settings`, `window.minimize`, `window.maximize`, `window.close`. Also `setAgentOrder()`, `openOverlay()`, `pickFolder()` and `notify()`.

**Commands registered** (read with `nextCommand()`): `river-tasks.open-project`, `river-tasks.rename`, `river-tasks.close`, `river-tabs.close-tab`, `river-tabs.close-pane`, `river-tabs.find-files`.

**Keys** (`keys.json`, merged into the person's own):

```json
{
	"global": {
		"cmd-n": "mod.open:river-create-task",
		"cmd-shift-f": "mod.open:river-find",
		"cmd-p": "mod.open:river-picker",
		"cmd-shift-p": "mod.open:river-palette",
		"cmd-/": "mod.open:river-help",
		"cmd-shift-/": "mod.open:river-help",
		"shift-f2": "river-tasks.rename"
	},
	"layout:river": {
		"cmd-w": "river-tabs.close-tab",
		"cmd-shift-w": "river-tabs.close-pane",
		"cmd-shift-o": "river-tabs.find-files"
	}
}
```

**Programs** (`programs.json`, merged into the person's own): Claude drawn as an orange asterisk, `"claude": { "icon": "mods/river-tasks/icons/claude.svg", "tint": false }`.

**Programs the mods run.** Nothing reaches the network except `git fetch` of a task's base branch.

- `git`:
  - `river-tasks`: `status`, `rev-parse`, `worktree list`, `worktree remove`, `branch -D`.
  - `river-create-task`: `fetch`, `worktree add`, `check-ref-format`, `symbolic-ref`.
  - `river-close`: `status`, `rev-list`, `worktree list`, submodule lookups.
  - `river-changes`: `status`, `diff HEAD -U1000000`.
  - `river-files`: `status`, `ls-files`.
  - `river-find`: `rev-parse`.
- `rg` piped through `grep` in `river-find`.
- `node` in `river-changes`, running `mods/river-changes/shiki/highlight.mjs` (Shiki 4, its own `webstorm-dark` theme) to color a diff. Results are cached in the system temp folder.
- `hc`: `hc send <agent address> <message>` to send the comments, `hc connect` with `doc.get` to find an open file tab, `hc machine ls / add / rm` for the machines list.
- `sh` for the setup script, folder listings and existence checks; `open -R`, `explorer.exe` or `xdg-open` for "Reveal in Finder"; `$EDITOR` when there is no viewer.

The mods read files outside their own folders: the project's files, `.river/setup.sh` in the main checkout, and every mod's `mod.json` (the palette).

**Art:** Lucide icons, the 26 circled letters among them; the Claude asterisk; the tab bar's two 9px fillets (`foot-left.svg`, `foot-right.svg`) and a spinner (a 24px circle at 24% opacity with a quarter arc).

## Watch out

- **Copying the files is not the whole install.**
  - Merge `keys.json` and `programs.json` into the person's own.
  - Run `npm install` in `mods/river-changes/shiki`. Without it, or without Node, diffs keep the built-in tokenizer's colors.
  - Find in Files needs ripgrep (`rg`).
- **Built on macOS** with Herdr app 0.1.20. The keys are all `cmd-`; Linux and Windows need their own. The mods have Windows and Linux branches (window buttons, PowerShell fallbacks), but they are untested.
- **Diff and code colors are dark only.** `#3fb950`, `#f85149` and the syntax palette ignore the theme. Only Find in Files has a light palette.
- **Comments live in shared state**, not on disk.
- **Shiki runs on this computer only.** On a remote machine a diff keeps the built-in tokenizer's colors.
- **Limits:**
  - File tree: 500 entries per folder, 5,000 in all, 40 levels.
  - Find files: 200 results. Find in Files: 1,000 hits.
  - A file over 1 MiB or with binary content shows a note instead of text.
  - Shiki skips files over 400,000 characters.
  - The `+` menu's number keys reach nine agents.
- **Renames show as a deleted and a new file** (`--no-renames`).
- **A mod only starts once its block has been shown.** `river-tasks` shows `sidebar-changes` once at start so that `river-changes` can then hide and show itself.
- **The sidebar's width.** `sheet-left-margin` stands in for the sidebar when it is hidden (`cmd-b`), so the sheet never touches the window's edge; `river-tabs` keeps the two in step on every render. The tab bar also pads its left side for the macOS window buttons when the sidebar is narrower than they are.
- **Worktree deletion belongs to the sidebar.** A dialog's work stops when it closes, so `river-close` only queues a job in `river.close-jobs` and `river-tasks` carries it out. On Windows the space is closed before `git worktree remove`, because a shell in the folder keeps it busy.
- **`space.move` stays inside a machine's block** and can lose a write to a sync conflict. `river-tasks` retries a failed move after a second, and lists tasks without a project above the projects.
- **A new space is held back for up to 1.5 seconds** until git has answered, so a task doesn't first appear as a project and then jump under its repository.
- **Long lists place their rows absolutely** (Go to, the command palette). GPUI rounds row heights, so a plain stack drifts by row 40.
- **Overlay inputs are focused again after 600ms**; the first focus doesn't always hold.
- **Only the dialog asks.** The last tab or pane closed from Go to (`ctrl-d`), the command palette or a program's exit closes the project or task without the Close dialog.
- **Herdr's own word "space" still shows** where a layout can't reach: Herdr's own command palette and keys list when opened another way than by River's keys, the macOS menu bar, the "No space open" screen, Herdr's error notifications, Welcome and Settings.
- **The names are wired through.** Asset paths are `mods/<mod name>/…`, and the mod names appear in the layout, `keys.json`, `programs.json`, the overlays the mods open and `river.viewer`. Renaming a mod means renaming all of them.
- **A project made in the home folder** follows its first terminal's folder instead of its own.

## Done when

- `herdr-app check` passes for each of the fourteen mods, and `layout.switch { name: "river" }` and switching back both work.
- Opening a folder lists it as a project. `cmd-n` with a title makes a worktree under `~/.herdr/worktrees/`, lists it as a task under that project and opens the ticked tabs.
- An agent that starts working spins in the sidebar, on its tab and in its pane header; one that needs you shows "Needs you"; a finished one shows a dot.
- Editing a file in a task lists it under Local changes within 5 seconds, in the modified color. Clicking it opens a diff tab, and the pane header's switch changes it to side by side.
- A comment on a line appears as a card and raises the file's count. "Send to agent" types the "Review comments" message into the task's agent and clears the comments.
- The Tasks / File tree switch swaps the upper list. Clicking a file in the tree opens it as a tab, and the tree selects the active tab's file.
- `cmd-shift-f` finds a string in the project, and Enter opens the hit's file.
- Closing a task with the box ticked removes its worktree and branch; one with uncommitted changes starts with the box unticked and says what would be lost.
