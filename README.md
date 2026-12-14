# River

A [Herdr](https://herdr.dev) app layout for working on one task per worktree: a terminal and an agent per task, a diff view of the agent's uncommitted changes with line comments, and one message that sends the comments back to the agent.

![River](preview.png)

[RECIPE.md](RECIPE.md) describes what River shows, how it behaves, how the mods work together and what to watch out for.

## Install

Tell your agent:

```
Read ~/.config/herdr-app/AGENTS.md, then add this layout: github.com/yakovenkomax/herdr-river-layout
```

Or by hand, from a clone:

```sh
scripts/sync.sh install
```

This copies the layout and the mods into the Herdr app home (`~/.config/herdr-app`) and runs `npm install` in `mods/river-changes/shiki`. Then merge `keys.json` and `programs.json` into the ones in the Herdr app home, and switch to the layout with `ctrl-shift-l`.

## Requirements

- Herdr app 0.1.20 or newer. River is built and used on macOS; its keys are all `cmd-`.
- git, for tasks and Local changes.
- [ripgrep](https://github.com/BurntSushi/ripgrep), for Find in Files.
- Node.js, for the diff's syntax colors. Without it the diff uses a simpler built-in tokenizer.

## What is in the repository

The repository is laid out like the Herdr app home, so the layout and each mod can be copied or split off as they are.

| Path | What it is | Origin |
|---|---|---|
| `layouts/river.json` | the layout | clone of Herdr's `main` |
| `mods/river-changes` | Local changes list, file tabs with diff, comments and highlighting | own |
| `mods/river-create-task` | new-task dialog: title, branch, worktree, setup script, agent, terminal | clone of Herdr's `worktree` |
| `mods/river-close` | close-task and close-project dialog: optionally deletes worktrees and branches, warns about unpushed work | from Herdr's `worktree` |
| `mods/river-tasks` | sidebar's Tasks list: projects with their tasks and agents | clone of Herdr's `spaces` |
| `mods/river-task-menu` | the right-click menus of the sidebar's projects, tasks, agents and empty area, and of the tab bar's tabs | from Herdr's `menu` |
| `mods/river-new-menu` | the tab bar's `+` menu: a terminal, an agent, Open project, New task (worktree) | clone of Herdr's `new-menu` |
| `mods/river-picker` | Go to a tab, project, task or agent (`cmd-p`) | clone of Herdr's `picker` |
| `mods/river-help` | key bindings list (`cmd-/`), with River's names for the actions | clone of Herdr's `help` |
| `mods/river-palette` | command palette (`cmd-shift-p`): Herdr's, without its Space entries and its Keys entry | clone of Herdr's `palette` |
| `mods/river-tabs` | tab bar | tab bar of herdr-annotator by jakub-tucek, itself from Herdr's `tabs` |
| `mods/river-pane` | pane title bar | clone of Herdr's `pane` |
| `mods/river-chrome` | top bar: the search field and the Tasks / File tree switch of the sidebar's upper list | clone of Herdr's `workspace-chrome` |
| `mods/river-files` | File tree, shown in the sidebar in place of the tasks list | Herdr's `files`, with parts of Files Plus by linziyanleo |
| `mods/river-find` | Find in Files dialog | Find in Files by napalmpapalam, edited |
| `keys.json` | key bindings to merge into the one in the Herdr app home | own |
| `programs.json` | program looks to merge into the one in the Herdr app home: Claude as an orange asterisk | own |
| `.river/setup.sh` | this repository's own task setup script | own |

Every mod keeps its icons in `icons/`, third-party code in `vendor/` and the licenses of what it borrows in `licenses/`.

## Working on it

Herdr does not hot-reload a mod through a symlink, so the live copy stays in the Herdr app home and this repository is synced with it:

```sh
scripts/sync.sh pull      # Herdr app home -> repository, before committing
scripts/sync.sh install   # repository -> Herdr app home
```

## License

[MIT](LICENSE) for River's own code. The parts taken from Herdr (Apache-2.0), herdr-annotator, herdr-reviewer and Lucide keep their own licenses, in each mod's `licenses/` folder.
