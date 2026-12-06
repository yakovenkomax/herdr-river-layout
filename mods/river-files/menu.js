import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, focused, panes, spaces, window as appWindow, settings, props, run, notify, openOverlay, closeOverlay, shared } from "herdr";
import { basename, dirname, joinPath, contains, relativePath } from "./paths.js";
import { appearance } from "./appearance.js";

const WIDTH = 220, ROW = 30, RULE = 9, PAD = 5;
// { [space id]: "project" | "task" }, written by river-tasks.
const kindOf = (id) => shared("river.kinds")?.[id] ?? "project";

function menuItems(target) {
  const platform = appWindow().platform;
  return [
    { id: "agent", label: "Add to agent (@)", enabled: Boolean(target.active?.terminal) },
    { id: "name", label: "Copy filename", enabled: true, group: true },
    { id: "path", label: "Copy absolute path", enabled: true },
    { id: "relative", label: "Copy relative path", enabled: true },
    { id: "reveal", label: platform === "macos" ? "Reveal in Finder" : platform === "windows" ? "Reveal in File Explorer" : "Reveal in file manager", enabled: target.on === null, group: true },
  ];
}

export function captureTarget(space, path, kind, root, on, physicalRoot = root) {
  const f = focused();
  let active = null;
  if (f?.space === space && f.terminal) active = { pane: f.pane, terminal: f.shown || f.terminal, cwd: f.cwd };
  else if (!f || f.space === space) {
    const tab = spaces().find(s => s.id === space)?.tabs.find(t => t.active);
    const candidates = panes().filter(p => p.tab === tab?.id && p.terminal);
    const pane = candidates.find(p => p.focused) || candidates.find(p => p.program?.agent) || candidates[0];
    if (pane) active = { pane: pane.pane, terminal: pane.terminal, cwd: pane.cwd };
  }
  return { space, path, kind, root, physicalRoot, on: on ?? null, active };
}

export function openMenu(target, pointer) {
  const items = menuItems(target), zoom = settings().zoom || 1, view = globalThis.window?.viewport_size?.() || null;
  const height = items.length * ROW + items.filter(item => item.group).length * RULE + PAD * 2;
  const at = view && pointer ? {
    x: Math.max(8 * zoom, Math.min(pointer.x, view.width - WIDTH * zoom - 8 * zoom)),
    y: Math.max(8 * zoom, Math.min(pointer.y, view.height - height * zoom - 8 * zoom))
  } : pointer;
  openOverlay({ mod: "river-files", kind: "popup", width: WIDTH, height, ...(at ? { at } : {}), props: { role: "menu", target } });
}

function reference(target) {
  let cwd = target.active?.cwd;
  // Herdr reports physical terminal cwd paths; the root keeps its spelling.
  if (cwd && target.physicalRoot && contains(target.physicalRoot, cwd)) {
    const relative = relativePath(target.physicalRoot, cwd);
    cwd = relative === "." ? target.root : joinPath(target.root, relative);
  }
  const path = cwd && contains(target.root, cwd) && contains(cwd, target.path) ? relativePath(cwd, target.path) : target.path;
  return `@${/[\s"\\]/.test(path) ? JSON.stringify(path) : path} `;
}

async function insertReference(target, cx) {
  const active = target.active;
  if (!active?.terminal) throw new Error(`There is no active terminal in this ${kindOf(target.space)}`);
  const space = spaces().find(s => s.id === target.space), tabs = new Set(space.tabs.map(t => t.id));
  if (active.pane && !panes().some(p => p.pane === active.pane && tabs.has(p.tab) && p.terminal)) throw new Error("The target terminal is no longer available");
  const previous = cx.read_from_clipboard();
  // run() queues a command. Yield before reading focus or restoring clipboard text.
  run("pane.focus", { terminal: active.terminal });
  await cx.sleep(0);
  if (focused()?.terminal !== active.terminal && focused()?.shown !== active.terminal) throw new Error("Could not focus the target terminal");
  try {
    cx.write_to_clipboard(reference(target));
    run("terminal.paste");
    await cx.sleep(0);
  } finally { if (previous !== undefined) cx.write_to_clipboard(previous); }
}

async function reveal(target) {
  const platform = appWindow().platform;
  const [command, args] = platform === "macos" ? ["open", ["-R", target.path]]
    : platform === "windows" ? ["explorer.exe", [`/select,${target.path.replace(/\//g, "\\")}`]]
    : ["xdg-open", [dirname(target.path)]];
  const result = await exec(command, args, { on: null });
  if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || `${command} failed`);
}

export class Menu {
  constructor(cx) {
    this.target = props().target; this.items = menuItems(this.target); this.busy = false;
    this.at = this.items.findIndex(item => item.enabled);
    this.handle = cx.focus_handle();
    this.handle.focus();
  }
  choose(index, cx) {
    const item = this.items[index], target = this.target;
    if (this.busy || !item?.enabled) return;
    this.busy = true; cx.notify();
    cx.spawn(async cx => {
      try {
        if (!spaces().some(s => s.id === target.space && s.machine === target.on)) throw new Error(`The target ${kindOf(target.space)} is no longer available`);
        if (item.id === "agent") await insertReference(target, cx);
        else if (item.id === "name") cx.write_to_clipboard(basename(target.path));
        else if (item.id === "path") cx.write_to_clipboard(target.path);
        else if (item.id === "relative") cx.write_to_clipboard(relativePath(target.root, target.path));
        else if (item.id === "reveal") await reveal(target);
      } catch (error) { notify({ title: error.message || String(error), level: "error" }); }
      // The overlay owns this task, so it closes only after the action has finished.
      closeOverlay(props().overlay);
    });
  }
  render() {
    const { colors: t, font } = appearance(), list = this.items;
    return v_flex().id("files-menu").track_focus(this.handle).size_full().min_h(0).p(PAD).bg(t.popover).text_color(t.foreground).font_family(font).text_size(13)
      .on_key_down((event, cx) => {
        if (this.busy) { cx.stop_propagation(); return; }
        if (event.key === "up" || event.key === "down") {
          const step = event.key === "down" ? 1 : -1;
          do { this.at = (this.at + list.length + step) % list.length; } while (!list[this.at].enabled);
        } else if (event.key === "enter") this.choose(this.at, cx);
        else if (event.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.stop_propagation(); cx.notify();
      })
      .children(list.map((item, index) => v_flex().flex_none()
        .when(Boolean(item.group), el => el.child(div().mx(7).my(4).border_b_1().border_color(t.border)))
        .child(h_flex().id(`action-${item.id}`).h(ROW).px(8).rounded(7).items_center().flex_none().disabled(!item.enabled || this.busy).cursor_default().role("button").accessibility_label(item.label)
          .text_color(!item.enabled || this.busy ? t.dim : t.foreground)
          .when(index === this.at && item.enabled, el => el.bg(t.selected))
          .when(item.enabled && !this.busy, el => el.hover(s => s.bg(t.hover)).active(s => s.bg(t.selected)))
          .on_click((_event, cx) => this.choose(index, cx)).child(item.label))));
  }
  close() {}
}
