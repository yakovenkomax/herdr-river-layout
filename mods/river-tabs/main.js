import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, setShared, layout, settings, focused, nextCommand } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const TAB_HEIGHT = 35;
const FADE_WIDTH = 28;

// The herdr import named window shadows the global one, which is what paints.
const fade = color => globalThis.window.paint_path(
  PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build(),
  Background.linear_gradient(90, `${color}00`, color)).absolute().top(0).right(0).w(FADE_WIDTH).h_full();

// Same as Herdr's sheet-tabs: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the sidebar's agent rows do; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

// Black or white text, whichever reads better on a program's background.
function inkOn(hex) {
  const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16)));
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? "#000000" : "#ffffff";
}

function mix(background, foreground, weight) {
  return "#" + [1, 3, 5].map(i => {
    const base = parseInt(background.slice(i, i + 2), 16);
    const ink = parseInt(foreground.slice(i, i + 2), 16);
    return Math.round(base + (ink - base) * weight).toString(16).padStart(2, "0");
  }).join("");
}

// Closing a space's last tab closes the space: River asks with its own dialog,
// which knows about the task's worktree and the project's tasks.
function closeTab(id) {
  const space = spaces().find((s) => (s.tabs ?? []).some((c) => c.id === id));
  if (space && space.tabs.length === 1) openOverlay({ mod: "river-close", kind: "dialog", width: 460, height: 280, props: { space: space.id } });
  else run("tab.close", { id });
}

function closePane(pane) {
  const tab = panes().find((p) => p.pane === pane)?.tab;
  if (tab && panes().filter((p) => p.tab === tab).length === 1) closeTab(tab);
  else run("pane.close", pane ? { pane } : {});
}

export default class Tabs extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        if (command === "close-tab" && focused()?.tab) closeTab(focused().tab);
        else if (command === "close-pane") closePane(focused()?.pane);
        else if (command === "find-files") {
          run("layout.select", { stack: "panel-body", child: "files" });
          run("layout.show", { id: "panel" });
          setShared("river-files.focus-search", Date.now());
        }
      }
    });
    this.pressed = null;
    this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const allPanes = panes();
    const selected = shown.find(tab => tab.active)?.id;
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action, size = 26) => div().id(id).size(size).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // A full-screen program that paints its own background (black, say) fills the sheet under the
    // active tab: the tab takes that color too, so it still reads as part of the sheet.
    const onSheet = allPanes.filter(p => p.tab === selected);
    const sheetColor = (onSheet.find(p => p.zoomed) ?? (onSheet.length === 1 ? onSheet[0] : null))?.program_background ?? null;
    const sheetInk = sheetColor && inkOn(sheetColor);
    const foot = side => svg(`mods/river-tabs/icons/foot-${side}.svg`).size(9).absolute().bottom(0).text_color(sheetColor ?? t.background);
    const item = (c, i) => {
      const own = allPanes.filter(p => p.tab === c.id);
      const lead = own.find(p => p.program?.agent) ?? own[0];
      const program = lead?.program;
      const fileView = own.map(p => shared("river.views")?.[p.pane]).find(Boolean);
      const name = label(c, lead);
      const ink = c.active ? sheetInk ?? t.foreground : t.muted;
      const quiet = c.active && sheetColor ? mix(sheetColor, sheetInk, 0.78) : t.dim;
      const closeHover = c.active && sheetColor ? mix(sheetColor, sheetInk, 0.12) : t.border;
      const tab = h_flex().id(`tab-${c.id}`).h(TAB_HEIGHT).pl(13).pr(8).gap(7).rounded_t(9).items_center().flex_none().text_size(12.5)
        .when(c.active, el => el.bg(sheetColor ?? t.background).font_medium())
        .when(!c.active, el => el.hover(s => s.bg(t.hover)))
        .text_color(ink)
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "river-space-menu", kind: "popup", width: 412, height: 260, frame: "none", props: { kind: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(div().flex_none().opacity(c.active ? 1 : 0.6)
          .child(program.tint ? svg(program.icon).size(14).text_color(ink) : image(program.icon).size(14))))
        // A file tab (a pane listed in the shared "river.views") has no program to take an icon from.
        .when(Boolean(fileView), el => el.child(svg(fileView.hasChanges ? "mods/river-tabs/icons/file-diff.svg" : "mods/river-tabs/icons/file.svg").size(14).flex_none().opacity(c.active ? 1 : 0.6).text_color(ink)))
        .child(div().min_w(0).max_w(170).truncate().child(name))
        .when(Boolean(c.zoomed), el => el.child(svg("mods/river-tabs/icons/unzoom.svg").size(12).flex_none().text_color(c.active && sheetInk ? sheetInk : t.accent)))
        .when(c.status === "working", el => el.child(svg("mods/river-tabs/icons/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).flex_none().rounded(3).bg(t[c.status])))
        .on_hover((isHovered, cx) => {
          if (isHovered) this.hoveredTab = c.id;
          else if (this.hoveredTab === c.id) this.hoveredTab = null;
          cx.notify();
        })
        // Always laid out, so the tab keeps its width; drawn on the selected tab and while the pointer is on a tab.
        .child(div().id(`close-${c.id}`).size(16).flex_none().flex().items_center().justify_center().rounded(8).text_color(quiet)
          .when(!c.active && this.hoveredTab !== c.id, el => el.invisible())
          .hover(s => s.bg(closeHover).text_color(ink))
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); closeTab(c.id); }).child(svg("mods/river-tabs/icons/close.svg").size(12)));
      // The feet curve the active tab into the sheet below it. They lie in the gaps every tab has
      // around it, so no tab moves when another one is selected.
      return h_flex().id(`tab-slot-${c.id}`).relative().h(TAB_HEIGHT).pr(9).items_start().flex_none().child(tab)
        .when(Boolean(shown[i + 1]?.active), el => el.child(foot("left").right(0)))
        .when(c.active, el => el.child(foot("right").right(0)));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // With the sidebar gone the sheet would touch the window's edge: give it the same margin as on the right.
    const leftMargin = find(root, "sheet-left-margin");
    if (leftMargin && Boolean(leftMargin.hidden) === Boolean(sidebar?.hidden))
      run(sidebar?.hidden ? "layout.show" : "layout.hide", { id: "sheet-left-margin" });
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(0, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 0;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    // Changes live in the sidebar; the side panel holds Files only.
    const enabled = (shared("workspace.panels") ?? ["files", "changes"]).filter(id => id !== "changes");
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(28).px(9).gap(6).flex_none().items_center().rounded(7)
        .text_size(12.5).when(on, el => el.bg(t.selected)).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).child(label);
    };
    return h_flex().size_full().min_w(0).pl(Math.max(11, lightsPadding)).pr(12)
      .on_mouse_up("left", () => { this.pressed = null; })
      .child(h_flex().relative().flex_initial().min_w(0).h_full().child(h_flex().id("tab-scroll").flex_initial().min_w(0).h_full().items_end().overflow_x_scrollbar()
        .children([div().relative().w(9).h(TAB_HEIGHT).flex_none().when(Boolean(shown[0]?.active), el => el.child(foot("left").right(0))),
          ...shown.map(item), h_flex().h(TAB_HEIGHT).flex_none().items_center()
          .child(button("tab-new", svg("mods/river-tabs/icons/plus.svg").size(15), () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }), 28)),
          // Room for the fade to lie on, so it covers nothing when the tabs fit or are scrolled to the end.
          div().w(FADE_WIDTH).flex_none()])).child(fade(t.chrome)))
      .child(div().flex_1())
      .child(h_flex().h(TAB_HEIGHT).self_end().flex_none().items_center().gap(3)
        .when(enabled.includes("files"), el => el.child(panelButton("files", "File tree", "mods/river-tabs/icons/folder-tree.svg")))
        .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/river-tabs/icons/win-min.svg").size(16) : "−", () => run("window.minimize")))
          .child(button("maximize", w.platform === "windows" ? svg(`mods/river-tabs/icons/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
          .child(button("close-window", w.platform === "windows" ? svg("mods/river-tabs/icons/win-close.svg").size(16) : svg("mods/river-tabs/icons/close.svg").size(13), () => run("window.close")))));
  }
}
