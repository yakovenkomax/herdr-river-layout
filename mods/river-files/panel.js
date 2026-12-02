import { v_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, home, exec, watchFolder, window as appWindow, shared, run, notify } from "herdr";
import { describeRoot, dirname, basename, joinPath, relativePath, contains, READ } from "./paths.js";
import { captureTarget, openMenu } from "./menu.js";
import { appearance } from "./appearance.js";
import { visibleRows, retainClosingRows, TreeView, RowChunk, CHUNK_SIZE, FOLDER_MOTION } from "./tree.js";
import { findOpenFile, focusOpenFile, fileViewer } from "./open-files.js";
import { FileSearch } from "./search.js";

const PER_FOLDER = 500, TOTAL = 5000;
// What file tabs show, kept by the viewer: { [pane id]: { file, on } }.
const VIEWS = "river.views";
// river-tabs stamps this with the time of the find-files key.
const FOCUS_SEARCH = "river-files.focus-search";
const collator = globalThis.Intl?.Collator ? new globalThis.Intl.Collator() : { compare: (a, b) => a.localeCompare(b) };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function changedDirectories(paths, root, expanded) {
  const directories = new Set(); let git = false, search = false;
  for (const source of root ? paths : []) {
    const base = [root.path, root.physical].filter(Boolean).find(path => contains(path, source));
    if (!base) continue;
    const path = root.path + source.slice(base.length), relative = relativePath(root.path, path);
    if (relative === ".git" || relative.startsWith(".git/")) {
      if (/^\.git\/(HEAD|index|packed-refs|refs(?:\/.*)?)$/.test(relative) && !relative.endsWith(".lock")) git = true;
      continue;
    }
    git = true;
    if (!relative.split("/").includes(".git")) search = true;
    if (expanded.has(dirname(path))) directories.add(dirname(path));
    if (expanded.has(path)) directories.add(path);
  }
  return { paths: directories, git, search };
}

function location(previous) {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const preview = pane?.mod === "river-files";
  // The folder a space was made in is its root. A space made at home follows its panes, and with a mod pane in front (a file tab has no folder) its first terminal.
  const ownFolder = space?.folder && space.folder !== home() ? space.folder : null;
  const terminalCwd = panes().find(p => p.cwd && space?.tabs.some(tab => tab.id === p.tab))?.cwd;
  const cwd = ownFolder || (f?.space === space?.id ? pane?.cwd || f?.cwd || (preview && previous?.space === space.id ? previous.cwd : null) : null) || terminalCwd || space?.folder;
  const on = f && space && f.space === space.id && f.pane === null && f.terminal ? (f.terminal.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { space: space?.id, cwd, on, key: JSON.stringify([space?.id, cwd, on]) };
}

// Symlinked folders are listed as files, so the search's walk cannot loop.
async function directory(path, on, limit = PER_FOLDER) {
  if (!on && appWindow().platform === "windows") {
    const take = limit === null ? "" : ` | Select-Object -First ${limit + 1}`;
    const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", "& { param($p) $ErrorActionPreference='Stop'; @(Get-ChildItem -LiteralPath $p -Force | Where-Object Name -ne '.git'" + take + " | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)) } }) | ConvertTo-Json -Compress }", path]);
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  }
  const bound = limit === null ? "" : ` [ "$n" -gt ${limit} ] && break;`;
  const script = 'n=0; [ -d "$1" ] && [ -r "$1" ] && [ -x "$1" ] || exit 1; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ] && [ ! -L "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1));' + bound + ' done; test -d "$1"';
  const r = await exec("sh", ["-c", script, "river-files", path], { on });
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export class Panel {
  constructor(cx) {
    this.entries = new Map(); this.folders = new Set(); this.pending = new Map(); this.watches = new Map(); this.marks = {};
    this.entryCount = 0; this.limits = new Set(); this.treeVersion = 0; this.chunks = []; this.gitCache = new Map();
    this.saved = new Map(); this.visible = true;
    this.look = appearance();
    this.lookKey = JSON.stringify(this.look);
    this.treeScroll = ScrollHandle.new();
    this.revealedKey = null;
    this.treeView = cx.new(TreeView, { chunks: [], panel: this, look: this.look });
    this.search = new FileSearch(this, directory, cx);
    this.refresh(cx);
    cx.timer.every(10000, cx => { if (this.on) this.refresh(cx); });
    cx.timer.every(60000, cx => { if (!this.on && this.visible) this.refresh(cx, { recover: true }); });
  }
  location() {
    const loc = location(this.browsingLocation);
    this.browsingLocation = loc;
    return loc;
  }
  watch(path, cx) {
    if (this.on || this.watches.has(path)) return;
    const token = {};
    this.watches.set(path, token);
    cx.spawn(async cx => {
      try {
        while (this.watches.get(path) === token) {
          const paths = await watchFolder(path);
          if (this.watches.get(path) === token) this.queueChanges(paths, cx);
        }
      } catch { if (this.watches.get(path) === token) this.watches.delete(path); }
    });
  }
  queueChanges(paths, cx) {
    this.changedPaths ||= new Set();
    for (const path of paths) this.changedPaths.add(path);
    if (this.changeTimer) return;
    const generation = this.generation, token = {};
    this.changeTimer = token;
    cx.timer.after(200, cx => {
      if (this.changeTimer !== token) return;
      this.changeTimer = false;
      if (generation !== this.generation) return;
      const changes = changedDirectories(this.changedPaths, this.rootInfo, this.folders);
      this.changedPaths.clear();
      if (changes.paths.size || changes.git) this.refresh(cx, changes);
    });
  }
  current(context, loc = this.location()) { return this.context === context && loc.key === context; }
  dropFolder(path) {
    this.entryCount -= this.entries.get(path)?.length || 0;
    const removed = this.entries.delete(path), limited = this.limits.delete(path);
    this.pending.delete(path); this.limited = this.limits.size > 0;
    return removed || limited;
  }
  async loadFolder(path, context) {
    if (!this.current(context) || !this.folders.has(path)) return false;
    const entries = this.entries, pending = this.pending, request = {};
    pending.set(path, request);
    try {
      const list = await directory(path, this.on);
      if (entries !== this.entries || pending.get(path) !== request || !this.current(context) || !this.folders.has(path)) return false;
      const used = this.entryCount - (this.entries.get(path)?.length || 0);
      const next = list.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || collator.compare(a.name, b.name));
      if (!same(this.entries.get(path), next)) { this.entries.set(path, next); this.entryCount = used + next.length; this.treeVersion++; }
      if (list.length > next.length) this.limits.add(path); else this.limits.delete(path);
      for (const child of [...this.folders]) if (child !== path && dirname(child) === path && !next.some(entry => entry.dir && joinPath(path, entry.name) === child)) {
        for (const folder of [...this.folders]) if (contains(child, folder)) { this.folders.delete(folder); this.dropFolder(folder); }
      }
      this.limited = this.limits.size > 0;
      return true;
    } catch (error) {
      if (entries === this.entries && pending.get(path) === request && this.current(context)) throw error;
      return false;
    } finally { if (pending.get(path) === request) pending.delete(path); }
  }
  refresh(cx, options = {}) {
    const loc = this.location(), context = loc.key;
    // river.closing lists the worktrees being deleted; the tree keeps what it shows meanwhile.
    if (context === this.context && (shared("river.closing") ?? []).some(top => loc.cwd === top || String(loc.cwd ?? "").startsWith(`${top}/`))) return;
    const changedContext = context !== this.context;
    if (changedContext) {
      if (this.context) this.saved.set(this.context, this.folders);
      this.context = context; this.spaceId = loc.space; this.root = loc.cwd; this.on = loc.on;
      this.entries = new Map(); this.folders = new Set(loc.cwd ? [loc.cwd, ...(this.saved.get(context) ?? [])] : []);
      this.pending = new Map(); this.marks = {}; this.rootInfo = null; this.watches.clear(); this.openRequest = null; this.error = null; this.loading = null;
      this.generation = {}; this.entryCount = 0; this.limits.clear(); this.limited = false; this.gitCache.clear(); this.changedPaths = new Set(); this.changeTimer = false; this.gitTimer = null;
      this.refreshAgain = null; this.treeVersion++; this.selectedFile = null;
      this.closingKeys = new Set(); this.exitTimer = null; this.fresh = new Set(); this.revealPath = null;
    }
    if (changedContext || this.search.active && (!options.paths || options.paths.size || options.search)) this.search.refresh(cx);
    if (this.loading === context) {
      const queued = this.refreshAgain;
      this.refreshAgain = !queued || !queued.paths || !options.paths ? { ...options, paths: undefined } : { ...options, paths: new Set([...queued.paths, ...options.paths]) };
      return;
    }
    this.syncTree(cx);
    if (!loc.cwd) return;
    const generation = this.generation, before = this.treeVersion, oldError = this.error, oldLimited = this.limited;
    this.loading = context; this.refreshAgain = null;
    cx.spawn(async cx => {
      try {
        const root = !this.rootInfo || (options.recover && !this.rootInfo.exists) ? await describeRoot(loc.cwd, loc.on) : this.rootInfo;
        if (!this.current(context) || generation !== this.generation) return;
        if (!same(root, this.rootInfo)) this.treeVersion++;
        this.rootInfo = root;
        const queue = [...(options.paths || this.folders)], listing = queue.length > 0;
        let readError = null;
        await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
          while (queue.length && generation === this.generation) {
            const path = queue.shift();
            if (!this.folders.has(path)) continue;
            // Drop entries for folders removed on disk so their budget can be reused.
            if (!root.exists) { this.dropFolder(path); continue; }
            try { await this.loadFolder(path, context); }
            catch (error) {
              if (generation !== this.generation) return;
              if (this.dropFolder(path)) this.treeVersion++;
              if (path === root.path) readError = error.message || String(error);
              else if (this.folders.delete(path)) this.treeVersion++;
            }
          }
        }));
        const marks = {};
        if (root.top) {
          let cached = this.gitCache.get(root.top);
          const remaining = cached ? 2000 - (Date.now() - cached.at) : 0;
          if (remaining <= 0) {
            const status = await exec("git", [...READ, "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=normal"], { cwd: root.top, on: loc.on }).catch(() => null);
            if (generation !== this.generation) return;
            cached = { at: Date.now(), text: status?.code === 0 ? status.stdout : cached?.text || "" };
            this.gitCache.set(root.top, cached);
          } else if (!this.gitTimer) {
            const token = this.gitTimer = {};
            cx.timer.after(remaining, cx => { if (this.gitTimer !== token) return; this.gitTimer = null; if (generation === this.generation) this.refresh(cx, { paths: new Set(), git: true }); });
          }
          for (const item of cached.text.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = item.slice(0, 2), absolute = joinPath(root.top, item.slice(3));
            if (contains(root.physical, absolute)) marks[root.path + absolute.slice(root.physical.length)] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        }
        if (!this.current(context) || generation !== this.generation) return;
        if (!same(this.marks, marks)) { this.marks = marks; this.treeVersion++; }
        if (listing) this.error = readError;
        if (root.exists) this.watch(root.path, cx);
      } catch (error) { if (this.current(context) && generation === this.generation) this.error = error.message || String(error); }
      finally {
        if (generation === this.generation && this.loading === context) {
          this.loading = null;
          if (oldError !== this.error || oldLimited !== this.limited) this.treeVersion++;
          if (before !== this.treeVersion) { this.syncTree(cx); cx.notify(); }
          const again = this.refreshAgain; this.refreshAgain = null;
          if (again && this.current(context)) this.refresh(cx, again);
        }
      }
    });
  }
  async revealFile(request, cx) {
    const file = request.path, root = this.root;
    if ((request.on ?? null) !== (this.on ?? null) || this.search.active || !root || !contains(root, file)) return;

    const folders = [];
    for (let folder = dirname(file); contains(root, folder); folder = dirname(folder)) {
      folders.unshift(folder);
      if (folder === root || folder === "/") break;
    }

    const context = this.context;
    for (const folder of folders) {
      this.folders.add(folder);
      if (!this.entries.has(folder)) await this.loadFolder(folder, context).catch(() => false);
      if (!this.current(context)) return;
    }

    this.selectedFile = file; this.treeVersion++; this.syncTree(cx);
    const index = (this.rowModel || []).findIndex(row => row.path === file);
    if (index >= 0) this.treeScroll.scroll_to_item(Math.floor(index / CHUNK_SIZE));
    cx.notify();
  }
  toggle(path, cx) {
    if (this.folders.has(path)) {
      const rows = this.rowModel || [], index = rows.findIndex(row => row.path === path);
      if (index >= 0) for (let i = index + 1; i < rows.length && rows[i].depth > rows[index].depth; i++) this.closingKeys.add(rows[i].key);
      if (this.closingKeys.size) {
        const token = this.exitTimer = {}, generation = this.generation;
        cx.timer.after(FOLDER_MOTION.duration, cx => {
          if (this.exitTimer !== token || this.generation !== generation) return;
          this.exitTimer = null; this.closingKeys.clear(); this.treeVersion++; this.syncTree(cx); cx.notify();
        });
      }
      for (const folder of [...this.folders]) if (contains(path, folder)) { this.folders.delete(folder); this.dropFolder(folder); }
    } else {
      this.revealPath = path;
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context, pending = this.pending;
        cx.spawn(async cx => {
          let completed = false;
          try { completed = await this.loadFolder(path, context); }
          catch (error) { if (this.current(context)) { completed = true; this.error = error.message || String(error); } }
          finally { if (completed && pending === this.pending) { this.revealPath = path; this.treeVersion++; this.syncTree(cx); this.revealPath = null; cx.notify(); } }
        });
      }
    }
    this.treeVersion++; this.syncTree(cx); this.revealPath = null; cx.notify();
  }
  openFile(path, root, cx) {
    this.selectedFile = path; this.treeVersion++; this.syncTree(cx);
    const request = this.openRequest = {};
    const context = this.context, space = this.spaceId, on = this.on;
    cx.spawn(async cx => {
      try {
        const existing = await findOpenFile(path, on, space);
        if (!this.current(context) || this.openRequest !== request) return;
        if (existing) { focusOpenFile(existing); return; }
        const viewer = fileViewer();
        run("tab.new", { space, name: basename(path), mod: viewer || "river-files", props: { role: viewer ? "file" : "preview", file: path, root, on } });
      } catch {
        if (this.current(context) && this.openRequest === request) notify({ title: "Cannot check open files. Try again.", level: "error" });
      }
      cx.notify();
    });
  }
  menu(path, kind, root, event, cx) {
    cx.stop_propagation();
    openMenu(captureTarget(this.spaceId, path, kind, root, this.on, this.rootInfo?.physical || root), event.position);
  }
  syncTree(cx) {
    const look = appearance(), lookKey = JSON.stringify(look), lookChanged = this.lookKey !== lookKey;
    const signature = JSON.stringify([this.treeVersion, look]);
    if (signature === this.treeSignature) return;
    this.treeSignature = signature;
    this.look = look;
    this.lookKey = lookKey;
    let rows = visibleRows(this);
    if (this.revealPath) {
      const previous = new Set((this.rowModel || []).map(row => row.key));
      this.fresh = new Set(rows.filter(row => (row.path && contains(this.revealPath, row.path) || row.key === `empty-${this.revealPath}`) && !previous.has(row.key)).map(row => row.key));
      rows = visibleRows(this);
    }
    rows = retainClosingRows(this.rowModel || [], rows, this.closingKeys);
    this.rowModel = rows;
    const count = Math.ceil(rows.length / CHUNK_SIZE), previous = this.chunks;
    const retained = new Map(previous.map(chunk => [chunk.id, chunk])), chunks = [];
    for (let index = 0; index < count; index++) {
      const part = rows.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE), key = JSON.stringify([part, look]);
      const id = part[0].id, data = { rows: part, panel: this, look }, chunk = retained.get(id);
      if (!chunk) chunks.push({ id, entity: cx.new(RowChunk, data), key });
      else {
        if (chunk.key !== key) { chunk.entity.set_props(data); chunk.key = key; }
        chunks.push(chunk); retained.delete(id);
      }
    }
    for (const chunk of retained.values()) chunk.entity.release();
    this.chunks = chunks;
    this.fresh.clear();
    if (lookChanged || chunks.length !== previous.length || chunks.some((chunk, i) => chunk !== previous[i])) this.treeView.set_props({ chunks: chunks.map(chunk => chunk.entity), panel: this, look });
  }
  scheduleSync(cx) {
    if (this.syncPending) return;
    this.syncPending = true;
    cx.timer.after(0, cx => {
      this.syncPending = false;
      if (this.location().key !== this.context) this.refresh(cx);
      else this.syncTree(cx);
    });
  }
  render(cx) {
    const loc = this.location();
    const frontSpace = spaces().find(space => space.id === this.spaceId) ?? spaces().find(space => space.active);
    const frontTab = frontSpace?.tabs.find(tab => tab.active)?.id;
    const front = panes().filter(pane => pane.tab === frontTab).map(pane => (shared(VIEWS) ?? {})[pane.pane]).find(Boolean) ?? null;
    const frontKey = front ? JSON.stringify([front.file, front.on ?? null]) : null;
    if (frontKey && frontKey !== this.revealedKey) {
      this.revealedKey = frontKey;
      cx.timer.after(0, cx => cx.spawn(async cx => this.revealFile({ path: front.file, on: front.on ?? null }, cx)));
    }
    const focusRequest = shared(FOCUS_SEARCH) ?? null;
    if (focusRequest !== this.focusRequest) {
      const stale = this.focusRequest === undefined && Date.now() - focusRequest > 2000;
      this.focusRequest = focusRequest;
      if (focusRequest && !stale) this.search.input.focus();
    }
    const look = appearance(), { colors: t, font } = look;
    if (loc.key !== this.context || this.treeSignature !== JSON.stringify([this.treeVersion, look])) this.scheduleSync(cx);
    return v_flex().id("river-files").size_full().min_w(0).min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).font_family(font).text_size(13)
      .on_size_change(size => { this.visible = size.width > 0 && size.height > 0; })
      .on_click((_event, cx) => {
        const row = this.clickedRow; this.clickedRow = null;
        if (row) { if (row.kind === "file") this.openFile(row.path, row.root, cx); else this.toggle(row.path, cx); }
      })
      .child(this.search.renderInput(t)).child(this.search.active ? this.search.renderResults(t) : this.treeView);
  }
  close() {
    this.context = null; this.generation = {}; this.pending = new Map(); this.openRequest = null; this.exitTimer = null;
    this.watches.clear(); this.treeView.release(); for (const chunk of this.chunks) chunk.entity.release();
    this.search.close();
  }
}
