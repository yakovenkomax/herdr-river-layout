import { div } from "gpui-kit";
import { v_flex, Editor, EditorState } from "gpui-base";
import { props, readTextFile } from "herdr";
import { basename } from "./paths.js";
import { appearance, sourceStyle } from "./appearance.js";

const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html", md: "markdown" };

// The tab a file opens in when no mod is named by the shared "river.viewer".
export class Preview {
  constructor(cx) {
    const p = props();
    this.file = p.file; this.on = p.on ?? null; this.text = null; this.error = null;
    this.load(cx);
    cx.timer.every(10000, cx => this.load(cx));
  }
  load(cx) {
    const request = this.request = {};
    cx.spawn(async cx => {
      let text = null, error = null;
      try {
        text = await readTextFile(this.file, { on: this.on });
        if (text === null) error = "This file is no longer available";
        else if (text.includes("\0")) error = "Binary file, no text preview";
      } catch { error = "Cannot preview this file (binary, too large, or unreadable)"; }
      if (this.request !== request) return;
      this.error = error;
      this.text = error ? null : text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text;
      this.sync(); cx.notify();
    });
  }
  sync() {
    const style = sourceStyle(), styleKey = JSON.stringify(style);
    if (this.text === this.shownText && styleKey === this.shownStyle) return;
    this.shownText = this.text; this.shownStyle = styleKey;
    this.code?.release(); this.code = null;
    if (this.text === null) return;
    const ext = this.file.split(".").pop().toLowerCase();
    this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true, value: this.text, ...style });
  }
  render(cx) {
    const { colors: t, font } = appearance();
    if (this.code && this.shownStyle !== JSON.stringify(sourceStyle())) cx.timer.after(0, cx => { this.sync(); cx.notify(); });
    return v_flex().id("file-viewer").size_full().min_w(0).min_h(0).bg(t.background).text_color(t.foreground).font_family(font).text_size(13)
      .child(div().h(42).px(14).flex().items_center().flex_none().border_b(0.5).border_color(t.border)
        .child(div().truncate().tooltip(this.file).font_semibold().child(basename(this.file))))
      .child(this.code ? Editor.new(this.code).flex_1().min_h(0) : div().p(12).text_color(t.muted).child(this.error || "Loading file…"));
  }
  close() { this.request = null; this.code?.release(); }
}
