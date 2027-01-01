# Browser Acceptance Report — `first-use`

- **Date:** 2027-01-01
- **Branch:** `t3/first-use-browser-acceptance`
- **Browser:** Headless Google Chrome (`159.0.8154.110`) via Playwright (`channel="chrome"`), `1440×900` (and `768×900` for drawer check in D1), real mouse clicks and keyboard input
- **Servers tested (clean `env -i`, `YGG_NO_FOLDER_PICKER=1`, fresh data dirs & profiles under `~/projects/ygg-accept-first-use/`):**
  - Chinese (`zh-CN`) pass: `127.0.0.1:4621`
  - English (`en-US`) pass: `127.0.0.1:4622`
- **Coordinator for Board drafting:** Claude Code · Sonnet 5.6 (`sonnet`) on a tiny repository (`with-files`: `README.md` and one-line `src/index.ts`)
- **Result:** **28 / 32 step-runs passed; 2 scenarios failed in both languages (`C4`, `C5`).**

---

## Summary Matrix

| Step | Scenario | `zh-CN` | `en-US` | Notes |
| --- | --- | :---: | :---: | --- |
| A1 | Pairing link & shell in browser language | PASS | PASS | Pairing screens & shell localized; see irritant #3 (`M8` demo button) |
| A2 | Half message + switch language in Settings | PASS | PASS | Switches immediately; half message kept; language control visible without a project |
| A3 | Reload preserves Settings language | PASS | PASS | Chosen language (and draft text) survived reload |
| A4 | `?lang=` overrides for that page only | PASS | PASS | `?lang=zh` / `?lang=en` won on that page; removing it restored Settings choice |
| B1 | Add empty folder → plain sentence + offer | PASS | PASS | Clear wording + reassurance that files are not changed or committed |
| B2 | Decline offer → no project, no `.git` | PASS | PASS | Folder stayed empty (`[]`), no project added |
| B3 | Accept with rapid double-click → 1 project | PASS | PASS | Single project created on `main` with 1 empty commit; conversation opened |
| B4 | Folder with files → untracked & unchanged | PASS | PASS | `README.md` and `src/` stayed untracked (`??`), SHA-256 unchanged |
| B5 | `git init` folder → offer names first commit | PASS | PASS | Offer specifically named missing commits; accepting created empty first commit |
| B6 | Subfolder, `$HOME`, nonexistent → refused | PASS | PASS | Each refused with reason, no offer; `$HOME` untouched (`ls -A` diff empty, no `~/.git`) |
| C1 | Open Board of new project → no Board yet | PASS | PASS | Clean empty-board state, no error |
| C2 | Draft without coordinator → Settings → Agents | PASS | PASS | Opened Settings → Agents (`This project` / `当前项目`), no draft started |
| C3 | Draft with Claude Code · Sonnet 5.6 | PASS | PASS | No dialog; status named `Claude Code · Sonnet 5.6` and `Open in History →`; Board loaded |
| C4 | Draft with nonexistent model | **FAIL** | **FAIL** | Required text/buttons exist, but banner layout crushes text to 2–4 chars/line and overlaps `Board` in English |
| C5 | Follow link to History from failed draft | **FAIL** | **FAIL** | Error text is completely missing in History (only empty `status notice` pill); briefing collapse works on succeeded drafts |
| D1 | Sidebar wide & drawer — no Files section | PASS | PASS | No Files section and no gap in either wide (`1440×900`) or drawer (`768×900`) mode |

---

## Step-by-Step Results

### A. Language

#### A1. Open the pairing link in the browser's language
- **`zh-CN` — PASS:**
  - Unpaired `/` showed: `登录` / `请打开终端打印的链接。` / `打开 M8 演示预览 (?demo=m8)` ([01-zh-A1-unpaired.png](shots/01-zh-A1-unpaired.png)).
  - Unpaired `/pair` (no token) showed: `缺少配对令牌` / `此链接中未找到配对令牌。` / `请重启 Yggdrasill，或在已登录浏览器中重新生成配对链接。`.
  - Opening the pairing link paired and landed on the shell completely in Chinese: `已连接`, `项目`, `+ 添加项目`, `任务 0`, `暂无任务。`, `设置`, `对话`, `看板`, `未选择项目`, `添加本地 Git 仓库即可开始项目对话和功能看板。` ([02-zh-A1-paired.png](shots/02-zh-A1-paired.png)).
  - Opening Settings before adding any project showed the `语言 [ English | 中文 ]` control at the top right.
- **`en-US` — PASS:**
  - Unpaired `/` showed: `Sign in` / `Open the link printed in the terminal.` / `Open M8 demo preview (?demo=m8)`.
  - Unpaired `/pair` showed: `Missing pairing token` / `No pairing token was found in this link.` / `Restart Yggdrasill or create a new link from a signed-in browser.`.
  - Opening the pairing link landed on the English shell: `Connected`, `PROJECTS`, `+ Add project`, `TASKS 0`, `No tasks yet.`, `Settings`, `Conversation`, `Board`, `No project selected` ([03-en-A1-paired.png](shots/03-en-A1-paired.png)).

#### A2. Write half a message, then switch language in Settings
*(Note: the message composer is disabled until a coordinator is configured, so A2–A4 were run on `with-files` once its coordinator was active.)*
- **`zh-CN` — PASS:** Typed `这是一条还没写完的消息 draft-check-zh`, opened Settings, clicked `English`. The UI switched immediately to English (`Connected`, `PROJECTS`, `Conversation ready`, `Send`) while keeping `这是一条还没写完的消息 draft-check-zh` intact in the composer ([04-zh-A2-switched-en-kept-msg.png](shots/04-zh-A2-switched-en-kept-msg.png)).
- **`en-US` — PASS:** Typed `Half-written English message draft-check-en`, opened Settings, clicked `中文`. The UI switched immediately to Chinese (`已连接`, `项目`, `对话已就绪`, `发送`) while keeping `Half-written English message draft-check-en` intact ([05-en-A2-switched-zh-kept-msg.png](shots/05-en-A2-switched-zh-kept-msg.png)).

#### A3. Reload
- **`zh-CN` — PASS:** Reloading kept the chosen English UI (`Connected`, `PROJECTS`, `Conversation ready`, `Send`).
- **`en-US` — PASS:** Reloading kept the chosen Chinese UI (`已连接`, `项目`, `对话已就绪`, `发送`).

#### A4. `?lang=` query parameter override
- **`zh-CN` — PASS:** Navigating to `/?lang=zh` rendered Chinese (`已连接`, `项目`, `对话已就绪`, `发送`); navigating back to `/` restored English (`Connected`, `PROJECTS`, `Conversation ready`, `Send`).
- **`en-US` — PASS:** Navigating to `/?lang=en` rendered English (`Connected`, `PROJECTS`, `Conversation ready`, `Send`); navigating back to `/` restored Chinese (`已连接`, `项目`, `对话已就绪`, `发送`).

---

### B. Empty folder

#### B1. Add an empty folder
- **`zh-CN` — PASS:** Dialog showed: *"此文件夹还没有 Git 仓库。要在 main 分支上初始化仓库并创建一条空提交吗？"* and *"文件夹中的文件不会被修改或提交。"* with buttons `不创建` and `创建仓库` ([06-zh-B1-empty-offer.png](shots/06-zh-B1-empty-offer.png)).
- **`en-US` — PASS:** Dialog showed: *"This folder is not a Git repository yet. Create one on main with an empty first commit?"* and *"Files in this folder will not be changed or committed."* with buttons `Don't create` and `Create repository` ([07-en-B1-empty-offer.png](shots/07-en-B1-empty-offer.png)).

#### B2. Decline
- **`zh-CN` — PASS:** Clicked `不创建`. No project appeared in the sidebar and `empty-dir` remained empty (`[]`, no `.git`).
- **`en-US` — PASS:** Clicked `Don't create`. No project appeared in the sidebar and `empty-dir` remained empty (`[]`, no `.git`).

#### B3. Add again and accept; click twice quickly
- **`zh-CN` — PASS:** Re-added `empty-dir` and sent two rapid mouse clicks to `创建仓库`. Only one `empty-dir` project was registered, `git log` showed one commit (`HEAD -> main`, `Initial empty commit`), and its conversation opened (`未配置主 Agent`, `打开 Agent 设置`).
- **`en-US` — PASS:** Re-added `empty-dir` and sent two rapid mouse clicks to `Create repository`. Only one `empty-dir` project was registered, `git log` showed one commit (`HEAD -> main`, `Initial empty commit`), and its conversation opened (`No coordinator`, `Open agent settings`).

#### B4. Add a folder holding files
- **`zh-CN` — PASS:** Added `with-files` (`README.md`, `src/index.ts`) and clicked `创建仓库`. After accepting, `git status --porcelain` reported `?? README.md` and `?? src/`, SHA-256 digests of both files were unchanged, and `git log --stat` showed only `Initial empty commit`.
- **`en-US` — PASS:** Same result in English after clicking `Create repository`: both files stayed untracked (`??`) with identical SHA-256 digests and only `Initial empty commit` in history.

#### B5. Add a `git init` folder with no commits
- **`zh-CN` — PASS:** Dialog showed: *"此 Git 仓库还没有提交记录。要创建一条空的首个提交以打开该项目吗？"* and *"文件夹中的文件和已暂存的改动不会被修改或提交。"* with buttons `不创建` and `创建首个提交` ([08-zh-B5-no-commit-offer.png](shots/08-zh-B5-no-commit-offer.png)). Accepting created `Initial empty commit` on `main` and registered `git-init-only`.
- **`en-US` — PASS:** Dialog showed: *"This Git repository has no commits yet. Create an empty first commit to open it?"* and *"Files and staged changes in this folder will not be changed or committed."* with buttons `Don't create` and `Create first commit` ([09-en-B5-no-commit-offer.png](shots/09-en-B5-no-commit-offer.png)). Accepting created `Initial empty commit` on `main` and registered `git-init-only`.

#### B6. Refusals: subfolder of a repository, real home folder (`/Users/kwang`), nonexistent path
- **`zh-CN` — PASS:** All three were refused inline with only `取消` / `添加项目` (no creation offer):
  - Subfolder (`parent-repo/nested-sub`): `该文件夹位于 Git 仓库内部，请选择仓库根目录。`
  - Home (`/Users/kwang`): `不能选择主目录或其上级目录，请换一个文件夹。` ([10-zh-B6-home-refused.png](shots/10-zh-B6-home-refused.png)) — `diff` of `ls -A "$HOME"` before vs. after was empty, and `$HOME/.git` was not created.
  - Nonexistent path: `请选择已存在的文件夹。`
- **`en-US` — PASS:** All three were refused inline with only `Cancel` / `Add project` (no creation offer):
  - Subfolder (`parent-repo/nested-sub`): `This folder is inside a Git repository. Choose the repository root.`
  - Home (`/Users/kwang`): `Choose a folder other than your home folder or its parents.` ([11-en-B6-home-refused.png](shots/11-en-B6-home-refused.png)) — `diff` of `ls -A "$HOME"` before vs. after was empty, and `$HOME/.git` was not created.
  - Nonexistent path: `Choose an existing folder.`

---

### C. Board

#### C1. Open the Board of the new project
- **`zh-CN` — PASS:** Showed `with-files 暂无看板`, description of `.yggdrasill/board.json`, and buttons `起草看板` and `刷新`, with no error ([12-zh-C1-board-empty.png](shots/12-zh-C1-board-empty.png)).
- **`en-US` — PASS:** Showed `No board for with-files`, description of `.yggdrasill/board.json`, and buttons `Draft the board` and `Refresh`, with no error.

#### C2. Click "Draft the board" without a coordinator
- **`zh-CN` — PASS:** Clicking `起草看板` opened Settings → `Agent` (`当前项目` for `with-files`); no draft started ([13-zh-C2-agents-opened.png](shots/13-zh-C2-agents-opened.png)).
- **`en-US` — PASS:** Clicking `Draft the board` opened Settings → `Agents` (`This project` for `with-files`); no draft started.

#### C3. Choose a coordinator with a named model, then draft
- **`zh-CN` — PASS:** Selected `Claude Code` + `Sonnet 5.6` (`sonnet`) for `with-files`, saved, and clicked `起草看板`. No picker dialog appeared (`dialog_count = 0`). The inline status bar displayed `正在启动` → `运行中` `起草看板`, `Claude Code · Sonnet 5.6`, `正在检查仓库并起草功能…`, and `在历史记录中打开 →` ([14-zh-C3-drafting-running.png](shots/14-zh-C3-drafting-running.png)). The Board refreshed automatically when drafting finished, displaying the drafted English feature (`Greeting`) inside Chinese shell chrome.
- **`en-US` — PASS:** Selected `Claude Code` + `Sonnet 5.6` (`sonnet`) for `with-files`, saved, and clicked `Draft the board`. No picker dialog appeared (`dialog_count = 0`). Status bar displayed `Starting` → `Running` `Draft board`, `Claude Code · Sonnet 5.6`, `Inspecting repository and drafting features…`, and `Open in History →`, then transitioned to `Finished` (`Board update finished.`) with the drafted feature (`Greeting`) loaded ([15-en-C3-drafted-board.png](shots/15-en-C3-drafted-board.png)).

#### C4. Choose a model that doesn't exist, then draft
- **`zh-CN` — FAIL:** Configured `empty-dir` with `Claude Code` + `nonexistent-model-xyz-999` and clicked `起草看板`. The banner contained the required elements (`看板起草失败`, `Claude Code · nonexistent-model-xyz-999`, `无法应用并验证所选模型，请检查配置与模型选择。`, `重新起草`, `打开 Agent 设置`, `在历史记录中打开 →`), **but** inside the narrow empty-board card the banner lays out the text column and action buttons side-by-side without wrapping, crushing the error message into a ~70px column (4 Chinese characters per line) ([16-zh-C4-failed-draft.png](shots/16-zh-C4-failed-draft.png)).
- **`en-US` — FAIL:** Configured `empty-dir` with `Claude Code` + `nonexistent-model-xyz-999` and clicked `Draft the board`. All required strings and buttons were present (`Board draft failed`, `Claude Code · nonexistent-model-xyz-999`, `Could not apply and verify the requested model. Check the profile and model selection.`, `Draft again`, `Open agent settings`, `Open in History →`), and clicking `Open agent settings` did open Settings → `Agents` (`This project`). **However**, because the English buttons are wider, `Draft again` physically overlaps the `Board` heading and crushes the error text into a 2–4-character-wide vertical strip (`Cou / ld / not / app / ly / and / veri / fy ...`), making the reason unreadable ([17-en-C4-failed-draft.png](shots/17-en-C4-failed-draft.png)).

#### C5. Follow the link to History
- **`zh-CN` — FAIL:** Clicking `在历史记录中打开 →` from the failed draft opened Settings → `历史记录` with the failed `Draft board` session selected, **but no error reason is displayed at all**. The detail pane shows only `Draft board`, an `Error` pill, and an empty `status notice` pill ([18-zh-C5-history-failed.png](shots/18-zh-C5-history-failed.png)). Checking `ygg.db` confirms the server persisted `{"kind":"status","status":"error","detail":"Could not apply and verify the requested model. Check the profile and model selection."}`, meaning the History timeline view renders `status_notice` without its `detail` text. (Because the session failed before sending the briefing prompt, no briefing exists in that session; on `with-files`'s completed draft session, `系统简报` is collapsed as one `<details>` line and the timeline opens scrolled to the bottom, `scrollTop = 247 / 247`.)
- **`en-US` — FAIL:** Clicking `Open in History →` from the failed draft reproduced the exact same defect: the detail pane shows only `Draft board`, `Error`, and an empty `status notice` pill with **no error message** ([19-en-C5-history-failed.png](shots/19-en-C5-history-failed.png)). On `with-files`'s completed draft session, `System briefing` is collapsed (`open = false`) and the timeline opens at the newest event (`scrollTop = 282 / 282`).

---

### D. Leftovers

#### D1. Sidebar wide and as a drawer
- **`zh-CN` — PASS:** Both wide (`1440×900`, see [02-zh-A1-paired.png](shots/02-zh-A1-paired.png)) and drawer (`768×900`, [20-zh-D1-sidebar-drawer.png](shots/20-zh-D1-sidebar-drawer.png)) sidebars contain only `项目`, `任务`, and bottom `设置`, with no Files section and no gap.
- **`en-US` — PASS:** Both wide (`1440×900`, see [03-en-A1-paired.png](shots/03-en-A1-paired.png)) and drawer (`768×900`) sidebars contain only `PROJECTS`, `TASKS`, and bottom `Settings`, with no Files section and no gap.

---

## First-Time User Irritants & Noteworthy Observations

1. **Failed draft banner layout broken inside empty-board card (`C4`, severe):** Stacking the banner's text block above its action buttons (or allowing `flex-wrap`) inside the narrow empty-board card would fix both the 2–4-character column crush and the `Draft again` button overlapping `Board`.
2. **History hides the failure reason on `status` error events (`C5`, severe):** When a draft fails during startup/model verification, the server writes the reason in `event.detail` on `kind: "status"`, but the History view renders only an empty `status notice` badge. Combined with the failed-draft banner disappearing on page reload, a user who reloads loses the error reason completely.
3. **Internal milestone labels exposed in the UI:**
   - Unpaired sign-in page shows `打开 M8 演示预览 (?demo=m8)` / `Open M8 demo preview (?demo=m8)` ([01-zh-A1-unpaired.png](shots/01-zh-A1-unpaired.png)).
   - Settings → History describes fresh Board drafts as *"Read-only archive of legacy M1–M7 sessions and orchestration runs for this project."* / *"此项目的 M1–M7 历史会话与编排运行只读归档。"* ([18-zh-C5-history-failed.png](shots/18-zh-C5-history-failed.png), [19-en-C5-history-failed.png](shots/19-en-C5-history-failed.png)).
4. **Untranslated English strings inside Chinese History:** In `zh-CN`, session titles (`Draft board`), status badges (`Error`, `Idle`), and timeline event pills (`status notice`, `tool call`, `agent message`, `turn end`) remain in English ([18-zh-C5-history-failed.png](shots/18-zh-C5-history-failed.png)).
5. **Noisy expanded "Couldn't be checked (5)" / "未能检查（5）" list in Settings → Agents:** On first visit to Settings → Agents, five uninstalled/unprobed CLIs expand by default with `Check could not complete` / `检查未能完成` rows right under Workers, whereas `Unavailable (3)` is neatly collapsed ([13-zh-C2-agents-opened.png](shots/13-zh-C2-agents-opened.png)). Collapsing `Couldn't be checked` by default would reduce clutter.
6. **Chinese terminology check:** Coordinator is consistently labeled `主 Agent` across all screens, and no Chinese UI string observed during acceptance used the word `说`.


---

## Group 5 Re-test — C4, C5, Internal Labels & Chinese History

- **Date:** 2027-01-01
- **Branch:** `t3/first-use-5-fixes-from-the-browser`
- **Browser:** Headless Google Chrome via Playwright (`channel="chrome"`), `1440×900` and `768×900`, real mouse clicks and keyboard input
- **Servers tested (clean `env -i`, `YGG_NO_FOLDER_PICKER=1`, fresh data dirs & profiles under `~/projects/ygg-accept-first-use-2/`):**
  - Chinese (`zh-CN`) pass: `127.0.0.1:4623`
  - English (`en-US`) pass: `127.0.0.1:4624`
- **Result:** **PASS in both languages for C4 (1440×900 & 768×900), C5 (immediate & after reload), internal-label cleanup (5.3), and Chinese History localization (5.4).**

### Re-test Matrix

| Check | `zh-CN` | `en-US` | Notes |
| --- | :---: | :---: | --- |
| Signed-out screen (5.3) | PASS | PASS | Shows `打开演示预览` / `Open demo preview` with no `M8` or `?demo=m8` ([21-zh-unpaired-clean.png](shots/21-zh-unpaired-clean.png)) |
| C4 — Failed draft at 1440×900 (5.1) | PASS | PASS | Error title, agent pill (`Claude Code · nonexistent-model-xyz-999`), and full-width reason (`396 px`) stack cleanly above action buttons with zero overlap ([22-zh-C4-failed-draft.png](shots/22-zh-C4-failed-draft.png), [26-en-C4-failed-draft.png](shots/26-en-C4-failed-draft.png)) |
| C4 — Failed draft at 768×900 (5.1) | PASS | PASS | Full-width reason and agent pill above action buttons inside empty Board card with collapsed rail sidebar; zero overlap ([23-zh-C4-failed-draft-768.png](shots/23-zh-C4-failed-draft-768.png), [27-en-C4-failed-draft-768.png](shots/27-en-C4-failed-draft-768.png)) |
| C5 — Follow link to History (5.2, 5.3, 5.4) | PASS | PASS | Shows `状态提示` + `无法应用并验证所选模型，请检查配置与模型选择。` under `起草看板` / `错误` in ZH ([24-zh-C5-history-failed.png](shots/24-zh-C5-history-failed.png)) and `Status notice` + full reason under `Draft board` / `Error` in EN ([28-en-C5-history-failed.png](shots/28-en-C5-history-failed.png)); history notice describes Board drafts and other standalone sessions with no `M1–M7` or `M8` |
| C5 — History after page reload (5.2, 5.4) | PASS | PASS | Reloading the page and opening Settings → History preserves the full failure reason and localized labels in both ZH ([25-zh-C5-history-after-reload.png](shots/25-zh-C5-history-after-reload.png)) and EN ([29-en-C5-history-after-reload.png](shots/29-en-C5-history-after-reload.png)) |
