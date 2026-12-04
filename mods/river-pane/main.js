// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "river-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, spaces, shared, setShared, openOverlay } from "herdr";

// A mod's pane is named after its tab. A file view (a pane listed in the shared "river.views")
// with changes also gets the view toggle, which writes the shared "river.diff-mode".
const DIFF_MODE = "river.diff-mode";
const VIEWS = "river.views";

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// A program that paints its own background shows through the header: its text takes
// black or white, whichever reads better on that color.
function programInk(theme, background) {
  const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
  const linear = channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const ink = (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? 0 : 255;
  const mix = weight => "#" + rgb.map(channel =>
    Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0")
  ).join("");
  const foreground = mix(1);
  return {
    ...theme, foreground, muted: foreground, dim: mix(0.78), hover: mix(0.12),
    accent: foreground, working: foreground, blocked: foreground, done: foreground,
  };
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

  render() {
    const all = panes();
    const p = this.me();
    if (!p) return div();
    const background = p.program_background;
    const t = background ? programInk(theme(), background) : theme();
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
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name = isMod ? tabName || p.title : p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    const pic = icon(p.program, 14, p.focused ? t.foreground : t.dim);
    const st = p.status;
    const pane = p.pane;
    const where = isMod ? folder(view?.path) : p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd);
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(!background, el => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.6).child(pic)))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
      .when(p.zoomed, el => el.child(h_flex().id(`ph-zoomed-${pane}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6)
        .bg(t.accent + "24").text_size(11).font_medium().text_color(t.accent).cursor_pointer()
        .hover(s => s.bg(t.accent + "38")).tooltip("Show all panes")
        .on_click((_e, cx) => { cx.stop_propagation(); run("pane.zoom", { pane }); })
        .child(svg("mods/river-pane/icons/unzoom.svg").size(12))
        .child(`Zoomed · ${all.filter(o => o.tab === p.tab).length} panes`)))
      .child(div().flex_1().truncate().text_color(t.dim).child(where))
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
