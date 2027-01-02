import { constants, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { MAX_JUNIT_DEPTH, MAX_JUNIT_REPORTS, type ReportProblem } from "@ygg/protocol";
import { boardDir, isMissing } from "./files.js";
import { BoardError } from "./git.js";
import { isGoTestReport } from "./go-test.js";

/** One JUnit report, and the folder its relative paths resolve from, relative to the repository. */
export type Report = { xml: string; testCwd?: string; packageReport?: boolean };
type Omission = NonNullable<ReportProblem["omissions"]>[number];
export type Reports = { reports: Report[]; omissions: Set<Omission> };

/** What the tools tell about tests in several packages. */
export const severalReportsGuidance = 'For tests in several packages, write one report per package to "$YGG_JUNIT_DIR/<package folder from the repository root>/<name>.xml": ' +
  "relative paths in such a report resolve from that package, so equal file names stay apart. Never stitch reports together. " +
  'Keep every exit code, for example: status=0; (cd backend && mkdir -p "$YGG_JUNIT_DIR/backend" && vitest run --reporter=junit --outputFile="$YGG_JUNIT_DIR/backend/report.xml") || status=$?; ' +
  '(cd frontend && mkdir -p "$YGG_JUNIT_DIR/frontend" && vitest run --reporter=junit --outputFile="$YGG_JUNIT_DIR/frontend/report.xml") || status=$?; exit $status. ' +
  "A Go module's report is the output of go test -json, as in (cd PACKAGE && mkdir -p \"$YGG_JUNIT_DIR/PACKAGE\" && go test -json ./... > \"$YGG_JUNIT_DIR/PACKAGE/report.json\"). " +
  "Checks can't write to /tmp. Use $TMPDIR.";

function fileStamp(info: BigIntStats): string {
  if (!info.isFile()) throw new BoardError(422, "JUnit report must be a file");
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":");
}

export async function reportStamp(path: string): Promise<string | undefined> {
  try {
    return fileStamp(await stat(path, { bigint: true }));
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

const identity = (info: BigIntStats) => `${info.dev}:${info.ino}`;

export async function createReportFolder(path: string) {
  await mkdir(path, { mode: 0o700 });
  const info = await lstat(path, { bigint: true });
  return { path, id: identity(info), created: info.birthtimeNs };
}

/** Read the optional single report and this run's folder independently. Keep every readable case. */
export async function readReports(root: string, testCwd: string | undefined, directory: Awaited<ReturnType<typeof createReportFolder>>,
  before: string | undefined, single: () => Promise<string>): Promise<Reports> {
  const reports: Report[] = [];
  const omissions = new Set<Omission>();
  const seen = new Set<string>();
  let found = 0;

  async function readFile(path: string, source: "single" | "entry", scope: Omit<Report, "xml">) {
    // Inspect the opened file and avoid blocking on a FIFO. One inode may have several names.
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => {
      if (source !== "single" || !isMissing(error)) throw error;
    });
    if (!file) return;
    try {
      const info = await file.stat({ bigint: true });
      const stamp = fileStamp(info);
      const id = identity(info);
      if (seen.has(id)) return;
      if (source === "single" && stamp === before) return;
      if (source === "entry" && found >= MAX_JUNIT_REPORTS) {
        omissions.add("count");
        return;
      }
      const xml = await file.readFile("utf8");
      // A runner can leave other JSON in the folder, such as its coverage.
      if (source === "entry" && path.endsWith(".json") && !isGoTestReport(xml)) return;
      seen.add(id);
      if (source === "entry") found++;
      reports.push({ xml, ...scope });
    } finally {
      await file.close();
    }
  }

  try {
    await readFile(await single(), "single", { testCwd });
  } catch {
    omissions.add("single");
  }

  async function read(folder: string, depth: number) {
    const entries = await readdir(folder, { withFileTypes: true });
    const named = relative(directory.path, folder);
    // A missing or unsafe package still owns its report. Keep the cases without searching elsewhere.
    const scope = named ? { packageReport: true, testCwd: await boardDir(root, named).then(() => named, () => undefined) } : { testCwd };
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (depth >= MAX_JUNIT_DEPTH) omissions.add("depth");
        else await read(path, depth + 1).catch(() => omissions.add("entry"));
      } else if (/\.(?:xml|json)$/.test(entry.name) && !omissions.has("count")) {
        if (!entry.isFile()) { if (entry.name.endsWith(".xml")) omissions.add("entry"); }
        else await readFile(path, "entry", scope).catch(() => omissions.add("entry"));
      }
    }
  }
  const info = await lstat(directory.path, { bigint: true }).catch(() => undefined);
  if (!info?.isDirectory() || identity(info) !== directory.id || info.birthtimeNs !== directory.created) omissions.add("folder");
  else await read(directory.path, 0).catch(() => omissions.add("entry"));
  return { reports, omissions };
}
