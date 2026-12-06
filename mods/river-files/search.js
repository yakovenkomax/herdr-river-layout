import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, v_virtual_list, VirtualListScrollHandle, Scrollbar } from "gpui-base";
import { exec, keys, window as appWindow } from "herdr";
import { basename, joinPath } from "./paths.js";

export const SEARCH_LIMIT = 200;

// The key bound to river-tabs' find-files, which focuses this field ("⇧⌘O", "Ctrl+Shift+O").
function findKey() {
  const stroke = keys().find(k => k.action === "river-tabs.find-files" && k.keys.trim())?.keys.trim().split(/\s+/)[0];
  if (!stroke) return "";
  const mac = appWindow()?.platform === "macos";
  const names = mac ? { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘" } : { ctrl: "Ctrl", alt: "Alt", shift: "Shift", cmd: "Super" };
  const parts = stroke.split("-"), key = parts.pop();
  const held = new Set(parts.map(m => ({ secondary: mac ? "cmd" : "ctrl", super: "cmd", win: "cmd" })[m.toLowerCase()] ?? m.toLowerCase()));
  return [...Object.keys(names).filter(m => held.has(m)).map(m => names[m]), key.length === 1 ? key.toUpperCase() : key].join(mac ? "" : "+");
}
export const pathTerms = query => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

// Inside a git repo the search lists what git tracks plus untracked files
// that are not ignored, so node_modules and other ignored paths never show up.
async function gitFiles(root, on) {
  try {
    const result = await exec("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, on });
    return result.code === 0 ? result.stdout.split("\0").filter(Boolean) : null;
  } catch { return null; }
}

// Outside git: use the tree's listing policy, but never its expanded-only cache or entry caps.
export async function searchFiles(roots, on, query, list, current = () => true) {
  const terms = pathTerms(query), results = [], errors = [];
  let failures = 0, truncated = false;
  if (!terms.length) return { results, errors, failures, truncated };
  const queue = [];
  for (const root of roots) {
    const files = await gitFiles(root.path, on);
    if (!current()) return null;
    if (!files) { queue.push({ root: root.path, path: root.path, relative: "" }); continue; }
    for (const relative of files.sort((a, b) => a.localeCompare(b))) {
      if (!terms.every(term => relative.toLowerCase().includes(term))) continue;
      if (results.length === SEARCH_LIMIT) { truncated = true; break; }
      const path = joinPath(root.path, relative);
      results.push({ key: JSON.stringify([on, root.path, path]), path, root: root.path, on, relative });
    }
    if (truncated) break;
  }
  while (queue.length && current() && !truncated) {
    const batch = queue.splice(0, 4);
    const listings = await Promise.all(batch.map(async folder => {
      try { return { folder, entries: await list(folder.path, on, null) }; }
      catch (error) { return { folder, error: error.message || String(error) }; }
    }));
    if (!current()) return null;
    for (const { folder, entries, error } of listings) {
      if (error !== undefined) {
        failures++;
        if (errors.length < 3) errors.push(`${folder.path}: ${error}`);
        continue;
      }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const path = joinPath(folder.path, entry.name), relative = folder.relative ? `${folder.relative}/${entry.name}` : entry.name;
        if (entry.dir) queue.push({ root: folder.root, path, relative });
        else if (terms.every(term => relative.toLowerCase().includes(term))) {
          if (results.length === SEARCH_LIMIT) { truncated = true; break; }
          results.push({ key: JSON.stringify([on, folder.root, path]), path, root: folder.root, on, relative });
        }
      }
      if (truncated) break;
    }
  }
  return current() ? { results, errors, failures, truncated } : null;
}

export class FileSearch {
  constructor(panel, list, cx) {
    this.panel = panel; this.list = list; this.query = ""; this.results = []; this.errors = []; this.failures = 0; this.at = 0;
    this.input = InputState.new({ placeholder: "Find files" });
    this.handle = cx.focus_handle();
    this.scroll = VirtualListScrollHandle.new();
    this.input.on("change", (_event, cx) => this.setQuery(this.input.value(), cx));
    this.input.on("submit", (_event, cx) => this.open(this.results[this.at]?.key, cx));
    this.input.on("focus", (_event, cx) => { this.focused = true; cx.notify(); });
    this.input.on("blur", (_event, cx) => { this.focused = false; cx.notify(); });
  }
  get active() { return pathTerms(this.query).length > 0; }
  setQuery(query, cx) {
    if (query === this.query) return;
    this.query = query;
    if (this.input.value() !== query) this.input.set_value(query);
    this.refresh(cx, true);
  }
  refresh(cx, force = false) {
    // A safety poll must not restart a slow traversal before it can finish.
    if (!force && this.busy && this.context === this.panel.context) return;
    const request = this.request = {}, panel = this.panel, context = panel.context;
    this.context = context; this.results = []; this.errors = []; this.failures = 0; this.truncated = false; this.at = 0;
    this.roots = panel.root ? [{ path: panel.root }] : [];
    this.on = panel.on; this.busy = this.active && this.roots.length > 0;
    cx.notify();
    if (!this.busy) return;
    const query = this.query, roots = this.roots, on = this.on;
    const current = () => this.request === request && panel.current(context);
    cx.timer.after(180, cx => {
      if (!current()) return;
      cx.spawn(async cx => {
        const result = await searchFiles(roots, on, query, this.list, current);
        if (!result || !current()) return;
        Object.assign(this, result); this.busy = false;
        this.scroll.scroll_to_item(0); cx.notify();
      });
    });
  }
  clear(cx) { this.setQuery("", cx); }
  open(key, cx) {
    const result = this.results.find(result => result.key === key);
    if (!result || this.busy || !this.panel.current(this.context) || result.on !== this.panel.on) return;
    this.at = this.results.indexOf(result);
    this.panel.openFile(result.path, result.root, cx);
    cx.notify();
  }
  key(event, cx) {
    if (event.key === "escape") { this.clear(cx); cx.stop_propagation(); }
    else if (this.active && ["up", "down"].includes(event.key)) {
      this.at = Math.max(0, Math.min(this.results.length - 1, this.at + (event.key === "down" ? 1 : -1)));
      if (this.results.length) this.scroll.scroll_to_item(this.at, "center");
      cx.stop_propagation(); cx.notify();
    }
  }
  renderInput(t) {
    return h_flex().id("files-search-bar").flex_none().min_w(0).px(8).pt(8).pb(6).gap(6).items_center()
      .track_focus(this.handle).on_key_down((event, cx) => this.key(event, cx))
      .child(h_flex().flex_1().min_w(0).h(32).px(10).gap(6).items_center().bg(t.background).border_1().border_color(this.focused ? t.accent : t.input).rounded(8)
        .child(Input.new(this.input).id("files-search-input").flex_1().min_w(0).h_full().text_size(13).text_color(t.foreground).accessibility_label("Find files"))
        .when(!this.query, el => el.child(div().id("files-search-key").flex_none().text_size(12).text_color(t.dim).child(findKey()))))
      .when(Boolean(this.query), el => el.child(div().id("files-search-clear").px(6).h(32).flex().items_center().text_size(12).text_color(t.muted).cursor_default().rounded(8).role("button").accessibility_label("Clear file search").hover(s => s.bg(t.hover))
        .on_click((_event, cx) => { cx.stop_propagation(); this.clear(cx); this.input.focus(); }).child("Clear")));
  }
  renderResults(t) {
    const results = this.results, selected = results[this.at]?.key;
    const status = this.busy ? "Searching…" : !this.roots?.length ? "No folder" : this.truncated ? `${SEARCH_LIMIT}+ results. Refine search.`
      : `${results.length} ${results.length === 1 ? "result" : "results"}`;
    return v_flex().id("files-search").flex_1().min_h(0).min_w(0)
      .child(div().id("files-search-status").px(14).py(6).text_size(12).text_color(t.muted).child(status))
      .when(this.failures > 0, el => el.child(div().id("files-search-error").px(14).py(6).text_size(12).text_color(t.ansi1).tooltip(this.errors.join("\n"))
        .child(`Search incomplete: ${this.failures} ${this.failures === 1 ? "folder unavailable" : "folders unavailable"}`)))
      .when(!this.busy && !results.length && this.roots?.length > 0 && !this.failures, el => el.child(div().id("files-search-empty").px(14).py(6).text_size(13).text_color(t.muted).child("No matching files")))
      .when(results.length > 0, el => el.child(v_flex().relative().flex_1().min_h(0).min_w(0)
        .child(v_virtual_list("files-search-results", results.length, 48, index => results[index].key, range => results.slice(range.start, range.end).map(result =>
          h_flex().id(`search-${result.key}`).h(48).w_full().min_w(0).px(14).gap(8).items_center().cursor_default().when(result.key === selected, row => row.bg(t.selected)).hover(s => s.bg(t.hover))
            .tooltip(`${result.on ? result.on + ":" : ""}${result.path}\nRoot: ${result.root}`)
            .child(svg("mods/river-files/icons/file.svg").size(14).flex_none().text_color(t.muted))
            .child(v_flex().flex_1().min_w(0)
              .child(div().truncate().text_size(13).child(basename(result.path)))
              .child(div().truncate().text_size(12).text_color(t.muted).child(result.relative)))))
          .size_full().track_scroll(this.scroll).on_item_click((key, cx) => this.open(key, cx)))
        .child(Scrollbar.vertical("files-search-results").absolute().inset_0())));
  }
  close() { this.request = null; this.input.release(); this.scroll.release(); }
}
