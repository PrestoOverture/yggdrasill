// 从代码和 git 重新算 atlas.json 里的 facts 和 drift。intent、layout、pins 一个字都不碰。
// 用法：bun refresh.ts --repo=<要画的仓库> [--tests]（不给 --repo 就用当前目录）
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, basename, resolve } from "node:path";

const ROOT = resolve(process.argv.find((a) => a.startsWith("--repo="))?.slice(7) ?? process.cwd());
const FILE = join(import.meta.dir, "atlas.json");
const atlas = JSON.parse(readFileSync(FILE, "utf8"));

const SRC_EXT = /\.(ts|tsx|js|md|json)$/;
const SKIP_DIR = new Set(["node_modules", "dist", "out", "test", "fixtures", ".git"]);
const isTest = (p: string) => /(^|\/)test\//.test(p) || /\.test\.ts$/.test(p);

function walk(p: string): string[] {
  const abs = join(ROOT, p);
  if (!existsSync(abs)) return [];
  if (statSync(abs).isFile()) return [p];
  const out: string[] = [];
  for (const name of readdirSync(abs).sort()) {
    if (SKIP_DIR.has(name)) continue;
    out.push(...walk(join(p, name)));
  }
  return out.filter((f) => SRC_EXT.test(f) && !isTest(f) && !f.endsWith(".d.ts"));
}
const lines = (f: string) => readFileSync(join(ROOT, f), "utf8").split("\n").filter((l) => l.trim()).length;
const git = (...a: string[]) => {
  try { return execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim(); } catch { return ""; }
};

const byId = new Map<string, any>(atlas.nodes.map((n: any) => [n.id, n]));
const drift: any[] = [];

for (const n of atlas.nodes) {
  if (n.kind === "planned") {
    delete n.facts;
    for (const w of n.watch ?? []) {
      const hits = walk(join(w, "..")).filter((f) => f.startsWith(w));
      if (hits.length) drift.push({ at: n.id, kind: "planned_exists", text: `标成规划的东西在代码里已经出现：${hits.join("、")}` });
    }
    continue;
  }
  const files = (n.paths ?? []).flatMap(walk);
  const missing = (n.paths ?? []).filter((p: string) => !existsSync(join(ROOT, p)));
  for (const m of missing) drift.push({ at: n.id, kind: "path_missing", text: `画上写着的路径在代码里不存在：${m}` });
  const last = files.length ? git("log", "-1", "--format=%cs %h %s", "--", ...(n.paths ?? [])) : "";
  // 测试：大块用 test_dir 里的全部测试文件；模块按文件名匹配同名测试
  let tests: string[] = [];
  if (n.test_dir && existsSync(join(ROOT, n.test_dir))) {
    tests = readdirSync(join(ROOT, n.test_dir)).filter((f) => f.endsWith(".test.ts")).map((f) => join(n.test_dir, f));
  } else if (n.kind === "module") {
    const area = byId.get(n.parent);
    if (area?.test_dir && existsSync(join(ROOT, area.test_dir))) {
      const stems = new Set(files.map((f: string) => basename(f).replace(/\.\w+$/, "")));
      tests = readdirSync(join(ROOT, area.test_dir)).filter((f) => f.endsWith(".test.ts") && stems.has(f.replace(/\.test\.ts$/, ""))).map((f) => join(area.test_dir, f));
    }
  }
  n.facts = {
    files: files.map((f: string) => ({ path: f, lines: lines(f) })),
    lines: files.reduce((s: number, f: string) => s + lines(f), 0),
    tests,
    tests_note: n.kind === "module" ? "按文件名匹配的同名测试，可能漏掉跨模块的测试" : "该目录下全部测试文件",
    last_commit: last || null,
  };
  for (const c of n.intent?.claims ?? []) {
    if (c.type === "branch_unmerged") {
      const exists = git("rev-parse", "--verify", "--quiet", c.branch);
      const ahead = exists ? git("rev-list", "--count", `main..${c.branch}`) : "";
      if (exists && ahead === "0") drift.push({ at: n.id, kind: "claim_stale", text: `写着「${c.branch} 未合入」（来源：${c.source}），但 git 显示它已经全部在 main 里。` });
      if (!exists) drift.push({ at: n.id, kind: "claim_stale", text: `写着分支 ${c.branch}，但这个分支已经不存在。` });
    }
  }
}

// 代码里有、画上没有的文件
const covered = new Set(atlas.nodes.flatMap((n: any) => n.facts?.files?.map((f: any) => f.path) ?? []));
for (const area of atlas.nodes.filter((n: any) => n.kind === "area")) {
  const all = (area.paths ?? []).flatMap(walk);
  const children = atlas.nodes.filter((n: any) => n.parent === area.id && n.kind === "module");
  const inChild = new Set(children.flatMap((c: any) => c.facts?.files?.map((f: any) => f.path) ?? []));
  const orphan = all.filter((f: string) => !inChild.has(f));
  if (children.length && orphan.length) drift.push({ at: area.id, kind: "unmapped", text: `这些文件在代码里，但不属于画上任何一个模块：${orphan.join("、")}` });
}

// 没合入的分支
const branches = git("for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n").filter(Boolean)
  .filter((b) => b !== "main")
  .map((b) => ({ branch: b, ahead: Number(git("rev-list", "--count", `main..${b}`)), last: git("log", "-1", "--format=%cs %s", b) }))
  .filter((b) => b.ahead > 0);

// 新节点没有位置的，记下来让画面放到空地
const unplaced = atlas.nodes.filter((n: any) => !atlas.layout[n.id]).map((n: any) => n.id);
for (const id of unplaced) drift.push({ at: id, kind: "unplaced", text: "新节点还没有位置，画面会先放在边上。" });

// 功能层的活样本：--tests 时真的跑测试，否则沿用上一次的结果
const xmlText = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
let testResults = atlas.test_results ?? {};
if (process.argv.includes("--tests")) {
  testResults = {};
  for (const run of atlas.test_runs ?? []) {
    const out = join(require("node:os").tmpdir(), `atlas-junit-${run.area}-${process.pid}.xml`);
    try {
      execFileSync(run.cmd[0], [...run.cmd.slice(1), "--reporter=junit", `--reporter-outfile=${out}`], { cwd: join(ROOT, run.cwd), stdio: "ignore" });
    } catch { /* 有测试不过时退出码非零，结果照样在 junit 文件里 */ }
    const xml = existsSync(out) ? readFileSync(out, "utf8") : "";
    const cases: Record<string, string> = {};
    const messages: Record<string, string> = {};
    for (const m of xml.matchAll(/<testcase name="([^"]*)"[^>]*?(\/>|>([\s\S]*?)<\/testcase>)/g)) {
      const name = xmlText(m[1]!), body = m[3] ?? "";
      cases[name] = /<failure|<error/.test(body) ? "fail" : /<skipped/.test(body) ? "skip" : "pass";
      const msg = body.match(/message="([^"]*)"/);
      if (msg) messages[name] = xmlText(msg[1]!).replace(/&#10;/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    }
    testResults[run.area] = { ran_at: new Date().toISOString(), total: Object.keys(cases).length, cases, messages };
  }
}
atlas.test_results = testResults;
for (const f of atlas.features ?? []) {
  for (const s of f.samples ?? []) {
    if (s.known_bad) { s.facts = { result: "known_bad" }; continue; }
    if (!s.test) { s.facts = { result: "untested" }; continue; }
    const r = testResults[s.test.file]?.cases?.[s.test.name];
    s.facts = { result: r ?? "missing", ran_at: testResults[s.test.file]?.ran_at ?? null, message: testResults[s.test.file]?.messages?.[s.test.name] };
    if (!r && testResults[s.test.file]) drift.push({ at: f.id, kind: "sample_missing", text: `样本「${s.title}」指向的测试不存在：${s.test.name}` });
    if (r === "fail") drift.push({ at: f.id, kind: "sample_fail", text: `样本「${s.title}」的测试没过：${s.facts.message ?? "没有错误信息"}` });
  }
  for (const m of f.implemented_by ?? []) if (!byId.has(m)) drift.push({ at: f.id, kind: "path_missing", text: `功能指向的模块不存在：${m}` });
}

// 最近变化：最近的提交改了哪些文件 → 属于哪些模块 → 影响哪些功能
const fileOwner = new Map<string, string>();
for (const n of atlas.nodes) for (const f of n.facts?.files ?? []) if (n.kind === "module") fileOwner.set(f.path, n.id);
const recent: any[] = [];
for (const block of git("log", "-n", "15", "--format=@@%h|%cs|%s", "--name-only").split("@@").filter(Boolean)) {
  const [head, ...files] = block.trim().split("\n");
  const [sha, date, ...subj] = head!.split("|");
  const modules = [...new Set(files.map((f) => fileOwner.get(f.trim())).filter(Boolean))] as string[];
  const tests = files.filter((f) => isTest(f.trim())).length;
  const features = (atlas.features ?? []).filter((ft: any) => (ft.implemented_by ?? []).some((m: string) => modules.includes(m))).map((ft: any) => ft.id);
  recent.push({ sha, date, subject: subj.join("|"), files: files.filter((f) => f.trim()).length, tests, modules, features });
}

atlas.facts_meta = {
  recent_changes: recent,
  refreshed_at: new Date().toISOString(),
  commit: git("log", "-1", "--format=%h %cs %s"),
  unmerged_branches: branches,
  note: "facts 和 drift 由 atlas/refresh.ts 生成；测试只统计文件，没有运行。",
};
atlas.drift = drift;
writeFileSync(FILE, JSON.stringify(atlas, null, 2) + "\n");
console.log(`refreshed: ${atlas.nodes.length} nodes, ${drift.length} drift, ${branches.length} unmerged branches`);
for (const d of drift) console.log(`  [${d.kind}] ${d.at}: ${d.text}`);
