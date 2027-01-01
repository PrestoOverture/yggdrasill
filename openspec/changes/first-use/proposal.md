# Proposal

## Goal

A developer who opens Yggdrasill for the first time gets from an empty folder to a working Board in their own language without a terminal, an unfinished screen or an error that doesn't say what to do. Two trial users on 2027-01-01 both judged "fix first" because of these first minutes.

## Constraints

- **Owner:** Codex for `packages/protocol` and `apps/server`, Gemini for `apps/web`. The protocol and server group lands before the web group that uses it.
- **In scope:** adding a folder that isn't a Git repository or has no commit; the Board of a repository without commits; which agent drafts the Board and what a failed draft shows; the interface language; the sidebar's Files section; where History opens.
- **Out of scope:** withdrawing queued messages; how agents are checked; the Board's own language; running Tasks in a repository without commits.
- **Follow:** the specs `projects`, `board/scene`, `web/shell`, `web/board` and `web/settings`.
- Protocol changes are additive. A client that still sends an agent for a draft keeps working.
- Creating a repository happens only on the person's explicit click. It never stages, changes or commits a file that is in the folder, never touches a folder inside another repository, and refuses the home folder and every folder above it.
- Git runs with argument lists, never through a shell, and the folder's path is checked on the server.
- Texts are short and plain, in English and Chinese. The coordinator is "主 Agent"; Chinese texts avoid the word 说.

## Success Conditions

1. Server tests show that adding a plain folder is refused with its own code and creates nothing; that the same request with the person's consent creates a repository on `main` with one empty commit and registers it; that files already in the folder stay untracked and unchanged; and that the home folder, its parents, a missing folder and a folder inside another repository are refused also with consent.
2. Server tests show that a repository without commits is refused with its own code, and that consent adds one empty commit and leaves staged files staged and out of that commit.
3. A server test shows that the Board of a registered repository without commits loads as "no Board yet" and not as an error.
4. Server tests show that a draft without a named agent uses the project's coordinator choice with its model, and is refused with a clear message when none is chosen.
5. Web tests show that a browser set to Chinese gets a Chinese interface, that the choice in Settings wins over the browser and survives a reload, and that `?lang=` wins over both for that page.
6. Web tests show the offer to create the repository or the first commit in both ways of adding a project, and that declining adds nothing.
7. Web tests show that "Draft the board" starts without a dialog and names the agent and model; that a failed draft shows its reason and a button to the agent settings; and that History opens at the newest event with the briefing collapsed.
8. The sidebar has no Files section.
9. The steps in `acceptance/scenarios.md` pass in a browser, in English and Chinese.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `projects`: creating a repository or a first commit when a folder is added
- `board/scene`: a repository without commits
- `web/shell`: interface language, adding a project, no Files section
- `web/board`: drafting without a picker, reason of a failed draft
- `web/settings`: language choice, where History opens
