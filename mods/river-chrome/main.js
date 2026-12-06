import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, props, keys, window, layout } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

const LISTS = [
  { id: "tasks", title: "Tasks", icon: "mods/river-chrome/icons/list-checks.svg" },
  { id: "files", title: "File tree", icon: "mods/river-chrome/icons/folder-tree.svg" },
];

export default class WorkspaceChrome extends View {
  init() {
    // A mod only starts once its block has been shown, and river-tasks does the sidebar's
    // background work (close jobs, the open-project key): each start opens on the tasks list.
    if (props()?.part !== "search") run("layout.select", { stack: "sidebar-top", child: "tasks" });
  }
  lists(t, active) {
    return h_flex().id("river-lists").h(28).p(2).gap(2).flex_none().items_center().rounded(7).bg(t.hover)
      .children(LISTS.map(({ id, title, icon }) => div().id(`river-list-${id}`).size(24).flex_none().flex().items_center().justify_center().rounded(5)
        .cursor_pointer().tooltip(title)
        .when(active === id, el => el.bg(t.selected).text_color(t.foreground))
        .when(active !== id, el => el.text_color(t.dim).hover(s => s.text_color(t.foreground)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => run("layout.select", { stack: "sidebar-top", child: id }))
        .child(svg(icon).size(14))));
  }
  search(t, mac, width) {
    const hint = formatShortcut(keys().find(k => k.section === "global" && k.action === "mod.open:river-palette")?.keys, mac);
    return h_flex().id("river-search").h(28).flex_1().min_w(0).items_center().px(9).gap(8).rounded(7)
      .bg(t.hover).text_color(t.dim).hover(s => s.bg(t.selected).text_color(t.foreground)).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run("mod.open", { name: "river-palette" }))
      .child(image("frame/welcome/herdr.png").size(16).rounded(4).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child("Search or run"))
      .when(Boolean(hint) && width >= 210, el => el.child(div().flex_none().text_size(11).child(hint)));
  }
  render() {
    const t = theme();
    const root = layout(), w = window();
    const width = find(root, "sidebar")?.size?.px ?? 268;
    const collapsed = narrow();
    const mac = w?.platform === "macos";
    const hasLights = mac && !w?.fullscreen;
    // The window buttons take the top row's left side, so the search field gets a row of its own under them.
    const searchRow = hasLights && !collapsed;
    const active = find(root, "sidebar-top")?.active;
    if (props()?.part === "search") return searchRow ? h_flex().size_full().px(8).gap(10).child(this.search(t, mac, width)).child(this.lists(t, active)) : div();
    // The rail has no room for a file tree and no buttons to leave it with.
    if (collapsed && active === "files") run("layout.select", { stack: "sidebar-top", child: "tasks" });
    const row = find(root, "sidebar-search");
    if (row && Boolean(row.hidden) === searchRow) run(searchRow ? "layout.show" : "layout.hide", { id: "sidebar-search" });
    // No sidebar toggle: cmd-b hides it.
    if (collapsed || hasLights) return div().size_full();
    // pt(11): the row's middle meets the tab labels' (46 - 35/2), one line across the top.
    return h_flex().size_full().pt(11).pl(10).pr(8).items_center().gap(10).child(this.search(t, mac, width)).child(this.lists(t, active));
  }
}
