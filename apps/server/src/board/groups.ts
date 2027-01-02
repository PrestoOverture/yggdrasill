import type { Board, TestCounts, TestGroup, TestIdentity, TestResult } from "@ygg/protocol";

/** Where a prefix may end inside a test's name. */
const SEPARATOR = /[\s_\-.:/,([]/;
const SUITE_SEPARATOR = " > ";
/** A bucket of unbound tests no larger than this is listed as a whole. */
const SMALL_BUCKET = 12;
const MAX_LISTED_BUCKETS = 200;

type Named = Pick<TestResult, "name" | "caseName" | "suite"> & { file?: string };

/** Everything of the Board that public results can match. */
export function publicBindings(features: Board["features"]): (TestIdentity | TestGroup)[] {
  return features.flatMap(feature => feature.samples.flatMap(
    ({ test, covers }): (TestIdentity | TestGroup)[] => test ? [test] : covers ? [covers] : []));
}

/** A case's suite and own name. Python reports name the suite separately, as the test's class. */
export function testParts({ name, caseName, suite, file }: Named): { suite: string; title: string } {
  const separator = name.lastIndexOf(SUITE_SEPARATOR);
  const title = caseName ?? (separator < 0 ? name : name.slice(separator + SUITE_SEPARATOR.length));
  const named = name.slice(0, Math.max(0, name.length - title.length - SUITE_SEPARATOR.length));
  // Runs recorded before classes were kept name pytest's report as the suite of every Python test.
  return { suite: suite ?? (named === "pytest" && file?.endsWith(".py") ? "" : named), title };
}

function startsWithWords(title: string, prefix: string): boolean {
  return title.startsWith(prefix) && (title.length === prefix.length ||
    SEPARATOR.test(prefix[prefix.length - 1]) || SEPARATOR.test(title[prefix.length]));
}

/** Whether a case belongs to the suite and prefix of a group. The file is compared by the caller. */
export function inSuiteAndPrefix(group: TestGroup, test: Named): boolean {
  const { suite, title } = testParts(test);
  if (group.suite !== undefined && suite !== group.suite && !suite.startsWith(group.suite + SUITE_SEPARATOR)) return false;
  return group.prefix === undefined || startsWithWords(title, group.prefix);
}

/** The longest prefix wins, then the deepest suite, then the file. */
function moreSpecific(a: TestGroup, b: TestGroup): number {
  return (a.prefix?.length ?? -1) - (b.prefix?.length ?? -1) || (a.suite?.length ?? -1) - (b.suite?.length ?? -1);
}

/**
 * Give each case to one group at most: the most specific that holds it, and the first of equals. Cases that an exact
 * binding already holds are in `bound` and belong to no group. Each group's `file` must be repository-relative.
 */
export function claimGroups<K>(groups: readonly (readonly [K, TestGroup])[], results: readonly TestResult[],
  bound: ReadonlySet<TestResult>): Map<K, TestResult[]> {
  const byFile = new Map<string, (readonly [K, TestGroup])[]>();
  for (const entry of groups) {
    const list = byFile.get(entry[1].file);
    if (list) list.push(entry);
    else byFile.set(entry[1].file, [entry]);
  }
  // A stable sort keeps the Board's order among equals.
  for (const list of byFile.values()) list.sort((a, b) => moreSpecific(b[1], a[1]));
  const claims = new Map<K, TestResult[]>(groups.map(([key]) => [key, []]));
  for (const result of results) {
    if (bound.has(result)) continue;
    const owner = byFile.get(result.file)?.find(([, group]) => inSuiteAndPrefix(group, result));
    if (owner) claims.get(owner[0])!.push(result);
  }
  return claims;
}

/** One representative of cases that stand for one thing: a failure, otherwise a pass, otherwise a skip. */
export function worstResult(results: readonly TestResult[]): TestResult | undefined {
  return results.find(result => result.status === "failed") ?? results.find(result => result.status === "passed") ?? results[0];
}

export function countTests(results: Iterable<Pick<TestResult, "status">>): TestCounts {
  const counts = { passed: 0, failed: 0, skipped: 0 };
  for (const { status } of results) counts[status]++;
  return counts;
}

export type ListedGroup = {
  file: string;
  suite?: string;
  /** All unbound tests of the file outside its listed suites, or of the suite. */
  tests: number;
  /** Tests by the start of their own name. */
  prefixes?: Record<string, number>;
  /** Tests under no listed prefix. A group without a prefix holds them. */
  others?: number;
};

export type ListedTests = { tests: number; groups: ListedGroup[]; more?: { groups: number; tests: number } };

/** Common starts of names, each ending at a separator or a name's end. Only starts that two or more tests share. */
function sharedPrefixes(titles: readonly string[]): Map<string, number> {
  let common = titles[0] ?? "";
  for (const title of titles) {
    let length = 0;
    while (length < common.length && common[length] === title[length]) length++;
    common = common.slice(0, length);
  }
  while (common && !SEPARATOR.test(common[common.length - 1])) common = common.slice(0, -1);
  const byWord = new Map<string, string[]>();
  for (const title of titles) {
    const rest = title.slice(common.length);
    const end = rest.search(SEPARATOR);
    const word = common + (end < 0 ? rest : rest.slice(0, end));
    const list = byWord.get(word);
    if (list) list.push(title);
    else byWord.set(word, [title]);
  }
  const prefixes = new Map<string, number>();
  for (const [word, list] of byWord) {
    if (list.length < 2 || !word) continue;
    // "test_grid_" reads better than "test_grid" where every test goes on with the same separator.
    const next = list[0][word.length];
    const goesOn = next !== undefined && next !== "[" && next !== "(" && SEPARATOR.test(next) &&
      list.every(title => title[word.length] === next);
    prefixes.set(goesOn ? word + next : word, list.length);
  }
  return prefixes;
}

/** Tests as files, suites and common prefixes with their counts. Together the entries hold every test once. */
export function listTestGroups(results: readonly TestResult[]): ListedTests {
  const buckets = new Map<string, { file: string; suite: string; titles: string[] }>();
  const suitesOfFile = new Map<string, Set<string>>();
  for (const result of results) {
    const { suite, title } = testParts(result);
    const key = JSON.stringify([result.file, suite]);
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = { file: result.file, suite, titles: [] });
    bucket.titles.push(title);
    const suites = suitesOfFile.get(result.file);
    if (suites) suites.add(suite);
    else suitesOfFile.set(result.file, new Set([suite]));
  }
  const groups = [...buckets.values()].map(({ file, suite, titles }): ListedGroup => {
    const prefixes = titles.length > SMALL_BUCKET ? sharedPrefixes(titles) : new Map<string, number>();
    const others = titles.length - [...prefixes.values()].reduce((sum, count) => sum + count, 0);
    return {
      file, ...(suite && { suite }), tests: titles.length,
      // One prefix that holds everything says no more than the file or suite does.
      ...(prefixes.size > 0 && !(prefixes.size === 1 && !others && suitesOfFile.get(file)!.size === 1) && {
        prefixes: Object.fromEntries(prefixes), ...(others > 0 && { others }),
      }),
    };
  });
  const omitted = groups.splice(MAX_LISTED_BUCKETS);
  return {
    tests: results.length, groups,
    ...(omitted.length && { more: { groups: omitted.length, tests: omitted.reduce((sum, group) => sum + group.tests, 0) } }),
  };
}

/**
 * Why a group caught nothing: its prefix ends inside a word, or the file holds no such tests. Names the nearest group
 * that would work.
 */
export function emptyGroupReason(group: TestGroup, results: readonly TestResult[]): string {
  const inFile = results.filter(result => result.file === group.file);
  const subject = JSON.stringify(group);
  if (inFile.some(result => inSuiteAndPrefix(group, result))) {
    return `${subject} catches nothing: other bindings of this Board already hold all its tests.`;
  }
  const { prefix } = group;
  if (prefix !== undefined) {
    const whole = new Map<string, number>();
    for (const result of inFile) {
      const { title } = testParts(result);
      if (!title.startsWith(prefix) || !inSuiteAndPrefix({ ...group, prefix: undefined }, result)) continue;
      const end = title.slice(prefix.length).search(SEPARATOR);
      const word = end < 0 ? title : title.slice(0, prefix.length + end + (/[\s_\-.:/]/.test(title[prefix.length + end]) ? 1 : 0));
      whole.set(word, (whole.get(word) ?? 0) + 1);
    }
    if (whole.size) {
      const better = [...whole].sort((a, b) => b[1] - a[1]).slice(0, 5)
        .map(([word, count]) => `${JSON.stringify(word)} (${count})`).join(", ");
      return `${subject} catches nothing: the prefix ends inside a word. Use ${better}.`;
    }
  }
  if (!inFile.length) {
    const files = [...new Set(results.map(result => result.file))];
    const name = group.file.slice(group.file.lastIndexOf("/") + 1);
    const near = [...files.filter(file => file.endsWith(name)), ...files.filter(file => !file.endsWith(name))].slice(0, 10);
    return `${subject} catches nothing: the last run has no test in this file. Files with tests: ${near.join(", ")}.`;
  }
  const { groups } = listTestGroups(inFile);
  return `${subject} catches nothing. The file has: ${JSON.stringify(groups.slice(0, 10))}.`;
}
