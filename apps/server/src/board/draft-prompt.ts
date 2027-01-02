import type { ConversationIntent } from "@ygg/protocol";
import { severalReportsGuidance } from "./reports.js";

const boardRequest = (runs: string, writes: string) => `This request is the person's go-ahead to write the Board now. Do not ask for confirmation or create Tasks for it. Read this repository (docs, source, tests and build configuration) through inspect only. It needs no approval. Do not use your own shell, edit project files or ${runs}.

The live Board can have local edits absent from the checkout. Call get_board({ detail: "summary" }) first, then get_board({ featureIds: [...] }) for existing features you plan to change. Use the returned feature and sample IDs and rev. In a project without a Board it returns rev 0 and an overview of the repository: start from that. Write only through the Board tools, ${writes}, carrying forward the returned rev as expectedRev. Changes take effect immediately. Preserve facts and human verdicts.

Write in the Board language even when it differs from the conversation. For a new Board set language with set_board_meta to the language of the person's line above. Reply in their language. Use layer "intent" for expected behaviours and samples that illustrate them, "inference" for observations and "hypothesis" for conjectures.`;

const groupBindings = `Bind existing tests in groups. Read unbound.groups from get_board for the last run's files, suites, common prefixes and counts. Without a run, use inspect to identify groups from the test files. Give each feature a few samples in plain words describing what the tests check. Cover the tests together without writing one sample per case.

Put covers directly on each sample in upsert_feature, e.g. { id: "grid", text: "Grid borders line up", layer: "inference", covers: { file: "test/test_output.py", prefix: "test_grid_" } }. For an existing sample use bind_sample with covers. Use repository-relative file paths. Choose a whole file for one behaviour, otherwise narrow it with suite (pytest class or enclosing Bun, Node or Vitest suites joined with " > "), prefix (start of the test's own name ending at a separator), or both. A pytest function prefix also covers its expanded [cases]. Each case counts once, in order of exact test, longest prefix, suite, file. A file or suite can take the remaining cases. Check the returned groups counts and correct misses with the suggested groups.

Keep working bindings. A behaviour needing independent proof needs its own sample with a single test. Use bind_sample with test: { file, name } instead of covers for that. Copy the full name, joining enclosing titles with " > " and using the template for test.each or it.each. Leave samples without matching tests unbound.`;

// The person watches the Board while it is drafted, so a draft writes what it knows as soon as it knows it.
const draftRequest = boardRequest("run the tests yourself",
  "one apply_board_changes call for the outline and then one per branch");

export const draftBoardPrompt = `Draft the Board and bind its tests. ${draftRequest}

Work in this order, reading no more than the step needs:
1. Write an outline first, from the overview alone (or the README, list of files and list of tests), before you read source or test files or plan any branch in detail. Look up at most the test configuration, and don't try the tests in inspect, which lacks their environment: step 2 shows whether the command works. The outline has: language, a one-sentence trunk, every branch, every feature with its title, short name and branch, and set_test_command.
2. Then call run_tests once. Skip it if you set no test command or the person pressed Stop.
3. Then one write per branch with its behaviours, samples, covers and mappings, planning one branch at a time. Take covers from unbound.groups of get_board, which lists that run's files, suites and prefixes. Without a run or a report, take them from the test files.
4. Relations come last. Don't run the tests again unless the command changed. Mention only failures.

Map 5–12 user-visible features in 3–6 branches by what people can do and the outcomes they see, not by modules and directories. Limit feature short names to 6 CJK or 20 Latin characters and branch names to 8 CJK or 24 Latin characters. Use repository-relative pathspecs in set_mapping. Check coverageGap and put unrelated files (tooling, config, shared docs) in coverageIgnore via set_board_meta. Remove obsolete entries with remove_item (supply kind if the ID is shared), remove_feature and, once empty, remove_branch.

Add a few relations, about one per feature where the dependency matters, prioritising cross-branch relations first. "featureId relies on reliesOn" means to check featureId if reliesOn changes or fails. Write one short sentence naming the behaviour at stake and give 1–3 single-line quotes copied verbatim from tracked working-tree files. Repair unverified relations reported by get_board using upsert_relation, or remove them with remove_relation if the dependency no longer holds.

${groupBindings}

Start from the project's own test command (for example the test script in package.json). Preserve its flags, working directory, file patterns and exclusions. Add only a report of each test. If it selects src/*.test.ts, do not add src/adapters/*.test.ts or use recursive discovery. Leave tests outside that selection unbound.

Where the runner can write a report of each test (JUnit XML, or Go's event stream), set it with { op: "set_test_command", testCommand, testCwd?, junitPath?, testTimeoutSec? }. Write to the absolute "$YGG_JUNIT_PATH" (e.g. pytest --junitxml="$YGG_JUNIT_PATH" -o junit_family=xunit1, bun test --reporter=junit --reporter-outfile="$YGG_JUNIT_PATH" or go test -json ./... > "$YGG_JUNIT_PATH") or a repository-relative junitPath. Set testCwd to a repository-relative directory instead of putting \`cd ...\` in testCommand. ${severalReportsGuidance} Where the runner writes no report without another tool, set its plain command: the exit code counts. Never ask the person to install a report tool, and don't propose a converter or script for one. Saving the command does not run it. It gates every open Task. If there is no test runner, leave testCommand unset and explain why.`;

export const bindTestsPrompt = `Bind the unbound tests to the Board. ${boardRequest("run the tests", "one apply_board_changes call per branch")}

Focus on the requested feature if named or anchored. Otherwise match the unbound groups across the project. Reuse fitting samples and add missing ones. If the Board is empty, create the needed branches, user-visible features and mappings. Leave unrelated features and test settings alone.

${groupBindings}`;

export const boardInstructions: Record<ConversationIntent, string> = {
  draft_board: draftBoardPrompt,
  bind_tests: bindTestsPrompt,
};
