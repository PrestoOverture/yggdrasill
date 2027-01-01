import { mkdir, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { boardDir } from "./files.js";
import { readChangedReport } from "./run.js";

const maxReports = 100;
const maxDepth = 6;

/** One JUnit report, and the folder its relative paths resolve from, relative to the repository. */
export type Report = { xml: string; testCwd?: string };

/** What the tools tell about tests in several packages. */
export const severalReportsGuidance = 'For tests in several packages, write one report per package to "$YGG_JUNIT_DIR/<package folder from the repository root>/<name>.xml": ' +
  "relative paths in such a report resolve from that package, so equal file names stay apart. Never stitch reports together. " +
  'Keep every exit code, for example: status=0; (cd backend && mkdir -p "$YGG_JUNIT_DIR/backend" && vitest run --reporter=junit --outputFile="$YGG_JUNIT_DIR/backend/report.xml") || status=$?; ' +
  '(cd frontend && mkdir -p "$YGG_JUNIT_DIR/frontend" && vitest run --reporter=junit --outputFile="$YGG_JUNIT_DIR/frontend/report.xml") || status=$?; exit $status. ' +
  "Checks can't write to /tmp. Use $TMPDIR.";

export async function createReportFolder(path: string) {
  await mkdir(path, { mode: 0o700 });
  return path;
}

/**
 * The single report, if one was written, and every `.xml` file the test command put into its folder for reports. A
 * report inside a subfolder that is also a folder of the checkout resolves its paths from there. Links are not followed.
 */
export async function readReports(root: string, testCwd: string | undefined, directory: string,
  single: () => Promise<string | undefined>): Promise<Report[]> {
  const reports: Report[] = [];
  const first = await single();
  if (first !== undefined) reports.push({ xml: first, testCwd });
  let found = 0;

  async function read(folder: string, depth: number) {
    // The command can have removed the folder or put something else in its place.
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    const named = relative(directory, folder);
    const own = named && await boardDir(root, named).then(() => named, () => undefined);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(folder, entry.name);
      if (entry.isDirectory() && depth < maxDepth) await read(path, depth + 1);
      else if (entry.isFile() && entry.name.endsWith(".xml") && found < maxReports) {
        found++;
        const xml = await readChangedReport(path, undefined);
        if (xml !== undefined) reports.push({ xml, testCwd: own || testCwd });
      }
    }
  }
  await read(directory, 0);
  return reports;
}
