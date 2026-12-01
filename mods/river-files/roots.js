import { home, window, exec } from "herdr";

export const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const slashes = path => path.replace(/\\/g, "/");
export const basename = path => slashes(path).split("/").filter(Boolean).pop() || "/";
export const dirname = path => { const p = slashes(path); return p.slice(0, p.lastIndexOf("/")) || "/"; };
export const joinPath = (dir, name) => `${dir.replace(/[\\/]+$/, "")}/${name}`;
export const contains = (root, path) => {
  const r = slashes(root).replace(/\/$/, ""), p = slashes(path);
  return p === r || p.startsWith(r + "/");
};

export function resolvePath(base, path) {
  path = slashes(path);
  if (path === "~" || path.startsWith("~/")) path = home() + path.slice(1);
  if (!path.startsWith("/") && !/^[a-z]:\//i.test(path)) path = joinPath(base, path);
  const drive = path.match(/^[a-z]:/i)?.[0], unc = path.startsWith("//");
  const parts = [];
  for (const part of (drive ? path.slice(2) : path).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return (drive ? drive + "/" : unc ? "//" : "/") + parts.join("/");
}

export function relativePath(fromDir, to) {
  const from = resolvePath("/", fromDir).split("/"), dest = resolvePath("/", to).split("/");
  if (from[0].toLowerCase() !== dest[0].toLowerCase()) return to;
  let i = 0;
  while (i < from.length && from[i] === dest[i]) i++;
  return [...from.slice(i).filter(Boolean).map(() => ".."), ...dest.slice(i)].join("/") || ".";
}

export function rootOf(cwd, folders) {
  if (!cwd) return null;
  let match = null, length = -1;
  for (const folder of folders) for (const path of [folder.path, folder.physical]) {
    if (path && contains(path, cwd) && path.length > length) { match = folder; length = path.length; }
  }
  return match;
}

export async function describeRoots(folders, on = null) {
  return Promise.all(folders.map(async folder => {
    const physical = !on && window().platform === "windows" ? { code: 0, stdout: folder.path } : await exec("sh", ["-c", 'cd "$1" 2>/dev/null && pwd -P', "river-files", folder.path], { on }).catch(() => null);
    if (physical?.code !== 0) return { ...folder, exists: false, physical: null, top: null };
    const path = physical.stdout.trim();
    const top = await exec("git", [...READ, "rev-parse", "--show-toplevel"], { cwd: path, on }).catch(() => null);
    return { ...folder, exists: true, physical: path, top: top?.code === 0 ? top.stdout.trim() : null };
  }));
}
