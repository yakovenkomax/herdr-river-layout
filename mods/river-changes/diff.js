// The diff of the file its space's list picked: unified or side by side (the pane header's
// toggle), unchanged stretches folded, comments on lines kept in shared state.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Textarea, TextareaState } from "gpui-base";
import { focused, panes, props, run, settings, spaces, theme } from "herdr";

import { fileDiff, fileRows, fileStatus, isMissing, repoRoot } from "./git.js";
import { cachedLines, grammarLines } from "./grammar.js";
import { commentsOf, describeLines, diffMode, findFileTab, isClosing, publishView, saveComments } from "./store.js";
import { languageOf, tokenize } from "./vendor/highlight.js";

const LINE_HEIGHT = 20;
const FOLD_HEIGHT = 26;
const FILE_ROW_HEIGHT = 30;
const CONTEXT_LINES = 3;
const NUMBER_WIDTH = 44;
const SIGN_WIDTH = 18;
const TAB = "    ";
const NONE = "#00000000";
const REFRESH_MS = 4000;
const CHECK_MS = 250;
// Reads in a row that must find the file gone: a checkout or a rewrite takes it away for a moment.
const MISSES_TO_CLOSE = 2;

// JetBrains' Dark theme token colors (as in WebStorm).
const SYNTAX = Object.freeze({
  keyword: "#cf8e6d", string: "#6aab73", comment: "#7a7e85", number: "#2aacb8", function: "#56a8f5",
  type: "#bcbec4", boolean: "#cf8e6d", variable: "#bcbec4",
});
const ADDED = "#3fb950";
const REMOVED = "#f85149";

const show = (text) => text.replaceAll("\t", TAB);
const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));
// The code font's character width is read off a hidden line of this many characters.
const PROBE = "0".repeat(100);
const DRAG_START = 4;
// A click on a line waits this long before it starts a comment: a second press makes it a word pick.
const CLICK_WAIT_MS = 250;
const THUMB = 6;

// Where a column of the shown line (tabs as spaces) falls in the line's own text.
function rawIndex(text, column) {
  let shown = 0;
  for (let index = 0; index < text.length; index++) {
    const width = text[index] === "\t" ? TAB.length : 1;
    if (shown + width / 2 > column) return index;
    shown += width;
  }

  return text.length;
}
const PLAIN_TEXT = "#bcbec4";

// A row's spans from the helper's line, if that line is still the row's text. undefined: the
// lines are from another version of the file; null: this row keeps the tokenizer's colors.
function grammarSpans(row, lines) {
  const line = row.kind === "del" ? lines.old?.[row.old - 1] : lines.new?.[row.new - 1];
  if (!line) return undefined;
  if (!line.length) return row.text === "" ? [] : null;

  const spans = [];
  let text = "";
  for (let index = 0; index < line.length; index += 2) {
    const color = line[index].toLowerCase();
    text += line[index + 1];
    spans.push({ text: show(line[index + 1]), color: color === PLAIN_TEXT ? null : color });
  }

  return text === row.text ? spans : undefined;
}

// The tokenizer's spans, with the grammar's wherever its lines fit. isStale: some didn't.
function withGrammar(rows, spans, lines) {
  let isStale = false;
  const merged = rows.map((row, index) => {
    const fromGrammar = grammarSpans(row, lines);
    if (fromGrammar === undefined) isStale = true;

    return fromGrammar ?? spans[index];
  });

  return { spans: merged, isStale };
}

// Spans per row: the new file's lines in their order, the removed ones in the old file's.
function colorRows(rows, path) {
  const language = languageOf(path);
  let newState = null, oldState = null;

  return rows.map((row) => {
    const text = show(row.text);
    if (!language) return [{ text, cls: "" }];

    if (row.kind === "del") {
      const result = tokenize(text, language, oldState);
      oldState = result.state;

      return result.spans;
    }

    const result = tokenize(text, language, newState);
    newState = result.state;
    if (row.kind === "ctx") oldState = tokenize(text, language, oldState).state;

    return result.spans;
  });
}

export class DiffView {
  init(cx) {
    // One file, read-only. With uncommitted changes it is shown as their diff; comments need its repo.
    this.fileTarget = null;
    this.hasChanges = false;
    this.status = null;
    // Which pane this is: found once in the layout document, to publish what it shows.
    this.paneId = null;
    this.paneLookups = 0;
    this.isLookingUp = false;
    {
      cx.spawn(async (cx) => {
        const file = String(props()?.file ?? ""), on = props()?.on ?? null;
        const folder = file.slice(0, file.lastIndexOf("/")) || "/";
        const root = await repoRoot(folder, on);
        const isInRepo = Boolean(root) && file.startsWith(`${root}/`);

        this.fileTarget = { root: isInRepo ? root : folder, on, path: isInRepo ? file.slice(root.length + 1) : file.split("/").pop(), isUntracked: true, canComment: isInRepo, at: 0 };
        cx.notify();
      });
    }
    this.rows = [];
    this.spans = [];
    this.note = null;
    this.isLoading = false;
    this.loadedKey = null;
    this.loadedAt = 0;
    this.misses = 0;
    this.rawKey = "";
    this.expanded = new Set();
    this.selection = null;
    this.editingId = null;
    this.width = 900;
    this.itemsKey = null;
    this.items = [];

    // The form shows while something is picked: lines, or the file (the row above the first line).
    // With a comment being edited, picking moves that comment there.
    this.input = TextareaState.new({ placeholder: "Ask the agent about this file or the selected lines", rows: 3 });
    // The textarea breaks the line on every Enter, the plain one too: that break is taken back out.
    this.input.on("submit", (event, cx) => {
      if (event?.shift) return;

      const text = this.input.value(), at = this.input.selected_range().start;
      this.saveComment(cx, text[at - 1] === "\n" ? text.slice(0, at - 1) + text.slice(at) : text);
    });
    this.input.on("change", () => { if (!this.selection && this.input.value()) this.input.set_value(""); });
    this.handle = cx.focus_handle();
    // The list scrolls by hand, so a pointer's place maps to a line and a column of it.
    this.scrollX = 0;
    this.scrollY = 0;
    this.viewHeight = 600;
    this.contentWidth = 0;
    this.offsets = [0];
    this.charWidth = 7.6;
    // Characters picked by dragging, for copying: { side: "all" | "old" | "new", anchor, head }, each { row, column }.
    this.textSelection = null;

    cx.timer.every(CHECK_MS, (cx) => this.check(cx));
  }

  target() {
    return this.fileTarget;
  }

  // A new pick loads at once; the shown file is read again every few seconds.
  close() {
    if (this.paneId) publishView(this.paneId, null);
  }

  publish() {
    const file = String(props()?.file ?? ""), target = this.target();
    if (this.paneId) publishView(this.paneId, { file, on: props()?.on ?? null, path: target?.canComment ? target.path : file, hasChanges: this.hasChanges, status: this.hasChanges ? this.status : null });
  }

  // Closes the pane of a file that is gone, or its tab when it is the tab's only pane. A space's
  // last tab stays: closing it would close the space.
  closeGone() {
    const own = panes().find((pane) => pane.pane === this.paneId);
    const space = own && spaces().find((candidate) => candidate.tabs.some((tab) => tab.id === own.tab));
    if (!space) return false;

    if (panes().filter((pane) => pane.tab === own.tab).length > 1) run("pane.close", { pane: own.pane });
    else if (space.tabs.length > 1) run("tab.close", { id: own.tab });
    else return false;

    return true;
  }

  check(cx) {
    const target = this.target();
    if (!target || isClosing(target.root)) return;

    if (!this.paneId && !this.isLookingUp && this.paneLookups < 20) {
      this.isLookingUp = true;
      this.paneLookups++;
      cx.spawn(async (cx) => {
        const found = await findFileTab(String(props()?.file ?? ""), props()?.on ?? null).catch(() => null);
        this.isLookingUp = false;
        if (!found) return;

        this.paneId = found.pane;
        this.publish();
      });
    }

    // The pane takes the keyboard when it becomes the focused one, so its keys work without a click.
    const isFront = Boolean(this.paneId) && focused()?.pane === this.paneId;
    if (isFront && !this.wasFront && !this.selection) this.handle.focus();
    this.wasFront = isFront;

    // A send clears the comments: an edit of one that is gone ends.
    if (this.editingId && !this.comments().some((comment) => comment.id === this.editingId)) {
      this.resetForm();
      cx.notify();
    }

    const key = JSON.stringify([target.root, target.on, target.path, target.at]);
    const isNew = key !== this.loadedKey;
    if (!isNew && (this.isLoading || Date.now() - this.loadedAt < REFRESH_MS)) return;

    if (isNew) {
      this.loadedKey = key;
      this.rows = [];
      this.spans = [];
      this.note = null;
      this.rawKey = "";
      this.expanded = new Set();
      this.resetForm();
    }
    this.isLoading = true;
    this.loadedAt = Date.now();
    if (isNew) cx.notify();

    cx.spawn(async (cx) => {
      let result, status = null;
      // Changed files (new and deleted ones too) come as a diff, the rest as they are.
      let colorTarget = { ...target, isUntracked: true };
      try {
        status = target.canComment ? await fileStatus(target.root, target.on, target.path) : null;
        if (status) colorTarget = { ...target, isUntracked: status.isUntracked };
        result = status ? await fileDiff(target.root, target.on, { path: target.path, isUntracked: status.isUntracked }) : await fileRows(`${target.root}/${target.path}`, target.on);
      }
      catch (error) { result = { rows: [], note: String(error) }; }

      // A deleted file with uncommitted changes still has its diff to show; this one has nothing.
      const isGone = !status && Boolean(result.note) && await isMissing(`${target.root}/${target.path}`, target.on);

      if (this.loadedKey !== key) return;
      this.isLoading = false;

      this.misses = isGone ? this.misses + 1 : 0;
      if (this.misses >= MISSES_TO_CLOSE && this.closeGone()) return;
      if (isGone) result = { rows: [], note: "This file no longer exists" };

      const rawKey = JSON.stringify([result.note, result.rows.length, result.rows.map((row) => row.kind[0] + row.text).join("\n")]);
      const isSameStatus = (status?.status ?? null) === this.status;
      this.status = status?.status ?? null;
      if (rawKey === this.rawKey) {
        if (!isSameStatus) this.publish();

        return;
      }

      this.rawKey = rawKey;
      this.rows = result.rows;
      this.note = result.note;
      // The grammar's colors from the last time this file was shown, else the tokenizer's;
      // the helper is asked again only when the file changed since.
      const tokenized = colorRows(result.rows, target.path);
      const known = cachedLines(colorTarget);
      const first = known ? withGrammar(result.rows, tokenized, known) : { spans: tokenized, isStale: true };
      this.spans = first.spans;
      this.itemsKey = null;
      this.hasChanges = result.rows.some((row) => row.kind !== "ctx");
      this.publish();
      // A file opens at its first change.
      if (isNew) this.revealRow = this.hasChanges ? result.rows.findIndex((row) => row.kind !== "ctx") : 0;
      cx.notify();
      if (!first.isStale) return;

      const lines = await grammarLines(colorTarget).catch(() => null);
      if (!lines || this.loadedKey !== key || this.rawKey !== rawKey) return;

      this.spans = withGrammar(this.rows, tokenized, lines).spans;
      cx.notify();
    });
  }

  resetForm() {
    this.selection = null;
    this.editingId = null;
    this.input.set_value("");
  }

  comments() {
    const target = this.target();

    return target ? commentsOf(target.root).filter((comment) => comment.path === target.path) : [];
  }

  // The list's items: lines (or pairs of them), folds of unchanged lines, and comments under
  // the last line each is about.
  build(mode, comments) {
    const rows = this.rows;
    // A file with changes folds its unchanged stretches; one without shows whole.
    const foldAt = new Map();
    for (let index = 0; this.hasChanges && index < rows.length;) {
      if (rows[index].kind !== "ctx") { index++; continue; }

      let end = index;
      while (end < rows.length && rows[end].kind === "ctx") end++;

      const from = index === 0 ? index : index + CONTEXT_LINES;
      const to = end === rows.length ? end : end - CONTEXT_LINES;
      if (to - from > CONTEXT_LINES && !this.expanded.has(from)) foldAt.set(from, to);
      index = end;
    }

    const under = new Map();
    for (const comment of comments) {
      if (comment.side === "file") continue;

      const rowIndex = rows.findIndex((row) => (comment.side === "old" ? row.old === comment.to && row.kind !== "add" : row.new === comment.to && row.kind !== "del"));
      const key = rowIndex < 0 ? rows.length - 1 : rowIndex;
      under.set(key, [...(under.get(key) ?? []), comment]);
    }

    const items = [];
    const commentHeight = (comment) => {
      const perLine = Math.max(30, Math.floor((this.width - 190) / 7.2));
      const lines = comment.body.split("\n").reduce((count, line) => count + Math.max(1, Math.ceil(line.length / perLine)), 0);

      return 22 + lines * 18;
    };
    // Above the first line: the row that starts a file comment, then the file's comments.
    if (this.canComment()) items.push({ kind: "file-add", key: "file-add", height: FILE_ROW_HEIGHT });
    for (const comment of comments) {
      if (comment.side === "file") items.push({ kind: "comment", key: `c-${comment.id}`, comment, height: commentHeight(comment) });
    }

    const pushComments = (from, to) => {
      for (let index = from; index < to; index++) {
        for (const comment of under.get(index) ?? []) items.push({ kind: "comment", key: `c-${comment.id}`, comment, height: commentHeight(comment) });
      }
    };

    for (let index = 0; index < rows.length;) {
      const foldEnd = foldAt.get(index);
      if (foldEnd !== undefined) {
        items.push({ kind: "fold", key: `f-${index}`, from: index, count: foldEnd - index, height: FOLD_HEIGHT });
        pushComments(index, foldEnd);
        index = foldEnd;
        continue;
      }

      if (mode === "unified" || rows[index].kind === "ctx") {
        items.push(mode === "unified"
          ? { kind: "line", key: `l-${index}`, row: index, height: LINE_HEIGHT }
          : { kind: "pair", key: `p-${index}`, left: index, right: index, height: LINE_HEIGHT });
        pushComments(index, index + 1);
        index++;
        continue;
      }

      // Side by side: a run of removed lines beside the added lines that follow it.
      let removedEnd = index;
      while (removedEnd < rows.length && rows[removedEnd].kind === "del") removedEnd++;
      let addedEnd = removedEnd;
      while (addedEnd < rows.length && rows[addedEnd].kind === "add") addedEnd++;

      const removed = removedEnd - index, added = addedEnd - removedEnd;
      for (let offset = 0; offset < Math.max(removed, added); offset++) {
        const left = offset < removed ? index + offset : null;
        const right = offset < added ? removedEnd + offset : null;
        items.push({ kind: "pair", key: `p-${left ?? "x"}-${right ?? "x"}`, left, right, height: LINE_HEIGHT });
        if (left !== null) pushComments(left, left + 1);
        if (right !== null) pushComments(right, right + 1);
      }
      index = addedEnd;
    }

    return items;
  }

  itemAt(y) {
    let low = 0, high = this.items.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.offsets[middle + 1] > y) high = middle;
      else low = middle + 1;
    }

    return low;
  }

  // What is under a point of the list: its item, and for a line of code the row and the column.
  hit(point) {
    const item = this.items[this.itemAt(point.y + this.scrollY)];
    if (!item) return null;

    let row = null, side = "all", x = 0;
    if (item.kind === "line") {
      row = item.row;
      x = point.x + this.scrollX - 2 - this.gutter();
    } else if (item.kind === "pair") {
      const half = (this.width - 1) / 2, isLeft = point.x < half;
      row = isLeft ? item.left : item.right;
      side = isLeft ? "old" : "new";
      x = (isLeft ? point.x : point.x - half - 1) - 2 - NUMBER_WIDTH - SIGN_WIDTH;
    }
    if (row === null) return { item, row: null };

    return { item, row, side, column: clamp(Math.round(x / this.charWidth), 0, show(this.rows[row].text).length) };
  }

  scrollTo(x, y) {
    const total = this.offsets[this.offsets.length - 1];
    const nextX = clamp(x, 0, this.contentWidth - this.width), nextY = clamp(y, 0, total - this.viewHeight);
    const isMoved = nextX !== this.scrollX || nextY !== this.scrollY;
    this.scrollX = nextX;
    this.scrollY = nextY;

    return isMoved;
  }

  thumb() {
    const total = this.offsets[this.offsets.length - 1];
    if (total <= this.viewHeight) return null;

    const height = Math.max(28, (this.viewHeight * this.viewHeight) / total);

    return { height, top: (this.scrollY / (total - this.viewHeight)) * (this.viewHeight - height), reach: total - this.viewHeight };
  }

  // What a pick of characters holds for: this view mode and this version of the file.
  pickScope() {
    return { mode: this.mode, key: this.loadedKey + this.rawKey.length };
  }

  textSpan() {
    const selection = this.textSelection;
    if (!selection) return null;

    const { anchor, head } = selection;
    const isForward = anchor.row < head.row || (anchor.row === head.row && anchor.column <= head.column);

    return { side: selection.side, from: isForward ? anchor : head, to: isForward ? head : anchor };
  }

  // The shown columns of a row that are picked, the line's end included when the pick goes on below.
  pickedColumns(rowIndex, side) {
    const span = this.textSpan();
    if (!span || span.side !== side || rowIndex < span.from.row || rowIndex > span.to.row) return null;

    const from = rowIndex === span.from.row ? span.from.column : 0;
    const to = rowIndex === span.to.row ? span.to.column : show(this.rows[rowIndex].text).length + 1;

    return to > from ? { from, to } : null;
  }

  pickedText() {
    const span = this.textSpan();
    if (!span) return "";

    const lines = [];
    for (let index = span.from.row; index <= span.to.row; index++) {
      const row = this.rows[index];
      if (!row || (span.side === "old" && row.kind === "add") || (span.side === "new" && row.kind === "del")) continue;

      const from = index === span.from.row ? rawIndex(row.text, span.from.column) : 0;
      const to = index === span.to.row ? rawIndex(row.text, span.to.column) : row.text.length;
      lines.push(row.text.slice(from, to));
    }

    return lines.join("\n");
  }

  pressed(event, cx) {
    const point = event.local_position;
    if (!point) return;

    const thumb = this.thumb();
    const hit = this.hit(point);
    this.press = { isShift: Boolean(event.modifiers?.shift), ratio: point.x / this.width, point, hit, isDown: true, isDragging: false,
      isThumb: Boolean(thumb) && point.x > this.width - THUMB - 8, isSecond: event.click_count > 1 };
    this.handle.focus();

    this.clickToken = (this.clickToken ?? 0) + 1;

    // A second press picks the word under it, a third the whole line.
    if (this.press.isSecond && hit && hit.row !== null) {
      const text = show(this.rows[hit.row].text);
      let from = 0, to = text.length;
      if (event.click_count === 2) {
        from = Math.min(hit.column, text.length - 1);
        to = from;
        if (from < 0 || !/\w/.test(text[from])) return;

        while (from > 0 && /\w/.test(text[from - 1])) from--;
        while (to < text.length && /\w/.test(text[to])) to++;
      }
      this.textSelection = { ...this.pickScope(), side: hit.side, anchor: { row: hit.row, column: from }, head: { row: hit.row, column: to } };
      cx.notify();
    }
  }

  pickAll(cx) {
    if (!this.rows.length) return;

    const last = this.rows.length - 1;
    // Side by side, the side picked from last; the new file's otherwise.
    const side = this.mode === "split" ? (this.textSelection?.side ?? (this.press?.hit?.side === "old" ? "old" : "new")) : "all";
    this.textSelection = { ...this.pickScope(), side, anchor: { row: 0, column: 0 }, head: { row: last, column: show(this.rows[last].text).length } };
    cx.notify();
  }

  moved(event, cx) {
    const press = this.press, point = event.local_position;
    if (!press?.isDown || !point) return;

    if (press.isThumb) {
      const thumb = this.thumb();
      if (thumb && this.scrollTo(this.scrollX, ((point.y - thumb.height / 2) / (this.viewHeight - thumb.height)) * thumb.reach)) cx.notify();

      return;
    }

    if (!press.isDragging) {
      if (!press.hit || press.hit.row === null || Math.hypot(point.x - press.point.x, point.y - press.point.y) < DRAG_START) return;

      press.isDragging = true;
      this.textSelection = { ...this.pickScope(), side: press.hit.side, anchor: { row: press.hit.row, column: press.hit.column }, head: { row: press.hit.row, column: press.hit.column } };
    }

    // Near the top or bottom edge the list follows the pointer.
    const edge = point.y < LINE_HEIGHT ? -LINE_HEIGHT : point.y > this.viewHeight - LINE_HEIGHT ? LINE_HEIGHT : 0;
    const isScrolled = edge !== 0 && this.scrollTo(this.scrollX, this.scrollY + edge);

    const hit = this.hit(point), head = this.textSelection.head;
    const isOnSide = hit && hit.row !== null && hit.side === this.textSelection.side;
    if (isOnSide && (hit.row !== head.row || hit.column !== head.column)) this.textSelection = { ...this.textSelection, head: { row: hit.row, column: hit.column } };
    else if (!isScrolled) return;

    cx.notify();
  }

  released(cx) {
    const press = this.press;
    if (!press?.isDown) return;

    press.isDown = false;
    if (press.isDragging || press.isThumb || press.isSecond || !press.hit) return;

    this.textSelection = null;
    cx.notify();

    const key = press.hit.item.key;
    if (press.hit.row === null || !this.canComment()) {
      this.clicked(key, cx);

      return;
    }

    const token = this.clickToken;
    cx.timer.after(CLICK_WAIT_MS, (cx) => { if (this.clickToken === token) this.clicked(key, cx); });
  }

  isSelected(rowIndex, side) {
    const selection = this.selection, row = this.rows[rowIndex];
    if (!selection || !row || selection.side !== side) return false;

    const line = side === "old" ? row.old : row.new;

    return line !== null && line >= selection.from && line <= selection.to;
  }

  canComment() {
    // Comments are for changes: a file without any takes none.
    return Boolean(this.fileTarget?.canComment) && this.hasChanges;
  }

  // What stands left of the code: two line numbers and the sign in a diff (one number side by
  // side), one number in a file.
  gutter() {
    if (!this.hasChanges) return NUMBER_WIDTH + 12;

    return this.mode === "split" ? NUMBER_WIDTH + SIGN_WIDTH : NUMBER_WIDTH * 2 + SIGN_WIDTH;
  }

  pick(rowIndex, side, isShift, cx) {
    if (!this.canComment()) return;

    const row = this.rows[rowIndex];
    const line = side === "old" ? row.old : row.new;
    if (line === null) return;

    const current = this.selection;
    const isSameLine = current && current.side === side && current.from === line && current.to === line;
    // A click on the one selected line lets it go, unless a comment is being moved.
    if (isSameLine && !this.editingId) {
      this.cancel(cx);

      return;
    }

    if (isShift && current && current.side === side) {
      this.selection = { side, anchor: current.anchor, from: Math.min(current.anchor, line), to: Math.max(current.anchor, line) };
    } else {
      this.selection = { side, anchor: line, from: line, to: line };
    }

    this.input.focus();
    cx.notify();
  }

  // Always a new comment: an edit in progress ends, and the form starts empty.
  pickFile(cx) {
    this.selection = { side: "file", anchor: 0, from: 0, to: 0 };
    this.editingId = null;
    this.input.set_value("");
    this.input.focus();
    cx.notify();
  }

  // A click on an item; the press before it says which half of a side-by-side row was hit and
  // whether Shift was down.
  clicked(key, cx) {
    const item = this.items.find((candidate) => candidate.key === key);
    if (!item) return;

    const press = this.press ?? {};
    if (item.kind === "fold") {
      this.expanded.add(item.from);
      this.itemsKey = null;
      cx.notify();
    } else if (item.kind === "file-add") {
      this.pickFile(cx);
    } else if (item.kind === "comment") {
      this.edit(item.comment, cx);
    } else if (item.kind === "line") {
      this.pick(item.row, this.rows[item.row].kind === "del" ? "old" : "new", press.isShift, cx);
    } else {
      const isLeft = (press.ratio ?? 1) < 0.5;
      const side = isLeft ? (item.left !== null ? "old" : "new") : (item.right !== null ? "new" : "old");
      this.pick(side === "old" ? item.left : item.right, side, press.isShift, cx);
    }
  }

  edit(comment, cx) {
    this.selection = { side: comment.side, anchor: comment.from, from: comment.from, to: comment.to };
    this.editingId = comment.id;
    this.input.set_value(comment.body);
    this.input.focus();
    cx.notify();
  }

  cancel(cx) {
    this.resetForm();
    this.handle.focus();
    cx.notify();
  }

  // An empty message deletes the comment being edited.
  saveComment(cx, text = this.input.value()) {
    const target = this.target(), selection = this.selection, body = text.trim();
    if (!target || !selection) return;

    const others = commentsOf(target.root).filter((other) => other.id !== this.editingId);
    if (!body) {
      if (this.editingId) saveComments(target.root, others);
      this.cancel(cx);

      return;
    }

    const comment = { id: this.editingId ?? `${Date.now()}-${Math.floor(Math.random() * 1e6)}`, path: target.path, side: selection.side, from: selection.from, to: selection.to, body };
    saveComments(target.root, [...others, comment]);
    this.cancel(cx);
  }

  deleteComment(cx) {
    const target = this.target();
    if (target && this.editingId) saveComments(target.root, commentsOf(target.root).filter((comment) => comment.id !== this.editingId));

    this.cancel(cx);
  }

  code(rowIndex, t, side) {
    const picked = this.pickedColumns(rowIndex, side);

    return h_flex().flex_1().min_w(0).h_full().items_center().relative().whitespace_nowrap().overflow_hidden()
      .when(Boolean(picked), (el) => el.child(div().absolute().top(0).left(picked.from * this.charWidth).w((picked.to - picked.from) * this.charWidth).h_full().bg(t.accent + "66")))
      .children(this.spans[rowIndex].map((span) => {
        const color = span.color ?? SYNTAX[span.cls];

        return color ? div().flex_none().text_color(color).child(span.text) : div().flex_none().child(span.text);
      }));
  }

  number(value, tint, t) {
    return div().w(NUMBER_WIDTH).flex_none().text_right().pr(6).text_color(tint ? t.foreground + "b0" : t.dim).child(value === null ? "" : String(value));
  }

  line(item, t, marked) {
    const row = this.rows[item.row];
    const side = row.kind === "del" ? "old" : "new";
    const tint = row.kind === "add" ? ADDED : row.kind === "del" ? REMOVED : null;
    const isOn = this.isSelected(item.row, side);

    // A line that takes no comment (a file without changes) is not something to click.
    return h_flex().id(`diff-line-${item.row}`).w_full().h(LINE_HEIGHT).flex_none().items_center().when(this.canComment(), (el) => el.cursor_pointer()).when(!this.canComment(), (el) => el.cursor_default())
      .when(this.canComment() && !isOn, (el) => el.hover((style) => style.bg(tint ? tint + "40" : t.hover)))
      .border_l(2).border_color(isOn ? t.accent : marked.has(item.row) ? t.accent + "80" : NONE)
      .when(Boolean(tint), (el) => el.bg(tint + (isOn ? "4d" : "26")))
      .when(!tint && isOn, (el) => el.bg(t.selected))
      .when(this.hasChanges, (el) => el.child(this.number(row.old, tint, t)))
      .child(this.number(row.new, tint, t))
      .child(!this.hasChanges ? div().w(12).flex_none() : div().w(SIGN_WIDTH).flex_none().text_center().text_color(tint ?? NONE).child(row.kind === "add" ? "+" : row.kind === "del" ? "−" : " "))
      .child(this.code(item.row, t, "all"));
  }

  half(rowIndex, side, key, t, marked) {
    if (rowIndex === null) return div().flex_1().min_w(0).h_full().bg(t.raised + "60");

    const row = this.rows[rowIndex];
    const tint = row.kind === "add" ? ADDED : row.kind === "del" ? REMOVED : null;
    const isOn = this.isSelected(rowIndex, side);

    return h_flex().id(`diff-half-${side}-${rowIndex}`).flex_1().min_w(0).h_full().items_center().when(this.canComment(), (el) => el.cursor_pointer()).overflow_hidden()
      .when(this.canComment() && !isOn, (el) => el.hover((style) => style.bg(tint ? tint + "40" : t.hover)))
      .border_l(2).border_color(isOn ? t.accent : marked.has(`${side}-${rowIndex}`) ? t.accent + "80" : NONE)
      .when(Boolean(tint), (el) => el.bg(tint + (isOn ? "4d" : "26")))
      .when(!tint && isOn, (el) => el.bg(t.selected))
      .child(this.number(side === "old" ? row.old : row.new, tint, t))
      .child(div().w(SIGN_WIDTH).flex_none().text_center().text_color(tint ?? NONE).child(row.kind === "add" ? "+" : row.kind === "del" ? "−" : " "))
      .child(this.code(rowIndex, t, side));
  }

  pair(item, t, marked) {
    return h_flex().w_full().h(LINE_HEIGHT).flex_none()
      .child(this.half(item.left, "old", item.key, t, marked))
      .child(div().w(1).h_full().flex_none().bg(t.border))
      .child(this.half(item.right, "new", item.key, t, marked));
  }

  fold(item, t) {
    return h_flex().w_full().h(FOLD_HEIGHT).flex_none().items_center().cursor_pointer().bg(t.raised + "80").text_color(t.dim)
      .child(div().w(this.gutter()).flex_none().text_center().child("⋯"))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).child(`${item.count} unchanged line${item.count > 1 ? "s" : ""}`));
  }

  comment(item, t) {
    const comment = item.comment, isEditing = comment.id === this.editingId;

    return div().w_full().h(item.height).flex_none().pl(this.gutter()).pr(16).py(4).cursor_pointer()
      .child(h_flex().w(Math.max(240, this.width - this.gutter() - 40)).h_full().items_start().gap(10).rounded(8).border_1().border_color(isEditing ? t.accent : t.accent + "66").bg(t.surface).px(10).py(6).overflow_hidden()
        .child(svg("mods/river-changes/icons/message-square.svg").size(14).mt(2).flex_none().text_color(t.dim))
        .child(div().flex_1().min_w(0).font_family(settings().ui_font_family ?? "Geist").text_size(12.5).whitespace_normal().text_color(t.foreground).child(comment.body)));
  }

  composer(t, target) {
    const selection = this.selection;
    const lines = describeLines(selection);
    const stop = (action) => (event, cx) => { cx.stop_propagation(); action(event, cx); };
    const button = (id, label, isPrimary, action) => div().id(id).h(26).px(10).flex().items_center().rounded(6).cursor_pointer()
      .bg(isPrimary ? t.solid : t.raised).text_color(isPrimary ? t.solid_foreground : t.foreground).text_size(11.5).font_medium()
      .hover((style) => style.opacity(0.88)).on_click(stop(action)).child(label);

    return v_flex().id("diff-composer").flex_none().w_full().gap(8).px(14).py(10).border_t(1).border_color(t.border).bg(t.surface)
      .font_family(settings().ui_font_family ?? "Geist").text_size(12)
      .child(div().w_full().truncate().font_semibold().text_color(t.foreground)
        .child(`${target.path.split("/").pop()}${lines ? ` · ${lines}` : ""}`))
      .child(Textarea.new(this.input).w_full().px(8).py(6).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(h_flex().gap(6).items_center()
        .child(button("diff-comment-save", this.editingId ? "Save" : "Add comment", true, (_event, cx) => this.saveComment(cx)))
        .child(button("diff-comment-cancel", "Cancel", false, (_event, cx) => this.cancel(cx)))
        .when(Boolean(this.editingId), (el) => el.child(div().id("diff-comment-delete").h(26).px(8).flex().items_center().rounded(6).cursor_pointer().text_size(11.5).text_color(t.ansi1)
          .hover((style) => style.bg(t.hover)).on_click(stop((_event, cx) => this.deleteComment(cx))).child("Delete")))
        );
  }

  fileRow(item, t) {
    const isOn = this.selection?.side === "file" && !this.editingId;

    return h_flex().w_full().h(item.height).flex_none().items_center().gap(8).cursor_pointer().pl(this.gutter()).border_l(2).border_color(isOn ? t.accent : NONE)
      .when(isOn, (el) => el.bg(t.selected))
      .font_family(settings().ui_font_family ?? "Geist").text_size(12).text_color(isOn ? t.foreground : t.dim)
      .child(svg("mods/river-changes/icons/message-square-plus.svg").size(14).flex_none())
      .child("Add a file comment");
  }

  message(t, text) {
    return div().size_full().bg(t.background).p(16).text_size(12.5).text_color(t.dim).child(text);
  }

  render(cx) {
    const t = theme(), target = this.target();
    if (!target) return this.message(t, "Loading…");

    const notice = this.note ? `${target.path}: ${this.note}` : !this.rows.length ? (this.isLoading ? "Loading…" : "Empty file") : null;
    const frame = (body) => v_flex().id("task-diff").size_full().min_h(0).bg(t.background)
      .track_focus(this.handle)
      .on_key_down((event, cx) => {
        if (event.keystroke === "cmd-a" || event.keystroke === "ctrl-a") {
          this.pickAll(cx);
          cx.stop_propagation();
        } else if ((event.keystroke === "cmd-c" || event.keystroke === "ctrl-c") && this.textSelection) {
          cx.write_to_clipboard(this.pickedText());
          cx.stop_propagation();
        } else if (event.key === "escape" && this.textSelection) {
          this.textSelection = null;
          cx.notify();
          cx.stop_propagation();
        } else if (event.key === "escape" && this.selection) {
          this.cancel(cx);
          cx.stop_propagation();
        }
      })
      .on_size_change((size, cx) => { if (Math.abs(size.width - this.width) > 1) { this.width = size.width; cx.notify(); } })
      .font_family(settings().font_family ?? "JetBrains Mono").text_size(12.5).text_color(t.foreground)
      .child(body)
      .when(Boolean(this.selection), (el) => el.child(this.composer(t, target)));
    if (notice) return frame(div().flex_1().min_h(0).p(16).text_color(t.dim).child(notice));

    const mode = this.hasChanges ? props()?.mode ?? diffMode() : "unified", comments = this.comments();
    this.mode = mode;
    const itemsKey = JSON.stringify([this.rawKey.length, this.loadedKey, this.hasChanges, mode, [...this.expanded], comments, this.width]);
    if (itemsKey !== this.itemsKey) {
      this.itemsKey = itemsKey;
      this.items = this.build(mode, comments);
      this.offsets = [0];
      for (const item of this.items) this.offsets.push(this.offsets[this.offsets.length - 1] + item.height);
      if (this.textSelection?.mode !== mode || this.textSelection.key !== this.loadedKey + this.rawKey.length) this.textSelection = null;
      if (this.revealRow !== null && this.revealRow !== undefined) {
        const row = this.revealRow;
        const index = this.items.findIndex((item) => (item.kind === "line" && item.row >= row) || (item.kind === "pair" && ((item.left ?? -1) >= row || (item.right ?? -1) >= row)));
        this.scrollY = row === 0 ? 0 : this.offsets[Math.max(0, index)] - this.viewHeight / 2 + LINE_HEIGHT / 2;
        this.revealRow = null;
      }
    }

    const marked = new Set();
    for (const comment of comments) {
      this.rows.forEach((row, index) => {
        const line = comment.side === "old" ? row.old : row.new;
        if (line === null || line < comment.from || line > comment.to) return;
        if (comment.side === "old" ? row.kind === "add" : row.kind === "del") return;

        marked.add(index);
        marked.add(`${comment.side}-${index}`);
      });
    }

    const items = this.items;
    const longest = mode === "unified" ? this.rows.reduce((length, row) => Math.max(length, show(row.text).length), 0) : 0;
    this.contentWidth = mode === "unified" ? Math.max(this.width, 2 + this.gutter() + longest * this.charWidth + 40) : this.width;
    this.scrollTo(this.scrollX, this.scrollY);

    const draw = (item) => (item.kind === "line" ? this.line(item, t, marked) : item.kind === "pair" ? this.pair(item, t, marked)
      : item.kind === "fold" ? this.fold(item, t) : item.kind === "file-add" ? this.fileRow(item, t) : this.comment(item, t));
    const first = this.itemAt(this.scrollY);
    let end = first;
    while (end < items.length && this.offsets[end] < this.scrollY + this.viewHeight) end++;

    const thumb = this.thumb();
    const reachX = this.contentWidth - this.width;
    const thumbX = reachX > 0 ? Math.max(28, (this.width * this.width) / this.contentWidth) : 0;

    return frame(div().id("task-diff-area").flex_1().min_h(0).relative().overflow_hidden()
        .on_size_change((size, cx) => { if (Math.abs(size.height - this.viewHeight) > 1) { this.viewHeight = size.height; cx.notify(); } })
        .on_scroll_wheel((event, cx) => { if (this.scrollTo(this.scrollX - event.delta.x, this.scrollY - event.delta.y)) cx.notify(); })
        .on_mouse_down("left", (event, cx) => this.pressed(event, cx))
        .on_mouse_move((event, cx) => this.moved(event, cx))
        .on_mouse_up("left", (_event, cx) => this.released(cx))
        .on_hover((isOver) => { if (!isOver && this.press) this.press.isDown = false; })
        .child(v_flex().flex_none().w(this.contentWidth).mt(this.offsets[first] - this.scrollY).ml(-this.scrollX).children(items.slice(first, end).map(draw)))
        .child(div().id("task-diff-probe").absolute().top(0).left(0).flex_none().whitespace_nowrap().text_color(NONE)
          .on_size_change((size, cx) => {
            const width = size.width / PROBE.length;
            if (width > 0 && Math.abs(width - this.charWidth) > 0.005) { this.charWidth = width; cx.notify(); }
          })
          .child(PROBE))
        .when(Boolean(thumb), (el) => el.child(div().absolute().right(2).top(thumb.top).w(THUMB).h(thumb.height).rounded(3).bg(t.dim + "80")))
        .when(reachX > 0, (el) => el.child(div().absolute().bottom(2).left((this.scrollX / reachX) * (this.width - thumbX)).h(THUMB).w(thumbX).rounded(3).bg(t.dim + "80"))));
  }
}
