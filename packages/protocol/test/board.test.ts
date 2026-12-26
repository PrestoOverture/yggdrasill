import { expect, test } from "bun:test";
import { boardRunSchema, placeBoardSamples, reportProblem, sampleSchema, type UnlocatedResult } from "../src/index.js";

function sample(id: string) {
  return { id, text: id, layer: "intent" } as const;
}

test("sample places follow array order on legacy boards and support empty features", () => {
  const samples = [sample("z"), sample("a")];
  expect(placeBoardSamples(samples)).toEqual([
    { ...samples[0], place: 0 },
    { ...samples[1], place: 1 },
  ]);
  expect(placeBoardSamples([])).toEqual([]);
});

test("sample places keep gaps and assign missing and duplicate places after the highest place", () => {
  const samples = Object.freeze([
    Object.freeze(sample("missing")),
    Object.freeze({ ...sample("first"), place: 3 }),
    Object.freeze({ ...sample("duplicate"), place: 3 }),
    Object.freeze({ ...sample("highest"), place: 9 }),
    Object.freeze({ ...sample("lowest"), place: 0 }),
  ]);
  const positioned = placeBoardSamples(samples);
  expect(positioned).toEqual(samples.map((entry, index) => ({ ...entry, place: [10, 3, 11, 9, 0][index] })));
  expect(placeBoardSamples(samples)).toEqual(positioned);
  expect(placeBoardSamples(positioned)).toEqual(positioned);
  expect(samples.map(entry => entry.place)).toEqual([undefined, 3, 3, 9, 0]);
});

test("malformed stored sample places are read as unplaced", () => {
  const places = [-1, 0.5, "2", null, 4];
  const samples = places.map((place, index) => sampleSchema.parse({ ...sample(String(index)), place }));
  expect(placeBoardSamples(samples).map(entry => entry.place)).toEqual([5, 6, 7, 8, 4]);
});

test("sample place allocation refuses to write an unsafe integer", () => {
  const highest = { ...sample("highest"), place: Number.MAX_SAFE_INTEGER };
  expect(placeBoardSamples([highest])).toEqual([highest]);
  expect(() => placeBoardSamples([highest, sample("new")])).toThrow(RangeError);
});

test("a run can keep results without a file, and runs stored before that still parse", () => {
  const run = { id: "run", commit: "a", startedAt: "today", exitCode: 0, dirty: false, results: [] };
  expect(boardRunSchema.parse(run)).toEqual(run);
  const unlocatedResults = [
    { name: "one", files: ["a.test.js", "b.test.js"], status: "failed", failureKind: "assertion", message: "no" },
    { name: "two", files: [], status: "passed" },
  ];
  expect(boardRunSchema.parse({ ...run, unlocatedResults })).toEqual({ ...run, unlocatedResults } as typeof run);
});

test("report problems are written in the Board's language and name failed tests first, at most three of a kind", () => {
  const repeated = (name: string, status: UnlocatedResult["status"]): UnlocatedResult => ({ name, files: ["a.js", "b.js"], status });
  const results = [
    ...["one", "two", "three", "four"].map(name => repeated(name, "passed")), repeated("four", "failed"),
    { name: "x".repeat(200), files: [], status: "failed" as const },
  ];
  const { kind, text } = reportProblem("unlocated", "en", results);
  expect(kind).toBe("unlocated");
  expect(text).toBe('Node\'s report doesn\'t say which file these tests are in, and more than one fits: "four" (a.js, b.js), 1 of 2 failed; ' +
    '"one" (a.js, b.js); "two" (a.js, b.js); and 1 more. ' +
    "Use different names, put each file's tests in its own describe, or use Node 24.12 or later. " +
    `The report doesn't say which file this test is in: "${"x".repeat(120)}…", failed. Use a report that names the file. Node's does from version 24.12.`);
  expect(reportProblem("unmatched", "en", results).text).toEndWith(text);
  expect(reportProblem("missing", "en", results).text).toBe("The check did not write a fresh JUnit report.");

  const chinese = reportProblem("unlocated", "zh-CN", results).text;
  expect(chinese).toContain('"four"（a.js, b.js），2 个结果中 1 个失败；"one"（a.js, b.js）；"two"（a.js, b.js）；还有 1 个。');
  for (const kind of ["missing", "empty", "invalid", "unmatched", "unlocated"] as const) {
    const { text } = reportProblem(kind, "zh", results);
    expect(text).toMatch(/[\u4e00-\u9fff]/);
    expect(text).not.toContain("说");
    expect(text).not.toBe(reportProblem(kind, "en", results).text);
  }
});
