// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "river-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, spaces, shared, setShared, openOverlay } from "herdr";

// A mod's pane is named after its tab. A file view (a pane listed in the shared "river.views")
// with changes also gets the view toggle, which writes the shared "river.diff-mode".
const DIFF_MODE = "river.diff-mode";
const VIEWS = "river.views";

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// Closing the last pane of a space's last tab closes the space: River asks with its
// own dialog, which knows about the task's worktree and the project's tasks.
function closePane(pane) {
  const tab = panes().find((p) => p.pane === pane)?.tab;
  const space = spaces().find((s) => (s.tabs ?? []).some((c) => c.id === tab));
  if (space && space.tabs.length === 1 && panes().filter((p) => p.tab === tab).length === 1) openOverlay({ mod: "river-close", kind: "dialog", width: 460, height: 280, props: { space: space.id } });
  else run("pane.close", { pane });
}

export default class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (typeof command === "function") command();
        else run(command, args);
      })
      .child(svg(`mods/river-pane/icons/${icon}.svg`).size(14));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const isMod = Boolean(p.mod);
    const modSpace = isMod ? spaces().find((space) => space.tabs.some((tab) => tab.id === p.tab)) : null;
    const tabName = modSpace?.tabs.find((tab) => tab.id === p.tab)?.name ?? "";
    const view = (shared(VIEWS) ?? {})[p.pane];
    const diffMode = shared(DIFF_MODE) === "split" ? "split" : "unified";
    const modeButton = (mode, label, icon) => div().id(`ph-mode-${mode}-${p.pane}`).h(20).px(6).flex().items_center().rounded(5)
      .bg(diffMode === mode ? t.selected : t.background).text_color(diffMode === mode ? t.foreground : t.dim)
      .hover((s) => s.text_color(t.foreground))
      .tooltip(label)
      .on_click((_e, cx) => { cx.stop_propagation(); setShared(DIFF_MODE, mode); })
      .child(svg(`mods/river-pane/icons/${icon}.svg`).size(14));
    const name = isMod ? tabName || p.title : ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const pic = icon(p.program, 12, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(isMod ? view?.path : p.cwd)))
      .when(this.hovered && Boolean(view?.hasChanges), el => el
        .child(h_flex().flex_none().gap(2).p(1).rounded(6).border_1().border_color(t.border)
          .child(modeButton("unified", "Unified", "panel-top-bottom-dashed")).child(modeButton("split", "Side by side", "square-centerline-dashed-horizontal"))))
      .when(st === "working", el => el.child(svg("mods/river-pane/icons/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", () => closePane(pane))));
  }
}
