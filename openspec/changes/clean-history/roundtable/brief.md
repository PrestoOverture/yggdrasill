# Roundtable brief: what a Merge writes into the person's Git history

Read the specs `tasks/merge`, `tasks/lifecycle` and `board/editing`, the README's Board section, `apps/server/src/m8/integration.ts`, `land.ts`, `commit-messages.ts`, `checkout-recovery.ts` and `apps/server/src/board/ref.ts`, `sync.ts`. Earlier decision on where Board edits live: `openspec/changes/archive/2026-12-22-board-truth/roundtable/`.

## What happened

On 2027-01-01 a trial user in the role of a maintainer merged three Tasks into a clone of `json-server`, an English open-source repository that uses subjects like `fix: …`. They wrote to the coordinator in Chinese. The result:

```
*   4d49af2 Merge Task #4: 修复级联删除误删原有空外键评论的问题
|\
| * 35a9f77 修复级联删除误删原有空外键评论的问题 (Task #4)
* |   2286b19 Merge Task #3: 将适配器读写测试加入 npm test
|\ \
| | * (…)
| * b01d2e3 将适配器读写测试加入 npm test (Task #3)
| * a0f493c 将适配器读写测试加入 npm test (Task #3)
*   148f9a9 Merge Task #1: 添加 --delay 请求延迟和 --read-only 只读模式
|\
| * 67f1853 添加 --delay 请求延迟和 --read-only 只读模式 (Task #1)
| * 8e1321f 添加 --delay 请求延迟和 --read-only 只读模式 (Task #1)
* e1c0e35 docs: use npx for the locally installed json-server help command (#1795)
```

- Three Tasks are eight commits. A Task with a second worker turn has two commits with the same subject.
- Every merge commit adds or changes `.yggdrasill/board.json` (+101, +107 and +23 lines), with Board text in the person's language.
- The author of every commit is `Yggdrasill <ygg@localhost>`, and the body holds `Ygg-…` trailers with internal identifiers.
- The Merge tab shows neither the message nor how the commits will look.

The user would not push this. They also praised that unrelated local edits survive a Merge, and that a Task behind `main` is rebuilt and retested.

## Facts that bound the answer

- The person wants to understand agent output with the least attention: no approval queues, few settings, good defaults.
- Checks are signals. Hard gates are for safety only and can be overridden.
- The README says the Board is published with a Merge, and that other clones see the last published `.yggdrasill/board.json`.
- The tested commit is the commit that lands. Recovery, reflog records, "behind by N", revert evidence, follow-up Tasks and worktree cleanup all rely on the commits that exist today.
- Users range from one person with a private toy to maintainers of shared repositories.

## Questions

1. **Shape.** What commits does a merged Task leave on the target branch, and what happens to the worker's own commits? Name what in the server depends on today's shape and how it keeps working, including for projects and Ready Tasks from before.
2. **Message and author.** Who writes the message, in which language and style, from what information, and who is the author and the committer? Where do the internal identifiers go? What does the person see or change before Merge?
3. **Board file.** When does `.yggdrasill/board.json` reach the branch? Consider a new project, a repository of others, a project that already commits it, a second clone or machine, and losing the local clone.
4. **Settings.** Which of these, if any, should be a choice of the person, and what is the default?

Give a recommendation for each with reasons, the strongest argument against it, the cost and risk of building it, and what you would leave for later. Be concrete enough that specs can be written from it. At most 900 words.
