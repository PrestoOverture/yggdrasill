import {
  agentSettingsResponseSchema,
  agentSettingsSchema,
  answerProfileSignInRequestSchema,
  applyBoardSceneM8,
  boardSampleSceneSchema,
  boardSceneM8RefreshResponseSchema,
  boardVerifyRequestSchema,
  checkProfileRequestSchema,
  compileBoardScene,
  compileBoardSceneM8,
  conversationEntrySchema,
  isCleanCheck,
  landLineRequestSchema,
  landLineResponseSchema,
  parseTaskAddress,
  pickDirectoryResponseSchema,
  profileCheckResultSchema,
  profileChecksResponseSchema,
  profileSignInSchema,
  projectConversationSchema,
  projectSettingsSchema,
  stopCoordinatorTurnRequestSchema,
  stopCoordinatorTurnResponseSchema,
  updateAgentSettingsRequestSchema,
  updateProjectSettingsRequestSchema,
  updateWorkItemCommitMessageRequestSchema,
  workItemCandidateSchema,
  workItemMessageSchema,
  type AcceptanceConcern,
  type AgentChoice,
  type AgentSettings,
  type BoardM8TaskContext,
  type ProfileCheckResult,
  type ProfileSignIn,
  type TaskOutcome,
  workItemSchema,
  type AgentEvent,
  type BoardScene,
  type BoardSceneBase,
  type BoardSceneM8RefreshResponse,
  type BoardView,
  type CheckSkips,
  type ConversationCardEntry,
  type CoordinatorConfigurationChange,
  type ConversationEntry,
  type ConversationMessageEntry,
  type SkippedTest,
  type PendingDecisionEntry,
  type EventEnvelope,
  type M8ServerMessage,
  type Preset,
  type Profile,
  type Project,
  type ProjectConversation,
  type ProjectCoordinator,
  type ProjectSettings,
  type ProjectWaiting,
  type PublicProfile,
  type Run,
  type WorkItem,
  type WorkItemHostCheck,
  type WorkItemMessage,
} from "@ygg/protocol";
import {
  applyDemoBoard,
  buildDemoDraftedBoardView,
  buildDemoSampleGroupTests,
  createDemoBoardSync,
  DEMO_ACCEPTANCE_UNAVAILABLE,
  DEMO_FROZEN_BINDING_REV,
  markDemoBoardEdited,
  parseDemoBoardOptions,
  type DemoBoardOptions,
  type DemoCoordinatorTrouble,
} from "./m8-stub-board.js";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import type { CoordinatorAgentInfo } from "../state/m8-coordinator.js";
import {
  isAffirmativeApprovalText,
  isTaskClosedForMessages,
} from "../state/m8-cards.js";
import { acceptanceFailingCount, acceptanceResult } from "../state/m8-acceptance.js";
import { hasPassedHostCheck } from "../state/m8-checks.js";
import type { WebSessionInfo } from "../state/orchestration.js";
import type { ViewMode } from "../state/preferences.js";
import { ApiClientError, type ApiClient } from "./client.js";
import type { M8Client } from "./m8-client.js";
import type { ConnectionStatus, WebServerMessage } from "./socket.js";
import type { ReconnectState } from "../state/reconnect.js";

export type DemoConfig = {
  board?: DemoBoardOptions;
  mode: "m8";
  projectId?: string;
  taskId?: string;
  view?: ViewMode;
};

export type M8StubRuntime = {
  api: ApiClient;
  m8: M8Client;
  connect: (
    onMessage: (message: WebServerMessage) => void,
    onStatus: (status: ConnectionStatus, reconnect: ReconnectState) => void,
  ) => () => void;
  /** The demo's clock: waiting times count from its fixtures' dates, not from today. */
  now: () => number;
  initialProfileChecks: readonly ProfileCheckResult[];
};

export function parseDemoConfig(search: string): DemoConfig | null {
  const params = new URLSearchParams(search);
  if (params.get("demo") !== "m8") return null;
  const projectId = params.get("project")?.trim() || undefined;
  const taskId = params.get("task")?.trim() || undefined;
  const rawView = params.get("view")?.trim();
  const view: ViewMode | undefined =
    rawView === "board"
      ? "board"
      : rawView === "conversation" || rawView === "chat"
        ? "chat"
        : undefined;
  const board = parseDemoBoardOptions(params);
  return { mode: "m8", projectId, taskId, view, ...(Object.keys(board).length > 0 && { board }) };
}

const TROUBLE_PROJECT = "records";
const DEMO_START_MS = 400;
const DEMO_SLOW_START_MS = 10_000;
const DEMO_ARRIVE_MS = 10_000;

export const DEMO_MERGE_NOTE = {
  en: "Back up records.db before merging; the new search index upgrades the file on next start.",
  zh: "合并前请先备份 records.db；下次启动会自动升级索引文件。",
} as const;

export const DEMO_LONG_QUESTION_ID = "question-long-plan-1";
export const DEMO_SHORT_ANSWER_QUESTION_ID = "question-short-answer-1";
export const DEMO_SECOND_QUESTION_ID = "question-second-plan-2";
export const DEMO_ANSWERED_LONG_QUESTION_ID = "question-answered-long-1";
export const DEMO_ANSWERED_LONG_ANSWER_ID = "msg-answered-long-1";
export const DEMO_ANSWERED_HELD_QUESTION_ID = "question-answered-held-1";
export const DEMO_ANSWERED_HELD_ANSWER_ID = "msg-answered-held-1";
export const DEMO_ANSWERED_NEWEST_MSG_ID = "msg-answered-newest-1";
export const DEMO_CJK_EMPHASIS_MSG_ID = "msg-cjk-emphasis-1";
export const DEMO_STOPPED_MSG_ID = "msg-stopped-after-stop";
export const DEMO_HELD_MSG_ID = "msg-held-after-stop";

export function buildDemoStopPairTexts(locale: UiLocale = getUiLocale()): {
  stoppedText: string;
  heldText: string;
} {
  if (locale === "zh") {
    return {
      stoppedText: "顺便问一下，现在一共有多少条自动化测试？",
      heldText: "对了，导出 CSV 的按钮现在还能正常用吗？",
    };
  }
  return {
    stoppedText: "By the way, how many automated tests are there right now?",
    heldText: "Also, does the export CSV button still work?",
  };
}

export function buildDemoCjkEmphasisReply(locale: UiLocale = getUiLocale()): string {
  if (locale === "zh") {
    return [
      "已完成导出入口检查，详情如下：",
      "",
      "- 点击**「导出全部 CSV」**按钮会导出完整记录，*「按月导出」*仅包含当前月份，~~「旧版导出」~~入口已移除。",
      "- 支持括号与书名号相邻格式：**（自动汇总）**说明、**《账本说明》**文档、**导出：**直接下载。",
      "- 行内代码保持原样：`**「导出全部 CSV」**按钮`，外部链接正常渲染：[查看**「导出格式」**说明](https://example.com/csv-guide)。",
    ].join("\n");
  }
  return [
    "Checked the export controls and CJK formatting:",
    "",
    "- Click **「导出全部 CSV」**按钮 for all records, *「按月导出」*按钮 for the current month, and ~~「旧版导出」~~入口 has been removed.",
    "- Adjacent punctuation works in both directions: **（Summary）**note, **《Guide》**doc, and **Export：**direct download.",
    "- Inline code stays literal: `**「导出全部 CSV」**按钮`, and external links stay active: [Read **「CSV Guide」**docs](https://example.com/csv-guide).",
  ].join("\n");
}

export function buildDemoShortAnswerQuestion(locale: UiLocale = getUiLocale()): {
  text: string;
  shortAnswer: string;
  leadMessages: readonly { role: "user" | "coordinator"; text: string }[];
} {
  if (locale === "zh") {
    return {
      shortAnswer: "按推荐的做",
      leadMessages: [
        { role: "user", text: "加一个年度总览页，按月显示支出柱状图。" },
        { role: "user", text: "每条记录可以加备注。" },
        { role: "coordinator", text: "我先查看项目现有结构和看板状态，确认年度总览页与备注功能的实现方案。" },
      ],
      text: [
        "已查看当前项目结构（零外部依赖）。有两处设计需要先和你确认后再开始开发：",
        "",
        "1. 年度总览页与按月支出柱状图",
        "- 方案 A（推荐）：新增独立的「年度总览」页面，顶部导航在「日常记账」与「年度总览」间切换；用纯前端矢量柱状图展示选定年份 1–12 月支出，显示年度合计、月均与最高支出月，支持切换年份和点击月份跳到月度统计。",
        "- 方案 B：不新增独立页面，在首页统计区用页签切换「月度 / 年度」。",
        "2. 每条记录可加备注",
        "- 现状：新建支出时已支持填备注，表格与导出 CSV 也有备注列，但已保存的记录还不能行内补充或修改。",
        "- 方案 A（推荐）：为每条记录增加行内补充、修改与清空备注的能力，保存后即时持久化并同步到导出文件。",
        "- 方案 B：只保留新建时填写备注，跳过行内编辑。",
        "",
        "按两项方案 A 并行启动 2 个任务：",
        "- 任务 1：新增独立「年度总览」页面、按月支出柱状图、年度汇总与年份切换，补齐页面测试。",
        "- 任务 2：补齐已保存记录的行内备注编辑、清空与 CSV 同步，补齐存储与导出测试。",
        "- 两项改动互相独立，完成后各自提交检查，等待你合并。",
        "",
        "可直接点击右侧按钮按推荐方案启动，或在输入框补充调整意见。",
      ].join("\n"),
    };
  }
  return {
    shortAnswer: "Go with plan A",
    leadMessages: [
      { role: "user", text: "Add an annual overview page with a monthly spending bar chart." },
      { role: "user", text: "Let every record hold an editable note." },
      { role: "coordinator", text: "I will check the current layout and Board status first, then confirm the plan for both." },
    ],
    text: [
      "I checked the project layout (zero external dependencies). Two choices to confirm before starting work:",
      "",
      "1. Annual overview page and monthly bar chart",
      "- Plan A (recommended): add a dedicated Annual Overview route with a top switch between Ledger and Annual; render a pure SVG 1–12 month bar chart showing yearly total, monthly average, peak month, year switching, and click-through to the month view.",
      "- Plan B: keep a single page and switch Monthly / Annual inside the summary strip.",
      "2. Editable note on every record",
      "- Today: new records accept a note and CSV export includes the column, but saved rows cannot be edited inline.",
      "- Plan A (recommended): add inline edit and clear for saved record notes, persisted immediately and reflected in CSV export.",
      "- Plan B: keep notes create-only and skip inline editing.",
      "",
      "Two parallel Tasks under Plan A:",
      "- Task 1: add the Annual Overview page, monthly bar chart, summary totals, and year switch with tests.",
      "- Task 2: add inline note editing, clearing, and CSV sync for saved records with storage and export tests.",
      "- Both Tasks stay independent and will wait for your Merge once checks pass.",
      "",
      "Click the recommended button to start both Tasks, or type any adjustment below.",
    ].join("\n"),
  };
}

export function buildDemoSecondQuestion(locale: UiLocale = getUiLocale()): string {
  if (locale === "zh") {
    return [
      "导出 CSV 时是否默认带上表头与 UTF-8 BOM，方便在表格软件里直接打开？",
      "",
      "- 选「带 BOM」：在常见表格软件里打开中文列名不会乱码。",
      "- 选「纯 UTF-8」：适合命令行脚本直接解析。",
      "- 默认文件名沿用 `ledger-YYYY.csv` 格式。",
      "- 日期列保持 `YYYY-MM-DD`，金额保留两位小数。",
      "- 空备注列输出为空字符串，不写占位符。",
      "- 如需自定义分隔符或列顺序，请一起补充。",
      "",
      "请直接回复你的选择。",
    ].join("\n");
  }
  return [
    "Should CSV export include a UTF-8 BOM by default so spreadsheets open non-ASCII headers cleanly?",
    "",
    "- With BOM: spreadsheet apps display accented and CJK headers without mojibake.",
    "- Plain UTF-8: cleaner for CLI pipelines and diff tools.",
    "- Default filename stays `ledger-YYYY.csv`.",
    "- Date column stays `YYYY-MM-DD` and amounts keep two decimal places.",
    "- Empty notes export as blank cells without placeholders.",
    "- Mention any custom delimiter or column order you need.",
    "",
    "Reply with the option you prefer.",
  ].join("\n");
}

export function buildDemoLongQuestionProposal(locale: UiLocale = getUiLocale()): string {
  if (locale === "zh") {
    const lines: string[] = [
      "请确认下面这份分阶段改动计划后再开始派发执行 Agent：",
      "",
      "### 一、目标与范围",
      "1. 保留现有本地存储格式，不改动已有用户记录的读取路径。",
      "2. 将增量索引拆成独立模块，方便单测覆盖与回滚。",
      "3. 所有改动先在独立工作区完成验证，就绪后再由你确认合并。",
      "",
      "### 二、分步改动清单",
    ];
    for (let i = 1; i <= 48; i += 1) {
      lines.push(
        `${i}. 步骤 ${i}：检查模块 ${i} 的输入边界、补充单元测试并核对异常分支的处理结果。`,
      );
    }
    lines.push(
      "",
      "### 三、验收与风险提示",
      "- 如需跳过其中某些步骤或调整优先级，直接在下方回复即可。",
      "- 确认后将由主 Agent 按顺序派发执行 Agent，未通过检查的改动可以随时丢弃。",
    );
    return lines.join("\n");
  }

  const lines: string[] = [
    "Please review this 60-line phased implementation plan before dispatching workers:",
    "",
    "### 1. Goals and Scope",
    "1. Preserve the existing local record storage layout and read paths.",
    "2. Isolate the incremental index module so tests can run independently.",
    "3. Keep every change isolated in a Task worktree until you review and Merge.",
    "",
    "### 2. Step-by-Step Changes",
  ];
  for (let i = 1; i <= 48; i += 1) {
    lines.push(
      `${i}. Step ${i}: audit module ${i} boundaries, add unit coverage, and verify error handling.`,
    );
  }
  lines.push(
    "",
    "### 3. Verification and Rollback",
    "- Reply below if you want to skip or reorder any of these steps.",
    "- Once confirmed, the coordinator will dispatch Tasks in order; any unneeded Task can be discarded.",
  );
  return lines.join("\n");
}

const DEMO_CHAIN_NOTES = {
  c2: {
    en: "Parser module only; no schema migration yet.",
    zh: "仅新增解析模块，不改动现有数据结构。",
  },
  c3: {
    en: "Rebuilds the local search index on next start.",
    zh: "下次启动时会自动重建本地检索索引。",
  },
  c4: {
    en: "Back up records.db before merging.",
    zh: "合并前请先备份 records.db。",
  },
  c5: {
    en: "CSV export changes the default column order to match the query fields.",
    zh: "CSV 导出会按查询字段调整默认列顺序。",
  },
  c6: {
    en: "CLI prints a summary line after export; scripts reading stdout should pass --quiet.",
    zh: "命令行导出后会多输出一行汇总，读取标准输出的脚本请加 --quiet。",
  },
} as const;

export function buildDemoAnsweredLongQuestion(locale: UiLocale = getUiLocale()): {
  longQuestion: string;
  longAnswer: string;
  heldQuestion: string;
  heldAnswer: string;
  newestReply: string;
} {
  if (locale === "zh") {
    const planLines: string[] = [
      "收到！关于**「每条记录加备注」**和**「年度总览页」**，先快速对齐一下方案：",
      "",
      "### 一、每条记录加备注",
      "- 在记录列表的「备注」列支持直接行内补充、修改或清空（限 200 字并持久化保存）。",
      "- CSV 导出与删除撤销同步保留最新备注。",
      "",
      "### 二、年度总览页（`/annual`）",
      "1. 独立页面 `/annual`，顶部带「年度总览」与「返回账本」切换入口。",
      "2. 包含年份切换、年度统计卡片、1–12 月支出柱状图以及点击月份跳回当月明细。",
      "3. 详细字段约定见 [接口说明](https://example.com/annual-spec)。",
      "",
      "### 三、执行安排",
    ];
    for (let i = 1; i <= 12; i += 1) {
      planLines.push(`${i}. 检查步骤 ${i}：确认数据兼容、补齐单测并校验边界情况。`);
    }
    planLines.push("", "如果同意，我就并行启动两个任务；只想先做其中一项也可以直接告诉我。");

    return {
      longQuestion: planLines.join("\n"),
      longAnswer: "好，按推荐方案并行开工，两个任务一起做。",
      heldQuestion: [
        "关于年度总览页里的月度支出柱状图，除了按月汇总金额之外，是否还需要把花费最高的那一个月高亮标出，并在悬停时展示该月前三大分类占比以及环比变化？",
        "",
        "- 方案 A（推荐）：高亮最高支出月份，悬停显示分类占比。",
        "- 方案 B：只标出最高支出月份的金额标签。",
      ].join("\n"),
      heldAnswer: "用方案 A，顺便把最高月份的金额也标出来。",
      newestReply: "已按你的确认安排好两个任务，正在同步准备执行工作区。",
    };
  }

  const planLines: string[] = [
    "Got it — aligning both **inline record notes** and the **annual overview page** in one go:",
    "",
    "### 1. Inline record notes",
    "- Allow editing or clearing the `note` column directly in the record table (up to 200 chars, persisted).",
    "- Keep CSV export and undo-delete in sync with the latest note.",
    "",
    "### 2. Annual overview page (`/annual`)",
    "1. Dedicated `/annual` route with a quick switch back to the ledger.",
    "2. Year switcher, annual summary cards, 12-month spending bar chart, and click-through to a month.",
    "3. Full schema notes at [annual spec](https://example.com/annual-spec).",
    "",
    "### 3. Rollout steps",
  ];
  for (let i = 1; i <= 12; i += 1) {
    planLines.push(`${i}. Step ${i}: verify compatibility, add unit coverage, and check edge cases.`);
  }
  planLines.push("", "Reply to go ahead with both tasks in parallel, or let me know what to adjust.");

  return {
    longQuestion: planLines.join("\n"),
    longAnswer: "Go ahead with the recommended plan and start both tasks in parallel.",
    heldQuestion: [
      "For the monthly spending bar chart on the annual overview page, should we highlight the highest-spending month and also show its top three categories plus month-over-month delta in the tooltip?",
      "",
      "- Option A (recommended): highlight peak month and show top categories on hover.",
      "- Option B: highlight peak month with its total amount only.",
    ].join("\n"),
    heldAnswer: "Go with Option A and label the peak month total.",
    newestReply: "Both tasks are lined up from your confirmation; preparing their workspaces now.",
  };
}

function getDemoMergeNote(locale: UiLocale = getUiLocale()): string {
  return locale === "zh" ? DEMO_MERGE_NOTE.zh : DEMO_MERGE_NOTE.en;
}

function localizeNoteText(note: string | undefined, locale: UiLocale = getUiLocale()): string | undefined {
  if (!note) return note;
  if (note === DEMO_MERGE_NOTE.en || note === DEMO_MERGE_NOTE.zh) {
    return locale === "zh" ? DEMO_MERGE_NOTE.zh : DEMO_MERGE_NOTE.en;
  }
  for (const pair of Object.values(DEMO_CHAIN_NOTES)) {
    if (note === pair.en || note === pair.zh) {
      return locale === "zh" ? pair.zh : pair.en;
    }
  }
  return note;
}

function localizeDemoWorkItem(item: WorkItem): WorkItem {
  const locale = getUiLocale();
  let next = item;
  const verdict = item.reviewVerdict;
  if (verdict?.mergeNote) {
    const localized = localizeNoteText(verdict.mergeNote, locale);
    if (localized !== verdict.mergeNote) {
      next = { ...next, reviewVerdict: { ...verdict, mergeNote: localized } };
    }
  }
  if (next.mergeLine?.enabled) {
    let changed = false;
    const candidates = next.mergeLine.candidates.map(candidate => {
      const localized = localizeNoteText(candidate.mergeNote, locale);
      if (localized !== candidate.mergeNote) {
        changed = true;
        return { ...candidate, mergeNote: localized };
      }
      return candidate;
    });
    if (changed) {
      next = { ...next, mergeLine: { enabled: true, candidates } };
    }
  }
  return next;
}

function localizeDemoEntry(entry: ConversationEntry): ConversationEntry {
  if (entry.kind === "message") {
    if (entry.id === DEMO_CJK_EMPHASIS_MSG_ID && entry.message.role === "coordinator") {
      const localizedText = buildDemoCjkEmphasisReply(getUiLocale());
      if (entry.message.text === localizedText) return entry;
      return {
        ...entry,
        message: {
          ...entry.message,
          text: localizedText,
        },
      };
    }
    if (entry.id === DEMO_ANSWERED_LONG_ANSWER_ID && entry.message.role === "user") {
      const localizedText = buildDemoAnsweredLongQuestion(getUiLocale()).longAnswer;
      if (entry.message.text === localizedText) return entry;
      return { ...entry, message: { ...entry.message, text: localizedText } };
    }
    if (entry.id === DEMO_ANSWERED_HELD_ANSWER_ID && entry.message.role === "user") {
      const localizedText = buildDemoAnsweredLongQuestion(getUiLocale()).heldAnswer;
      if (entry.message.text === localizedText) return entry;
      return { ...entry, message: { ...entry.message, text: localizedText } };
    }
    if (entry.id === DEMO_ANSWERED_NEWEST_MSG_ID && entry.message.role === "coordinator") {
      const localizedText = buildDemoAnsweredLongQuestion(getUiLocale()).newestReply;
      if (entry.message.text === localizedText) return entry;
      return { ...entry, message: { ...entry.message, text: localizedText } };
    }
    return entry;
  }
  if (entry.kind !== "card") return entry;
  if (entry.card.kind === "question" && entry.id === DEMO_SHORT_ANSWER_QUESTION_ID) {
    const localized = buildDemoShortAnswerQuestion(getUiLocale());
    if (entry.card.text === localized.text && entry.card.shortAnswer === localized.shortAnswer) {
      return entry;
    }
    return {
      ...entry,
      card: {
        ...entry.card,
        text: localized.text,
        shortAnswer: localized.shortAnswer,
      },
    };
  }
  if (entry.card.kind === "question" && entry.id === DEMO_SECOND_QUESTION_ID) {
    const localizedText = buildDemoSecondQuestion(getUiLocale());
    if (entry.card.text === localizedText) return entry;
    return {
      ...entry,
      card: {
        ...entry.card,
        text: localizedText,
      },
    };
  }
  if (entry.card.kind === "question" && entry.id === DEMO_LONG_QUESTION_ID) {
    const localizedText = buildDemoLongQuestionProposal(getUiLocale());
    if (entry.card.text === localizedText) return entry;
    return {
      ...entry,
      card: {
        ...entry.card,
        text: localizedText,
      },
    };
  }
  if (entry.card.kind === "question" && entry.id === DEMO_ANSWERED_LONG_QUESTION_ID) {
    const localizedText = buildDemoAnsweredLongQuestion(getUiLocale()).longQuestion;
    if (entry.card.text === localizedText) return entry;
    return { ...entry, card: { ...entry.card, text: localizedText } };
  }
  if (entry.card.kind === "question" && entry.id === DEMO_ANSWERED_HELD_QUESTION_ID) {
    const localizedText = buildDemoAnsweredLongQuestion(getUiLocale()).heldQuestion;
    if (entry.card.text === localizedText) return entry;
    return { ...entry, card: { ...entry.card, text: localizedText } };
  }
  if (entry.card.kind !== "task_ready") return entry;
  const verdict = entry.card.candidate.reviewVerdict;
  if (!verdict?.mergeNote) return entry;
  const note = localizeNoteText(verdict.mergeNote);
  if (verdict.mergeNote === note) return entry;
  return {
    ...entry,
    card: {
      ...entry.card,
      candidate: {
        ...entry.card.candidate,
        reviewVerdict: { ...verdict, mergeNote: note },
      },
    },
  };
}
const DEMO_API_ERROR = "API Error: 400 The request was rejected.";
const DEMO_REFUSED_MODEL = "Could not start the coordinator: the agent refused the selected model.";
const DEMO_QUOTA_RESET_MS = 60_000;
const DEMO_CHANGES: CoordinatorConfigurationChange[] = [
  { kind: "address", name: "ANTHROPIC_BASE_URL", change: "changed" },
  { kind: "account", name: "ANTHROPIC_AUTH_TOKEN", change: "added" },
  { kind: "proxy", name: "HTTPS_PROXY", change: "removed" },
  { kind: "setting", name: "CLAUDE_CODE_USE_BEDROCK", change: "added" },
  { kind: "setting", name: "PLAIN", change: "changed" },
];
const DEMO_CHANGED = "Coordinator configuration changed. Select the coordinator again to confirm the provider";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SHA_D = "d".repeat(40);
const SHA_E = "e".repeat(40);
const SHA_F = "f".repeat(40);
const SHA_1 = "1".repeat(40);
const SHA_2 = "2".repeat(40);
const SHA_3 = "3".repeat(40);
const SHA_4 = "4".repeat(40);
const SHA_5 = "5".repeat(40);
const SHA_6 = "6".repeat(40);
const SHA_7 = "7".repeat(40);
const SHA_8 = "8".repeat(40);
const SHA_9 = "9".repeat(40);
const SHA_0 = "0".repeat(40);
const SHA_22 = "22".repeat(20);
const SHA_23 = "23".repeat(20);
const SHA_24 = "24".repeat(20);
const SHA_25 = "25".repeat(20);
const SHA_26 = "26".repeat(20);
const SHA_27 = "27".repeat(20);
const SHA_28 = "28".repeat(20);

/** As a terminal gets it: Task #9 shows it without the colour codes. */
const DEMO_COLOURED_CHECK_OUTPUT = [
  "Lookup ordering test failed.",
  "",
  "\u001b[1mtest/records.test.ts:\u001b[22m",
  "\u001b[32m✓\u001b[39m finds a record by its exact ID \u001b[2m[0.41ms]\u001b[22m",
  "\u001b[31m✗\u001b[39m keeps prefix matches in ID order \u001b[2m[1.20ms]\u001b[22m",
  "  \u001b[31merror\u001b[39m: expect(ids[0]).toBe(\u001b[32m\"R-101\"\u001b[39m)",
  "  Received: \u001b[38;5;203m\"R-110\"\u001b[0m",
].join("\n");

/** Forty lines, as an agent that writes a file through the shell sends them. */
const DEMO_LONG_COMMAND = [
  "cat > src/prefix-index.ts <<'EOF'",
  ...Array.from({ length: 36 }, (_, i) => `  add(index, "R-${101 + i}", records[${i}]);`),
  "EOF",
  "bun test test/records.test.ts",
  "git diff --stat",
].join("\n");

const DEMO_ACCEPTANCE_TASKS = [
  { number: 29, title: "Preserve encoded permalinks", featureId: "links", pass: true, landed: true },
  { number: 30, title: "Preserve UTF-8 in CSV exports", featureId: "csv", pass: false, landed: true },
  { number: 31, title: "Preserve titles when saving edits", featureId: "edit", pass: false, landed: false },
] as const;
const ACCEPTANCE_DEMO_DATE = "2026-12-04T09:10:00.000Z";


function makeSeedBoardView(): BoardView {
  return {
    head: SHA_E,
    boardRev: 4,
    trunk: "Manage, search, and export shared project records safely.",
    language: "en",
    branches: [
      { id: "records", name: "Records", summary: "Create, look up, and edit records." },
      { id: "export", name: "Export", summary: "Export filtered views for reporting." },
    ],
    rowSpans: {
      records: [1, 1, 1],
      export: [1, 1, 1],
    },
    graphPlaces: {
      lookup: { col: 0, row: 0 },
      edit: { col: 1, row: 0 },
      csv: { col: 2, row: 0 },
      links: { col: 0, row: 1 },
      "audit-log": { col: 1, row: 1 },
      summary: { col: 2, row: 1 },
    },
    features: [
      {
        id: "lookup",
        title: "Search by record ID",
        shortName: "Record lookup",
        summary: "Find records instantaneously by exact ID or prefix.",
        branchId: "records",
        place: 0,
        paths: ["src/records.ts", "test/records.test.ts"],
        behaviours: [
          { id: "b1", text: "Matches exact record IDs in O(1)", layer: "intent" },
          { id: "b2", text: "Preserves link stability across edits", layer: "verdict" },
        ],
        samples: [
          {
            id: "exact-match",
            text: "Exact record ID returns matching item",
            input: "lookup('rec-42')",
            output: "Record #42",
            layer: "intent",
            place: 0,
            status: "passed_unfalsified",
            reasons: [],
            test: { file: "test/records.test.ts", name: "matches exact record ID" },
            verification: {
              state: "verified",
              source: "revert",
              commit: SHA_E,
              candidateSha: SHA_E,
              workItemId: "task-8",
            },
          },
          {
            id: "prefix-miss",
            text: "Unknown ID returns null without throwing",
            input: "lookup('missing')",
            output: "null",
            layer: "inference",
            place: 1,
            status: "stale",
            reasons: ["feature_code_changed_since_run"],
            test: { file: "test/records.test.ts", name: "returns null for missing ID" },
            verification: {
              state: "changed_since",
              source: "revert",
              commit: SHA_C,
              candidateSha: SHA_C,
              workItemId: "task-8",
              reason: "The feature paths or bound test file changed",
            },
          },
        ],
        status: "stale",
        changedSinceSeen: true,
        active: true,
        activeBy: [{ sessionId: "worker-2", title: "Task #2: Improve the help text" }],
      },
      {
        id: "edit",
        title: "Edit record metadata",
        shortName: "Edit record",
        summary: "Update titles and tags with conflict detection.",
        branchId: "records",
        place: 1,
        paths: ["src/edit.ts"],
        behaviours: [{ id: "b3", text: "Rejects stale revisions", layer: "intent" }],
        samples: [
          {
            id: "save-title",
            text: "Saves trimmed title",
            layer: "intent",
            place: 0,
            status: "passed_unfalsified",
            reasons: [],
            test: { file: "test/edit.test.ts", name: "saves trimmed title" },
          },
          {
            id: "reject-stale-rev",
            text: "Rejects stale revision edits",
            layer: "intent",
            place: 1,
            status: "failed",
            reasons: [],
            test: { file: "test/edit.test.ts", name: "rejects stale revision edits" },
            result: {
              file: "test/edit.test.ts",
              name: "rejects stale revision edits",
              status: "failed",
              failureKind: "assertion",
              message: "Expected status 409, received 200",
              durationMs: 18.4,
            },
          },
          {
            id: "parse-malformed-tags",
            text: "Handles malformed tag list gracefully",
            layer: "intent",
            place: 2,
            status: "failed",
            reasons: [],
            test: { file: "test/edit.test.ts", name: "handles malformed tag list gracefully" },
            result: {
              file: "test/edit.test.ts",
              name: "handles malformed tag list gracefully",
              status: "failed",
              failureKind: "error",
              message: "TypeError: Cannot read properties of undefined (reading 'split')",
              durationMs: 4.1,
            },
          },
        ],
        status: "failed",
        changedSinceSeen: false,
        active: false,
      },
      {
        id: "links",
        title: "Record permalink formatter",
        shortName: "Permalinks",
        summary: "Builds deterministic shareable URLs for records.",
        branchId: "records",
        place: 2,
        paths: ["src/links.ts"],
        behaviours: [{ id: "b5", text: "Preserves canonical record slugs", layer: "fact" }],
        samples: [
          {
            id: "format-permalink",
            text: "Formats canonical permalink for record ID",
            layer: "fact",
            place: 0,
            status: "passed_unfalsified",
            reasons: [],
            test: { file: "test/records.test.ts", name: "formats stable record permalinks" },
            verification: {
              state: "verified",
              source: "revert",
              commit: SHA_E,
              candidateSha: SHA_E,
              workItemId: "task-8",
            },
          },
        ],
        status: "passed_unfalsified",
        changedSinceSeen: false,
        active: false,
      },
      {
        id: "csv",
        title: "CSV export summary",
        shortName: "CSV export",
        summary: "Render summary rows for downstream spreadsheets.",
        branchId: "export",
        place: 0,
        paths: ["src/export.ts"],
        behaviours: [{ id: "b4", text: "Includes lookup URLs in export", layer: "intent" }],
        samples: [
          {
            id: "csv-row",
            text: "Exports valid RFC-4180 rows",
            layer: "hypothesis",
            place: 0,
            status: "untested",
            reasons: ["no_test_bound"],
          },
        ],
        status: "untested",
        changedSinceSeen: false,
        active: false,
      },
      {
        id: "summary",
        title: "Export summary headers",
        shortName: "Export headers",
        summary: "Include header metadata and handle empty exports cleanly.",
        branchId: "export",
        place: 1,
        paths: ["src/export.ts"],
        behaviours: [{ id: "b6", text: "Writes header columns on empty exports", layer: "intent" }],
        samples: [
          {
            id: "header-fields",
            text: "Includes export header metadata",
            layer: "intent",
            place: 0,
            status: "passed_unfalsified",
            reasons: [],
            test: { file: "test/export.test.ts", name: "includes export header metadata" },
            verification: {
              state: "unfalsified",
              source: "revert",
              commit: SHA_C,
              candidateSha: SHA_C,
              reason: "A bound case still passed on the control",
            },
          },
          {
            id: "empty-export",
            text: "Handles empty export cleanly",
            layer: "intent",
            place: 1,
            status: "passed_unfalsified",
            reasons: [],
            test: { file: "test/export.test.ts", name: "handles empty export cleanly" },
            verification: {
              state: "error",
              source: "revert",
              commit: SHA_C,
              candidateSha: SHA_C,
              reason: "The confined control check timed out",
            },
          },
        ],
        status: "passed_unfalsified",
        changedSinceSeen: false,
        active: false,
      },
      {
        id: "audit-log",
        title: "Record export audit trail",
        shortName: "Audit log",
        summary: "Write immutable export audit events verified by behavioural control checks.",
        branchId: "export",
        place: 2,
        paths: ["src/audit.ts", "test/audit.test.ts"],
        behaviours: [{ id: "b7", text: "Appends signed audit entry per export", layer: "verdict" }],
        samples: [
          {
            id: "audit-writes",
            text: "Appends audit event on export completion",
            layer: "intent",
            place: 0,
            status: "passed_verified",
            reasons: [],
            test: { file: "test/audit.test.ts", name: "appends audit event on export completion" },
            verification: {
              state: "verified",
              source: "acceptance",
              isolation: "in-process",
              commit: SHA_E,
              candidateSha: SHA_E,
              workItemId: "task-33",
            },
          },
        ],
        status: "passed_verified",
        changedSinceSeen: false,
        active: false,
      },
    ],
    relations: [
      {
        featureId: "csv",
        reliesOn: "lookup",
        text: "CSV export formats record URLs via record lookup.",
        verified: true,
        evidence: [
          {
            path: "src/export.ts",
            quote: "const link = formatRecordLink(lookupRecord(row.id));",
            found: true,
          },
        ],
      },
    ],
    unlinked: { files: [], commits: [] },
    coverageGap: { count: 1, paths: ["src/cli.ts"] },
    sinceLastSeen: {
      commits: [{ sha: SHA_E, subject: "feat: stabilize record link formatter", files: ["src/records.ts"] }],
      changedFeatureIds: ["lookup"],
      sampleStatusChanges: [
        {
          featureId: "lookup",
          sampleId: "prefix-miss",
          before: "passed_unfalsified",
          now: "stale",
        },
      ],
    },
    lastRun: {
      id: "run-board-1",
      commit: SHA_C,
      startedAt: "2026-12-03T08:58:00.000Z",
      exitCode: 0,
      resultCount: 5,
    },
    runningVerify: {
      id: "verify-demo-1",
      startedAt: "2026-12-03T09:10:00.000Z",
      featureId: "edit",
      sampleId: "save-title",
      head: SHA_E,
      baseSha: SHA_C,
    },
  };
}

/**
 * Seeded Markdown samples for acceptance (33 D5): a review summary that arrives with an
 * HTML-escaped `<id>` and a coordinator table whose cells use `<br>` line breaks.
 */
export const DEMO_REVIEW_SUMMARY_WITH_ID =
  "Adds formatBytes module with negative-input guard and four unit tests; errors name the record as &lt;id&gt;.";

export const DEMO_COORDINATOR_TABLE_MESSAGE = [
  "Here is where the open lookup work stands:",
  "",
  "| Task | Status | Next step |",
  "| --- | --- | --- |",
  "| #28 formatBytes | Ready<br>4 tests missing | Add the missing tests<br>then merge |",
  "| #34 Export checksums | Needs approval | Approve the checksum command<br>(it only reads fixtures) |",
].join("\n");

export function createM8StubRuntime(boardOptions: DemoBoardOptions = {}): M8StubRuntime {
  const agents: CoordinatorAgentInfo[] = [
    {
      id: "claude",
      name: "Claude Code",
      command: "npx",
      modelEnv: "ANTHROPIC_MODEL",
      available: true,
      version: "2.1.330",
      mcpSupported: true,
      autonomousWorkerEligible: true,
    },
    {
      id: "codex",
      name: "Codex",
      command: "npx",
      available: true,
      version: "0.171.0",
      mcpSupported: true,
      autonomousWorkerEligible: true,
    },
    {
      id: "antigravity",
      name: "Antigravity",
      command: "agy",
      available: true,
      version: "1.4.0",
      mcpSupported: true,
      autonomousWorkerEligible: true,
    },
    {
      id: "qwen",
      name: "Qwen Code",
      command: "qwen",
      modelArg: "--model",
      available: true,
      version: "0.9.1",
      mcpSupported: true,
      autonomousWorkerEligible: false,
    },
    {
      id: "kimi",
      name: "Kimi Code",
      command: "kimi",
      available: true,
      version: "1.4.0",
      mcpSupported: true,
      autonomousWorkerEligible: false,
    },
    {
      id: "opencode",
      name: "OpenCode",
      command: "opencode",
      available: true,
      version: "1.15.5",
      mcpSupported: false,
      autonomousWorkerEligible: false,
      notes: "MCP disabled in stub fixture to demonstrate compatibility checks.",
    },
    {
      id: "cursor",
      name: "Cursor CLI",
      command: "agent",
      available: false,
      reason: "CLI 'agent' not found on PATH",
      mcpSupported: true,
      autonomousWorkerEligible: false,
    },
  ];

  let profiles: (Profile | PublicProfile)[] = [
    { id: "default:claude", name: "Claude Code · default", agentId: "claude", env: [] },
    { id: "default:codex", name: "Codex · default", agentId: "codex", env: [] },
    { id: "default:antigravity", name: "Antigravity · default", agentId: "antigravity", env: [] },
    { id: "prof:ag-work", name: "Antigravity · Work", agentId: "antigravity", env: [], ownSignIn: true, signedIn: true },
    { id: "prof:ag-personal", name: "Antigravity · Personal", agentId: "antigravity", env: [], ownSignIn: true, signedIn: false },
    { id: "default:qwen", name: "Qwen Code · default", agentId: "qwen", env: [] },
    { id: "default:kimi", name: "Kimi Code · default", agentId: "kimi", env: [] },
    { id: "default:opencode", name: "OpenCode · default", agentId: "opencode", env: [] },
    { id: "default:cursor", name: "Cursor CLI · default", agentId: "cursor", env: [] },
    {
      id: "prof:deepseek",
      name: "Claude Code · DeepSeek",
      agentId: "claude",
      model: "deepseek-chat",
      env: [
        { key: "ANTHROPIC_BASE_URL", value: "https://api.deepseek.com/anthropic", secret: false },
        { key: "ANTHROPIC_AUTH_TOKEN", value: "••••", secret: true, hasValue: true },
      ],
    },
  ];

  const seedCheckedAt = new Date().toISOString();
  const profileChecks = new Map<string, ProfileCheckResult>([
    [
      "default:claude",
      profileCheckResultSchema.parse({
        profileId: "default:claude",
        auth: "authenticated",
        mcp: true,
        models: [
          { id: "claude-opus-4-6", name: "Claude Opus 4.6" },
          { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" },
          { id: "claude-haiku-4-5", name: "Claude Haiku 4.5" },
        ],
        currentModel: "claude-sonnet-4-6",
        checkedAt: seedCheckedAt,
      }),
    ],
    [
      "default:codex",
      profileCheckResultSchema.parse({
        profileId: "default:codex",
        auth: "authenticated",
        mcp: true,
        models: [
          { id: "gpt-5.4", name: "GPT-5.4" },
          { id: "gpt-5.4-mini", name: "GPT-5.4 Mini" },
        ],
        currentModel: "gpt-5.4",
        checkedAt: seedCheckedAt,
      }),
    ],
    [
      "default:antigravity",
      profileCheckResultSchema.parse({
        profileId: "default:antigravity",
        auth: "authenticated",
        mcp: true,
        models: [
          { id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
          { id: "gemini-4-neon-high", name: "Gemini Neon (High)" },
          { id: "gemini-4-carbon-medium", name: "Gemini Carbon (Medium)" },
        ],
        currentModel: "gemini-4-neon-high",
        checkedAt: seedCheckedAt,
      }),
    ],
    [
      "prof:ag-work",
      profileCheckResultSchema.parse({
        profileId: "prof:ag-work",
        auth: "authenticated",
        mcp: true,
        models: [
          { id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
          { id: "gemini-4-neon-high", name: "Gemini Neon (High)" },
          { id: "gemini-4-carbon-medium", name: "Gemini Carbon (Medium)" },
        ],
        currentModel: "gemini-4-neon-high",
        checkedAt: seedCheckedAt,
      }),
    ],
    [
      "prof:deepseek",
      profileCheckResultSchema.parse({
        profileId: "prof:deepseek",
        auth: "not_required",
        mcp: true,
        models: [
          { id: "deepseek-chat", name: "DeepSeek Chat" },
          { id: "deepseek-reasoner", name: "DeepSeek Reasoner" },
        ],
        currentModel: "deepseek-chat",
        checkedAt: seedCheckedAt,
      }),
    ],
    [
      "default:qwen",
      profileCheckResultSchema.parse({
        profileId: "default:qwen",
        auth: "unauthenticated",
        loginHint: "qwen auth login",
        mcp: true,
        checkedAt: seedCheckedAt,
      }),
    ],
    [
      "default:kimi",
      profileCheckResultSchema.parse({
        profileId: "default:kimi",
        auth: "unknown",
        mcp: true,
        checkedAt: seedCheckedAt,
      }),
    ],
    [
      "default:opencode",
      profileCheckResultSchema.parse({
        profileId: "default:opencode",
        auth: "authenticated",
        mcp: false,
        checkedAt: seedCheckedAt,
      }),
    ],
  ]);

  /** Checks that failed. A check removes its entry unless it fails again. */
  const failedChecks = new Map<string, ProfileCheckResult>(
    boardOptions.agents !== "unchecked" ? [] : ([
      ["default:claude", "Could not complete the isolated profile check"],
      ["default:opencode", "Profile check timed out"],
    ] as const).map(([profileId, error]) =>
      [profileId, { profileId, auth: "unknown", mcp: false, checkedAt: seedCheckedAt, error }]),
  );
  let kimiAnswers = boardOptions.agents !== "unchecked";
  if (!kimiAnswers) profileChecks.delete("default:kimi");
  const listedChecks = () => [...new Map([...profileChecks, ...failedChecks]).values()];

  /** Antigravity account sign-in demo state (kept in one place for clean merges). */
  const workingAccountIds = new Set<string>(["prof:ag-work"]);
  const accountSignIns = new Map<string, { state: ProfileSignIn; linkState?: string }>();
  let signInSeq = 0;

  function demoSignInUuid(): string {
    signInSeq += 1;
    const hex = signInSeq.toString(16).padStart(12, "0");
    return `00000000-0000-4000-8000-${hex}`;
  }

  function requireOwnSignInProfile(profileId: string): Profile | PublicProfile {
    const profile = profiles.find(item => item.id === profileId);
    if (!profile) throw new ApiClientError(404, `Unknown profile ${profileId}`);
    if (!profile.ownSignIn) {
      throw new ApiClientError(409, "This profile uses the sign-in of this computer", "sign_in_unsupported");
    }
    return profile;
  }

  function assertSignedInIfAccount(profileId: string | undefined): void {
    if (!profileId) return;
    const profile = profiles.find(item => item.id === profileId);
    if (profile?.ownSignIn && !profile.signedIn) {
      throw new ApiClientError(409, "Sign in to this account before selecting it", "not_signed_in");
    }
  }

  function extractDemoSignInCode(linkState: string, rawInput: string): string | null {
    const trimmed = rawInput.trim();
    if (!trimmed || /[\r\n]/.test(trimmed)) return null;
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        if (
          parsed.origin !== "https://antigravity.google" ||
          parsed.pathname !== "/oauth-callback" ||
          parsed.searchParams.get("state") !== linkState
        ) {
          return null;
        }
        const code = parsed.searchParams.get("code")?.trim();
        return code || null;
      } catch {
        return null;
      }
    }
    if (/\s/.test(trimmed)) return null;
    return trimmed;
  }

  function resolveDemoSignInState(profileId: string): ProfileSignIn {
    const entry = accountSignIns.get(profileId);
    if (!entry) return { state: "idle" };
    if (
      (entry.state.state === "starting" ||
        entry.state.state === "waiting" ||
        entry.state.state === "verifying") &&
      Date.now() >= Date.parse(entry.state.expiresAt)
    ) {
      const expired: ProfileSignIn = {
        state: "failed",
        signInId: entry.state.signInId,
        reason: "expired",
        error: "The sign-in expired. Start it again.",
      };
      accountSignIns.set(profileId, { state: expired });
      return expired;
    }
    return entry.state;
  }

  let appAgentSettingsRevision = 1;
  let appAgentSettings: AgentSettings = agentSettingsSchema.parse({
    orchestration: {
      coordinator: { profileId: "default:claude", model: "claude-opus-4-6" },
      workers: [{ profileId: "default:codex", model: "gpt-5.4" }],
    },
  });

  const projects: Project[] = [
    {
      id: "records",
      name: "Records App",
      path: "/workspace/records",
      addedAt: "2026-12-03T08:50:00.000Z",
    },
    {
      id: "empty-repo",
      name: "New Project (Empty)",
      path: "/workspace/empty-repo",
      addedAt: "2026-12-03T09:00:00.000Z",
    },
  ];

  const projectRevisions = new Map<string, number>([
    ["records", 37],
    ["empty-repo", 1],
  ]);

  const settingsByProject = new Map<string, ProjectSettings>([
    [
      "records",
      projectSettingsSchema.parse({
        projectId: "records",
        coordinatorProfileId: "default:claude",
        agents: {
          orchestration: {
            coordinator: { profileId: "default:claude", model: "claude-opus-4-6" },
            workers: [{ profileId: "default:codex", model: "gpt-5.4" }],
          },
        },
        instructions: "Keep record links stable.\nAdd targeted tests for any lookup change.",
        decisions: "Keep lookup on the existing page.\nAvoid changing public URL slugs.",
        maxConcurrentTasks: 2,
        workerAutonomy: "ask",
        autoFalsify: true,
        acceptance: {
          image: "oven/bun:1",
          setupCommands: ["bun install --frozen-lockfile"],
          network: "bridge",
          cacheMounts: [{ hostPath: "/workspace/cache/bun", containerPath: "/cache/bun" }],
        },
      }),
    ],
    [
      "empty-repo",
      projectSettingsSchema.parse({
        projectId: "empty-repo",
        coordinatorProfileId: boardOptions.draft || boardOptions.empty ? "default:claude" : null,
        ...(boardOptions.draft || boardOptions.empty
          ? {
              agents: {
                orchestration: {
                  coordinator: { profileId: "default:claude", model: "claude-opus-4-6" },
                  workers: [{ profileId: "default:codex", model: "gpt-5.4" }],
                },
              },
            }
          : {}),
        instructions: "",
        decisions: "",
        maxConcurrentTasks: 2,
        workerAutonomy: "autonomous",
      }),
    ],
  ]);

  const emptyCoordinator: ProjectCoordinator | null =
    boardOptions.draft === "running"
      ? {
          profileId: "default:claude",
          model: "claude-opus-4-6",
          sessionId: "coordinator-empty",
          status: "running",
          activeTurnId: "turn-draft-demo",
          activity: {
            kind: "tool",
            toolKind: "search",
            turnStartedAt: "2026-12-03T09:04:42.000Z",
            lastStep: { kind: "looked", at: "2026-12-03T09:04:57.000Z" },
          },
        }
      : boardOptions.draft === "stopped"
        ? {
            profileId: "default:claude",
            model: "claude-opus-4-6",
            sessionId: null,
            status: "closed",
            detail: "Your next message starts the coordinator.",
          }
        : boardOptions.empty
          ? boardOptions.empty === "working"
            ? {
                profileId: "default:claude",
                model: "claude-opus-4-6",
                sessionId: "coordinator-empty",
                status: "running",
                activeTurnId: "turn-empty-1",
                activity: { kind: "thinking" },
              }
            : boardOptions.empty === "error"
              ? {
                  profileId: "default:claude",
                  model: "claude-opus-4-6",
                  sessionId: null,
                  status: "error",
                  detail: DEMO_REFUSED_MODEL,
                }
              : {
                  profileId: "default:claude",
                  model: "claude-opus-4-6",
                  sessionId: "coordinator-empty",
                  status: "idle",
                }
          : null;

  const conversationsByProject = new Map<string, ProjectConversation>([
    [
      "records",
      projectConversationSchema.parse({
        projectId: "records",
        coordinator: {
          profileId: "default:claude",
          model: "claude-opus-4-6",
          sessionId: "coordinator-1",
          status: "running",
          activeTurnId: "turn-demo-1",
          activity: { kind: "tool", toolKind: "search" },
        },
        acceptanceChecks: [
          {
            packageId: "acc-baseline-demo",
            phase: "baseline",
            since: ACCEPTANCE_DEMO_DATE,
          },
        ],
      }),
    ],
    [
      "empty-repo",
      projectConversationSchema.parse({
        projectId: "empty-repo",
        coordinator: emptyCoordinator,
        ...(boardOptions.empty === "error" ? { waitingMessageIds: ["empty-msg-1"] } : {}),
      }),
    ],
  ]);

  const seedWorkItems: WorkItem[] = [
    {
      id: "task-1",
      projectId: "records",
      number: 1,
      title: "Search by record ID",
      brief: "Implement exact record ID matching in src/records.ts and verify lookup tests pass.",
      profileId: "default:codex",
      model: "gpt-5.4",
      branch: "ygg/task-1",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "ready",
      detail:
        "The checkout has local changes in src/records.ts. Commit or move these changes, then click Merge again.",
      landRefusal: {
        candidateSha: SHA_D,
        kind: "local_changes",
        paths: ["src/records.ts"],
        more: 0,
        hasTracked: true,
        reason:
          "The checkout has local changes in src/records.ts. Commit or move these changes, then click Merge again.",
        at: "2026-12-03T09:08:30.000Z",
      },
      sessionId: "worker-1",
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
      worktreeId: "tree-1",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_D,
      ...(boardOptions.commit === "legacy"
        ? {}
        : {
            commit: {
              subject: "fix: match exact record IDs in lookup",
              body: "Preserve exact match ordering before falling back to prefix scans.",
              author:
                boardOptions.commit === "fallback" || boardOptions.commit === "both"
                  ? { name: "Yggdrasill", email: "ygg@localhost" }
                  : { name: "Lin Chen", email: "lin@records.dev" },
              committer:
                boardOptions.commit === "fallback" || boardOptions.commit === "both"
                  ? { name: "Yggdrasill", email: "ygg@localhost" }
                  : { name: "Lin Chen", email: "lin@records.dev" },
              identityFallback:
                boardOptions.commit === "fallback" || boardOptions.commit === "both",
              signingRequested:
                boardOptions.commit === "signing" || boardOptions.commit === "both",
            },
          }),
      diffStat: " src/records.ts | 11 +++++++++--\n test/records.test.ts | 8 ++++++++\n 2 files changed, 17 insertions(+), 2 deletions(-)",
      checks: {
        outcome: "passed",
        candidateSha: SHA_D,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:04:00.000Z",
        setup: {
          outcome: "passed",
          command: "bun install --frozen-lockfile --ignore-scripts",
          durationMs: 1420,
          exitCode: 0,
        },
      },
      baseBehindBy: 2,
      personInstructionCount: 2,
    },
    {
      id: "task-2",
      projectId: "records",
      number: 2,
      title: "Improve the help text",
      brief: "Clarify CLI and lookup help copy and include keyboard shortcut hints.",
      profileId: "default:claude",
      model: "claude-sonnet-4-6",
      branch: "ygg/task-2",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "working",
      sessionId: "worker-2",
      effectiveMode: { id: "default", name: "Manual" },
      worktreeId: "tree-2",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
    },
    {
      id: "task-3",
      projectId: "records",
      number: 3,
      title: "Add a migration",
      brief: "Add index migration for record ID lookups and run the migration verification script.",
      profileId: "default:codex",
      branch: "ygg/task-3",
      targetBranch: "main",
      featureIds: ["lookup", "links"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "waiting",
      sessionId: "worker-3",
      worktreeId: "tree-3",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
      wait: {
        reason: "approval",
        detail: "Permission to run the migration check",
        owner: { kind: "user" },
        since: "2026-12-03T09:00:00.000Z",
        nextCheckAt: "2026-12-03T09:05:00.000Z",
      },
    },
    {
      id: "task-4",
      projectId: "records",
      number: 4,
      title: "Choose the default column",
      brief: "Confirm default sort column for lookup results.",
      profileId: "default:codex",
      branch: "ygg/task-4",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "waiting",
      sessionId: "worker-4",
      worktreeId: "tree-4",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
      wait: {
        reason: "input",
        detail: "Which column should be the default?",
        owner: { kind: "user" },
        since: "2026-12-03T09:00:00.000Z",
        nextCheckAt: "2026-12-03T09:05:00.000Z",
      },
    },
    {
      id: "task-5",
      projectId: "records",
      number: 5,
      title: "Document record ID lookup",
      brief: "Document the lookup behavior once Task #1 merges.",
      profileId: "default:codex",
      branch: "ygg/task-5",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: ["task-1"],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "waiting",
      wait: {
        reason: "dependency",
        detail: "Wait for Task #1 to merge",
        owner: { kind: "work_item", workItemId: "task-1" },
        since: "2026-12-03T09:00:00.000Z",
        nextCheckAt: "2026-12-03T09:05:00.000Z",
      },
    },
    {
      id: "task-6",
      projectId: "records",
      number: 6,
      title: "Update the fixture",
      brief: "Refresh test fixture records to include the new short code field.",
      profileId: "default:codex",
      branch: "ygg/task-6",
      targetBranch: "main",
      featureIds: ["lookup", "summary"],
      dependsOn: [],
      overlappingWorkItemIds: ["task-2"],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "queued",
    },
    {
      id: "task-7",
      projectId: "records",
      number: 7,
      title: "Clarify the empty state",
      brief: "Show actionable guidance when a project has no records yet.",
      profileId: "default:codex",
      branch: "ygg/task-7",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "landing",
      sessionId: "worker-7",
      worktreeId: "tree-7",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_F,
      diffStat: " src/records.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
      checks: {
        outcome: "unavailable",
        candidateSha: SHA_F,
      },
    },
    {
      id: "task-8",
      projectId: "records",
      number: 8,
      title: "Add record links",
      brief: "Generate canonical URLs for record search results.",
      profileId: "default:codex",
      model: "gpt-5.4",
      branch: "ygg/task-8",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "landed",
      sessionId: "worker-8",
      worktreeId: "tree-8",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_E,
      diffStat: " src/records.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
      checks: {
        outcome: "partial",
        candidateSha: SHA_E,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:00:00.000Z",
        counts: {
          passed: 31,
          failed: 0,
          skipped: 2,
        },
        setup: {
          outcome: "passed",
          command: "bun install --frozen-lockfile --ignore-scripts",
          durationMs: 910,
          exitCode: 0,
        },
      },
      hostCheck: {
        boundary: "host",
        outcome: "passed",
        candidateSha: SHA_E,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:04:00.000Z",
        counts: {
          passed: 33,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "passed",
          command: "bun install --frozen-lockfile --ignore-scripts",
          durationMs: 1020,
          exitCode: 0,
        },
      },
      landedAt: "2026-12-03T09:05:00.000Z",
    },
    {
      id: "task-9",
      projectId: "records",
      number: 9,
      title: "Try indexed search",
      brief: "Prototype in-memory prefix index for fast record search.",
      profileId: "default:codex",
      model: "gpt-5.4-mini",
      branch: "ygg/task-9",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "failed",
      sessionId: "worker-9",
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
      worktreeId: "tree-9",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_B,
      diffStat: " src/records.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
      checks: {
        outcome: "failed",
        candidateSha: SHA_B,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 1,
        finishedAt: "2026-12-03T09:00:00.000Z",
        detail: DEMO_COLOURED_CHECK_OUTPUT,
        failureKind: "tests",
        counts: {
          passed: 31,
          failed: 1,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
      detail: "Integration checks failed.",
    },
    {
      id: "task-10",
      projectId: "records",
      number: 10,
      title: "Add a sort option",
      brief: "Support ascending and descending sort flags in record lookup.",
      profileId: "default:antigravity",
      model: "gemini-4-neon-high",
      branch: "ygg/task-10",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "interrupted",
      sessionId: "worker-10",
      effectiveMode: {
        id: "--dangerously-skip-permissions",
        name: "Autonomous (Antigravity)",
      },
      worktreeId: "tree-10",
      baseSha: SHA_A,
      candidateSha: SHA_4,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
      detail: "Worker turn interrupted by a server restart",
      checks: {
        outcome: "unavailable",
        candidateSha: SHA_4,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        detail: "Checks did not run before the server restarted.",
        finishedAt: "2026-12-03T09:05:00.000Z",
      },
    },
    {
      id: "task-11",
      projectId: "records",
      number: 11,
      title: "Add a quick filter",
      brief: "Filter records by status badge.",
      profileId: "default:codex",
      branch: "ygg/task-11",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "cancelled",
      sessionId: "worker-11",
      worktreeId: "tree-11",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
    },
    {
      id: "task-12",
      projectId: "records",
      number: 12,
      title: "Try a new layout",
      brief: "Experimental compact table view.",
      profileId: "default:codex",
      branch: "ygg/task-12",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:00:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "discarded",
      sessionId: "worker-12",
      worktreeId: "tree-12",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:00:00.000Z",
    },
    {
      id: "task-13",
      projectId: "records",
      number: 13,
      title: "Add CSV export summary",
      brief: "Generate CSV summary footer row in src/export.ts.",
      profileId: "default:codex",
      branch: "ygg/task-13",
      targetBranch: "main",
      featureIds: ["csv"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:02:00.000Z",
      updatedAt: "2026-12-03T09:06:00.000Z",
      state: "ready",
      sessionId: "worker-13",
      worktreeId: "tree-13",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:06:00.000Z",
      tipSha: SHA_1,
      targetSha: SHA_E,
      candidateSha: SHA_2,
      diffStat: " src/export.ts | 14 +++++++++++++-\n 1 file changed, 13 insertions(+), 1 deletion(-)",
      checks: {
        outcome: "unavailable",
        candidateSha: SHA_2,
      },
    },
    {
      id: "task-14",
      projectId: "records",
      number: 14,
      title: "Add keyboard navigation",
      brief: "Implement and verify: Add keyboard navigation",
      profileId: "default:codex",
      branch: "ygg/task-14",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:02:00.000Z",
      updatedAt: "2026-12-03T09:05:00.000Z",
      state: "ready",
      sessionId: "worker-14",
      effectiveMode: { id: "default", name: "Manual" },
      worktreeId: "tree-14",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:05:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_4,
      commit: {
        subject: "feat: add keyboard navigation for record lookup",
        author: { name: "Lin Chen", email: "lin@records.dev" },
        committer: { name: "Lin Chen", email: "lin@records.dev" },
        identityFallback: false,
        signingRequested: false,
      },
      diffStat:
        " src/records.ts | 5 +++++\n test/records.test.ts | 5 +++++\n 2 files changed, 10 insertions(+)",
      diffFlags: {
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "partial",
        candidateSha: SHA_4,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:05:00.000Z",
        counts: {
          passed: 33,
          failed: 0,
          skipped: 2,
        },
        setup: {
          outcome: "passed",
          command: "bun install --frozen-lockfile --ignore-scripts",
          durationMs: 850,
          exitCode: 0,
        },
      },
    },
    {
      id: "task-15",
      projectId: "records",
      number: 15,
      title: "Verify sandboxed runner",
      brief: "Add Seatbelt confinement checks for integration worktrees.",
      profileId: "default:claude",
      branch: "ygg/task-15",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:04:00.000Z",
      updatedAt: "2026-12-03T09:06:00.000Z",
      state: "ready",
      sessionId: "worker-15",
      effectiveMode: { id: "default", name: "Manual" },
      worktreeId: "tree-15",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:06:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_5,
      diffStat:
        " src/records.ts | 8 ++++++++\n test/records.test.ts | 6 ++++++\n 2 files changed, 14 insertions(+)",
      diffFlags: {
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "partial",
        candidateSha: SHA_5,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:06:00.000Z",
        counts: {
          passed: 33,
          failed: 0,
          skipped: 3,
        },
        setup: {
          outcome: "passed",
          command: "bun install --frozen-lockfile --ignore-scripts",
          durationMs: 1180,
          exitCode: 0,
        },
      },
      hostCheckRunning: true,
    },
    {
      id: "task-16",
      projectId: "records",
      number: 16,
      title: "Add strict path validation",
      brief: "Validate canonical repo paths with realpath before file access.",
      profileId: "default:codex",
      branch: "ygg/task-16",
      targetBranch: "main",
      featureIds: ["edit"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:04:30.000Z",
      updatedAt: "2026-12-03T09:07:00.000Z",
      state: "ready",
      sessionId: "worker-16",
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
      worktreeId: "tree-16",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:07:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_6,
      commit: {
        subject: "fix: validate canonical repo paths with realpath",
        body: "Reject symlinks that escape the repository root before reading files.",
        author: { name: "Yggdrasill", email: "ygg@localhost" },
        committer: { name: "Yggdrasill", email: "ygg@localhost" },
        identityFallback: true,
        signingRequested: true,
      },
      diffStat:
        " src/edit.ts | 12 ++++++++++++\n test/edit.test.ts | 9 +++++++++\n 2 files changed, 21 insertions(+)",
      diffFlags: {
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "partial",
        candidateSha: SHA_6,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:06:30.000Z",
        counts: {
          passed: 34,
          failed: 0,
          skipped: 2,
        },
        setup: {
          outcome: "passed",
          command: "bun install --frozen-lockfile --ignore-scripts",
          durationMs: 920,
          exitCode: 0,
        },
      },
      hostCheck: {
        boundary: "host",
        outcome: "passed",
        candidateSha: SHA_6,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:07:00.000Z",
        counts: {
          passed: 36,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "passed",
          command: "bun install --frozen-lockfile --ignore-scripts",
          durationMs: 1120,
          exitCode: 0,
        },
      },
    },
    {
      id: "task-17",
      projectId: "records",
      number: 17,
      title: "Isolate temp workspace",
      brief: "Run host check in an isolated disposable scratch directory.",
      profileId: "default:claude",
      branch: "ygg/task-17",
      targetBranch: "main",
      featureIds: ["edit"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:05:00.000Z",
      updatedAt: "2026-12-03T09:08:00.000Z",
      state: "ready",
      sessionId: "worker-17",
      effectiveMode: { id: "default", name: "Manual" },
      worktreeId: "tree-17",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:08:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_7,
      diffStat:
        " src/edit.ts | 7 +++++++\n test/edit.test.ts | 5 +++++\n 2 files changed, 12 insertions(+)",
      diffFlags: {
        testsChanged: true,
        testEntryPointsChanged: true,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "partial",
        candidateSha: SHA_7,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:07:15.000Z",
        counts: {
          passed: 32,
          failed: 0,
          skipped: 4,
        },
        setup: {
          outcome: "skipped",
        },
      },
      hostCheck: {
        boundary: "host",
        outcome: "failed",
        candidateSha: SHA_7,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 1,
        finishedAt: "2026-12-03T09:08:00.000Z",
        failureKind: "tests",
        detail:
          "The host check reported 1 failing test case. The Task is still ready and the candidate is awaiting merge. Review the failures and send the Task a follow-up with what needs fixing. Run the host check again if the failure was temporary.",
        counts: {
          passed: 35,
          failed: 1,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
    },
    {
      id: "task-18",
      projectId: "records",
      number: 18,
      title: "Tighten record ID validation",
      brief: "Reject whitespace-only record IDs and update existing lookup tests.",
      profileId: "default:codex",
      branch: "ygg/task-18",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:08:30.000Z",
      updatedAt: "2026-12-03T09:09:00.000Z",
      state: "ready",
      sessionId: "worker-18",
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
      worktreeId: "tree-18",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:09:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_8,
      diffStat:
        " src/records.ts | 6 +++++-\n test/records.test.ts | 4 ++--\n 2 files changed, 7 insertions(+), 3 deletions(-)",
      diffFlags: {
        testsChanged: true,
        existingTestsModified: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "passed",
        candidateSha: SHA_8,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:09:00.000Z",
        counts: {
          passed: 35,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
    },
    {
      id: "task-19",
      projectId: "records",
      number: 19,
      title: "Add empty-query lookup tests",
      brief: "Add dedicated regression tests for empty and unicode record ID queries.",
      profileId: "default:claude",
      branch: "ygg/task-19",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:08:45.000Z",
      updatedAt: "2026-12-03T09:09:15.000Z",
      state: "ready",
      sessionId: "worker-19",
      effectiveMode: { id: "default", name: "Manual" },
      worktreeId: "tree-19",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:09:15.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_9,
      diffStat:
        " src/records.ts | 4 ++++\n test/records-empty.test.ts | 18 ++++++++++++++++++\n 2 files changed, 22 insertions(+)",
      diffFlags: {
        testsChanged: true,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "passed",
        candidateSha: SHA_9,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:09:15.000Z",
        counts: {
          passed: 38,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
    },
    {
      id: "task-20",
      projectId: "records",
      number: 20,
      title: "Merge tag filter helpers",
      brief: "Consolidate tag filter helpers across lookup and export modules.",
      profileId: "default:codex",
      branch: "ygg/task-20",
      targetBranch: "main",
      featureIds: ["lookup", "csv"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:09:00.000Z",
      updatedAt: "2026-12-03T09:09:30.000Z",
      state: "failed",
      sessionId: "worker-20",
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
      worktreeId: "tree-20",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:09:30.000Z",
      tipSha: SHA_0,
      detail: "Conflict markers were left in 2 files.",
    },
    {
      id: "task-21",
      projectId: "records",
      number: 21,
      title: "Persist quick filter selection",
      brief: "Remember the active quick filter in local preferences once Task #11 merges.",
      profileId: "default:codex",
      branch: "ygg/task-21",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: ["task-11"],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:09:10.000Z",
      updatedAt: "2026-12-03T09:09:40.000Z",
      state: "waiting",
      wait: {
        reason: "dependency",
        detail: "Prerequisite #11 was cancelled.",
        owner: { kind: "work_item", workItemId: "task-11" },
        since: "2026-12-03T09:09:40.000Z",
        nextCheckAt: "2026-12-03T09:14:40.000Z",
        blocker: {
          workItemId: "task-11",
          taskNumber: 11,
          state: "cancelled",
        },
      },
    },
    {
      id: "task-22",
      projectId: "records",
      number: 22,
      title: "Harden permalink normalization",
      brief: "Normalize record slugs and verify revert falsification covers both lookup and permalink cases.",
      profileId: "default:codex",
      branch: "ygg/task-22",
      targetBranch: "main",
      featureIds: ["links"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:09:20.000Z",
      updatedAt: "2026-12-03T09:10:00.000Z",
      state: "ready",
      sessionId: "worker-22",
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
      worktreeId: "tree-22",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:10:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_22,
      diffStat:
        " src/links.ts | 12 ++++++++++--\n test/records.test.ts | 9 +++++++++\n 2 files changed, 19 insertions(+), 2 deletions(-)",
      diffFlags: {
        testsChanged: true,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "passed",
        candidateSha: SHA_22,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:09:50.000Z",
        counts: {
          passed: 40,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
      falsification: {
        outcome: "completed",
        counts: {
          falsified: 2,
          unfalsified: 1,
          error: 0,
          missing: 0,
        },
        finishedAt: "2026-12-03T09:10:00.000Z",
        cases: [
          {
            file: "test/records.test.ts",
            name: "formats stable record permalinks",
            verdict: "falsified",
          },
          {
            file: "test/records.test.ts",
            name: "normalizes uppercase record slugs",
            verdict: "falsified",
          },
          {
            file: "test/records.test.ts",
            name: "handles trailing slash aliases",
            verdict: "unfalsified",
          },
        ],
      },
    },
    {
      id: "task-23",
      projectId: "records",
      number: 23,
      title: "Update test runner config",
      brief: "Adjust runner setup and confirm integration check reports declined falsification cleanly.",
      profileId: "default:claude",
      branch: "ygg/task-23",
      targetBranch: "main",
      featureIds: ["edit"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-03T09:09:30.000Z",
      updatedAt: "2026-12-03T09:10:15.000Z",
      state: "ready",
      sessionId: "worker-23",
      effectiveMode: { id: "bypassPermissions", name: "Bypass permissions" },
      worktreeId: "tree-23",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-03T09:10:15.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_23,
      diffStat:
        " src/edit.ts | 4 ++--\n package.json | 2 +-\n 2 files changed, 3 insertions(+), 3 deletions(-)",
      diffFlags: {
        testsChanged: false,
        existingTestsModified: false,
        testEntryPointsChanged: true,
        dependencyFilesChanged: true,
      },
      checks: {
        outcome: "passed",
        candidateSha: SHA_23,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-03T09:10:05.000Z",
        counts: {
          passed: 40,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "passed",
          command: "bun install --frozen-lockfile --ignore-scripts",
          durationMs: 740,
          exitCode: 0,
        },
      },
      falsification: {
        outcome: "declined",
        reason: "The candidate changes test entry points or runner configuration",
        counts: {
          falsified: 0,
          unfalsified: 0,
          error: 0,
          missing: 0,
        },
        finishedAt: "2026-12-03T09:10:15.000Z",
        cases: [],
      },
    },
    {
      id: "task-24",
      projectId: "records",
      number: 24,
      title: "Add prefix fallback to lookup",
      brief: "Fall back to unique prefix matches when an exact record ID is not found.",
      profileId: "default:claude",
      model: "claude-opus-4-6",
      branch: "ygg/task-24",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T09:00:00.000Z",
      updatedAt: "2026-12-04T09:01:00.000Z",
      state: "reviewing",
      blockedBy: { kind: "coordinator_approval", cardId: "approval-review-24" },
      sessionId: "worker-24",
      effectiveMode: { id: "agent-full-access", name: "Full access" },
      worktreeId: "tree-24",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-04T09:01:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_24,
      diffStat:
        " src/records.ts | 14 +++++++++++++-\n test/records.test.ts | 10 ++++++++++\n 2 files changed, 23 insertions(+), 1 deletion(-)",
      diffFlags: {
        testsChanged: true,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "passed",
        candidateSha: SHA_24,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-04T09:00:55.000Z",
        counts: {
          passed: 42,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
    },
    {
      id: "task-25",
      projectId: "records",
      number: 25,
      title: "Trim record search input",
      brief: "Ignore leading and trailing spaces in exact record ID lookup.",
      profileId: "default:codex",
      model: "gpt-5.4",
      branch: "ygg/task-25",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T09:01:10.000Z",
      updatedAt: "2026-12-04T09:02:00.000Z",
      state: "ready",
      sessionId: "worker-25",
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
      worktreeId: "tree-25",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-04T09:02:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_25,
      diffStat:
        " src/records.ts | 4 ++--\n test/records.test.ts | 8 ++++++++\n 2 files changed, 10 insertions(+), 2 deletions(-)",
      diffFlags: {
        testsChanged: true,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "passed",
        candidateSha: SHA_25,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-04T09:01:45.000Z",
        counts: {
          passed: 43,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
      reviewVerdict: {
        outcome: "approved",
        summary: "Matches the brief and covers empty-query edge cases without unrelated edits.",
        mergeNote: getDemoMergeNote(),
      },
      reworkCount: 0,
    },
    {
      id: "task-26",
      projectId: "records",
      number: 26,
      title: "Preserve case-insensitive lookup aliases",
      brief: "Support case-insensitive alias matching without changing canonical slugs.",
      profileId: "default:qwen",
      branch: "ygg/task-26",
      targetBranch: "main",
      featureIds: ["links"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T09:02:10.000Z",
      updatedAt: "2026-12-04T09:04:00.000Z",
      state: "ready",
      sessionId: "worker-26",
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
      worktreeId: "tree-26",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-04T09:04:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_26,
      diffStat:
        " src/links.ts | 9 +++++++--\n test/records.test.ts | 6 ++++++\n 2 files changed, 13 insertions(+), 2 deletions(-)",
      diffFlags: {
        testsChanged: true,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "passed",
        candidateSha: SHA_26,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-04T09:03:50.000Z",
        counts: {
          passed: 44,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
      reviewVerdict: {
        outcome: "concern",
        summary: "Rework produced no diff; trailing whitespace alias normalization still needs a test.",
      },
      reworkCount: 2,
    },
    {
      id: "task-27",
      projectId: "records",
      number: 27,
      title: "Format CSV timestamp headers",
      brief: "Include ISO timestamps in CSV export headers.",
      profileId: "default:claude",
      model: "claude-sonnet-4-6",
      branch: "ygg/task-27",
      targetBranch: "main",
      featureIds: ["summary"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T09:04:10.000Z",
      updatedAt: "2026-12-04T09:05:00.000Z",
      state: "ready",
      sessionId: "worker-27",
      effectiveMode: { id: "default", name: "Manual" },
      worktreeId: "tree-27",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-04T09:05:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_27,
      diffStat:
        " src/export.ts | 6 +++++-\n test/export.test.ts | 5 +++++\n 2 files changed, 10 insertions(+), 1 deletion(-)",
      diffFlags: {
        testsChanged: true,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "passed",
        candidateSha: SHA_27,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-04T09:04:50.000Z",
        counts: {
          passed: 45,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
      reviewVerdict: {
        outcome: "not_reviewed",
        summary: "Coordinator session ended before returning a verdict.",
      },
    },
    {
      id: "task-28",
      projectId: "records",
      number: 28,
      title: "Add formatBytes helper",
      brief: "Add a new formatBytes module with unit tests covering zero, KiB, MiB, and negative inputs.",
      profileId: "default:codex",
      model: "gpt-5.4",
      branch: "ygg/task-28",
      targetBranch: "main",
      featureIds: ["summary"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T09:06:10.000Z",
      updatedAt: "2026-12-04T09:07:00.000Z",
      state: "ready",
      sessionId: "worker-28",
      effectiveMode: { id: "workspace-write", name: "Workspace write" },
      worktreeId: "tree-28",
      baseSha: SHA_A,
      lastActivityAt: "2026-12-04T09:07:00.000Z",
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_28,
      diffStat:
        " src/format-bytes.ts | 18 ++++++++++++++++++\n test/format-bytes.test.ts | 24 ++++++++++++++++++++++++\n 2 files changed, 42 insertions(+)",
      diffFlags: {
        testsChanged: true,
        existingTestsModified: false,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
      },
      checks: {
        outcome: "passed",
        candidateSha: SHA_28,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-04T09:06:50.000Z",
        counts: {
          passed: 408,
          failed: 0,
          skipped: 0,
        },
        setup: {
          outcome: "skipped",
        },
      },
      falsification: {
        outcome: "completed",
        counts: {
          falsified: 0,
          unfalsified: 404,
          error: 0,
          missing: 4,
        },
        finishedAt: "2026-12-04T09:07:00.000Z",
        cases: [
          {
            file: "test/format-bytes.test.ts",
            name: "formats zero bytes",
            verdict: "missing",
          },
          {
            file: "test/format-bytes.test.ts",
            name: "formats kilobytes",
            verdict: "missing",
          },
          {
            file: "test/format-bytes.test.ts",
            name: "formats megabytes",
            verdict: "missing",
          },
          {
            file: "test/format-bytes.test.ts",
            name: "rejects negative byte sizes",
            verdict: "missing",
          },
          {
            file: "test/records.test.ts",
            name: "matches exact record ID",
            verdict: "unfalsified",
          },
          {
            file: "test/records.test.ts",
            name: "formats stable record permalinks",
            verdict: "unfalsified",
          },
          {
            file: "test/export.test.ts",
            name: "includes export header metadata",
            verdict: "unfalsified",
          },
          {
            file: "test/edit.test.ts",
            name: "saves edited record title",
            verdict: "unfalsified",
          },
        ],
      },
      reviewVerdict: {
        outcome: "approved",
        summary: DEMO_REVIEW_SUMMARY_WITH_ID,
      },
    },
  ].map(item => workItemSchema.parse(item));

  const demoAcceptanceItems = DEMO_ACCEPTANCE_TASKS.map(({ number, title, featureId, pass, landed }) => {
    const candidateSha = pass ? SHA_E : String(number).repeat(20);
    const report = { outcome: pass ? "pass" : "fail", counts: { pass: pass ? 3 : 1, fail: pass ? 0 : 2, error: 0 } };
    const workerProfileId = number === 29 ? "default:claude" : "default:codex";
    const workerModel = number === 29 ? "claude-sonnet-4-6" : number === 30 ? "gpt-5.4" : "gpt-5.4-mini";
    return workItemSchema.parse({
      id: `task-${number}`, projectId: "records", number, title, brief: title,
      profileId: workerProfileId, model: workerModel, branch: `ygg/task-${number}`, targetBranch: "main",
      featureIds: [featureId], dependsOn: [], overlappingWorkItemIds: [],
      createdAt: ACCEPTANCE_DEMO_DATE, updatedAt: ACCEPTANCE_DEMO_DATE,
      state: landed ? "landed" : "ready", landedAt: landed ? ACCEPTANCE_DEMO_DATE : undefined,
      baseSha: SHA_A, tipSha: SHA_B, targetSha: SHA_C, candidateSha,
      diffStat: "",
      checks: {
        outcome: "passed", candidateSha, command: "bun test", cwd: ".", timeoutSec: 900,
        exitCode: 0, finishedAt: ACCEPTANCE_DEMO_DATE, counts: { passed: 12, failed: 0, skipped: 0 },
      },
      acceptance: {
        packageId: `demo-acceptance-${number}`, version: pass ? 2 : 1, state: "frozen",
        isolation: pass ? "in-process" : "separated",
        base: { outcome: "fail", counts: { pass: 1, fail: 2, error: 0 } },
        patch: report, ...(landed && { merged: report }),
      },
    });
  });
  seedWorkItems.push(...demoAcceptanceItems);
  seedWorkItems.push(
    workItemSchema.parse({
      id: "task-32",
      projectId: "records",
      number: 32,
      title: "Normalize CSV filter query",
      brief: "Normalize case and whitespace in CSV filter expressions",
      profileId: "default:codex",
      model: "gpt-5.4",
      sessionId: "worker-32",
      worktreeId: "tree-32",
      branch: "ygg/task-32",
      targetBranch: "main",
      featureIds: ["edit"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T09:02:00.000Z",
      updatedAt: "2026-12-04T09:09:00.000Z",
      lastActivityAt: "2026-12-04T09:09:00.000Z",
      state: "working",
      phase: "repairing",
    }),
    workItemSchema.parse({
      id: "task-33",
      projectId: "records",
      number: 33,
      title: "Record export audit trail",
      brief: "Emit audit events on completed CSV exports",
      profileId: "default:claude",
      model: "claude-opus-4-6",
      sessionId: "worker-33",
      worktreeId: "tree-33",
      branch: "ygg/task-33",
      targetBranch: "main",
      featureIds: ["audit-log"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T08:40:00.000Z",
      updatedAt: "2026-12-04T09:08:00.000Z",
      state: "landed",
      landedAt: "2026-12-04T09:08:00.000Z",
      baseSha: SHA_A,
      tipSha: SHA_B,
      targetSha: SHA_C,
      candidateSha: SHA_E,
      diffStat: " src/audit.ts | 18 ++++++++++++++++++\n 1 file changed, 18 insertions(+)",
      checks: {
        outcome: "passed",
        candidateSha: SHA_E,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-04T09:07:00.000Z",
        counts: { passed: 14, failed: 0, skipped: 0 },
      },
    }),
    workItemSchema.parse({
      id: "task-34",
      projectId: "records",
      number: 34,
      title: "Verify export snapshot checksums",
      brief:
        "Run the export snapshot checksum verification script against fixtures/records-sample.json and report any UTF-8 or checksum drift.",
      profileId: "default:codex",
      model: "gpt-5.4",
      sessionId: "worker-34",
      worktreeId: "tree-34",
      branch: "ygg/task-34",
      targetBranch: "main",
      featureIds: ["csv"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T09:08:30.000Z",
      updatedAt: "2026-12-04T09:09:30.000Z",
      lastActivityAt: "2026-12-04T09:09:30.000Z",
      state: "waiting",
      wait: {
        reason: "approval",
        detail: "Waiting for an approval option",
        owner: { kind: "user" },
        since: "2026-12-04T09:09:30.000Z",
        nextCheckAt: "2026-12-04T09:14:30.000Z",
      },
    }),
    workItemSchema.parse({
      id: "task-35",
      projectId: "records",
      number: 35,
      title: "Trim whitespace in record tags",
      brief: "Normalize leading and trailing whitespace when saving record tags.",
      profileId: "default:codex",
      model: "gpt-5.4",
      sessionId: "worker-35",
      worktreeId: "tree-35",
      branch: "ygg/task-35",
      targetBranch: "main",
      featureIds: ["edit"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T09:07:30.000Z",
      updatedAt: "2026-12-04T09:09:45.000Z",
      lastActivityAt: "2026-12-04T09:09:45.000Z",
      state: "ready",
      baseSha: SHA_A,
      tipSha: SHA_27,
      targetSha: SHA_E,
      candidateSha: SHA_28,
      diffStat: " src/edit.ts | 6 +++++-\n 1 file changed, 5 insertions(+), 1 deletion(-)",
      checks: {
        outcome: "passed",
        candidateSha: SHA_28,
        command: "bun test",
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: "2026-12-04T09:09:15.000Z",
      },
      landRefusal: {
        candidateSha: SHA_28,
        kind: "local_changes",
        paths: ["src/edit.ts"],
        more: 0,
        hasTracked: true,
        reason:
          "The checkout has local changes in src/edit.ts. Commit or move these changes, then click Merge again.",
        at: "2026-12-04T09:09:45.000Z",
      },
    }),
  );

  const forcedAcceptanceOutcomes = new Map<string, TaskOutcome[]>();
  const acceptanceConcerns = new Map<string, { concern: AcceptanceConcern; unseen: boolean }>();

  function recordForcedAcceptance(projectId: string, task: WorkItem, at: string) {
    if (!task.acceptance || !task.candidateSha) return;
    const rows = forcedAcceptanceOutcomes.get(projectId) ?? [];
    rows.push({
      id: `forced-${task.id}`, projectId, workItemId: task.id, taskNumber: task.number, attempt: 1,
      at, event: "landed", caughtBy: "acceptance", override: "acceptance_failed", candidateSha: task.candidateSha,
    });
    forcedAcceptanceOutcomes.set(projectId, rows);
    for (const featureId of task.featureIds) {
      acceptanceConcerns.set(featureId, {
        unseen: true,
        concern: {
          code: "acceptance_overridden", workItemId: task.id,
          taskNumber: task.number, failingCount: acceptanceFailingCount(task.acceptance),
        },
      });
    }
  }

  for (const task of demoAcceptanceItems) {
    if (task.state === "landed" && acceptanceResult(task.acceptance)?.outcome === "fail") {
      recordForcedAcceptance(task.projectId, task, ACCEPTANCE_DEMO_DATE);
    }
  }

  const workItemsByProject = new Map<string, WorkItem[]>([
    ["records", seedWorkItems],
    ["empty-repo", []],
  ]);

  const seedEntries: ConversationEntry[] = [
    {
      id: "prompt",
      projectId: "records",
      seq: 1,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "message",
      message: {
        role: "user",
        text: "Add record ID search.",
        anchors: [
          { featureId: "lookup", boardRev: 4 },
          { featureId: "lookup", sampleId: "exact-match", boardRev: 4 },
        ],
      },
    },
    {
      id: "created",
      projectId: "records",
      seq: 2,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-6",
        taskNumber: 6,
        title: "Update the fixture",
        overlappingWorkItemIds: ["task-2"],
      },
    },
    {
      id: "reply",
      projectId: "records",
      seq: 3,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "message",
      message: {
        role: "coordinator",
        text: "I queued the fixture update as #6 and kept #1–#4 running in the sidebar.",
        sessionId: "coordinator-1",
        status: "complete",
      },
    },
    {
      id: "followup",
      projectId: "records",
      seq: 4,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "message",
      message: {
        role: "user",
        text: "#2 Include the keyboard shortcut.",
        anchors: [],
      },
    },
    {
      id: "routed",
      projectId: "records",
      seq: 5,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_routed",
        workItemId: "task-2",
        taskNumber: 2,
        messageId: "followup",
        workItemMessageId: "worker-msg-1",
        delivery: "queued",
        source: "user",
      },
    },
    {
      id: "ready",
      projectId: "records",
      seq: 6,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-1",
        taskNumber: 1,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_D,
          diffStat: " src/records.ts | 11 +++++++++--\n test/records.test.ts | 8 ++++++++\n 2 files changed, 17 insertions(+), 2 deletions(-)",
          personInstructionCount: 2,
          checks: {
            outcome: "passed",
            candidateSha: SHA_D,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:04:00.000Z",
          },
        },
      },
    },
    {
      id: "ready-unavailable",
      projectId: "records",
      seq: 7,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-13",
        taskNumber: 13,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_1,
          targetSha: SHA_E,
          candidateSha: SHA_2,
          diffStat: " src/export.ts | 14 +++++++++++++-\n 1 file changed, 13 insertions(+), 1 deletion(-)",
          checks: {
            outcome: "unavailable",
            candidateSha: SHA_2,
          },
        },
      },
    },
    {
      id: "failed",
      projectId: "records",
      seq: 8,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "task-9",
        taskNumber: 9,
        detail: "Integration checks failed.",
        checks: {
          outcome: "failed",
          candidateSha: SHA_B,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 1,
          finishedAt: "2026-12-03T09:00:00.000Z",
          detail: DEMO_COLOURED_CHECK_OUTPUT,
          failureKind: "tests",
          counts: {
            passed: 31,
            failed: 1,
            skipped: 0,
          },
          setup: {
            outcome: "skipped",
          },
        },
      },
    },
    {
      id: "stalled",
      projectId: "records",
      seq: 9,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_stalled",
        workItemId: "task-2",
        taskNumber: 2,
        reason: "no_activity",
        since: "2026-12-03T09:03:00.000Z",
      },
    },
    {
      id: "created-3",
      projectId: "records",
      seq: 10,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-3",
        taskNumber: 3,
        title: "Add a migration",
        overlappingWorkItemIds: [],
      },
    },
    {
      id: "created-4",
      projectId: "records",
      seq: 11,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-4",
        taskNumber: 4,
        title: "Choose the default column",
        overlappingWorkItemIds: [],
      },
    },
    {
      id: "created-10",
      projectId: "records",
      seq: 12,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-10",
        taskNumber: 10,
        title: "Add a sort option",
        overlappingWorkItemIds: [],
      },
    },
    {
      id: "approval",
      projectId: "records",
      seq: 10,
      createdAt: "2026-12-03T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "approval",
        workItemId: "task-3",
        sessionId: "worker-3",
        requestId: "permission-1",
        title: [
          "mkdir -p src/records/migrations && cat > src/records/migrations/004_record_lookup_idx.sql <<'EOF'",
          "-- Add lookup index, alias table, and slug uniqueness constraint for records",
          "BEGIN;",
          "",
          "CREATE TABLE IF NOT EXISTS record_lookup_aliases (",
          "  id TEXT PRIMARY KEY,",
          "  record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,",
          "  normalized_key TEXT NOT NULL,",
          "  source TEXT NOT NULL DEFAULT 'manual',",
          "  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),",
          "  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()",
          ");",
          "",
          "CREATE TABLE IF NOT EXISTS record_migration_audit (",
          "  id BIGSERIAL PRIMARY KEY,",
          "  migration_name TEXT NOT NULL,",
          "  applied_by TEXT NOT NULL DEFAULT current_user,",
          "  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),",
          "  checksum TEXT NOT NULL",
          ");",
          "",
          "CREATE INDEX IF NOT EXISTS idx_records_lookup_prefix",
          "  ON records (lower(record_key) text_pattern_ops);",
          "",
          "CREATE UNIQUE INDEX IF NOT EXISTS idx_records_canonical_slug",
          "  ON records (canonical_slug)",
          "  WHERE archived_at IS NULL;",
          "",
          "CREATE INDEX IF NOT EXISTS idx_record_lookup_aliases_key",
          "  ON record_lookup_aliases (normalized_key);",
          "",
          "CREATE INDEX IF NOT EXISTS idx_record_lookup_aliases_record",
          "  ON record_lookup_aliases (record_id);",
          "",
          "INSERT INTO record_migration_audit (migration_name, checksum)",
          "VALUES ('004_record_lookup_idx', 'sha256:9f84c2e1b7a304d2');",
          "",
          "ANALYZE records;",
          "ANALYZE record_lookup_aliases;",
          "COMMIT;",
          "EOF",
          "bun run db:migrate --dry-run \\",
          "  --schema src/records/schema.sql \\",
          "  --migrations-dir src/records/migrations \\",
          "  --verify-indexes \\",
          "  --check-locks \\",
          "  --timeout 15000 \\",
          "  --format json \\",
          "  --output /tmp/records-migrate-plan.json",
        ].join("\n"),
        toolCallId: "migration-check",
        toolKind: "execute",
        options: [
          { optionId: "allow", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Reject once", kind: "reject_once" },
        ],
        resolution: null,
      },
    },
    {
      id: "approval-2",
      projectId: "records",
      seq: 11,
      createdAt: "2026-12-03T09:00:30.000Z",
      kind: "card",
      card: {
        kind: "approval",
        sessionId: "coordinator-1",
        requestId: "permission-2",
        title: [
          "bun run scripts/check-export-fixtures.ts \\",
          "  --input fixtures/records-sample.json \\",
          "  --compare fixtures/expected-export.csv \\",
          "  --strict-utf8 \\",
          "  --report-diff",
        ].join("\n"),
        toolCallId: "fixture-check",
        toolKind: "execute",
        options: [
          { optionId: "allow", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Reject once", kind: "reject_once" },
        ],
        resolution: null,
      },
    },
    {
      id: "permission-text",
      projectId: "records",
      seq: 12,
      createdAt: "2026-12-03T09:05:00.000Z",
      kind: "message",
      message: {
        role: "user",
        text: "Yes",
        anchors: [],
        pendingApprovalCardIds: ["approval"],
      },
    },
    {
      id: "question",
      projectId: "records",
      seq: 13,
      createdAt: "2026-12-03T09:05:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        workItemId: "task-4",
        sessionId: "worker-4",
        text: "Which column should be the default?",
        resolution: null,
      },
    },
    {
      id: "coordinator-question",
      projectId: "records",
      seq: 13,
      createdAt: "2026-12-03T09:05:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "coordinator-1",
        text: "Start a **third Task** for the `fixture`?",
        resolution: {
          status: "answered",
          messageId: "answer",
          resolvedAt: "2026-12-03T09:05:00.000Z",
        },
      },
    },
    {
      id: "answer",
      projectId: "records",
      seq: 14,
      createdAt: "2026-12-03T09:05:00.000Z",
      kind: "message",
      message: {
        role: "user",
        text: "Yes, update the fixture as well.",
        anchors: [],
        questionCardId: "coordinator-question",
      },
    },
    {
      id: "ready-landed",
      projectId: "records",
      seq: 15,
      createdAt: "2026-12-03T09:04:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-8",
        taskNumber: 8,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_E,
          diffStat: " src/records.ts | 5 +++++\n 1 file changed, 5 insertions(+)",
          checks: {
            outcome: "partial",
            candidateSha: SHA_E,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:00:00.000Z",
            counts: {
              passed: 31,
              failed: 0,
              skipped: 2,
            },
            setup: {
              outcome: "passed",
              command: "bun install --frozen-lockfile --ignore-scripts",
              durationMs: 910,
              exitCode: 0,
            },
          },
          hostCheck: {
            boundary: "host",
            outcome: "passed",
            candidateSha: SHA_E,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:04:00.000Z",
            counts: {
              passed: 33,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "passed",
              command: "bun install --frozen-lockfile --ignore-scripts",
              durationMs: 1020,
              exitCode: 0,
            },
          },
        },
      },
    },
    {
      id: "landed",
      projectId: "records",
      seq: 16,
      createdAt: "2026-12-03T09:05:00.000Z",
      kind: "card",
      card: {
        kind: "task_landed",
        workItemId: "task-8",
        taskNumber: 8,
        candidateSha: SHA_E,
        targetBranch: "main",
      },
    },
    {
      id: "base-behind",
      projectId: "records",
      seq: 17,
      createdAt: "2026-12-03T09:05:00.000Z",
      kind: "card",
      card: {
        kind: "task_base_behind",
        workItemId: "task-1",
        taskNumber: 1,
        targetBranch: "main",
        targetSha: SHA_E,
        commitsBehind: 2,
      },
    },
    {
      id: "ready-partial",
      projectId: "records",
      seq: 18,
      createdAt: "2026-12-03T09:05:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-14",
        taskNumber: 14,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_4,
          diffStat:
            " src/records.ts | 5 +++++\n test/records.test.ts | 5 +++++\n 2 files changed, 10 insertions(+)",
          diffFlags: {
            testsChanged: true,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "partial",
            candidateSha: SHA_4,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:05:00.000Z",
            counts: {
              passed: 33,
              failed: 0,
              skipped: 2,
            },
            setup: {
              outcome: "passed",
              command: "bun install --frozen-lockfile --ignore-scripts",
              durationMs: 850,
              exitCode: 0,
            },
          },
        },
      },
    },
    {
      id: "ready-host-running",
      projectId: "records",
      seq: 19,
      createdAt: "2026-12-03T09:06:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-15",
        taskNumber: 15,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_5,
          diffStat:
            " src/records.ts | 8 ++++++++\n test/records.test.ts | 6 ++++++\n 2 files changed, 14 insertions(+)",
          diffFlags: {
            testsChanged: true,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "partial",
            candidateSha: SHA_5,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:06:00.000Z",
            counts: {
              passed: 33,
              failed: 0,
              skipped: 3,
            },
            setup: {
              outcome: "passed",
              command: "bun install --frozen-lockfile --ignore-scripts",
              durationMs: 1180,
              exitCode: 0,
            },
          },
        },
      },
    },
    {
      id: "ready-host-passed-initial",
      projectId: "records",
      seq: 20,
      createdAt: "2026-12-03T09:06:30.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-16",
        taskNumber: 16,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_6,
          diffStat:
            " src/edit.ts | 12 ++++++++++++\n test/edit.test.ts | 9 +++++++++\n 2 files changed, 21 insertions(+)",
          diffFlags: {
            testsChanged: true,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "partial",
            candidateSha: SHA_6,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:06:30.000Z",
            counts: {
              passed: 34,
              failed: 0,
              skipped: 2,
            },
            setup: {
              outcome: "passed",
              command: "bun install --frozen-lockfile --ignore-scripts",
              durationMs: 920,
              exitCode: 0,
            },
          },
        },
      },
    },
    {
      id: "ready-host-passed",
      projectId: "records",
      seq: 21,
      createdAt: "2026-12-03T09:07:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-16",
        taskNumber: 16,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_6,
          diffStat:
            " src/edit.ts | 12 ++++++++++++\n test/edit.test.ts | 9 +++++++++\n 2 files changed, 21 insertions(+)",
          diffFlags: {
            testsChanged: true,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "partial",
            candidateSha: SHA_6,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:06:30.000Z",
            counts: {
              passed: 34,
              failed: 0,
              skipped: 2,
            },
            setup: {
              outcome: "passed",
              command: "bun install --frozen-lockfile --ignore-scripts",
              durationMs: 920,
              exitCode: 0,
            },
          },
          hostCheck: {
            boundary: "host",
            outcome: "passed",
            candidateSha: SHA_6,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:07:00.000Z",
            counts: {
              passed: 36,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "passed",
              command: "bun install --frozen-lockfile --ignore-scripts",
              durationMs: 1120,
              exitCode: 0,
            },
          },
        },
      },
    },
    {
      id: "ready-host-failed",
      projectId: "records",
      seq: 22,
      createdAt: "2026-12-03T09:08:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-17",
        taskNumber: 17,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_7,
          diffStat:
            " src/edit.ts | 7 +++++++\n test/edit.test.ts | 5 +++++\n 2 files changed, 12 insertions(+)",
          diffFlags: {
            testsChanged: true,
            testEntryPointsChanged: true,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "partial",
            candidateSha: SHA_7,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:07:15.000Z",
            counts: {
              passed: 32,
              failed: 0,
              skipped: 4,
            },
            setup: {
              outcome: "skipped",
            },
          },
          hostCheck: {
            boundary: "host",
            outcome: "failed",
            candidateSha: SHA_7,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 1,
            finishedAt: "2026-12-03T09:08:00.000Z",
            failureKind: "tests",
            detail:
              "The host check reported 1 failing test case. The Task is still ready and the candidate is awaiting merge. Review the failures and send the Task a follow-up with what needs fixing. Run the host check again if the failure was temporary.",
            counts: {
              passed: 35,
              failed: 1,
              skipped: 0,
            },
            setup: {
              outcome: "skipped",
            },
          },
        },
      },
    },
    {
      id: "land-refused",
      projectId: "records",
      seq: 23,
      createdAt: "2026-12-03T09:08:30.000Z",
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "task-1",
        taskNumber: 1,
        detail:
          "The checkout has local changes in src/records.ts. Commit or move these changes, then click Merge again.",
        failure: {
          kind: "land_refused",
          candidateSha: SHA_D,
          refusal: {
            kind: "local_changes",
            paths: ["src/records.ts"],
            more: 0,
            hasTracked: true,
          },
        },
      },
    },
    {
      id: "ready-existing-tests-modified",
      projectId: "records",
      seq: 24,
      createdAt: "2026-12-03T09:09:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-18",
        taskNumber: 18,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_8,
          diffStat:
            " src/records.ts | 6 +++++-\n test/records.test.ts | 4 ++--\n 2 files changed, 7 insertions(+), 3 deletions(-)",
          diffFlags: {
            testsChanged: true,
            existingTestsModified: true,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "passed",
            candidateSha: SHA_8,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:09:00.000Z",
            counts: {
              passed: 35,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "skipped",
            },
          },
        },
      },
    },
    {
      id: "ready-tests-added",
      projectId: "records",
      seq: 25,
      createdAt: "2026-12-03T09:09:15.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-19",
        taskNumber: 19,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_9,
          diffStat:
            " src/records.ts | 4 ++++\n test/records-empty.test.ts | 18 ++++++++++++++++++\n 2 files changed, 22 insertions(+)",
          diffFlags: {
            testsChanged: true,
            existingTestsModified: false,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "passed",
            candidateSha: SHA_9,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:09:15.000Z",
            counts: {
              passed: 38,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "skipped",
            },
          },
        },
      },
    },
    {
      id: "failed-conflict-markers",
      projectId: "records",
      seq: 26,
      createdAt: "2026-12-03T09:09:30.000Z",
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "task-20",
        taskNumber: 20,
        detail: "Unresolved Git conflict markers were found in the worker branch.",
        failure: {
          kind: "conflict_markers",
          tipSha: SHA_0,
          files: ["src/records.ts", "test/records.test.ts"],
        },
      },
    },
    {
      id: "created-21",
      projectId: "records",
      seq: 27,
      createdAt: "2026-12-03T09:09:10.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-21",
        taskNumber: 21,
        title: "Persist quick filter selection",
        overlappingWorkItemIds: [],
      },
    },
    {
      id: "ready-falsification-completed",
      projectId: "records",
      seq: 27,
      createdAt: "2026-12-03T09:10:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-22",
        taskNumber: 22,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_22,
          diffStat:
            " src/links.ts | 12 ++++++++++--\n test/records.test.ts | 9 +++++++++\n 2 files changed, 19 insertions(+), 2 deletions(-)",
          diffFlags: {
            testsChanged: true,
            existingTestsModified: false,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "passed",
            candidateSha: SHA_22,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:09:50.000Z",
            counts: {
              passed: 40,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "skipped",
            },
          },
          falsification: {
            outcome: "completed",
            counts: {
              falsified: 2,
              unfalsified: 1,
              error: 0,
              missing: 0,
            },
            finishedAt: "2026-12-03T09:10:00.000Z",
            cases: [
              {
                file: "test/records.test.ts",
                name: "formats stable record permalinks",
                verdict: "falsified",
              },
              {
                file: "test/records.test.ts",
                name: "normalizes uppercase record slugs",
                verdict: "falsified",
              },
              {
                file: "test/records.test.ts",
                name: "handles trailing slash aliases",
                verdict: "unfalsified",
              },
            ],
          },
        },
      },
    },
    {
      id: "ready-falsification-declined",
      projectId: "records",
      seq: 28,
      createdAt: "2026-12-03T09:10:15.000Z",
      kind: "card",
        card: {
        kind: "task_ready",
        workItemId: "task-23",
        taskNumber: 23,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_23,
          diffStat:
            " src/edit.ts | 4 ++--\n package.json | 2 +-\n 2 files changed, 3 insertions(+), 3 deletions(-)",
          diffFlags: {
            testsChanged: false,
            existingTestsModified: false,
            testEntryPointsChanged: true,
            dependencyFilesChanged: true,
          },
          checks: {
            outcome: "passed",
            candidateSha: SHA_23,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-03T09:10:05.000Z",
            counts: {
              passed: 40,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "passed",
              command: "bun install --frozen-lockfile --ignore-scripts",
              durationMs: 740,
              exitCode: 0,
            },
          },
          falsification: {
            outcome: "declined",
            reason: "The candidate changes test entry points or runner configuration",
            counts: {
              falsified: 0,
              unfalsified: 0,
              error: 0,
              missing: 0,
            },
            finishedAt: "2026-12-03T09:10:15.000Z",
            cases: [],
          },
        },
      },
    },
    {
      id: "created-reviewing",
      projectId: "records",
      seq: 29,
      createdAt: "2026-12-04T09:00:00.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-24",
        taskNumber: 24,
        title: "Add prefix fallback to lookup",
        overlappingWorkItemIds: [],
      },
    },
    {
      id: "ready-review-approved",
      projectId: "records",
      seq: 30,
      createdAt: "2026-12-04T09:02:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-25",
        taskNumber: 25,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_25,
          diffStat:
            " src/records.ts | 4 ++--\n test/records.test.ts | 8 ++++++++\n 2 files changed, 10 insertions(+), 2 deletions(-)",
          diffFlags: {
            testsChanged: true,
            existingTestsModified: false,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "passed",
            candidateSha: SHA_25,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-04T09:01:45.000Z",
            counts: {
              passed: 43,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "skipped",
            },
          },
          reviewVerdict: {
            outcome: "approved",
            summary: "Matches the brief and covers empty-query edge cases without unrelated edits.",
            mergeNote: getDemoMergeNote(),
          },
          reworkCount: 0,
        },
      },
    },
    {
      id: "ready-review-concern",
      projectId: "records",
      seq: 31,
      createdAt: "2026-12-04T09:04:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-26",
        taskNumber: 26,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_26,
          diffStat:
            " src/links.ts | 9 +++++++--\n test/records.test.ts | 6 ++++++\n 2 files changed, 13 insertions(+), 2 deletions(-)",
          diffFlags: {
            testsChanged: true,
            existingTestsModified: false,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "passed",
            candidateSha: SHA_26,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-04T09:03:50.000Z",
            counts: {
              passed: 44,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "skipped",
            },
          },
          reviewVerdict: {
            outcome: "concern",
            summary:
              "Rework produced no diff; trailing whitespace alias normalization still needs a test.",
          },
          reworkCount: 2,
        },
      },
    },
    {
      id: "ready-review-not-reviewed",
      projectId: "records",
      seq: 32,
      createdAt: "2026-12-04T09:05:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-27",
        taskNumber: 27,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_27,
          diffStat:
            " src/export.ts | 6 +++++-\n test/export.test.ts | 5 +++++\n 2 files changed, 10 insertions(+), 1 deletion(-)",
          diffFlags: {
            testsChanged: true,
            existingTestsModified: false,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "passed",
            candidateSha: SHA_27,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-04T09:04:50.000Z",
            counts: {
              passed: 45,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "skipped",
            },
          },
          reviewVerdict: {
            outcome: "not_reviewed",
            summary: "Coordinator session ended before returning a verdict.",
          },
        },
      },
    },
    {
      id: "failed-history-snapshot",
      projectId: "records",
      seq: 33,
      createdAt: "2026-12-04T09:06:00.000Z",
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "task-12",
        taskNumber: 12,
        detail: "Integration checks timed out after 900s before the Task was discarded.",
        checks: {
          outcome: "timed_out",
          candidateSha: SHA_9,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: null,
          finishedAt: "2026-12-04T09:05:55.000Z",
          failureKind: "runner",
          counts: {
            passed: 14,
            failed: 1,
            skipped: 2,
          },
          setup: {
            outcome: "passed",
            command: "bun install --frozen-lockfile --ignore-scripts",
            durationMs: 840,
            exitCode: 0,
          },
        },
      },
    },
    {
      id: "ready-falsification-missing",
      projectId: "records",
      seq: 34,
      createdAt: "2026-12-04T09:07:00.000Z",
      kind: "card",
      card: {
        kind: "task_ready",
        workItemId: "task-28",
        taskNumber: 28,
        candidate: {
          baseSha: SHA_A,
          tipSha: SHA_B,
          targetSha: SHA_C,
          candidateSha: SHA_28,
          diffStat:
            " src/format-bytes.ts | 18 ++++++++++++++++++\n test/format-bytes.test.ts | 24 ++++++++++++++++++++++++\n 2 files changed, 42 insertions(+)",
          diffFlags: {
            testsChanged: true,
            existingTestsModified: false,
            testEntryPointsChanged: false,
            dependencyFilesChanged: false,
          },
          checks: {
            outcome: "passed",
            candidateSha: SHA_28,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: "2026-12-04T09:06:50.000Z",
            counts: {
              passed: 408,
              failed: 0,
              skipped: 0,
            },
            setup: {
              outcome: "skipped",
            },
          },
          falsification: {
            outcome: "completed",
            counts: {
              falsified: 0,
              unfalsified: 404,
              error: 0,
              missing: 4,
            },
            finishedAt: "2026-12-04T09:07:00.000Z",
            cases: [
              {
                file: "test/format-bytes.test.ts",
                name: "formats zero bytes",
                verdict: "missing",
              },
              {
                file: "test/format-bytes.test.ts",
                name: "formats kilobytes",
                verdict: "missing",
              },
              {
                file: "test/format-bytes.test.ts",
                name: "formats megabytes",
                verdict: "missing",
              },
              {
                file: "test/format-bytes.test.ts",
                name: "rejects negative byte sizes",
                verdict: "missing",
              },
              {
                file: "test/records.test.ts",
                name: "matches exact record ID",
                verdict: "unfalsified",
              },
              {
                file: "test/records.test.ts",
                name: "formats stable record permalinks",
                verdict: "unfalsified",
              },
              {
                file: "test/export.test.ts",
                name: "includes export header metadata",
                verdict: "unfalsified",
              },
              {
                file: "test/edit.test.ts",
                name: "saves edited record title",
                verdict: "unfalsified",
              },
            ],
          },
          reviewVerdict: {
            outcome: "approved",
            summary: DEMO_REVIEW_SUMMARY_WITH_ID,
          },
        },
      },
    },
  ].map(entry => conversationEntrySchema.parse(entry));

  for (const task of demoAcceptanceItems) {
    const cardFields = { workItemId: task.id, taskNumber: task.number };
    seedEntries.push({
      id: `ready-acceptance-${task.number}`, projectId: task.projectId,
      seq: (seedEntries.at(-1)?.seq ?? 0) + 1, createdAt: ACCEPTANCE_DEMO_DATE, kind: "card",
      card: { ...cardFields, kind: "task_ready", candidate: workItemCandidateSchema.parse(task) },
    });
    if (task.state === "landed") {
      seedEntries.push({
        id: `landed-acceptance-${task.number}`, projectId: task.projectId,
        seq: (seedEntries.at(-1)?.seq ?? 0) + 1, createdAt: ACCEPTANCE_DEMO_DATE, kind: "card",
        card: { ...cardFields, kind: "task_landed", candidateSha: task.candidateSha, targetBranch: task.targetBranch },
      });
    }
  }

  // A coordinator approval that Task #24's review is waiting on (35.2): purpose, checkout warning, blockedBy.
  seedEntries.push(
    conversationEntrySchema.parse(
      {
        id: "approval-review-24",
        projectId: "records",
        seq: (seedEntries.at(-1)?.seq ?? 0) + 1,
        createdAt: "2026-12-04T09:01:30.000Z",
        kind: "card",
        card: {
          kind: "approval",
          sessionId: "coordinator-1",
          requestId: "permission-review-24",
          title: "git worktree add ../records-review-24 ygg/task-24 && cd ../records-review-24 && bun test",
          purpose: "Re-run Task #24's tests in a separate worktree before finishing its review",
          touchesCheckout: true,
          toolCallId: "review-24-tests",
          toolKind: "execute",
          options: [
            { optionId: "allow", name: "Allow once", kind: "allow_once" },
            { optionId: "allow-always", name: "Always allow git worktree add", kind: "allow_always" },
            { optionId: "deny", name: "Reject once", kind: "reject_once" },
          ],
          resolution: null,
        },
      }
    ),
  );

  seedEntries.push(
    conversationEntrySchema.parse({
      id: "created-33",
      projectId: "records",
      seq: (seedEntries.at(-1)?.seq ?? 0) + 1,
      createdAt: "2026-12-04T08:40:00.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-33",
        taskNumber: 33,
        title: "Record export audit trail",
        overlappingWorkItemIds: [],
      },
    }),
    conversationEntrySchema.parse({
      id: "landed-33",
      projectId: "records",
      seq: (seedEntries.at(-1)?.seq ?? 0) + 2,
      createdAt: "2026-12-04T09:08:00.000Z",
      kind: "card",
      card: {
        kind: "task_landed",
        workItemId: "task-33",
        taskNumber: 33,
        candidateSha: SHA_E,
        targetBranch: "main",
      },
    }),
    conversationEntrySchema.parse({
      id: "created-32",
      projectId: "records",
      seq: (seedEntries.at(-1)?.seq ?? 0) + 3,
      createdAt: "2026-12-04T09:02:00.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-32",
        taskNumber: 32,
        title: "Normalize CSV filter query",
        overlappingWorkItemIds: [],
      },
    }),
    conversationEntrySchema.parse({
      id: "failed-32-conflict",
      projectId: "records",
      seq: (seedEntries.at(-1)?.seq ?? 0) + 4,
      createdAt: "2026-12-04T09:06:00.000Z",
      kind: "card",
      card: {
        kind: "task_failed",
        workItemId: "task-32",
        taskNumber: 32,
        detail:
          "Rebase your branch onto main, resolve conflict markers in bun.lock, run bun install, and re-verify tests.",
        failure: {
          kind: "merge_conflict",
          files: ["bun.lock"],
          targetBranch: "main",
          repair: "retrying",
        },
      },
    }),
    conversationEntrySchema.parse({
      id: "coordinator-question-pending",
      projectId: "records",
      seq: (seedEntries.at(-1)?.seq ?? 0) + 5,
      createdAt: "2026-12-04T09:11:00.000Z",
      kind: "card",
      card: {
        kind: "question",
        sessionId: "coordinator-1",
        text: "Should **export headers** include `UTC` timestamps?",
        resolution: null,
      },
    }),
    conversationEntrySchema.parse({
      id: "created-34",
      projectId: "records",
      seq: (seedEntries.at(-1)?.seq ?? 0) + 6,
      createdAt: "2026-12-04T09:08:30.000Z",
      kind: "card",
      card: {
        kind: "task_created",
        workItemId: "task-34",
        taskNumber: 34,
        title: "Verify export snapshot checksums",
        overlappingWorkItemIds: [],
      },
    }),
    conversationEntrySchema.parse({
      id: "approval-codex",
      projectId: "records",
      seq: (seedEntries.at(-1)?.seq ?? 0) + 7,
      createdAt: "2026-12-04T09:09:30.000Z",
      kind: "card",
      card: {
        kind: "approval",
        workItemId: "task-34",
        sessionId: "worker-34",
        requestId: "permission-codex-1",
        title:
          "pwd && git --no-optional-locks status --short && bun run scripts/verify-export-snapshots.ts --input fixtures/records-sample.json --expected fixtures/expected-export.csv --strict-utf8 --checksum-manifest fixtures/checksums.sha256 && git --no-optional-locks status --short",
        toolCallId: "snapshot-checksum-check",
        toolKind: "execute",
        options: [
          { optionId: "allow_once", name: "Yes, proceed", kind: "allow_once" },
          {
            optionId: "accept_execpolicy_amendment",
            name: "Yes, and don't ask again for commands that start with `pwd && git --no-optional-locks status --short && bun run scripts/verify-export-snapshots.ts --input fixtures/records-sample.json --expected fixtures/expected-export.csv --strict-utf8 --checksum-manifest fixtures/checksums.sha256`",
            kind: "allow_always",
          },
          {
            optionId: "cancel",
            name: "No, and tell Codex what to do differently",
            kind: "reject_once",
          },
        ],
        resolution: null,
      },
    }),
    // Markdown check (acceptance 33 D5): a table whose cells hold `<br>` line breaks.
    conversationEntrySchema.parse({
      id: "coordinator-table-br",
      projectId: "records",
      seq: (seedEntries.at(-1)?.seq ?? 0) + 8,
      createdAt: "2026-12-04T09:10:00.000Z",
      kind: "message",
      message: {
        role: "coordinator",
        text: DEMO_COORDINATOR_TABLE_MESSAGE,
        sessionId: "coordinator-1",
        status: "complete",
      },
    }),
  );

  const normalizedSeedEntries = seedEntries.map((entry, index) => ({
    ...entry,
    seq: index + 1,
  }));

  const emptyEntries: ConversationEntry[] =
    boardOptions.draft === "running" || boardOptions.draft === "stopped"
      ? [
          {
            id: "empty-draft-msg-1",
            projectId: "empty-repo",
            seq: 1,
            createdAt: "2026-12-03T09:04:42.000Z",
            kind: "message",
            message: {
              role: "user",
              text: getStrings(getUiLocale()).board.empty.draftMessage,
              intent: "draft_board",
              anchors: [],
              ...(boardOptions.draft === "stopped" ? { stopped: true as const } : {}),
            },
          },
        ]
      : boardOptions.empty === "question"
      ? [
          {
            id: "empty-msg-1",
            projectId: "empty-repo",
            seq: 1,
            createdAt: "2026-12-03T09:05:00.000Z",
            kind: "message",
            message: {
              role: "user",
              text: "Build a read-later app with link saving, read toggle, and search.",
              anchors: [],
            },
          },
          {
            id: "empty-card-question",
            projectId: "empty-repo",
            seq: 2,
            createdAt: "2026-12-03T09:06:00.000Z",
            kind: "card",
            card: {
              kind: "question",
              sessionId: "coordinator-empty",
              text: "Plan: Node + SQLite single-page app with link saving, read filter, and search. Start with this?",
              resolution: null,
            },
          },
        ]
      : boardOptions.empty === "working" || boardOptions.empty === "error"
        ? [
            {
              id: "empty-msg-1",
              projectId: "empty-repo",
              seq: 1,
              createdAt: "2026-12-03T09:05:00.000Z",
              kind: "message",
              message: {
                role: "user",
                text: "Build a read-later app with link saving, read toggle, and search.",
                anchors: [],
              },
            },
          ]
        : [];

  const entriesByProject = new Map<string, ConversationEntry[]>([
    ["records", normalizedSeedEntries],
    ["empty-repo", emptyEntries],
  ]);

  const taskMessagesByTaskId = new Map<string, WorkItemMessage[]>([
    [
      "task-1",
      [
        workItemMessageSchema.parse({
          id: "worker-msg-t1-1",
          workItemId: "task-1",
          source: "user",
          text: "Trim whitespace around the record ID before comparing.",
          createdAt: "2026-12-03T09:01:00.000Z",
          delivery: "delivered",
        }),
        workItemMessageSchema.parse({
          id: "worker-msg-t1-2",
          workItemId: "task-1",
          source: "user",
          text: "Return null for empty IDs instead of throwing.",
          createdAt: "2026-12-03T09:02:30.000Z",
          delivery: "delivered",
        }),
      ],
    ],
    [
      "task-2",
      [
        workItemMessageSchema.parse({
          id: "worker-msg-1",
          workItemId: "task-2",
          source: "user",
          text: "Include the keyboard shortcut.",
          createdAt: "2026-12-03T09:00:00.000Z",
          delivery: "queued",
          conversationMessageId: "followup",
        }),
      ],
    ],
  ]);

function buildRichDemoDiff(): string {
  const lockRemoved = Array.from(
    { length: 12 },
    (_, i) => `-    "legacy-dep-${i + 1}": "https://registry.npmjs.org/legacy-dep-${i + 1}/-/legacy-dep-${i + 1}-1.0.${i}.tgz",`,
  );
  const lockAdded = Array.from(
    { length: 400 },
    (_, i) => `+    "pkg-entry-${String(i + 1).padStart(3, "0")}": { "version": "2.${i % 10}.${i % 7}", "resolved": "https://registry.npmjs.org/@records/pkg-entry-${i + 1}/-/pkg-entry-${i + 1}-2.0.0.tgz", "integrity": "sha512-${String(i + 1).padStart(8, "0")}abcdef1234567890" },`,
  );
  const boardAdded = Array.from(
    { length: 32 },
    (_, i) => `+    { "id": "sample-${i + 1}", "text": "Board metadata line ${i + 1} updated during task execution" },`,
  );

  return [
    "diff --git a/.yggdrasill/board.json b/.yggdrasill/board.json",
    "index 3a85c1e..af281f7 100644",
    "--- a/.yggdrasill/board.json",
    "+++ b/.yggdrasill/board.json",
    "@@ -1,6 +1,38 @@",
    " {",
    '   "version": 1,',
    '-  "rev": 4,',
    '+  "rev": 5,',
    ...boardAdded,
    " }",
    "diff --git a/assets/record-badge.png b/assets/record-badge.png",
    "new file mode 100644",
    "index 0000000..94f1a2c",
    "Binary files /dev/null and b/assets/record-badge.png differ",
    "diff --git a/package-lock.json b/package-lock.json",
    "index 91c0d11..42a8e99 100644",
    "--- a/package-lock.json",
    "+++ b/package-lock.json",
    "@@ -18,14 +18,402 @@",
    '   "lockfileVersion": 3,',
    '   "packages": {',
    ...lockRemoved,
    ...lockAdded,
    "   }",
    "diff --git a/src/audit.ts b/src/audit.ts",
    "index 1122334..5566778 100644",
    "--- a/src/audit.ts",
    "+++ b/src/audit.ts",
    "@@ -4,4 +4,8 @@ export function recordAuditEntry(action: string, recordId: string) {",
    "   const timestamp = new Date().toISOString();",
    "-  return { action, recordId, timestamp };",
    "+  return {",
    "+    action,",
    "+    recordId: recordId.trim(),",
    "+    timestamp,",
    "+  };",
    " }",
    "diff --git a/src/deprecated-index.ts b/src/deprecated-index.ts",
    "deleted file mode 100644",
    "index 88a76b1..0000000",
    "--- a/src/deprecated-index.ts",
    "+++ /dev/null",
    "@@ -1,6 +0,0 @@",
    "-export function buildLegacyLinearIndex(items: readonly { id: string }[]): string[] {",
    "-  const result: string[] = [];",
    "-  for (const item of items) {",
    "-    result.push(item.id.toLowerCase());",
    "-  }",
    "-  return result;",
    "-}",
    "diff --git a/src/export.ts b/src/export.ts",
    "index 24b56c7..89d01e2 100644",
    "--- a/src/export.ts",
    "+++ b/src/export.ts",
    "@@ -10,4 +10,6 @@ export function formatExportRow(id: string, title: string): string {",
    "-  return `${id},${title}`;",
    '+  const canonicalLookupEndpoint = "https://records.internal.example.com/api/v2/workspaces/shared-records/lookup/canonical-permalink?recordId=" + encodeURIComponent(id.trim()) + "&includeMetadata=true&format=rfc4180&trace=demo_very_long_unbroken_token_1234567890abcdefghijklmnopqrstuvwxyz";',
    "+  return `${id},${title},${canonicalLookupEndpoint}`;",
    " }",
    "diff --git a/src/legacy-search.ts b/src/prefix-search.ts",
    "similarity index 78%",
    "rename from src/legacy-search.ts",
    "rename to src/prefix-search.ts",
    "index 60f12aa..91c44bb 100644",
    "--- a/src/legacy-search.ts",
    "+++ b/src/prefix-search.ts",
    "@@ -1,5 +1,7 @@",
    "-export function findByPrefix(records: readonly RecordItem[], prefix: string): RecordItem[] {",
    "-  return records.filter(item => item.id.startsWith(prefix));",
    "+export function findRecordsByNormalizedPrefix(records: readonly RecordItem[], prefix: string): RecordItem[] {",
    "+  const needle = prefix.trim().toLowerCase();",
    "+  if (!needle) return [];",
    "+  return records.filter(item => item.id.toLowerCase().startsWith(needle));",
    " }",
    "diff --git a/src/links.ts b/src/links.ts",
    "index 71e22aa..b8c3311 100644",
    "--- a/src/links.ts",
    "+++ b/src/links.ts",
    "@@ -1,3 +1,5 @@",
    " export function formatPermalink(slug: string): string {",
    "-  return `/records/${slug}`;",
    "+  const clean = slug.trim().toLowerCase();",
    "+  return `/records/${encodeURIComponent(clean)}`;",
    " }",
    "diff --git a/src/records-filter.ts b/src/records-filter.ts",
    "new file mode 100644",
    "index 0000000..4f9c2d1",
    "--- /dev/null",
    "+++ b/src/records-filter.ts",
    "@@ -0,0 +1,8 @@",
    "+export type RecordFilterOptions = { includeArchived?: boolean; requiredTags?: readonly string[]; maxResults?: number };",
    "+",
    "+export function filterVisibleRecords(records: readonly { id: string; archived?: boolean; tags?: readonly string[] }[], options: RecordFilterOptions = {}) {",
    "+  return records.filter(item => {",
    "+    if (!options.includeArchived && item.archived) return false;",
    "+    return !options.requiredTags?.length || options.requiredTags.every(tag => item.tags?.includes(tag));",
    "+  }).slice(0, options.maxResults ?? 200);",
    "+}",
    "diff --git a/src/records.ts b/src/records.ts",
    "index 12a34b5..98c76d0 100644",
    "--- a/src/records.ts",
    "+++ b/src/records.ts",
    "@@ -12,6 +12,15 @@ export function listRecords(records: RecordItem[]) {",
    "   return records;",
    " }",
    "+",
    "+export function lookupRecordById(records: readonly RecordItem[], id: string, fallbackReason = \"Record lookup requires a non-empty trimmed identifier matching the canonical workspace record index format without leading or trailing whitespace\"): RecordItem | null {",
    "+  const normalized = id.trim();",
    "+  if (!normalized) {",
    "+    void fallbackReason;",
    "+    return null;",
    "+  }",
    "+  return records.find(record => record.id === normalized) ?? null;",
    "+}",
    "diff --git a/test/prefix-search.test.ts b/test/prefix-search.test.ts",
    "new file mode 100644",
    "index 0000000..77d81ef",
    "--- /dev/null",
    "+++ b/test/prefix-search.test.ts",
    "@@ -0,0 +1,6 @@",
    '+import { findRecordsByNormalizedPrefix } from "../src/prefix-search.js";',
    '+test("matches trimmed lowercase prefix", () => {',
    '+  const found = findRecordsByNormalizedPrefix([{ id: "REC-42" }], "  rec- ");',
    '+  expect(found).toHaveLength(1);',
    "+});",
    "diff --git a/test/records.test.ts b/test/records.test.ts",
    "index 40a11bb..c92e8dd 100644",
    "--- a/test/records.test.ts",
    "+++ b/test/records.test.ts",
    "@@ -1,4 +1,9 @@",
    '+import { lookupRecordById } from "../src/records.js";',
    ' test("matches exact record ID", () => {',
    '-  expect(lookupRecordById([{ id: "rec-42" }], "rec-42")).not.toBeNull();',
    '+  expect(lookupRecordById([{ id: "rec-42" }], "  rec-42  ")).toEqual({ id: "rec-42" });',
    '+  expect(lookupRecordById([{ id: "rec-42" }], "   ")).toBeNull();',
    " });",
  ].join("\n");
}

  const lineDiffsByTaskId = new Map<string, { baseSha: string; candidateSha: string; diff: string }>();
  const unfinishedDiffsByTaskId = new Set<string>();
  const truncatedDiffsByTaskId = new Set<string>();

  const diffsByTaskId = new Map<string, string>([
    [
      "task-1",
      boardOptions.diff === "rich"
        ? buildRichDemoDiff()
        : [
        "diff --git a/src/records.ts b/src/records.ts",
        "index 12a34b5..98c76d0 100644",
        "--- a/src/records.ts",
        "+++ b/src/records.ts",
        "@@ -12,6 +12,13 @@ export function listRecords(records: RecordItem[]) {",
        "   return records;",
        " }",
        "+",
        "+export function lookupRecordById(records: readonly RecordItem[], id: string): RecordItem | null {",
        "+  const normalized = id.trim();",
        "+  if (!normalized) return null;",
        "+  return records.find(record => record.id === normalized) ?? null;",
        "+}",
      ].join("\n"),
    ],
    [
      "task-13",
      [
        "diff --git a/src/export.ts b/src/export.ts",
        "index 45a12b1..89f01e2 100644",
        "--- a/src/export.ts",
        "+++ b/src/export.ts",
        "@@ -18,4 +18,16 @@ export function exportCsv(rows: readonly RecordItem[]): string {",
        "-  return lines.join(\"\\n\");",
        "+  const summary = `TOTAL,${rows.length},\"\"`;",
        "+  return [...lines, summary].join(\"\\n\");",
        " }",
      ].join("\n"),
    ],
    [
      "task-9",
      [
        "diff --git a/src/records.ts b/src/records.ts",
        "--- a/src/records.ts",
        "+++ b/src/records.ts",
        "@@ -4,3 +4,8 @@",
        "+export function searchPrefix(index: Map<string, RecordItem[]>, query: string) {",
        "+  return index.get(query.toLowerCase()) ?? [];",
        "+}",
      ].join("\n"),
    ],
    [
      "task-14",
      [
        "diff --git a/src/records.ts b/src/records.ts",
        "--- a/src/records.ts",
        "+++ b/src/records.ts",
        "@@ -20,3 +20,8 @@",
        "+export function nextRecordIndex(current: number, total: number): number {",
        "+  return total <= 0 ? -1 : (current + 1) % total;",
        "+}",
      ].join("\n"),
    ],
    [
      "task-15",
      [
        "diff --git a/src/records.ts b/src/records.ts",
        "--- a/src/records.ts",
        "+++ b/src/records.ts",
        "@@ -28,3 +28,8 @@",
        "+export function isConfinedRunner(env: Record<string, string | undefined>): boolean {",
        "+  return env.YGG_CONFINED === \"1\";",
        "+}",
      ].join("\n"),
    ],
    [
      "task-16",
      [
        "diff --git a/src/edit.ts b/src/edit.ts",
        "--- a/src/edit.ts",
        "+++ b/src/edit.ts",
        "@@ -10,3 +10,8 @@",
        "+export function assertInsideRoot(root: string, candidate: string): boolean {",
        "+  return candidate === root || candidate.startsWith(`${root}/`);",
        "+}",
      ].join("\n"),
    ],
    [
      "task-17",
      [
        "diff --git a/src/edit.ts b/src/edit.ts",
        "--- a/src/edit.ts",
        "+++ b/src/edit.ts",
        "@@ -18,3 +18,7 @@",
        "+export function scratchDirName(attemptId: string): string {",
        "+  return `ygg-host-check-${attemptId}`;",
        "+}",
      ].join("\n"),
    ],
    [
      "task-18",
      [
        "diff --git a/src/records.ts b/src/records.ts",
        "--- a/src/records.ts",
        "+++ b/src/records.ts",
        "@@ -1,4 +1,6 @@",
        " export function lookupRecordById(records: readonly RecordItem[], id: string) {",
        "-  return records.find(item => item.id === id) ?? null;",
        "+  const trimmed = id.trim();",
        "+  if (!trimmed) return null;",
        "+  return records.find(item => item.id === trimmed) ?? null;",
        " }",
      ].join("\n"),
    ],
    [
      "task-19",
      [
        "diff --git a/test/records-empty.test.ts b/test/records-empty.test.ts",
        "--- /dev/null",
        "+++ b/test/records-empty.test.ts",
        "@@ -0,0 +1,5 @@",
        "+test('returns null for empty ID', () => {",
        "+  expect(lookupRecordById([], '')).toBeNull();",
        "+});",
      ].join("\n"),
    ],
    [
      "task-20",
      [
        "diff --git a/src/records.ts b/src/records.ts",
        "--- a/src/records.ts",
        "+++ b/src/records.ts",
        "@@ -8,3 +8,9 @@",
        "+<<<<<<< HEAD",
        "+export function filterByTag(items: readonly RecordItem[], tag: string) {",
        "+=======",
        "+export function filterRecordsByTag(items: readonly RecordItem[], tag: string) {",
        "+>>>>>>> ygg/task-20",
      ].join("\n"),
    ],
    [
      "task-22",
      [
        "diff --git a/src/links.ts b/src/links.ts",
        "--- a/src/links.ts",
        "+++ b/src/links.ts",
        "@@ -1,4 +1,6 @@",
        " export function formatPermalink(slug: string): string {",
        "-  return `/records/${slug}`;",
        "+  const normalized = slug.trim().toLowerCase();",
        "+  return `/records/${encodeURIComponent(normalized)}`;",
        " }",
        "diff --git a/test/records.test.ts b/test/records.test.ts",
        "--- a/test/records.test.ts",
        "+++ b/test/records.test.ts",
        "@@ -18,3 +18,12 @@",
        "+test(\"formats stable record permalinks\", () => {",
        "+  expect(formatPermalink(\"Alpha\")).toBe(\"/records/alpha\");",
        "+});",
      ].join("\n"),
    ],
    [
      "task-23",
      [
        "diff --git a/package.json b/package.json",
        "--- a/package.json",
        "+++ b/package.json",
        "@@ -4,3 +4,3 @@",
        "-  \"test\": \"bun test\"",
        "+  \"test\": \"bun test --timeout 15000\"",
      ].join("\n"),
    ],
    [
      "task-28",
      [
        "diff --git a/src/format-bytes.ts b/src/format-bytes.ts",
        "new file mode 100644",
        "--- /dev/null",
        "+++ b/src/format-bytes.ts",
        "@@ -0,0 +1,12 @@",
        "+export function formatBytes(bytes: number): string {",
        "+  if (bytes < 0) throw new RangeError(\"Byte size must be non-negative\");",
        "+  if (bytes < 1024) return `${bytes} B`;",
        "+  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;",
        "+  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;",
        "+}",
        "diff --git a/test/format-bytes.test.ts b/test/format-bytes.test.ts",
        "new file mode 100644",
        "--- /dev/null",
        "+++ b/test/format-bytes.test.ts",
        "@@ -0,0 +1,14 @@",
        "+import { formatBytes } from \"../src/format-bytes.js\";",
        "+test(\"formats zero bytes\", () => expect(formatBytes(0)).toBe(\"0 B\"));",
        "+test(\"formats kilobytes\", () => expect(formatBytes(2048)).toBe(\"2.0 KiB\"));",
        "+test(\"formats megabytes\", () => expect(formatBytes(1048576)).toBe(\"1.0 MiB\"));",
        "+test(\"rejects negative byte sizes\", () => expect(() => formatBytes(-1)).toThrow());",
      ].join("\n"),
    ],
  ]);

  const seedBoard = makeSeedBoardView();
  seedBoard.features.find(feature => feature.id === "links")!.samples.push({
    id: "encoded-permalink", text: "Acceptance test", layer: "intent", place: 1,
    status: "passed_verified", reasons: [],
    verification: {
      state: "verified", source: "acceptance", isolation: "in-process",
      commit: SHA_E, candidateSha: SHA_E, workItemId: "task-29",
    },
  });
  applyDemoBoard(seedBoard, boardOptions);
  const syncDemoBoard = createDemoBoardSync(boardOptions);
  const boardViewByProject = new Map<string, BoardView>([
    ["records", seedBoard],
    ...(boardOptions.draft === "running"
      ? ([["empty-repo", buildDemoDraftedBoardView(SHA_C, 2, 2)]] as const)
      : []),
  ]);
  const draftTimersByProject = new Map<string, ReturnType<typeof setTimeout>[]>();
  const cancelDraftTimers = (projectId: string) => {
    const timers = draftTimersByProject.get(projectId);
    if (!timers) return;
    timers.forEach(clearTimeout);
    draftTimersByProject.delete(projectId);
  };
  const cancelAllDraftTimers = () => {
    for (const timers of draftTimersByProject.values()) timers.forEach(clearTimeout);
    draftTimersByProject.clear();
  };

  const legacySessions: WebSessionInfo[] = [
    {
      id: "coordinator-1",
      projectId: "records",
      profileId: "default:claude",
      agentId: "claude",
      title: "Project coordinator",
      cwd: "/workspace/records",
      status: "idle",
      role: "coordinator",
      createdAt: "2026-12-03T08:55:00.000Z",
    },
    {
      id: "worker-1",
      projectId: "records",
      profileId: "default:codex",
      agentId: "codex",
      title: "Task #1: Search by record ID",
      cwd: "/workspace/records/.git/yggdrasill/worktrees/task-1",
      status: "idle",
      createdAt: "2026-12-03T09:00:00.000Z",
      worktreeId: "tree-1",
    },
    {
      id: "worker-2",
      projectId: "records",
      profileId: "default:codex",
      agentId: "codex",
      title: "Task #2: Improve the help text",
      cwd: "/workspace/records/.git/yggdrasill/worktrees/task-2",
      status: "running",
      createdAt: "2026-12-03T09:00:00.000Z",
      worktreeId: "tree-2",
    },
    {
      id: "worker-3",
      projectId: "records",
      profileId: "default:codex",
      agentId: "codex",
      title: "Task #3: Add a migration",
      cwd: "/workspace/records/.git/yggdrasill/worktrees/task-3",
      status: "awaiting_approval",
      createdAt: "2026-12-03T09:00:00.000Z",
      worktreeId: "tree-3",
    },
    {
      id: "legacy-sess-1",
      projectId: "records",
      profileId: "default:claude",
      agentId: "claude",
      title: "Legacy M7 board draft",
      cwd: "/workspace/records",
      status: "closed",
      createdAt: "2026-11-30T15:00:00.000Z",
    },
  ];

  const legacyPresets: Preset[] = [
    {
      id: "preset-lead-workers",
      name: "Lead + workers",
      topology: "lead_workers",
      roles: [
        { role: "lead", profileId: "default:claude", access: "ro", isolation: "none" },
        { role: "worker", profileId: "default:codex", access: "rw", isolation: "worktree" },
      ],
    },
  ];

  const legacyRuns: Run[] = [
    {
      id: "legacy-run-1",
      projectId: "records",
      presetId: "preset-lead-workers",
      topology: "lead_workers",
      prompt: "Draft initial record schema and tests",
      status: "done",
      sessionIds: ["legacy-sess-1"],
      createdAt: "2026-11-30T14:30:00.000Z",
      result: "Merged schema and baseline tests on main.",
    },
  ];

  let nextSeq = 1;
  const sessionEvents = new Map<string, EventEnvelope[]>();
  function seedWorkerEvent(
    sessionId: string,
    event: AgentEvent,
    ts = "2026-12-03T09:02:00.000Z",
  ) {
    const list = sessionEvents.get(sessionId) ?? [];
    list.push({
      seq: nextSeq++,
      sessionId,
      ts,
      event,
    });
    sessionEvents.set(sessionId, list);
  }

  seedWorkerEvent("worker-10", {
    kind: "status",
    status: "idle",
    detail: 'Context could not be restored. Effective agent mode is "--dangerously-skip-permissions".',
    modeNote: { code: "effective_mode", mode: "--dangerously-skip-permissions" },
  });

  seedWorkerEvent("coordinator-1", {
    kind: "user_message",
    coordinatorTurnKind: "briefing",
    text: [
      "You are this project's coordinator. Read repository files and use get_board for Board facts.",
      "",
      "Project instructions: Keep record links stable. Prefer small, well-tested edits.",
      "Active Board features: lookup, edit, csv, links, audit-log, summary.",
      "This is your briefing. Acknowledge it briefly.",
    ].join("\n"),
  });
  seedWorkerEvent("coordinator-1", {
    kind: "agent_message",
    messageId: "c1-m1",
    text: "Briefing noted. Ready to help with records.",
    final: true,
  });
  seedWorkerEvent("coordinator-1", {
    kind: "user_message",
    coordinatorTurnKind: "user",
    text: "Check the failing lookup tests and plan the next Task.",
  });
  seedWorkerEvent("coordinator-1", {
    kind: "tool_call",
    toolCallId: "c1-tc1",
    title: "get_board({ detail: \"summary\" })",
    toolKind: "read",
    status: "completed",
  });
  seedWorkerEvent("coordinator-1", {
    kind: "tool_call",
    toolCallId: "c1-tc2",
    title: "list_tasks()",
    toolKind: "read",
    status: "completed",
  });
  seedWorkerEvent("coordinator-1", {
    kind: "agent_message",
    messageId: "c1-m2",
    text: "Found 2 active tasks and 1 failed check on prefix lookup ordering.",
    final: true,
  });
  seedWorkerEvent("coordinator-1", {
    kind: "user_message",
    coordinatorTurnKind: "wake",
    text: "Server Task update. Task #1 reached Ready.",
  });
  seedWorkerEvent("coordinator-1", {
    kind: "agent_message",
    messageId: "c1-m3",
    text: "Task #1 passed checks and is ready to merge.",
    final: true,
  });
  seedWorkerEvent("coordinator-1", {
    kind: "tool_call",
    toolCallId: "c1-tc3",
    title: "get_task({ taskId: \"task-9\" })",
    toolKind: "read",
    status: "completed",
  });
  seedWorkerEvent("coordinator-1", {
    kind: "agent_message",
    messageId: "c1-m4",
    text: "Task #9 failed on prefix ordering; asked the worker to inspect src/prefix-index.ts.",
    final: true,
  });
  seedWorkerEvent("coordinator-1", {
    kind: "error",
    message: "Coordinator turn ended with an upstream error while refreshing check status.",
  });

  seedWorkerEvent("worker-1", {
    kind: "agent_message",
    messageId: "w1-m1",
    text: "Implemented `lookupRecordById` in `src/records.ts` and added exact-match unit tests.",
    final: true,
  });
  seedWorkerEvent("worker-1", {
    kind: "tool_call",
    toolCallId: "w1-tc1",
    title: "bun test test/records.test.ts",
    toolKind: "exec",
    status: "completed",
    output: "2 pass, 0 fail",
  });
  seedWorkerEvent("worker-2", {
    kind: "plan",
    entries: [
      { content: "Update CLI help string", status: "completed" },
      { content: "Add shortcut hint to lookup bar", status: "in_progress" },
    ],
  });
  seedWorkerEvent("worker-2", {
    kind: "agent_message",
    messageId: "w2-m1",
    text: "Updating the help copy now…",
    final: false,
  });
  seedWorkerEvent("worker-3", {
    kind: "tool_call",
    toolCallId: "migration-check",
    title: "bun run scripts/check-migration.ts",
    toolKind: "exec",
    status: "pending",
  });
  seedWorkerEvent("worker-9", {
    kind: "tool_call",
    toolCallId: "w9-tc1",
    title: DEMO_LONG_COMMAND,
    toolKind: "execute",
    status: "completed",
    output: DEMO_COLOURED_CHECK_OUTPUT,
  });
  seedWorkerEvent("worker-9", {
    kind: "agent_message",
    messageId: "w9-m1",
    text: "The index returns `ids[0]` in insertion order, so the ordering test fails.",
    final: true,
  });
  seedWorkerEvent("worker-17", {
    kind: "status",
    status: "idle",
    detail: 'Effective agent mode is "default".',
    modeNote: { code: "effective_mode", mode: "default" },
  });
  seedWorkerEvent("legacy-sess-1", {
    kind: "agent_message",
    messageId: "leg-1",
    text: "Board drafted with 3 features and 4 samples.",
    final: true,
  });

  const listeners = new Set<(message: WebServerMessage) => void>();
  let nextIdCounter = 100;
  let nextCardCounter = 100;
  const pendingProviderConfirmations = new Map<
    string,
    { projectId: string; fromProfileId: string; toProfileId: string }
  >();

  function nextRev(projectId: string): number {
    const rev = (projectRevisions.get(projectId) ?? 0) + 1;
    projectRevisions.set(projectId, rev);
    return rev;
  }

  function emit(msg: WebServerMessage) {
    for (const listener of listeners) {
      listener(msg);
    }
    if (msg.type.startsWith("m8_")) publishWaiting();
  }

  /** As the server counts it: open approvals and questions, and Ready Tasks. */
  function waitingOf(projectId: string): ProjectWaiting {
    const open = (kind: "approval" | "question") => (entriesByProject.get(projectId) ?? []).filter(entry =>
      entry.kind === "card" && entry.card.kind === kind && entry.card.resolution === null).length;
    return {
      approvals: open("approval"),
      questions: open("question"),
      ready: (workItemsByProject.get(projectId) ?? []).filter(item => item.state === "ready").length,
    };
  }
  const projectList = () => projects.map(project => ({ ...project, waiting: waitingOf(project.id) }));
  const sentWaiting = new Map<string, string>();
  function publishWaiting() {
    for (const { id: projectId, waiting } of projectList()) {
      const sent = JSON.stringify(waiting);
      if (sentWaiting.get(projectId) === sent) continue;
      sentWaiting.set(projectId, sent);
      emit({ type: "project_waiting", projectId, waiting });
    }
  }

  function findProject(projectId: string): Project {
    const project = projects.find(item => item.id === projectId);
    if (!project) throw new Error(`Unknown project ${projectId}`);
    return project;
  }

  // Waiting times: the newest fixture lies two minutes back.
  const createdAtMs = Date.now();
  const demoNow = Math.max(...(workItemsByProject.get("records") ?? [])
    .map(item => Date.parse(item.updatedAt))) + 2 * 60_000;
  // Ready Tasks have waited a few minutes each, the first one longest.
  (workItemsByProject.get("records") ?? []).filter(item => item.state === "ready").forEach((item, index) => {
    item.readyAt ??= new Date(demoNow - Math.max(0, 14 - index) * 60_000).toISOString();
  });

  if (boardOptions.see === "work") {
    const recordsConv = conversationsByProject.get("records");
    if (recordsConv?.coordinator) {
      recordsConv.coordinator = {
        ...recordsConv.coordinator,
        status: "running",
        activeTurnId: "turn-see-work-1",
        activity: {
          kind: "thinking",
          turnStartedAt: new Date(demoNow - 72_000).toISOString(),
          lastStep: {
            kind: "board",
            at: new Date(demoNow - 5_000).toISOString(),
          },
        },
      };
    }

    const recordsItems = workItemsByProject.get("records") ?? [];
    const runningTask = recordsItems.find(item => item.id === "task-2");
    if (runningTask) {
      // Created earlier while waiting, started working 2m 40s ago (`workStartedAt`),
      // keeping updatedAt at or below fixture max (demoNow - 120s) so resolveDemoClockMs
      // stays aligned with demoNow (elapsed = 2m 40s, lastStep = 40s ago, coordinator = 1m 12s).
      runningTask.createdAt = new Date(demoNow - 600_000).toISOString();
      runningTask.workStartedAt = new Date(demoNow - 160_000).toISOString();
      runningTask.updatedAt = new Date(demoNow - 120_000).toISOString();
      runningTask.lastActivityAt = new Date(demoNow - 120_000).toISOString();
      runningTask.brief = [
        "Clarify CLI and lookup help copy and include keyboard shortcut hints across the app.",
        "",
        "- Keep command examples short and match the actual flags supported by `records lookup`.",
        "- Show `/` for focus search, `Enter` to open a record, and `Esc` to clear the filter.",
        "- Update both the interactive help panel and the inline empty-state hint text.",
        "- Verify existing lookup and help formatting tests stay green without changing public IDs.",
      ].join("\n");

      seedWorkerEvent(
        "worker-2",
        {
          kind: "agent_message",
          messageId: "w2-m1",
          text: "Reading existing help text and shortcut bindings across `src/help.ts` and `src/lookup.ts`.",
          final: true,
        },
        new Date(demoNow - 155_000).toISOString(),
      );
      seedWorkerEvent(
        "worker-2",
        {
          kind: "tool_call",
          toolCallId: "w2-tc1",
          title: "read src/help.ts",
          toolKind: "read",
          status: "completed",
        },
        new Date(demoNow - 140_000).toISOString(),
      );
      seedWorkerEvent(
        "worker-2",
        {
          kind: "tool_call",
          toolCallId: "w2-tc2",
          title: "edit src/help.ts",
          toolKind: "edit",
          status: "completed",
        },
        new Date(demoNow - 125_000).toISOString(),
      );
      seedWorkerEvent(
        "worker-2",
        {
          kind: "agent_message",
          messageId: "w2-m2",
          text: "Updated the CLI usage block and added `/` and `Esc` shortcut hints.",
          final: true,
        },
        new Date(demoNow - 110_000).toISOString(),
      );
      seedWorkerEvent(
        "worker-2",
        {
          kind: "tool_call",
          toolCallId: "w2-tc3",
          title: "edit src/shortcuts.ts",
          toolKind: "edit",
          status: "completed",
        },
        new Date(demoNow - 75_000).toISOString(),
      );
      seedWorkerEvent(
        "worker-2",
        {
          kind: "tool_call",
          toolCallId: "w2-tc4",
          title: "bun test test/help.test.ts",
          toolKind: "execute",
          status: "completed",
          output: "12 pass, 0 fail",
        },
        new Date(demoNow - 55_000).toISOString(),
      );
      seedWorkerEvent(
        "worker-2",
        {
          kind: "agent_message",
          messageId: "w2-m3",
          text: "Checking the empty-state copy in `src/empty-state.ts` before updating the remaining help docs.",
          final: false,
        },
        new Date(demoNow - 40_000).toISOString(),
      );

      // Follow-up messages in chronological order: one delivered mid-run, one queued at the end.
      taskMessagesByTaskId.set("task-2", [
        workItemMessageSchema.parse({
          id: "wm-see-work-1",
          workItemId: "task-2",
          source: "user",
          text: "Also include `?` for opening the shortcut sheet in `src/shortcuts.ts`.",
          createdAt: new Date(demoNow - 90_000).toISOString(),
          delivery: "delivered",
        }),
        workItemMessageSchema.parse({
          id: "wm-see-work-2",
          workItemId: "task-2",
          source: "user",
          text: "Keep the empty-state hint to one short line.",
          createdAt: new Date(demoNow - 15_000).toISOString(),
          delivery: "queued",
        }),
      ]);

      const makeSeeWorkDiffFile = (path: string, lines: readonly string[]) =>
        [
          `diff --git a/${path} b/${path}`,
          `--- a/${path}`,
          `+++ b/${path}`,
          `@@ -1,4 +1,${lines.length + 2} @@`,
          " export const HELP_VERSION = 2;",
          ...lines.map(line => `+${line}`),
          " export default HELP_VERSION;",
        ].join("\n");

      diffsByTaskId.set(
        "task-2",
        [
          makeSeeWorkDiffFile(
            "src/help.ts",
            Array.from(
              { length: 24 },
              (_, i) => `export const HELP_LINE_${i + 1} = "Shortcut hint #${i + 1}: press / to search";`,
            ),
          ),
          makeSeeWorkDiffFile(
            "src/shortcuts.ts",
            Array.from(
              { length: 24 },
              (_, i) => `export const SHORTCUT_${i + 1} = { key: "k${i + 1}", action: "lookup_${i + 1}" };`,
            ),
          ),
          makeSeeWorkDiffFile("src/empty-state.ts", [
            'export const EMPTY_HINT = "Press / to search by exact record ID or prefix.";',
            'export const CLEAR_HINT = "Press Esc to clear the active filter.";',
          ]),
        ].join("\n"),
      );
      unfinishedDiffsByTaskId.add("task-2");
    }

    // Task #10 is interrupted, but the coordinator is handling it — not Needs you, no Continue.
    const handledTask = recordsItems.find(item => item.id === "task-10");
    if (handledTask) {
      handledTask.coordinatorHandles = true;
    }

    // Running stacked Task #32: created earlier, started working 1m 12s ago, stacked on #1.
    const task32 = recordsItems.find(item => item.id === "task-32");
    if (task32 && task32.state === "working") {
      task32.createdAt = new Date(demoNow - 480_000).toISOString();
      task32.workStartedAt = new Date(demoNow - 72_000).toISOString();
      task32.buildsOn = { workItemId: "task-1", taskNumber: 1, candidateSha: SHA_1 };
      task32.mergeFirst = 1;
    }

    const landingTask = recordsItems.find(item => item.id === "task-7");
    if (landingTask && landingTask.state === "landing") {
      landingTask.workStartedAt = new Date(demoNow - 40_000).toISOString();
    }

    // Structured dependency wait on #5 and clean approval wait on #34 so ZH sidebar has no English wait.detail.
    const task5 = recordsItems.find(item => item.id === "task-5");
    if (task5 && task5.state === "waiting" && task5.wait.reason === "dependency") {
      task5.wait.dependency = { code: "merge", taskNumber: 1, workItemId: "task-1" };
    }
    const task34 = recordsItems.find(item => item.id === "task-34");
    if (task34 && task34.state === "waiting" && task34.wait.reason === "approval") {
      task34.wait.detail = "";
    }

    // Second merged Task on `audit-log` so the Board feature detail shows a feature built by two Tasks (#33 and #36).
    const maxItemNum = recordsItems.reduce((max, item) => Math.max(max, item.number), 0);
    const secondAuditNumber = Math.max(36, maxItemNum + 1);
    recordsItems.push(
      workItemSchema.parse({
        id: "task-36",
        projectId: "records",
        number: secondAuditNumber,
        title: "Include actor metadata in audit log",
        brief: "Attach actor ID and request source to each export audit log entry.",
        profileId: "default:claude",
        model: "claude-opus-4-6",
        sessionId: "worker-36",
        worktreeId: "tree-36",
        branch: `ygg/task-${secondAuditNumber}`,
        targetBranch: "main",
        featureIds: ["audit-log"],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt: "2026-12-04T08:50:00.000Z",
        updatedAt: "2026-12-04T09:08:30.000Z",
        state: "landed",
        landedAt: "2026-12-04T09:08:30.000Z",
        baseSha: SHA_B,
        tipSha: SHA_C,
        targetSha: SHA_D,
        candidateSha: SHA_D,
        diffStat: " src/audit.ts | 12 ++++++++++++\n 1 file changed, 12 insertions(+)",
        checks: {
          outcome: "passed",
          candidateSha: SHA_D,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 0,
          finishedAt: "2026-12-04T09:08:10.000Z",
          counts: { passed: 16, failed: 0, skipped: 0 },
        },
      }),
    );

    // Multi-routed message: route `followup` to three Tasks (#2, #6, #32) so three chips show beneath it,
    // and replace the old stall card on #2 with a task_created card so #2 reads cleanly as running.
    const recordsEntries = entriesByProject.get("records") ?? [];
    const mappedEntries = recordsEntries.map(entry =>
      entry.kind === "card" &&
      entry.card.kind === "task_stalled" &&
      entry.card.workItemId === "task-2"
        ? conversationEntrySchema.parse({
            id: entry.id,
            projectId: entry.projectId,
            seq: entry.seq,
            createdAt: entry.createdAt,
            kind: "card",
            card: {
              kind: "task_created",
              workItemId: "task-2",
              taskNumber: 2,
              title: "Improve the help text",
              overlappingWorkItemIds: [],
            },
          })
        : entry,
    );
    entriesByProject.set("records", mappedEntries);
    const followupMsg = mappedEntries.find(
      entry => entry.id === "followup" && entry.kind === "message",
    );
    if (followupMsg && followupMsg.kind === "message") {
      followupMsg.message.text = "#2 #6 #32 Include the keyboard shortcut and refresh the fixtures.";
    }
    const maxEntrySeq = mappedEntries.reduce((max, entry) => Math.max(max, entry.seq), 0);
    mappedEntries.push(
      conversationEntrySchema.parse({
        id: "routed-second",
        projectId: "records",
        seq: maxEntrySeq + 1,
        createdAt: "2026-12-03T09:00:05.000Z",
        kind: "card",
        card: {
          kind: "task_routed",
          workItemId: "task-6",
          taskNumber: 6,
          messageId: "followup",
          workItemMessageId: "worker-msg-2",
          delivery: "queued",
          source: "user",
        },
      }),
      conversationEntrySchema.parse({
        id: "routed-third",
        projectId: "records",
        seq: maxEntrySeq + 2,
        createdAt: "2026-12-03T09:00:06.000Z",
        kind: "card",
        card: {
          kind: "task_routed",
          workItemId: "task-32",
          taskNumber: 32,
          messageId: "followup",
          workItemMessageId: "worker-msg-3",
          delivery: "queued",
          source: "user",
        },
      }),
    );
  }

  /** "conduit" is a second project whose requests the person doesn't see while looking at Records. */
  function askInConduit(kind: "approval" | "question") {
    const entries = getProjectEntries("conduit");
    const seq = (entries.at(-1)?.seq ?? 0) + 1;
    appendEntry("conduit", {
      id: `conduit-${kind}`,
      projectId: "conduit",
      seq,
      createdAt: new Date(demoNow + (Date.now() - createdAtMs) - (boardOptions.waiting === "projects" ? 14 * 60_000 : 0)).toISOString(),
      kind: "card",
      card: kind === "approval"
        ? {
            kind: "approval",
            sessionId: "coordinator-conduit",
            requestId: "conduit-approval",
            title: "bun test",
            options: [
              { optionId: "once", name: "Allow once", kind: "allow_once" },
              { optionId: "reject", name: "Reject", kind: "reject_once" },
            ],
            resolution: null,
          }
        : { kind: "question", sessionId: "coordinator-conduit", text: "Should the API answer on port 4000?", resolution: null },
    }, nextRev("conduit"));
  }
  if (boardOptions.waiting) {
    projects.push({ id: "conduit", name: "conduit", path: "/workspace/conduit", addedAt: "2026-12-03T09:10:00.000Z" });
    projectRevisions.set("conduit", 1);
    settingsByProject.set("conduit", projectSettingsSchema.parse({
      ...settingsByProject.get("records"), projectId: "conduit",
    }));
    conversationsByProject.set("conduit", projectConversationSchema.parse({
      projectId: "conduit",
      coordinator: { profileId: "default:claude", sessionId: "coordinator-conduit", status: "idle" },
    }));
    workItemsByProject.set("conduit", []);
    entriesByProject.set("conduit", []);
    if (boardOptions.waiting === "projects") askInConduit("approval");
  }

  if (boardOptions.projects === "many") {
    const extra: Project[] = Array.from({ length: 23 }, (_, idx) => {
      const n = idx + 1;
      return {
        id: `demo-proj-${n}`,
        name: `project-${String(n).padStart(2, "0")}`,
        path: `/workspace/project-${n}`,
        addedAt: "2026-12-03T09:00:00.000Z",
      };
    });
    for (const proj of extra) {
      projectRevisions.set(proj.id, 1);
      settingsByProject.set(proj.id, projectSettingsSchema.parse({ ...settingsByProject.get("records"), projectId: proj.id }));
      conversationsByProject.set(proj.id, projectConversationSchema.parse({ projectId: proj.id, coordinator: { profileId: "default:claude", sessionId: `coordinator-${proj.id}`, status: "idle" } }));
      workItemsByProject.set(proj.id, []);
      entriesByProject.set(proj.id, []);
    }
    // Put the 23 extra projects before `records` so the open project with Tasks is #25 at the bottom.
    projects.unshift(...extra);
  }

  if (boardOptions.projects === "same-name") {
    const sameNameProjects: readonly Project[] = [
      { id: "money-o", name: "money", path: "/workspace/o/money", addedAt: "2026-12-03T09:10:00.000Z" },
      { id: "money-p", name: "money", path: "/workspace/p/money", addedAt: "2026-12-03T09:11:00.000Z" },
      { id: "api-work", name: "api", path: "/workspace/work/app/api", addedAt: "2026-12-03T09:12:00.000Z" },
      { id: "api-personal", name: "api", path: "/workspace/personal/app/api", addedAt: "2026-12-03T09:13:00.000Z" },
    ];
    for (const proj of sameNameProjects) {
      projects.push(proj);
      projectRevisions.set(proj.id, 1);
      settingsByProject.set(
        proj.id,
        projectSettingsSchema.parse({
          ...settingsByProject.get("records"),
          projectId: proj.id,
        }),
      );
      conversationsByProject.set(
        proj.id,
        projectConversationSchema.parse({
          projectId: proj.id,
          coordinator: {
            profileId: "default:claude",
            sessionId: `coordinator-${proj.id}`,
            status: "idle",
          },
        }),
      );
      workItemsByProject.set(proj.id, []);
      entriesByProject.set(proj.id, []);
    }
    appendEntry(
      "money-p",
      {
        id: "money-p-approval",
        projectId: "money-p",
        seq: 1,
        createdAt: new Date(demoNow - 4 * 60_000).toISOString(),
        kind: "card",
        card: {
          kind: "approval",
          sessionId: "coordinator-money-p",
          requestId: "money-p-approval",
          title: "bun test",
          options: [
            { optionId: "once", name: "Allow once", kind: "allow_once" },
            { optionId: "reject", name: "Reject", kind: "reject_once" },
          ],
          resolution: null,
        },
      },
      nextRev("money-p"),
    );
  }

  if (boardOptions.tasks === "loose" || boardOptions.merged === "clone") {
    const items = workItemsByProject.get("records") ?? [];
    const running = items.find(item => item.id === "task-2");
    workItemsByProject.set("records", boardOptions.merged === "clone" || running?.state !== "working" ? [] : [
      { ...running, id: "loose-1", number: 41, title: "Rewrite the README", featureIds: [] },
      { ...running, id: "loose-2", number: 42, title: "Pin the Node version", featureIds: [] },
    ]);
    entriesByProject.set("records", (entriesByProject.get("records") ?? []).filter(entry => entry.kind === "message"));
  }

  if (boardOptions.tasks === "six") {
    const items = workItemsByProject.get("records") ?? [];
    const landed = items.find(item => item.id === "task-1");
    const running = items.find(item => item.id === "task-2");
    const allSixIds = ["lookup", "edit", "links", "csv", "summary", "audit-log"];
    workItemsByProject.set("records", [
      ...(landed ? [landed] : []),
      ...(running
        ? [{
            ...running,
            title: "Auto-fetch titles, add tags, and export Markdown",
            featureIds: allSixIds,
          }]
        : []),
    ]);
    entriesByProject.set("records", (entriesByProject.get("records") ?? []).filter(entry => entry.kind === "message"));
  }

  if (boardOptions.merged === "recent") {
    const mkLanded = (
      id: string,
      number: number,
      title: string,
      featureIds: string[],
      agoMs: number,
      candidateSha: string,
    ) => {
      const landedAt = new Date(demoNow - agoMs).toISOString();
      const createdAt = new Date(demoNow - agoMs - 300_000).toISOString();
      return workItemSchema.parse({
        id,
        projectId: "records",
        number,
        title,
        brief: title,
        profileId: "default:claude",
        model: "claude-opus-4-6",
        sessionId: `worker-${id}`,
        worktreeId: `tree-${id}`,
        branch: `ygg/task-${number}`,
        targetBranch: "main",
        featureIds,
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt,
        updatedAt: landedAt,
        state: "landed",
        landedAt,
        baseSha: SHA_A,
        tipSha: SHA_B,
        targetSha: SHA_C,
        candidateSha,
        diffStat: " src/records.ts | 14 ++++++++++++--\n 1 file changed, 12 insertions(+), 2 deletions(-)",
        checks: {
          outcome: "passed",
          candidateSha,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 0,
          finishedAt: landedAt,
          counts: { passed: 42, failed: 0, skipped: 0 },
        },
      });
    };
    workItemsByProject.set("records", [
      mkLanded("recent-1", 1, "Bootstrap record lookup storage", ["lookup"], 26 * 3_600_000, SHA_A),
      mkLanded("recent-2", 2, "Inline edit validation", ["edit"], 2 * 3_600_000, SHA_B),
      mkLanded("recent-3", 3, "Canonical record links", ["links"], 45 * 60_000, SHA_C),
      mkLanded("recent-4", 4, "CSV export filters", ["csv"], 18 * 60_000, SHA_D),
      mkLanded("recent-5", 5, "Export audit trail and retention", ["audit-log"], 2 * 60_000, SHA_E),
    ]);
    entriesByProject.set("records", (entriesByProject.get("records") ?? []).filter(entry => entry.kind === "message"));
  }

  if (boardOptions.tasks === "also-touches") {
    const startedAt = new Date(demoNow - 140_000).toISOString();
    const createdAt = new Date(demoNow - 240_000).toISOString();
    workItemsByProject.set("records", [
      workItemSchema.parse({
        id: "also-1",
        projectId: "records",
        number: 1,
        title: "Build record lookup and inline editing",
        brief: "Implement record lookup and inline edits on shared store helpers.",
        profileId: "default:claude",
        model: "claude-sonnet-4-6",
        sessionId: "worker-also-1",
        worktreeId: "tree-also-1",
        branch: "ygg/task-1",
        targetBranch: "main",
        featureIds: ["lookup", "edit"],
        dependsOn: [],
        overlappingWorkItemIds: [],
        createdAt,
        workStartedAt: startedAt,
        updatedAt: new Date(demoNow - 10_000).toISOString(),
        lastActivityAt: new Date(demoNow - 10_000).toISOString(),
        state: "working",
        phase: "worker",
        baseSha: SHA_A,
      }),
      workItemSchema.parse({
        id: "also-2",
        projectId: "records",
        number: 2,
        title: "Implement CSV export",
        brief: "Export filtered records to CSV after lookup is ready.",
        profileId: "default:codex",
        model: "gpt-5.4",
        branch: "ygg/task-2",
        targetBranch: "main",
        featureIds: ["csv"],
        dependsOn: ["also-1"],
        overlappingWorkItemIds: [],
        createdAt,
        updatedAt: createdAt,
        state: "waiting",
        wait: {
          reason: "dependency",
          detail: "Wait for Task #1 to merge",
          owner: { kind: "work_item", workItemId: "also-1" },
          since: createdAt,
          nextCheckAt: startedAt,
        },
      }),
    ]);
    entriesByProject.set("records", (entriesByProject.get("records") ?? []).filter(entry => entry.kind === "message"));
  }

  /** The Ready Task a remembered rebuild started from, to return to. */
  const rebuiltFrom = new Map<string, WorkItem>();

  /** A clicked Task whose target moved: the click stays on the Task while it is rebuilt. */
  function rebuildingFrom(task: WorkItem, at: string): WorkItem {
    rebuiltFrom.set(task.id, task);
    const {
      detail: _detail, landRefusal: _refusal, candidateSha: _candidate, checks: _checks, readyAt: _ready,
      mergeFallback: _fallback, ...base
    } = task;
    return workItemSchema.parse({
      ...base,
      state: "working",
      phase: "integrating",
      targetSha: SHA_E,
      detail: "Rebuilding and checking on the current target",
      pendingMerge: { clickedAt: at },
      updatedAt: at,
    });
  }

  if (boardOptions.merge === "waiting" || boardOptions.merge === "taken-back") {
    const items = workItemsByProject.get("records") ?? [];
    const change = (id: string, next: (item: WorkItem) => unknown) => {
      const index = items.findIndex(item => item.id === id);
      if (index >= 0) items[index] = workItemSchema.parse(next(items[index]!));
    };
    const at = items.find(item => item.id === "task-19")!.updatedAt;
    const takenBack = boardOptions.merge === "taken-back";
    change("task-19", item => {
      const { pendingMerge, ...rebuilding } = rebuildingFrom(item, at);
      return takenBack ? { ...rebuilding, mergeFallback: { code: "taken_back", reason: "You took the merge back.", at } }
        : { ...rebuilding, pendingMerge };
    });
    change("task-18", item => ({ ...item, pendingMerge: { clickedAt: at, ...(!takenBack && { afterTaskNumber: 19 }) } }));
    change("task-14", item => ({
      ...item,
      mergeFallback: { code: "checks_incomplete", reason: "The rebuilt checks skipped cases.", at },
    }));
  } else if (boardOptions.merge === "conflict-repair" || boardOptions.merge === "conflict-resolved") {
    const isResolved = boardOptions.merge === "conflict-resolved";
    const items = workItemsByProject.get("records") ?? [];
    const entries = (entriesByProject.get("records") ?? []).filter(
      entry =>
        entry.kind !== "card" ||
        (entry.card.kind !== "approval" && entry.card.kind !== "question") ||
        entry.card.resolution !== null,
    );
    const landedAt = new Date(demoNow - 150_000).toISOString();
    const conflictAt = new Date(demoNow - 120_000).toISOString();
    const preConflictReadyAt = new Date(demoNow - 180_000).toISOString();
    const repairStartedAt = new Date(demoNow - 110_000).toISOString();
    const repairCheckedAt = new Date(demoNow - 20_000).toISOString();
    const repairedReadyAt = new Date(demoNow - 15_000).toISOString();
    const task4Index = items.findIndex(item => item.id === "task-4");
    if (task4Index >= 0) {
      const base4 = items[task4Index]!;
      const { wait: _w4, ...rest4 } = base4 as WorkItem & { wait?: unknown };
      items[task4Index] = workItemSchema.parse({
        ...rest4,
        state: "landed",
        targetBranch: "main",
        baseSha: SHA_A,
        tipSha: SHA_B,
        targetSha: SHA_C,
        candidateSha: SHA_24,
        diffStat: " src/records.ts | 8 +++++---\n 1 file changed, 5 insertions(+), 3 deletions(-)",
        checks: {
          outcome: "passed",
          candidateSha: SHA_24,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 0,
          finishedAt: landedAt,
          counts: { passed: 42, failed: 0, skipped: 0 },
        },
        landedAt,
        updatedAt: landedAt,
      });
    }
    const task5Index = items.findIndex(item => item.id === "task-5");
    if (task5Index >= 0) {
      const base5 = items[task5Index]!;
      const { wait: _w5, ...rest5 } = base5 as WorkItem & { wait?: unknown };
      const shared5 = {
        ...rest5,
        title: "Align record lookup with default column",
        brief: "Update lookup formatting to match the default column behavior.",
        targetBranch: "main",
        dependsOn: [],
        overlappingWorkItemIds: ["task-4"],
        createdAt: new Date(demoNow - 240_000).toISOString(),
        workStartedAt: repairStartedAt,
        attemptReason: "base" as const,
        mergeFallback: {
          code: "conflict" as const,
          reason: "The Task conflicts with the newer main.",
          at: conflictAt,
        },
      };
      items[task5Index] = workItemSchema.parse(
        isResolved
          ? {
              ...shared5,
              state: "ready",
              readyAt: repairedReadyAt,
              updatedAt: repairedReadyAt,
              baseSha: SHA_C,
              tipSha: SHA_D,
              targetSha: SHA_24,
              candidateSha: SHA_25,
              diffStat: " src/records.ts | 10 +++++++---\n test/records.test.ts | 6 ++++++\n 2 files changed, 13 insertions(+), 3 deletions(-)",
              checks: {
                outcome: "passed",
                candidateSha: SHA_25,
                command: "bun test",
                cwd: ".",
                timeoutSec: 900,
                exitCode: 0,
                finishedAt: repairCheckedAt,
                counts: { passed: 44, failed: 0, skipped: 0 },
              },
              reviewVerdict: {
                outcome: "approved",
                summary: "Conflict with #4 resolved cleanly; all tests pass.",
              },
              commit: {
                subject: "Align record lookup with default column",
                author: { name: "Alex Chen", email: "alex@example.com" },
                committer: { name: "Alex Chen", email: "alex@example.com" },
                identityFallback: false,
                signingRequested: false,
              },
            }
          : {
              ...shared5,
              state: "working",
              phase: "repairing",
              updatedAt: new Date(demoNow - 5_000).toISOString(),
              lastActivityAt: new Date(demoNow - 5_000).toISOString(),
              detail: "Merge conflict",
            },
      );
    }
    // Keep only task-4 and task-5 in focus (drop unrelated working/ready clutter) so the conflict state is unmistakable.
    workItemsByProject.set(
      "records",
      items.filter(item => item.id === "task-4" || item.id === "task-5" || item.state === "landed"),
    );
    const keepIds = new Set(["task-4", "task-5"]);
    const filteredEntries = entries.filter(
      entry =>
        entry.kind !== "card" ||
        !("workItemId" in entry.card) ||
        !entry.card.workItemId ||
        keepIds.has(entry.card.workItemId),
    );
    let seq = filteredEntries.at(-1)?.seq ?? 0;
    if (!filteredEntries.some(e => e.kind === "card" && e.card.kind === "task_created" && e.card.workItemId === "task-5")) {
      seq += 1;
      filteredEntries.push(
        conversationEntrySchema.parse({
          id: "card-created-conflict-5",
          projectId: "records",
          seq,
          createdAt: new Date(demoNow - 240_000).toISOString(),
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "task-5",
            taskNumber: 5,
            title: "Align record lookup with default column",
            overlappingWorkItemIds: ["task-4"],
          },
        }),
      );
    }
    if (!filteredEntries.some(e => e.kind === "card" && e.card.kind === "task_ready" && e.card.workItemId === "task-5")) {
      seq += 1;
      filteredEntries.push(
        conversationEntrySchema.parse({
          id: "card-ready-conflict-5",
          projectId: "records",
          seq,
          createdAt: preConflictReadyAt,
          kind: "card",
          card: {
            kind: "task_ready",
            workItemId: "task-5",
            taskNumber: 5,
            title: "Align record lookup with default column",
            candidate: {
              baseSha: SHA_A,
              tipSha: SHA_B,
              targetSha: SHA_C,
              candidateSha: SHA_D,
              diffStat: " src/records.ts | 8 +++++---\n 1 file changed, 5 insertions(+), 3 deletions(-)",
              checks: {
                outcome: "passed",
                candidateSha: SHA_D,
                command: "bun test",
                cwd: ".",
                timeoutSec: 900,
                exitCode: 0,
                finishedAt: preConflictReadyAt,
                counts: { passed: 42, failed: 0, skipped: 0 },
              },
            },
          },
        }),
      );
    }
    entriesByProject.set("records", filteredEntries);
  }

  if (
    boardOptions.tasks === "stopped-review" ||
    boardOptions.tasks === "unreviewed-ready" ||
    boardOptions.tasks === "attempt-reason" ||
    boardOptions.tasks === "also-touches" ||
    boardOptions.merged === "recent" ||
    boardOptions.merge === "conflict-repair" ||
    boardOptions.merge === "conflict-resolved"
  ) {
    const recordsConv = conversationsByProject.get("records");
    if (recordsConv) {
      recordsConv.acceptanceChecks = undefined;
      if (recordsConv.coordinator) {
        recordsConv.coordinator = {
          profileId: recordsConv.coordinator.profileId,
          model: recordsConv.coordinator.model,
          sessionId: recordsConv.coordinator.sessionId,
          status: "idle",
        };
      }
    }
  }

  if (boardOptions.tasks === "review-clock") {
    const recordsConv = conversationsByProject.get("records");
    if (recordsConv) {
      recordsConv.acceptanceChecks = undefined;
      if (recordsConv.coordinator) {
        recordsConv.coordinator = {
          profileId: recordsConv.coordinator.profileId,
          model: recordsConv.coordinator.model,
          sessionId: recordsConv.coordinator.sessionId,
          status: "running",
          activeTurnId: "turn-review-clock-1",
          activity: {
            kind: "thinking",
            turnStartedAt: new Date(demoNow - 45_000).toISOString(),
            lastStep: { kind: "looked", at: new Date(demoNow - 6_000).toISOString() },
          },
        };
      }
    }
    const items = workItemsByProject.get("records") ?? [];
    const keepIds = new Set(["task-24", "task-25", "task-26"]);
    const nextItems = items
      .filter(item => keepIds.has(item.id) || item.state === "landed")
      .map(item => {
        if (item.id === "task-24" && item.state === "reviewing") {
          const { blockedBy: _b, reviewStopped: _rs, ...rest24 } = item;
          return workItemSchema.parse({
            ...rest24,
            workStartedAt: new Date(demoNow - 161_000).toISOString(),
            updatedAt: new Date(demoNow - 120_000).toISOString(),
          });
        }
        if (item.id === "task-25" && item.state === "ready") {
          return workItemSchema.parse({
            ...item,
            readyAt: new Date(demoNow - 180_000).toISOString(),
          });
        }
        if (item.id === "task-26" && item.state === "ready") {
          return workItemSchema.parse({
            ...item,
            readyAt: new Date(demoNow - 120_000).toISOString(),
            checks: {
              outcome: "passed",
              candidateSha: item.candidateSha,
              command: "bun test",
              cwd: ".",
              timeoutSec: 900,
              exitCode: 0,
              finishedAt: new Date(demoNow - 125_000).toISOString(),
              counts: { passed: 18, failed: 0, skipped: 0 },
            },
            reviewVerdict: {
              outcome: "approved",
              summary: "Clean implementation with passing tests.",
            },
          });
        }
        return item;
      });
    workItemsByProject.set("records", nextItems);

    const baseEntries = (entriesByProject.get("records") ?? []).filter(
      entry =>
        entry.id !== "approval-review-24" &&
        (entry.kind !== "card" ||
          ((entry.card.kind !== "approval" && entry.card.kind !== "question") ||
            entry.card.resolution !== null)) &&
        (entry.kind !== "card" ||
          !("workItemId" in entry.card) ||
          !entry.card.workItemId ||
          keepIds.has(entry.card.workItemId)),
    );
    let nextSeq = (baseEntries.at(-1)?.seq ?? 0) + 1;
    const fillerPairs: ConversationEntry[] = [];
    for (let i = 1; i <= 5; i += 1) {
      fillerPairs.push(
        conversationEntrySchema.parse({
          id: `msg-review-clock-user-${i}`,
          projectId: "records",
          seq: nextSeq++,
          createdAt: new Date(demoNow - (300 - i * 25) * 1000).toISOString(),
          kind: "message",
          message: {
            role: "user",
            text: `Follow-up check ${i}: keep existing record ordering and confirm export tests stay green.`,
            anchors: [],
          },
        }),
        conversationEntrySchema.parse({
          id: `msg-review-clock-coord-${i}`,
          projectId: "records",
          seq: nextSeq++,
          createdAt: new Date(demoNow - (295 - i * 25) * 1000).toISOString(),
          kind: "message",
          message: {
            role: "coordinator",
            sessionId: "coordinator-records",
            status: "complete",
            text: `Noted for check ${i}. Existing record ordering is preserved and the export suite passes.`,
          },
        }),
      );
    }
    fillerPairs.push(
      conversationEntrySchema.parse({
        id: DEMO_CJK_EMPHASIS_MSG_ID,
        projectId: "records",
        seq: nextSeq++,
        createdAt: new Date(demoNow - 125_000).toISOString(),
        kind: "message",
        message: {
          role: "coordinator",
          sessionId: "coordinator-records",
          status: "complete",
          text: buildDemoCjkEmphasisReply(getUiLocale()),
        },
      }),
    );
    entriesByProject.set("records", [...baseEntries, ...fillerPairs]);
  }

  if (boardOptions.tasks === "stopped-review") {
    const items = workItemsByProject.get("records") ?? [];
    const t24 = items.find(item => item.id === "task-24");
    if (t24 && t24.state === "reviewing") {
      const { blockedBy: _b, ...rest24 } = t24;
      const stopped24 = workItemSchema.parse({
        ...rest24,
        reviewStopped: true,
        updatedAt: new Date(demoNow - 30_000).toISOString(),
      });
      workItemsByProject.set(
        "records",
        [...items.filter(item => item.state === "landed"), stopped24],
      );
    }
    const entries = (entriesByProject.get("records") ?? []).filter(
      entry =>
        entry.id !== "approval-review-24" &&
        (entry.kind !== "card" ||
          ((entry.card.kind !== "approval" && entry.card.kind !== "question") ||
            entry.card.resolution !== null)),
    );
    const keepIds = new Set(["task-24"]);
    entriesByProject.set(
      "records",
      entries.filter(
        entry =>
          entry.kind !== "card" ||
          !("workItemId" in entry.card) ||
          !entry.card.workItemId ||
          keepIds.has(entry.card.workItemId),
      ),
    );
  }

  if (boardOptions.skips) {
    const knownSkippedTests: SkippedTest[] = [
      { file: "test/test_input.py", name: "test_pandas_dataframe", count: 8 },
      { file: "test/test_input.py", name: "test_numpy_record_array", count: 6 },
      { file: "test/test_optional.py", name: "test_wcwidth_parity", count: 5 },
      { file: "test/test_optional.py", name: "test_attrs_instances", count: 4 },
      { file: "test/test_optional.py", name: "test_polars_dataframe", count: 4 },
      { file: "test/test_markup.py", suite: "TestMarkup", name: "test_latex_optional_pkg", count: 4 },
    ];
    const cleanSkips: CheckSkips = {
      tests: knownSkippedTests,
      omitted: 0,
      comparison: { state: "compared", targetSha: SHA_C, known: 31, new: 0 },
    };
    const newSkips: CheckSkips = {
      tests: [
        {
          file: "test/test_cli.py",
          name: "test_columns_with_spaces",
          count: 1,
          change: "newly_skipped",
        },
        {
          file: "test/test_wide.py",
          suite: "TestWideChars",
          name: "test_cjk_wrap_column",
          count: 1,
          change: "missing",
        },
        ...knownSkippedTests,
      ],
      omitted: 0,
      comparison: { state: "compared", targetSha: SHA_C, known: 31, new: 2 },
    };
    const uncomparedSkips: CheckSkips = {
      tests: knownSkippedTests.slice(0, 3),
      omitted: 12,
      comparison: { state: "not_compared", reason: "target_timed_out" },
    };
    const skipFinishedAt = new Date(demoNow - 90_000).toISOString();
    const cleanTask = workItemSchema.parse({
      id: "task-31",
      projectId: "records",
      number: 31,
      title: "Zero-dependency CJK wide-character alignment",
      brief: "Use stdlib east_asian_width when wcwidth is not installed.",
      profileId: "default:codex",
      model: "gpt-5.3-codex",
      sessionId: "worker-31",
      effectiveMode: { id: "workspace-write", name: "Autonomous" },
      worktreeId: "tree-31",
      branch: "ygg/task-31-cjk-width",
      targetBranch: "master",
      featureIds: boardOptions.board === "groups" ? ["wide-chars"] : ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: new Date(demoNow - 600_000).toISOString(),
      updatedAt: skipFinishedAt,
      readyAt: skipFinishedAt,
      workStartedAt: new Date(demoNow - 540_000).toISOString(),
      lastActivityAt: skipFinishedAt,
      state: "ready",
      baseSha: SHA_C,
      tipSha: SHA_E,
      targetSha: SHA_C,
      candidateSha: SHA_E,
      commit: {
        subject: "Add zero-dependency stdlib wide-character width support",
        author: { name: "Kai", email: "kai@example.com" },
        committer: { name: "Kai", email: "kai@example.com" },
        identityFallback: false,
        signingRequested: false,
      },
      diffStat: "2 files changed, 84 insertions(+), 12 deletions(-)",
      diffFlags: {
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
        existingTestsModified: false,
      },
      checks: {
        outcome: "partial",
        candidateSha: SHA_E,
        command: 'pytest --junitxml="$YGG_JUNIT_PATH" -o junit_family=xunit1',
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: skipFinishedAt,
        counts: { passed: 531, failed: 0, skipped: 31 },
        setup: { outcome: "skipped" },
        skips: cleanSkips,
      },
      falsification: {
        outcome: "skipped",
        reason: "Automatic falsification is disabled",
        reasonCode: "auto_falsify_disabled",
        counts: { falsified: 0, unfalsified: 0, error: 0, missing: 0 },
        finishedAt: skipFinishedAt,
        cases: [],
      },
      reviewVerdict: {
        outcome: "approved",
        summary: "Zero-dependency CJK width calculation works cleanly; all 531 tests pass.",
      },
    });

    const newSkipTask = workItemSchema.parse({
      id: "task-32",
      projectId: "records",
      number: 32,
      title: "Add --columns option to CLI",
      brief: "Allow selecting and reordering columns by name or 1-based index.",
      profileId: "default:codex",
      model: "gpt-5.3-codex",
      sessionId: "worker-32",
      effectiveMode: { id: "workspace-write", name: "Autonomous" },
      worktreeId: "tree-32",
      branch: "ygg/task-32-cli-columns",
      targetBranch: "master",
      featureIds: boardOptions.board === "groups" ? ["cli-flags"] : ["csv"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: new Date(demoNow - 480_000).toISOString(),
      updatedAt: skipFinishedAt,
      readyAt: new Date(demoNow - 60_000).toISOString(),
      workStartedAt: new Date(demoNow - 420_000).toISOString(),
      lastActivityAt: skipFinishedAt,
      state: "ready",
      baseSha: SHA_C,
      tipSha: SHA_D,
      targetSha: SHA_C,
      candidateSha: SHA_D,
      commit: {
        subject: "Add --columns selection option to CLI",
        author: { name: "Kai", email: "kai@example.com" },
        committer: { name: "Kai", email: "kai@example.com" },
        identityFallback: false,
        signingRequested: false,
      },
      diffStat: "2 files changed, 67 insertions(+), 4 deletions(-)",
      diffFlags: {
        testsChanged: true,
        testEntryPointsChanged: false,
        dependencyFilesChanged: false,
        existingTestsModified: true,
      },
      checks: {
        outcome: "partial",
        candidateSha: SHA_D,
        command: 'pytest --junitxml="$YGG_JUNIT_PATH" -o junit_family=xunit1',
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: skipFinishedAt,
        counts: { passed: 529, failed: 0, skipped: 33 },
        setup: { outcome: "skipped" },
        skips: newSkips,
      },
      falsification: {
        outcome: "skipped",
        reason: "The candidate changes no production paths",
        counts: { falsified: 0, unfalsified: 0, error: 0, missing: 0 },
        finishedAt: skipFinishedAt,
        cases: [],
      },
      reviewVerdict: {
        outcome: "concern",
        summary: "Two tests became skipped or missing compared with master.",
      },
    });

    const uncomparedTask = workItemSchema.parse({
      id: "task-33",
      projectId: "records",
      number: 33,
      title: "Add box_cn full-width table format",
      brief: "Add box_cn format using full-width Chinese box-drawing borders.",
      profileId: "default:codex",
      model: "gpt-5.3-codex",
      sessionId: "worker-33",
      effectiveMode: { id: "workspace-write", name: "Autonomous" },
      worktreeId: "tree-33",
      branch: "ygg/task-33-box-cn",
      targetBranch: "master",
      featureIds: boardOptions.board === "groups" ? ["plain-grid"] : ["edit"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: new Date(demoNow - 360_000).toISOString(),
      updatedAt: skipFinishedAt,
      readyAt: new Date(demoNow - 30_000).toISOString(),
      workStartedAt: new Date(demoNow - 300_000).toISOString(),
      lastActivityAt: skipFinishedAt,
      state: "ready",
      baseSha: SHA_C,
      tipSha: SHA_A,
      targetSha: SHA_C,
      candidateSha: SHA_A,
      commit: {
        subject: "Add box_cn full-width table border format",
        author: { name: "Kai", email: "kai@example.com" },
        committer: { name: "Kai", email: "kai@example.com" },
        identityFallback: false,
        signingRequested: false,
      },
      diffStat: "2 files changed, 48 insertions(+), 1 deletion(-)",
      checks: {
        outcome: "partial",
        candidateSha: SHA_A,
        command: 'pytest --junitxml="$YGG_JUNIT_PATH" -o junit_family=xunit1',
        cwd: ".",
        timeoutSec: 900,
        exitCode: 0,
        finishedAt: skipFinishedAt,
        counts: { passed: 518, failed: 0, skipped: 31 },
        setup: { outcome: "skipped" },
        skips: uncomparedSkips,
      },
      reviewVerdict: {
        outcome: "approved",
        summary: "Full-width box_cn borders render cleanly; baseline comparison timed out.",
      },
    });

    const chosen =
      boardOptions.skips === "clean"
        ? [cleanTask]
        : boardOptions.skips === "new"
          ? [newSkipTask]
          : boardOptions.skips === "uncompared"
            ? [uncomparedTask]
            : [cleanTask, newSkipTask, uncomparedTask];
    workItemsByProject.set("records", chosen);
    const readyEntries: ConversationEntry[] = chosen.flatMap((task, idx) => {
      if (task.state !== "ready") return [];
      return [
        {
          id: `ready-skips-${task.number}`,
          projectId: "records",
          seq: 100 + idx,
          createdAt: task.readyAt ?? skipFinishedAt,
          kind: "card" as const,
          card: {
            kind: "task_ready" as const,
            workItemId: task.id,
            taskNumber: task.number,
            candidate: {
              baseSha: task.baseSha,
              tipSha: task.tipSha,
              targetSha: task.targetSha,
              candidateSha: task.candidateSha,
              diffStat: task.diffStat,
              ...(task.commit ? { commit: task.commit } : {}),
              ...(task.diffFlags ? { diffFlags: task.diffFlags } : {}),
              checks: task.checks,
              ...(task.falsification ? { falsification: task.falsification } : {}),
              ...(task.reviewVerdict ? { reviewVerdict: task.reviewVerdict } : {}),
            },
          },
        },
      ];
    });
    entriesByProject.set("records", readyEntries);
  }

  if (boardOptions.tasks === "unreviewed-ready") {
    const items = workItemsByProject.get("records") ?? [];
    const keepIds = new Set(["task-25", "task-26", "task-27"]);
    const nextItems = items
      .filter(item => keepIds.has(item.id) || item.state === "landed")
      .map(item => {
        if (item.id === "task-25" && item.state === "ready") {
          return workItemSchema.parse({
            ...item,
            readyAt: new Date(demoNow - 180_000).toISOString(),
          });
        }
        if (item.id === "task-26" && item.state === "ready") {
          return workItemSchema.parse({
            ...item,
            readyAt: new Date(demoNow - 120_000).toISOString(),
            reviewVerdict: {
              outcome: "not_reviewed",
              summary: "the coordinator was interrupted",
            },
          });
        }
        if (item.id === "task-27" && item.state === "ready") {
          return workItemSchema.parse({
            ...item,
            readyAt: new Date(demoNow - 60_000).toISOString(),
            reviewVerdict: {
              outcome: "not_reviewed",
              code: "no_coordinator",
              summary: "no coordinator",
            },
          });
        }
        return item;
      });
    workItemsByProject.set("records", nextItems);
    const entries = (entriesByProject.get("records") ?? []).filter(
      entry =>
        entry.kind !== "card" ||
        ((entry.card.kind !== "approval" && entry.card.kind !== "question") ||
          entry.card.resolution !== null),
    );
    const updatedVerdictById = new Map<string, NonNullable<WorkItem["reviewVerdict"]>>();
    for (const item of nextItems) {
      if (item.state === "ready" && item.reviewVerdict) {
        updatedVerdictById.set(item.id, item.reviewVerdict);
      }
    }
    entriesByProject.set(
      "records",
      entries
        .filter(
          entry =>
            entry.kind !== "card" ||
            !("workItemId" in entry.card) ||
            !entry.card.workItemId ||
            keepIds.has(entry.card.workItemId),
        )
        .map(entry => {
          if (entry.kind === "card" && entry.card.kind === "task_ready") {
            const verdict = updatedVerdictById.get(entry.card.workItemId);
            if (verdict) {
              return conversationEntrySchema.parse({
                ...entry,
                card: {
                  ...entry.card,
                  candidate: { ...entry.card.candidate, reviewVerdict: verdict },
                },
              });
            }
          }
          return entry;
        }),
    );
  }

  if (boardOptions.tasks === "attempt-reason") {
    const items = workItemsByProject.get("records") ?? [];
    const keepIds = new Set(["task-2", "task-25", "task-26", "task-27", "task-28"]);
    const nextItems = items
      .filter(item => keepIds.has(item.id) || item.state === "landed")
      .map(item => {
        if (item.id === "task-2") {
          return workItemSchema.parse({
            ...item,
            reworkCount: undefined,
            attemptReason: "message",
          });
        }
        if (item.id === "task-25") {
          return workItemSchema.parse({
            ...item,
            reworkCount: 1,
            attemptReason: "review",
          });
        }
        if (item.id === "task-26") {
          return workItemSchema.parse({
            ...item,
            reworkCount: 1,
            attemptReason: undefined,
          });
        }
        if (item.id === "task-27") {
          return workItemSchema.parse({
            ...item,
            reworkCount: 1,
            attemptReason: "checks",
          });
        }
        if (item.id === "task-28") {
          return workItemSchema.parse({
            ...item,
            reworkCount: 1,
            attemptReason: "base",
          });
        }
        return item;
      });
    workItemsByProject.set("records", nextItems);
    const entries = (entriesByProject.get("records") ?? []).filter(
      entry =>
        entry.kind !== "card" ||
        ((entry.card.kind !== "approval" && entry.card.kind !== "question") ||
          entry.card.resolution !== null),
    );
    const filtered = entries.filter(
      entry =>
        entry.kind !== "card" ||
        !("workItemId" in entry.card) ||
        !entry.card.workItemId ||
        keepIds.has(entry.card.workItemId),
    );
    let seq = filtered.at(-1)?.seq ?? 0;
    for (const id of ["task-2", "task-25", "task-26", "task-27", "task-28"]) {
      const task = nextItems.find(item => item.id === id);
      if (!task) continue;
      if (!filtered.some(e => e.kind === "card" && e.card.kind === "task_created" && e.card.workItemId === id)) {
        seq += 1;
        filtered.push(
          conversationEntrySchema.parse({
            id: `card-created-attempt-${id}`,
            projectId: "records",
            seq,
            createdAt: task.createdAt,
            kind: "card",
            card: {
              kind: "task_created",
              workItemId: task.id,
              taskNumber: task.number,
              title: task.title,
              overlappingWorkItemIds: [],
            },
          }),
        );
      }
    }
    entriesByProject.set("records", filtered);
  }

  if (boardOptions.coordinator === "quota-reset") {
    // Two reviews wait for the reset: one for a Task with a feature and one without. No approval holds them up.
    const items = workItemsByProject.get(TROUBLE_PROJECT) ?? [];
    const index = items.findIndex(item => item.id === "task-24");
    if (index >= 0) {
      const { blockedBy: _blockedBy, ...reviewing } = items[index] as Extract<WorkItem, { state: "reviewing" }>;
      items[index] = reviewing;
      items.push({ ...reviewing, id: "limit-1", number: 43, title: "Pin the Node version", featureIds: [] });
    }
    entriesByProject.set(TROUBLE_PROJECT,
      (entriesByProject.get(TROUBLE_PROJECT) ?? []).filter(entry => entry.id !== "approval-review-24"));
  }

  if (boardOptions.decisions === "none") {
    const items = workItemsByProject.get("records") ?? [];
    workItemsByProject.set("records", items.filter(item => item.state !== "ready"));
    const entries = entriesByProject.get("records") ?? [];
    entriesByProject.set("records", entries.filter(entry => entry.kind !== "card" ||
      (entry.card.kind !== "approval" && entry.card.kind !== "question") || entry.card.resolution !== null));
  } else {
    const ready = workItemsByProject.get("records")?.find(item => item.id === "task-1");
    if (ready?.state === "ready") ready.frozenBindingRev = DEMO_FROZEN_BINDING_REV;
  }
  if (boardOptions.decisions === "confirm") {
    const entries = (entriesByProject.get("records") ?? []).filter(entry => entry.kind !== "card" ||
      (entry.card.kind !== "approval" && entry.card.kind !== "question") || entry.card.resolution !== null);
    entriesByProject.set("records", entries);
    let seq = entries.at(-1)?.seq ?? 0;
    for (const [index, title] of ["Add CSV import for records", "Document the export API"].entries()) {
      seq += 1;
      entries.push(conversationEntrySchema.parse({
        id: `task-confirmation-${index + 1}`,
        projectId: "records",
        seq,
        createdAt: new Date(demoNow - (4 - index) * 60_000).toISOString(),
        kind: "card",
        card: {
          kind: "question",
          sessionId: "coordinator-1",
          text: `Start another Task from this request, “${title}”? Reply “confirm” or “decline”.`,
          taskConfirmation: { title },
          resolution: null,
        },
      }));
    }
  }
  if (boardOptions.decisions === "short-answer" || boardOptions.decisions === "two-questions") {
    workItemsByProject.set("records", []);
    const shortQ = buildDemoShortAnswerQuestion(getUiLocale());
    let seq = 1;
    const seeded: ConversationEntry[] = shortQ.leadMessages.map((msg, index) =>
      conversationEntrySchema.parse({
        id: `short-answer-lead-${index + 1}`,
        projectId: "records",
        seq: seq++,
        createdAt: new Date(demoNow - (6 - index) * 60_000).toISOString(),
        kind: "message",
        message:
          msg.role === "user"
            ? { role: "user", text: msg.text, anchors: [] }
            : { role: "coordinator", sessionId: "coordinator-1", status: "complete", text: msg.text },
      }),
    );
    seeded.push(
      conversationEntrySchema.parse({
        id: DEMO_SHORT_ANSWER_QUESTION_ID,
        projectId: "records",
        seq: seq++,
        createdAt: new Date(demoNow - 2 * 60_000).toISOString(),
        kind: "card",
        card: {
          kind: "question",
          sessionId: "coordinator-1",
          text: shortQ.text,
          shortAnswer: shortQ.shortAnswer,
          resolution: null,
        },
      }),
    );
    if (boardOptions.decisions === "two-questions") {
      seeded.push(
        conversationEntrySchema.parse({
          id: DEMO_SECOND_QUESTION_ID,
          projectId: "records",
          seq: seq++,
          createdAt: new Date(demoNow - 60_000).toISOString(),
          kind: "card",
          card: {
            kind: "question",
            sessionId: "coordinator-1",
            text: buildDemoSecondQuestion(getUiLocale()),
            resolution: null,
          },
        }),
      );
    }
    entriesByProject.set("records", seeded);
  }
  if (boardOptions.decisions === "long-question") {
    const items = workItemsByProject.get("records") ?? [];
    workItemsByProject.set("records", items.filter(item => item.state !== "ready"));
    const entries = (entriesByProject.get("records") ?? []).filter(entry => entry.kind !== "card" ||
      (entry.card.kind !== "approval" && entry.card.kind !== "question") || entry.card.resolution !== null);
    entriesByProject.set("records", entries);
    const seq = (entries.at(-1)?.seq ?? 0) + 1;
    entries.push(conversationEntrySchema.parse({
      id: DEMO_LONG_QUESTION_ID,
      projectId: "records",
      seq,
      createdAt: new Date(demoNow - 2 * 60_000).toISOString(),
      kind: "card",
      card: {
        kind: "question",
        sessionId: "coordinator-1",
        text: buildDemoLongQuestionProposal(getUiLocale()),
        resolution: null,
      },
    }));
  }
  if (boardOptions.decisions === "answered-long") {
    const items = workItemsByProject.get("records") ?? [];
    workItemsByProject.set("records", items.filter(item => item.state !== "ready"));
    const entries = (entriesByProject.get("records") ?? []).filter(entry => entry.kind !== "card" ||
      (entry.card.kind !== "approval" && entry.card.kind !== "question") || entry.card.resolution !== null);
    entriesByProject.set("records", entries);
    const copy = buildDemoAnsweredLongQuestion(getUiLocale());
    let seq = (entries.at(-1)?.seq ?? 0) + 1;
    entries.push(
      conversationEntrySchema.parse({
        id: DEMO_ANSWERED_LONG_QUESTION_ID,
        projectId: "records",
        seq: seq++,
        createdAt: new Date(demoNow - 5 * 60_000).toISOString(),
        kind: "card",
        card: {
          kind: "question",
          sessionId: "coordinator-1",
          text: copy.longQuestion,
          resolution: {
            status: "answered",
            messageId: DEMO_ANSWERED_LONG_ANSWER_ID,
            resolvedAt: new Date(demoNow - 4 * 60_000).toISOString(),
          },
        },
      }),
      conversationEntrySchema.parse({
        id: DEMO_ANSWERED_LONG_ANSWER_ID,
        projectId: "records",
        seq: seq++,
        createdAt: new Date(demoNow - 4 * 60_000).toISOString(),
        kind: "message",
        message: {
          role: "user",
          text: copy.longAnswer,
          anchors: [],
          questionCardId: DEMO_ANSWERED_LONG_QUESTION_ID,
        },
      }),
      conversationEntrySchema.parse({
        id: DEMO_ANSWERED_HELD_QUESTION_ID,
        projectId: "records",
        seq: seq++,
        createdAt: new Date(demoNow - 3 * 60_000).toISOString(),
        kind: "card",
        card: {
          kind: "question",
          sessionId: "coordinator-1",
          text: copy.heldQuestion,
          resolution: {
            status: "answered",
            messageId: DEMO_ANSWERED_HELD_ANSWER_ID,
            resolvedAt: new Date(demoNow - 2 * 60_000).toISOString(),
          },
        },
      }),
      conversationEntrySchema.parse({
        id: DEMO_ANSWERED_HELD_ANSWER_ID,
        projectId: "records",
        seq: seq++,
        createdAt: new Date(demoNow - 2 * 60_000).toISOString(),
        kind: "message",
        message: {
          role: "user",
          text: copy.heldAnswer,
          anchors: [],
          questionCardId: DEMO_ANSWERED_HELD_QUESTION_ID,
          held: true,
        },
      }),
      conversationEntrySchema.parse({
        id: DEMO_ANSWERED_NEWEST_MSG_ID,
        projectId: "records",
        seq: seq++,
        createdAt: new Date(demoNow - 60_000).toISOString(),
        kind: "message",
        message: {
          role: "coordinator",
          sessionId: "coordinator-1",
          status: "complete",
          text: copy.newestReply,
        },
      }),
    );
  }
  if (boardOptions.setup === "new") delete appAgentSettings.orchestration.workers;

  if (boardOptions.chain) {
    const chainCommitAuthor = { name: "Alex Chen", email: "alex@example.com" };
    const chainChecks = (candidateSha: string, finishedAt: string, partial = false) =>
      partial
        ? {
            outcome: "partial" as const,
            candidateSha,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0 as const,
            finishedAt,
            counts: { passed: 14, failed: 0, skipped: 2 },
          }
        : {
            outcome: "passed" as const,
            candidateSha,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0 as const,
            finishedAt,
            counts: { passed: 16, failed: 0, skipped: 0 },
          };

    const diffC2 = [
      "diff --git a/src/parser.ts b/src/parser.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/src/parser.ts",
      "@@ -0,0 +1,8 @@",
      "+export type QueryToken = { field: string; value: string };",
      "+export function parseQuery(raw: string): QueryToken[] {",
      "+  return raw.trim().split(/\\s+/).flatMap(part => {",
      "+    const idx = part.indexOf(\":\");",
      "+    if (idx <= 0) return [];",
      "+    return [{ field: part.slice(0, idx), value: part.slice(idx + 1) }];",
      "+  });",
      "+}",
    ].join("\n");
    const diffC3 = [
      "diff --git a/src/query-index.ts b/src/query-index.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/src/query-index.ts",
      "@@ -0,0 +1,8 @@",
      "+import type { QueryToken } from \"./parser.js\";",
      "+export function buildFieldIndex(tokens: readonly QueryToken[]): Map<string, string[]> {",
      "+  const index = new Map<string, string[]>();",
      "+  for (const token of tokens) {",
      "+    index.set(token.field, [...(index.get(token.field) ?? []), token.value]);",
      "+  }",
      "+  return index;",
      "+}",
    ].join("\n");
    const diffC4 = [
      "diff --git a/src/filter.ts b/src/filter.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/src/filter.ts",
      "@@ -0,0 +1,7 @@",
      "+import { buildFieldIndex } from \"./query-index.js\";",
      "+import { parseQuery } from \"./parser.js\";",
      "+export function filterByQuery(raw: string, values: readonly string[]): string[] {",
      "+  const index = buildFieldIndex(parseQuery(raw));",
      "+  const tag = index.get(\"tag\")?.[0];",
      "+  return tag ? values.filter(v => v.includes(tag)) : [...values];",
      "+}",
      "diff --git a/test/filter.test.ts b/test/filter.test.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/test/filter.test.ts",
      "@@ -0,0 +1,6 @@",
      "+import { expect, test } from \"bun:test\";",
      "+import { filterByQuery } from \"../src/filter.js\";",
      "+test(\"filters by tag token\", () => {",
      "+  expect(filterByQuery(\"tag:ops\", [\"ops-1\", \"dev-2\"])).toEqual([\"ops-1\"]);",
      "+});",
    ].join("\n");

    const diffC5 = [
      "diff --git a/src/csv-export.ts b/src/csv-export.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/src/csv-export.ts",
      "@@ -0,0 +1,6 @@",
      "+import { filterByQuery } from \"./filter.js\";",
      "+export function exportMatchesCsv(raw: string, values: readonly string[]): string {",
      "+  const matches = filterByQuery(raw, values);",
      "+  return [\"id\", ...matches].join(\"\\n\");",
      "+}",
    ].join("\n");
    const diffC6 = [
      "diff --git a/src/cli-export.ts b/src/cli-export.ts",
      "new file mode 100644",
      "--- /dev/null",
      "+++ b/src/cli-export.ts",
      "@@ -0,0 +1,6 @@",
      "+import { exportMatchesCsv } from \"./csv-export.js\";",
      "+export function runExportCli(raw: string, values: readonly string[], quiet = false): string {",
      "+  const body = exportMatchesCsv(raw, values);",
      "+  return quiet ? body : `${body}\\n# exported ${values.length} rows`;",
      "+}",
    ].join("\n");

    diffsByTaskId.set("chain-2", diffC2);
    diffsByTaskId.set("chain-3", diffC3);
    diffsByTaskId.set("chain-4", diffC4);
    lineDiffsByTaskId.set("chain-3", {
      baseSha: SHA_E,
      candidateSha: SHA_23,
      diff: [diffC2, diffC3].join("\n"),
    });
    lineDiffsByTaskId.set("chain-4", {
      baseSha: SHA_E,
      candidateSha: SHA_24,
      diff: [diffC2, diffC3, diffC4].join("\n"),
    });

    const isConfirm = boardOptions.chain === "confirm";
    const isLineFive = boardOptions.chain === "line-5";
    const c2ReadyAt = "2026-12-04T08:40:00.000Z";
    const c3ReadyAt = "2026-12-04T08:50:00.000Z";
    const c4ReadyAt = "2026-12-04T09:00:00.000Z";
    const c5ReadyAt = "2026-12-04T09:10:00.000Z";
    const c6ReadyAt = "2026-12-04T09:20:00.000Z";

    const chain2 = workItemSchema.parse({
      id: "chain-2",
      projectId: "records",
      number: 2,
      title: "Add structured query parser",
      brief: "Parse field:value query tokens for record search.",
      profileId: "default:codex",
      branch: "ygg/task-2",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: [],
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T08:30:00.000Z",
      updatedAt: c2ReadyAt,
      readyAt: c2ReadyAt,
      state: "ready",
      baseSha: SHA_E,
      tipSha: SHA_22,
      targetSha: SHA_E,
      candidateSha: SHA_22,
      diffStat: "1 file changed, 8 insertions(+)",
      commit: {
        subject: "feat: add structured query parser",
        body: "Parses field:value tokens without altering existing lookup behavior.",
        author: chainCommitAuthor,
        committer: chainCommitAuthor,
        identityFallback: false,
        signingRequested: false,
      },
      checks: chainChecks(SHA_22, c2ReadyAt),
      reviewVerdict: {
        outcome: "approved",
        summary: "Clean parser implementation with clear token boundaries.",
        mergeNote: DEMO_CHAIN_NOTES.c2.en,
      },
    });

    const chain3 = workItemSchema.parse({
      id: "chain-3",
      projectId: "records",
      number: 3,
      title: "Index parsed query fields",
      brief: "Build an in-memory field index on top of the structured query parser.",
      profileId: "default:codex",
      branch: "ygg/task-3",
      targetBranch: "main",
      featureIds: ["lookup"],
      dependsOn: ["chain-2"],
      buildsOn: { workItemId: "chain-2", taskNumber: 2, candidateSha: SHA_22 },
      mergeFirst: 2,
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T08:42:00.000Z",
      updatedAt: c3ReadyAt,
      readyAt: c3ReadyAt,
      state: "ready",
      baseSha: SHA_22,
      tipSha: SHA_23,
      targetSha: SHA_22,
      candidateSha: SHA_23,
      diffStat: "1 file changed, 8 insertions(+)",
      commit: {
        subject: "feat: index parsed query fields",
        author: chainCommitAuthor,
        committer: chainCommitAuthor,
        identityFallback: false,
        signingRequested: false,
      },
      checks: chainChecks(SHA_23, c3ReadyAt, isConfirm),
      reviewVerdict: {
        outcome: "approved",
        summary: "Builds cleanly on `#2`'s `parseQuery` tokens and `QueryToken` types.",
        mergeNote: DEMO_CHAIN_NOTES.c3.en,
      },
    });

    const chain4 = workItemSchema.parse({
      id: "chain-4",
      projectId: "records",
      number: 4,
      title: "Filter records using query index",
      brief: "Use the field index from #3 to filter records by tag tokens.",
      profileId: "default:claude",
      branch: "ygg/task-4",
      targetBranch: "main",
      featureIds: ["csv"],
      dependsOn: ["chain-3"],
      buildsOn: { workItemId: "chain-3", taskNumber: 3, candidateSha: SHA_23 },
      mergeFirst: 3,
      mergeLine: isLineFive
        ? undefined
        : isConfirm
          ? {
              enabled: false,
              taskNumber: 3,
              code: "confirmation_required",
              reason: "Task #3 requires confirmation before merging.",
            }
          : {
              enabled: true,
              candidates: [
                {
                  workItemId: "chain-2",
                  taskNumber: 2,
                  candidateSha: SHA_22,
                  title: chain2.title,
                  subject: "feat: add structured query parser",
                  mergeNote: DEMO_CHAIN_NOTES.c2.en,
                },
                {
                  workItemId: "chain-3",
                  taskNumber: 3,
                  candidateSha: SHA_23,
                  title: chain3.title,
                  subject: "feat: index parsed query fields",
                  mergeNote: DEMO_CHAIN_NOTES.c3.en,
                },
                {
                  workItemId: "chain-4",
                  taskNumber: 4,
                  candidateSha: SHA_24,
                  title: "Filter records using query index",
                  subject: "feat: filter records with the query index",
                  mergeNote: DEMO_CHAIN_NOTES.c4.en,
                },
              ],
            },
      overlappingWorkItemIds: [],
      createdAt: "2026-12-04T08:52:00.000Z",
      updatedAt: c4ReadyAt,
      readyAt: c4ReadyAt,
      state: "ready",
      baseSha: SHA_23,
      tipSha: SHA_24,
      targetSha: SHA_23,
      candidateSha: SHA_24,
      diffStat: "2 files changed, 13 insertions(+)",
      commit: {
        subject: "feat: filter records with the query index",
        author: chainCommitAuthor,
        committer: chainCommitAuthor,
        identityFallback: false,
        signingRequested: false,
      },
      checks: chainChecks(SHA_24, c4ReadyAt),
      reviewVerdict: {
        outcome: "approved",
        summary: "Adds `tag:` filtering via `filterByQuery` with focused unit coverage.",
        mergeNote: DEMO_CHAIN_NOTES.c4.en,
      },
    });

    if (isLineFive) {
      diffsByTaskId.set("chain-5", diffC5);
      diffsByTaskId.set("chain-6", diffC6);
      lineDiffsByTaskId.set("chain-5", {
        baseSha: SHA_E,
        candidateSha: SHA_25,
        diff: [diffC2, diffC3, diffC4, diffC5].join("\n"),
      });
      lineDiffsByTaskId.set("chain-6", {
        baseSha: SHA_E,
        candidateSha: SHA_26,
        diff: [diffC2, diffC3, diffC4, diffC5, diffC6].join("\n"),
      });

      const chain5Ready = workItemSchema.parse({
        id: "chain-5",
        projectId: "records",
        number: 5,
        title: "Export filtered matches to CSV",
        brief: "Export records matched by the query filter on top of #4.",
        profileId: "default:codex",
        branch: "ygg/task-5",
        targetBranch: "main",
        featureIds: ["csv"],
        dependsOn: ["chain-4"],
        buildsOn: { workItemId: "chain-4", taskNumber: 4, candidateSha: SHA_24 },
        mergeFirst: 4,
        overlappingWorkItemIds: [],
        createdAt: "2026-12-04T09:02:00.000Z",
        updatedAt: c5ReadyAt,
        readyAt: c5ReadyAt,
        state: "ready",
        baseSha: SHA_24,
        tipSha: SHA_25,
        targetSha: SHA_24,
        candidateSha: SHA_25,
        diffStat: "1 file changed, 6 insertions(+)",
        commit: {
          subject: "feat: export filtered query matches to CSV",
          author: chainCommitAuthor,
          committer: chainCommitAuthor,
          identityFallback: false,
          signingRequested: false,
        },
        checks: chainChecks(SHA_25, c5ReadyAt),
        reviewVerdict: {
          outcome: "approved",
          summary: "Exports filtered matches with deterministic column order.",
          mergeNote: DEMO_CHAIN_NOTES.c5.en,
        },
      });

      const chain6Ready = workItemSchema.parse({
        id: "chain-6",
        projectId: "records",
        number: 6,
        title: "Add CLI summary flag for CSV export",
        brief: "Print an export summary line with a --quiet option on top of #5.",
        profileId: "default:claude",
        branch: "ygg/task-6",
        targetBranch: "main",
        featureIds: ["csv"],
        dependsOn: ["chain-5"],
        buildsOn: { workItemId: "chain-5", taskNumber: 5, candidateSha: SHA_25 },
        mergeFirst: 5,
        mergeLine: {
          enabled: true,
          candidates: [
            {
              workItemId: "chain-2",
              taskNumber: 2,
              candidateSha: SHA_22,
              title: chain2.title,
              subject: "feat: add structured query parser",
              mergeNote: DEMO_CHAIN_NOTES.c2.en,
            },
            {
              workItemId: "chain-3",
              taskNumber: 3,
              candidateSha: SHA_23,
              title: chain3.title,
              subject: "feat: index parsed query fields",
              mergeNote: DEMO_CHAIN_NOTES.c3.en,
            },
            {
              workItemId: "chain-4",
              taskNumber: 4,
              candidateSha: SHA_24,
              title: chain4.title,
              subject: "feat: filter records with the query index",
              mergeNote: DEMO_CHAIN_NOTES.c4.en,
            },
            {
              workItemId: "chain-5",
              taskNumber: 5,
              candidateSha: SHA_25,
              title: chain5Ready.title,
              subject: "feat: export filtered query matches to CSV",
              mergeNote: DEMO_CHAIN_NOTES.c5.en,
            },
            {
              workItemId: "chain-6",
              taskNumber: 6,
              candidateSha: SHA_26,
              title: "Add CLI summary flag for CSV export",
              subject: "feat: add CLI export summary with --quiet flag",
              mergeNote: DEMO_CHAIN_NOTES.c6.en,
            },
          ],
        },
        overlappingWorkItemIds: [],
        createdAt: "2026-12-04T09:12:00.000Z",
        updatedAt: c6ReadyAt,
        readyAt: c6ReadyAt,
        state: "ready",
        baseSha: SHA_25,
        tipSha: SHA_26,
        targetSha: SHA_25,
        candidateSha: SHA_26,
        diffStat: "1 file changed, 6 insertions(+)",
        commit: {
          subject: "feat: add CLI export summary with --quiet flag",
          author: chainCommitAuthor,
          committer: chainCommitAuthor,
          identityFallback: false,
          signingRequested: false,
        },
        checks: chainChecks(SHA_26, c6ReadyAt),
        reviewVerdict: {
          outcome: "approved",
          summary: "Clean CLI summary output with --quiet opt-out.",
          mergeNote: DEMO_CHAIN_NOTES.c6.en,
        },
      });

      const chain7Waiting = workItemSchema.parse({
        id: "chain-7",
        projectId: "records",
        number: 7,
        title: "Write export timing metrics",
        brief: "Record export duration once the line has room.",
        profileId: "default:codex",
        branch: "ygg/task-7",
        targetBranch: "main",
        featureIds: ["csv"],
        dependsOn: ["chain-6"],
        overlappingWorkItemIds: [],
        createdAt: "2026-12-04T09:22:00.000Z",
        updatedAt: "2026-12-04T09:22:00.000Z",
        state: "waiting",
        wait: {
          reason: "dependency",
          dependency: { code: "line_full", workItemId: "chain-6", taskNumber: 6 },
          detail: "Line full; waiting for #6 to merge",
          owner: { kind: "work_item", workItemId: "chain-6" },
          since: "2026-12-04T09:22:00.000Z",
          nextCheckAt: "2026-12-04T09:27:00.000Z",
        },
      });

      workItemsByProject.set("records", [chain2, chain3, chain4, chain5Ready, chain6Ready, chain7Waiting]);
      entriesByProject.set("records", [
        conversationEntrySchema.parse({
          id: "chain-msg-user",
          projectId: "records",
          seq: 1,
          createdAt: "2026-12-04T08:28:00.000Z",
          kind: "message",
          message: {
            role: "user",
            text: "Add structured query parsing, indexing, filtering, CSV export, CLI summary, and timing metrics in order.",
            anchors: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-2",
          projectId: "records",
          seq: 2,
          createdAt: "2026-12-04T08:30:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-2",
            taskNumber: 2,
            title: chain2.title,
            featureIds: ["lookup"],
            overlappingWorkItemIds: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-3",
          projectId: "records",
          seq: 3,
          createdAt: "2026-12-04T08:42:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-3",
            taskNumber: 3,
            title: chain3.title,
            featureIds: ["lookup"],
            overlappingWorkItemIds: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-4",
          projectId: "records",
          seq: 4,
          createdAt: "2026-12-04T08:52:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-4",
            taskNumber: 4,
            title: chain4.title,
            featureIds: ["csv"],
            overlappingWorkItemIds: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-5",
          projectId: "records",
          seq: 5,
          createdAt: "2026-12-04T09:02:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-5",
            taskNumber: 5,
            title: chain5Ready.title,
            featureIds: ["csv"],
            overlappingWorkItemIds: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-6",
          projectId: "records",
          seq: 6,
          createdAt: "2026-12-04T09:12:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-6",
            taskNumber: 6,
            title: chain6Ready.title,
            featureIds: ["csv"],
            overlappingWorkItemIds: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-7",
          projectId: "records",
          seq: 7,
          createdAt: "2026-12-04T09:22:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-7",
            taskNumber: 7,
            title: chain7Waiting.title,
            featureIds: ["csv"],
            overlappingWorkItemIds: [],
          },
        }),
      ]);
    } else {
      const chain5 = workItemSchema.parse({
        id: "chain-5",
        projectId: "records",
        number: 5,
        title: "Export filtered matches to CSV",
        brief: "Export records matched by the query filter once #4 has merged.",
        profileId: "default:codex",
        branch: "ygg/task-5",
        targetBranch: "main",
        featureIds: ["csv"],
        dependsOn: ["chain-4"],
        overlappingWorkItemIds: [],
        createdAt: "2026-12-04T09:02:00.000Z",
        updatedAt: "2026-12-04T09:02:00.000Z",
        state: "waiting",
        wait: {
          reason: "dependency",
          dependency: { code: "merge", workItemId: "chain-4", taskNumber: 4 },
          detail: "Waiting for #4 to merge",
          owner: { kind: "work_item", workItemId: "chain-4" },
          since: "2026-12-04T09:02:00.000Z",
          nextCheckAt: "2026-12-04T09:07:00.000Z",
        },
      });

      workItemsByProject.set("records", [chain2, chain3, chain4, chain5]);
      entriesByProject.set("records", [
        conversationEntrySchema.parse({
          id: "chain-msg-user",
          projectId: "records",
          seq: 1,
          createdAt: "2026-12-04T08:28:00.000Z",
          kind: "message",
          message: {
            role: "user",
            text: "Add structured query parsing, indexing, filtering, and CSV export in order.",
            anchors: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-2",
          projectId: "records",
          seq: 2,
          createdAt: "2026-12-04T08:30:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-2",
            taskNumber: 2,
            title: chain2.title,
            featureIds: ["lookup"],
            overlappingWorkItemIds: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-3",
          projectId: "records",
          seq: 3,
          createdAt: "2026-12-04T08:42:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-3",
            taskNumber: 3,
            title: chain3.title,
            featureIds: ["lookup"],
            overlappingWorkItemIds: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-4",
          projectId: "records",
          seq: 4,
          createdAt: "2026-12-04T08:52:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-4",
            taskNumber: 4,
            title: chain4.title,
            featureIds: ["csv"],
            overlappingWorkItemIds: [],
          },
        }),
        conversationEntrySchema.parse({
          id: "chain-card-5",
          projectId: "records",
          seq: 5,
          createdAt: "2026-12-04T09:02:00.000Z",
          kind: "card",
          card: {
            kind: "task_created",
            workItemId: "chain-5",
            taskNumber: 5,
            title: chain5.title,
            featureIds: ["csv"],
            overlappingWorkItemIds: [],
          },
        }),
      ]);
    }
  }
  // The one project whose coordinator the URL broke, and how. Cleared once it runs again.
  let trouble: DemoCoordinatorTrouble | undefined =
    boardOptions.coordinator === "none" || boardOptions.coordinator === "offline" ? undefined : boardOptions.coordinator;
  /** The troubled coordinator's profile changed and nobody has confirmed it yet. */
  const profileChanged = (projectId: string) => projectId === TROUBLE_PROJECT && Boolean(trouble?.startsWith("changed"));
  const demoChanges = (): CoordinatorConfigurationChange[] | undefined =>
    trouble === "changed-busy" ? undefined : DEMO_CHANGES.slice(0, trouble === "changed-wake" ? undefined : 2);
  const refuseChanged = () => new ApiClientError(409, DEMO_CHANGED, "coordinator_configuration_changed", demoChanges());
  function seedCoordinatorTrouble(kind: DemoCoordinatorTrouble) {
    const conversation = conversationsByProject.get(TROUBLE_PROJECT)!;
    const { profileId, model } = conversation.coordinator!;
    if (kind === "stopped-held" || kind === "running-queued") {
      // Keep the demo uncluttered so the stopped/held/queued messages and composer notes are clear.
      const baseEntries = getProjectEntries(TROUBLE_PROJECT).filter(
        entry =>
          entry.kind !== "card" ||
          ((entry.card.kind !== "approval" && entry.card.kind !== "question") ||
            entry.card.resolution !== null),
      );
      const { stoppedText, heldText } = buildDemoStopPairTexts(getUiLocale());
      let seq = (baseEntries.at(-1)?.seq ?? 0) + 1;
      const firstTs = new Date(demoNow - 4_000).toISOString();
      const secondTs = new Date(demoNow - 2_000).toISOString();
      baseEntries.push(
        conversationEntrySchema.parse({
          id: DEMO_STOPPED_MSG_ID,
          projectId: TROUBLE_PROJECT,
          seq: seq++,
          createdAt: firstTs,
          kind: "message",
          message: {
            role: "user",
            text: stoppedText,
            anchors: [],
            ...(kind === "stopped-held" ? { stopped: true as const } : {}),
          },
        }),
        conversationEntrySchema.parse({
          id: DEMO_HELD_MSG_ID,
          projectId: TROUBLE_PROJECT,
          seq: seq++,
          createdAt: secondTs,
          kind: "message",
          message: {
            role: "user",
            text: heldText,
            anchors: [],
            ...(kind === "stopped-held" ? { held: true as const } : {}),
          },
        }),
      );
      entriesByProject.set(TROUBLE_PROJECT, baseEntries);
      workItemsByProject.set(
        TROUBLE_PROJECT,
        (workItemsByProject.get(TROUBLE_PROJECT) ?? []).filter(item => item.state === "landed"),
      );
      conversationsByProject.set(TROUBLE_PROJECT, {
        projectId: TROUBLE_PROJECT,
        waitingMessageIds: [DEMO_HELD_MSG_ID],
        coordinator:
          kind === "running-queued"
            ? {
                profileId,
                ...(model && { model }),
                sessionId: "coordinator-records",
                status: "running",
                activeTurnId: "turn-running-queued-1",
                activity: {
                  kind: "thinking",
                  turnStartedAt: firstTs,
                  lastStep: { kind: "looked", at: new Date(demoNow - 1_000).toISOString() },
                },
              }
            : {
                profileId,
                ...(model && { model }),
                sessionId: null,
                status: "closed",
                detail: "Your next message starts the coordinator.",
              },
      });
      return;
    }
    const stopped = kind.startsWith("waiting") || (kind.startsWith("changed") && kind !== "changed-wake");
    const changes = demoChanges();
    const waitingIds = kind.endsWith("-empty") ? [] : ["msg-waiting"];
    if (waitingIds.length) {
      const entries = getProjectEntries(TROUBLE_PROJECT);
      entries.push({
        id: "msg-waiting",
        projectId: TROUBLE_PROJECT,
        seq: (entries.at(-1)?.seq ?? 0) + 1,
        createdAt: nextDemoTimestamp(TROUBLE_PROJECT),
        kind: "message",
        message: { role: "user", text: "Add a CSV import next to the export.", anchors: [] },
      });
      if (kind === "error-reply") {
        const reply = (text: string, failure?: true) => entries.push({
          id: `msg-${failure ? "failure" : "half"}`,
          projectId: TROUBLE_PROJECT,
          seq: entries.at(-1)!.seq + 1,
          createdAt: nextDemoTimestamp(TROUBLE_PROJECT),
          kind: "message",
          message: { role: "coordinator", text, sessionId: "coordinator-1", status: "complete", ...(failure && { failure }) },
        });
        reply("The import needs **two** steps:\n\n1. Read the header row");
        reply(DEMO_API_ERROR, true);
      }
    }
    conversationsByProject.set(TROUBLE_PROJECT, {
      ...conversation,
      waitingMessageIds: waitingIds,
      coordinator: {
        profileId,
        ...(model && { model }),
        sessionId: null,
        status: stopped ? "closed" : "error",
        ...(kind.startsWith("error") && { detail: kind === "error-reply" ? DEMO_API_ERROR : DEMO_REFUSED_MODEL }),
        ...(kind.startsWith("changed") && {
          detail: DEMO_CHANGED, errorCode: "coordinator_configuration_changed" as const,
          ...(changes && { configurationChanges: changes }),
        }),
        ...(kind.startsWith("quota") && {
          detail: "quota",
          quotaError: {
            model: model ?? profileId, hint: "Choose another model.", code: "choose_another_model" as const,
            since: new Date(Date.now() - 20 * 60_000).toISOString(),
            ...(kind === "quota-reset" && { resetsAt: new Date(Date.now() + DEMO_QUOTA_RESET_MS).toISOString() }),
          },
        }),
      },
    });
    if (kind === "quota-reset") {
      setTimeout(() => {
        const current = conversationsByProject.get(TROUBLE_PROJECT);
        if (trouble !== "quota-reset" || current?.coordinator?.status !== "error") return;
        trouble = "waiting";
        moveCoordinator("closed", current.waitingMessageIds ?? []);
      }, DEMO_QUOTA_RESET_MS);
    }
  }

  function unansweredMessageId(
    entries: readonly ConversationEntry[],
    excludeIds?: ReadonlySet<string>,
  ): string | undefined {
    const routed = new Set(entries.flatMap(entry =>
      entry.kind === "card" && entry.card.kind === "task_routed" ? [entry.card.messageId] : []));
    const last = entries
      .filter(entry => entry.kind === "message" && !routed.has(entry.id) && !excludeIds?.has(entry.id))
      .at(-1);
    return last?.kind === "message" && last.message.role === "user" ? last.id : undefined;
  }

  /** Publishes the troubled coordinator's next state. */
  function moveCoordinator(
    status: ProjectCoordinator["status"],
    waitingMessageIds: string[],
    extra: Partial<ProjectCoordinator> = {},
  ) {
    const conversation = conversationsByProject.get(TROUBLE_PROJECT)!;
    const {
      detail: _detail, errorCode: _code, configurationChanges: _changes, quotaError: _quota, activeTurnId: _turn, ...coordinator
    } = conversation.coordinator!;
    const next: ProjectConversation = {
      ...conversation,
      waitingMessageIds,
      coordinator: { ...coordinator, status, ...extra },
    };
    const revision = nextRev(TROUBLE_PROJECT);
    conversationsByProject.set(TROUBLE_PROJECT, next);
    emit({ type: "m8_conversation", revision, conversation: next });
    return { revision, conversation: next };
  }

  let startTimer: ReturnType<typeof setTimeout> | undefined;
  /** A start that Stop can still end. */
  function beginStart(waiting: string[]) {
    const response = moveCoordinator("starting", waiting, { activeTurnId: `turn-start-${++nextIdCounter}` });
    startTimer = setTimeout(() => {
      // The refused model is refused again until another one is selected.
      if (trouble === "error") moveCoordinator("error", waiting, { detail: DEMO_REFUSED_MODEL });
      else deliverWaiting();
    }, trouble === "waiting-slow" ? DEMO_SLOW_START_MS : DEMO_START_MS * 2);
    return response;
  }

  /** The coordinator runs: every waiting message is answered once, and any `held` mark is cleared. */
  function deliverWaiting() {
    const waiting = conversationsByProject.get(TROUBLE_PROJECT)!.waitingMessageIds ?? [];
    trouble = undefined;
    const sessionId = `coordinator-${++nextIdCounter}`;
    const { revision } = moveCoordinator("idle", [], { sessionId });
    const entries = getProjectEntries(TROUBLE_PROJECT);
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index]!;
      if (!waiting.includes(entry.id) || entry.kind !== "message" || entry.message.role !== "user") continue;
      if (entry.message.held) {
        const { held: _cleared, ...restMessage } = entry.message;
        entries[index] = { ...entry, message: restMessage };
        emit({ type: "m8_conversation_entry", revision, entry: entries[index] });
      }
      appendEntry(TROUBLE_PROJECT, {
        id: `msg-${++nextIdCounter}`,
        projectId: TROUBLE_PROJECT,
        seq: (entries.at(-1)?.seq ?? 0) + 1,
        createdAt: nextDemoTimestamp(TROUBLE_PROJECT),
        kind: "message",
        message: {
          role: "coordinator",
          text: `Received: "${entry.message.text.split("\n")[0]}". In demo mode, coordinator replies are simulated.`,
          sessionId,
          status: "complete",
        },
      }, revision);
    }
  }

  if (boardOptions.coordinator === "none") {
    for (const settings of settingsByProject.values()) {
      settings.coordinatorProfileId = null;
      delete settings.agents?.orchestration?.coordinator;
    }
    for (const conversation of conversationsByProject.values()) conversation.coordinator = null;
  }

  function getProjectWorkItems(projectId: string): WorkItem[] {
    findProject(projectId);
    let items = workItemsByProject.get(projectId);
    if (!items) {
      items = [];
      workItemsByProject.set(projectId, items);
    }
    return items;
  }

  function getProjectEntries(projectId: string): ConversationEntry[] {
    findProject(projectId);
    let entries = entriesByProject.get(projectId);
    if (!entries) {
      entries = [];
      entriesByProject.set(projectId, entries);
    }
    return entries;
  }

  const demoClockByProject = new Map<string, number>();
  function nextDemoTimestamp(projectId: string): string {
    let cursor = demoClockByProject.get(projectId);
    if (cursor === undefined) {
      let latest = 0;
      for (const item of workItemsByProject.get(projectId) ?? []) {
        for (const iso of [
          item.updatedAt,
          item.createdAt,
          item.state === "landed" ? item.landedAt : undefined,
        ]) {
          if (!iso) continue;
          const ts = Date.parse(iso);
          if (Number.isFinite(ts) && ts > latest) latest = ts;
        }
      }
      for (const entry of entriesByProject.get(projectId) ?? []) {
        const ts = Date.parse(entry.createdAt);
        if (Number.isFinite(ts) && ts > latest) latest = ts;
      }
      cursor = latest > 0 ? latest : Date.now();
    }
    const next = cursor + 1_000;
    demoClockByProject.set(projectId, next);
    return new Date(next).toISOString();
  }

  if (trouble) seedCoordinatorTrouble(trouble);

  const lastEmittedBoardM8Rev = new Map<string, number>();
  const seenCommitByProject = new Map<string, string | null>([["records", SHA_C]]);
  const boardBaseCache = new Map<
    string,
    { key: string; base: BoardSceneBase; baseScene: BoardScene; language?: string }
  >();
  let nextBoardBaseSeq = 1;

  function emitBoardM8(projectId: string, rev: number) {
    if (!boardViewByProject.has(projectId)) return;
    if ((lastEmittedBoardM8Rev.get(projectId) ?? -1) >= rev) return;
    lastEmittedBoardM8Rev.set(projectId, rev);
    emit({ type: "board_m8", projectId, revision: rev });
  }

  function appendEntry(projectId: string, entry: ConversationEntry, rev: number) {
    const entries = getProjectEntries(projectId);
    entries.push(entry);
    emit({ type: "m8_conversation_entry", revision: rev, entry });
    if (entry.kind === "card") {
      emitBoardM8(projectId, rev);
    }
  }

  function updateWorkItem(item: WorkItem, rev: number) {
    const items = getProjectWorkItems(item.projectId);
    const idx = items.findIndex(existing => existing.id === item.id);
    if (idx >= 0) items[idx] = item;
    else items.push(item);
    emit({ type: "m8_work_item", revision: rev, workItem: localizeDemoWorkItem(item) });
    emitBoardM8(item.projectId, rev);
  }

  function rememberRebuild(task: WorkItem, rev: number, at: string): WorkItem {
    const rebuilding = rebuildingFrom(task, at);
    updateWorkItem(rebuilding, rev);
    const entries = getProjectEntries(task.projectId);
    appendEntry(task.projectId, {
      id: `card-${++nextCardCounter}`,
      projectId: task.projectId,
      seq: (entries.at(-1)?.seq ?? 0) + 1,
      createdAt: at,
      kind: "card",
      card: {
        kind: "task_rebuilding",
        workItemId: task.id,
        taskNumber: task.number,
        refusedCandidateSha: SHA_9,
        newTargetSha: SHA_E,
        detail: "The target branch moved. Rebuilding and retesting on the new target.",
        mergeRemembered: true,
      },
    }, rev);
    return rebuilding;
  }

  function buildBoardSceneWithBase(
    projectId: string,
    fresh: boolean,
  ): BoardSceneM8RefreshResponse | null {
    const view = boardViewByProject.get(projectId);
    if (!view) return null;
    const seenCommit = seenCommitByProject.get(projectId) ?? null;
    const runId = view.runningRun?.id ?? view.lastRun?.id ?? null;
    const concernsKey =
      projectId === "records"
        ? [...acceptanceConcerns.entries()]
            .map(([fid, entry]) => `${fid}:${entry.unseen ? 1 : 0}`)
            .join(",")
        : "";
    const cacheKey = JSON.stringify([
      view.head,
      view.boardRev,
      view.boardSync,
      view.hasTestCommand,
      runId,
      view.runningVerify?.id ?? null,
      seenCommit,
      concernsKey,
    ]);

    let entry = boardBaseCache.get(projectId);
    if (fresh || !entry || entry.key !== cacheKey) {
      const baseScene = compileBoardScene(view, {
        acceptanceConcerns: projectId === "records" ? acceptanceConcerns : undefined,
      });
      const base: BoardSceneBase = {
        seq: nextBoardBaseSeq++,
        head: view.head,
        boardRev: view.boardRev,
        runId,
        seenCommit,
      };
      entry = { key: cacheKey, base, baseScene, language: view.language };
      boardBaseCache.set(projectId, entry);
    }

    const workItems = getProjectWorkItems(projectId);
    const cards = getProjectEntries(projectId).filter(
      (item): item is ConversationCardEntry => item.kind === "card",
    );
    const tasks = new Map<string, BoardM8TaskContext>();
    for (const item of workItems) {
      const ctx: BoardM8TaskContext = {};
      if (item.state === "ready" && acceptanceResult(item.acceptance)?.outcome === "fail") {
        ctx.acceptanceFailed = true;
      }
      if (item.id === "task-2") {
        ctx.executing = true;
        ctx.observedFeatureIds = ["lookup"];
      } else if (item.id === "also-1") {
        ctx.executing = true;
        ctx.observedFeatureIds = ["lookup", "edit", "links", "csv", "summary", "audit-log"];
      } else if (item.id === "task-32") {
        ctx.executing = true;
        ctx.observedFeatureIds = ["edit"];
      } else if (item.id.startsWith("loose-")) {
        ctx.executing = true;
      } else if (item.id === "task-24") {
        ctx.executing = false;
        ctx.observedFeatureIds = ["lookup"];
      } else if ((item.id === "task-33" || item.id === "task-36") && item.state === "landed") {
        ctx.mergedFeatureIds = ["audit-log"];
      } else if (boardOptions.merged === "recent" && item.state === "landed") {
        ctx.mergedFeatureIds = [...item.featureIds];
        if (item.id === "recent-4") {
          ctx.touchedFeatureIds = ["csv", "lookup"];
        } else if (item.id === "recent-5") {
          ctx.touchedFeatureIds = ["audit-log", "lookup", "csv", "edit", "links"];
        } else {
          ctx.touchedFeatureIds = [...item.featureIds];
        }
      } else if (
        boardOptions.see === "work" &&
        item.state === "landed" &&
        item.featureIds.length > 0
      ) {
        ctx.mergedFeatureIds = [...item.featureIds];
      }
      if (item.state === "landed" && !ctx.touchedFeatureIds) {
        ctx.touchedFeatureIds = [...item.featureIds, ...ctx.mergedFeatureIds ?? []];
      }
      if (
        ctx.acceptanceFailed ||
        ctx.executing !== undefined ||
        ctx.observedFeatureIds ||
        ctx.mergedFeatureIds ||
        ctx.touchedFeatureIds
      ) {
        tasks.set(item.id, ctx);
      }
    }
    const revision = projectRevisions.get(projectId) ?? 0;
    const localizedWorkItems = workItems.map(localizeDemoWorkItem);
    const localizedById = new Map(localizedWorkItems.map(item => [item.id, item] as const));
    const section = compileBoardSceneM8(
      entry.baseScene,
      {
        revision, workItems: localizedWorkItems, cards, tasks, includeWorkStatus: true,
        independentAcceptance:
          boardOptions.verified !== "off" &&
          boardOptions.board !== "groups" &&
          projectId !== "empty-repo",
        ...(boardOptions.merged === "clone" && {
          finishedFeatureIds: view.features
            .filter(f => f.samples.length > 0 && f.samples.every(sample => sample.status.startsWith("passed")))
            .map(f => f.id),
        }),
        ...(boardOptions.verified === "none" && { acceptanceUnavailable: DEMO_ACCEPTANCE_UNAVAILABLE }),
      },
      entry.language,
    );
    for (const ready of section.ready) {
      const live = localizedById.get(ready.workItemId);
      if (!live) continue;
      if (live.mergeLine) ready.mergeLine = live.mergeLine;
      if (live.mergeLineResult) ready.mergeLineResult = live.mergeLineResult;
    }
    const scene = applyBoardSceneM8(entry.baseScene, section);
    return boardSceneM8RefreshResponseSchema.parse({
      base: entry.base,
      revision: section.revision,
      scene,
    });
  }

  const m8: M8Client = {
    async getConversation(projectId, query) {
      findProject(projectId);
      const rev = projectRevisions.get(projectId) ?? 0;
      const conversation = conversationsByProject.get(projectId) ?? {
        projectId,
        coordinator: null,
      };
      const all = [...getProjectEntries(projectId)].sort((a, b) => a.seq - b.seq);
      const beforeSeq = query?.beforeSeq;
      const limit = query?.limit ?? 100;
      const eligible =
        beforeSeq !== undefined ? all.filter(entry => entry.seq < beforeSeq) : all;
      const pageEntries = eligible.slice(Math.max(0, eligible.length - limit)).map(localizeDemoEntry);
      const oldestSeq = pageEntries[0]?.seq ?? null;
      const hasMore = oldestSeq !== null && eligible.some(entry => entry.seq < oldestSeq);
      const pendingDecisions = all.filter(
        (entry): entry is PendingDecisionEntry =>
          entry.kind === "card" &&
          (entry.card.kind === "approval" || entry.card.kind === "question") &&
          entry.card.resolution === null,
      );
      return {
        revision: rev,
        conversation,
        entries: pageEntries,
        pendingDecisions,
        nextBeforeSeq: hasMore ? oldestSeq : null,
      };
    },

    async sendConversationMessage(projectId, payload) {
      findProject(projectId);
      const settings = settingsByProject.get(projectId);
      const conversation = conversationsByProject.get(projectId);
      const configuredCoord =
        settings?.agents?.orchestration?.coordinator ??
        conversation?.coordinator ??
        (settings?.coordinatorProfileId ? { profileId: settings.coordinatorProfileId } : null);
      const entries = getProjectEntries(projectId);
      const items = getProjectWorkItems(projectId);
      const forceCoordinator = payload.route === "coordinator" || Boolean(payload.intent);
      if (boardOptions.coordinator === "offline" && forceCoordinator) {
        throw new ApiClientError(502, "The coordinator could not be reached");
      }
      const leadingTaskNums: number[] = [];
      if (!forceCoordinator && boardOptions.see === "work") {
        const leadingMatch = /^\s*((?:#\d+\s+)+)/.exec(payload.text);
        if (leadingMatch) {
          for (const m of leadingMatch[1]!.matchAll(/#(\d+)/g)) {
            const num = Number.parseInt(m[1]!, 10);
            if (!leadingTaskNums.includes(num)) leadingTaskNums.push(num);
          }
        }
      }
      const explicitTaskNum = forceCoordinator ? null : parseTaskAddress(payload.text);
      const multiTargetTasks =
        leadingTaskNums.length >= 2
          ? leadingTaskNums.map(num => {
              const found = items.find(item => item.number === num);
              if (!found) throw new ApiClientError(404, `Task #${num} not found`);
              if (isTaskClosedForMessages(found) || found.hostCheckRunning) {
                throw new ApiClientError(
                  409,
                  "Task cannot accept messages in its current state",
                  "task_unavailable",
                );
              }
              return found;
            })
          : null;
      const targetTask =
        multiTargetTasks
          ? undefined
          : explicitTaskNum !== null
            ? items.find(item => item.number === explicitTaskNum)
            : undefined;

      if (!multiTargetTasks && explicitTaskNum !== null && !targetTask) {
        throw new ApiClientError(404, `Task #${explicitTaskNum} not found`);
      }
      if (targetTask && (isTaskClosedForMessages(targetTask) || targetTask.hostCheckRunning)) {
        throw new ApiClientError(
          409,
          "Task cannot accept messages in its current state",
          "task_unavailable",
        );
      }
      if (!multiTargetTasks && !targetTask && !configuredCoord) {
        throw new ApiClientError(
          409,
          "Set a coordinator in Agent settings first.",
          "coordinator_required",
        );
      }

      const queued = !targetTask && projectId === TROUBLE_PROJECT ? trouble : undefined;
      if (!targetTask && profileChanged(projectId)) throw refuseChanged();

      const rev = nextRev(projectId);
      const seq = (entries.at(-1)?.seq ?? 0) + 1;
      const msgId = `msg-${++nextIdCounter}`;
      const now = nextDemoTimestamp(projectId);

      const pendingApprovals =
        !forceCoordinator && !targetTask && isAffirmativeApprovalText(payload.text)
          ? entries.filter(
              (entry): entry is ConversationCardEntry =>
                entry.kind === "card" &&
                entry.card.kind === "approval" &&
                entry.card.resolution === null,
            )
          : [];

      const userEntry: ConversationMessageEntry = {
        id: msgId,
        projectId,
        seq,
        createdAt: now,
        kind: "message",
        message: {
          role: "user",
          text: payload.text,
          ...(payload.intent ? { intent: payload.intent } : {}),
          anchors: payload.anchors ?? [],
          ...(pendingApprovals.length > 0
            ? { pendingApprovalCardIds: pendingApprovals.map(card => card.id) }
            : {}),
        },
      };
      appendEntry(projectId, userEntry, rev);

      const routedTargets = multiTargetTasks ?? (targetTask ? [targetTask] : []);
      if (routedTargets.length > 0) {
        let nextRouteSeq = seq + 1;
        for (const routedTask of routedTargets) {
          const wmId = `wm-${++nextIdCounter}`;
          const wm: WorkItemMessage = {
            id: wmId,
            workItemId: routedTask.id,
            source: "user",
            text: payload.text,
            createdAt: now,
            delivery: "queued",
            conversationMessageId: msgId,
          };
          const list = taskMessagesByTaskId.get(routedTask.id) ?? [];
          list.push(wm);
          taskMessagesByTaskId.set(routedTask.id, list);

          const routeCard: ConversationCardEntry = {
            id: `card-${++nextCardCounter}`,
            projectId,
            seq: nextRouteSeq++,
            createdAt: now,
            kind: "card",
            card: {
              kind: "task_routed",
              workItemId: routedTask.id,
              taskNumber: routedTask.number,
              messageId: msgId,
              workItemMessageId: wmId,
              delivery: "queued",
              source: "user",
            },
          };
          appendEntry(projectId, routeCard, rev);
          updateWorkItem({ ...routedTask, updatedAt: now }, rev);
        }
        return userEntry;
      }

      if (queued && pendingApprovals.length === 0) {
        const current = conversationsByProject.get(projectId)!;
        const waiting = [...current.waitingMessageIds ?? [], msgId];
        const { status, detail, quotaError, activeTurnId } = current.coordinator!;
        if (queued === "error-empty") trouble = "error";
        if (queued === "quota-empty") trouble = "quota";
        moveCoordinator(status, waiting, {
          ...(detail && { detail }), ...(quotaError && { quotaError }), ...(activeTurnId && { activeTurnId }),
        });
        // As with a real server, a new message starts a coordinator that only stopped.
        if (queued === "waiting" || queued === "stopped-held") deliverWaiting();
        if (queued === "waiting-slow" && status !== "starting") beginStart(waiting);
        return userEntry;
      }

      if (pendingApprovals.length === 0 && configuredCoord) {
        let liveConversation = conversationsByProject.get(projectId);
        if (liveConversation?.coordinator?.status === "error") {
          const waiting = [...(liveConversation.waitingMessageIds ?? []), msgId];
          const updated = projectConversationSchema.parse({
            ...liveConversation,
            waitingMessageIds: waiting,
          });
          conversationsByProject.set(projectId, updated);
          emit({ type: "m8_conversation", revision: rev, conversation: updated });
          return userEntry;
        }
        if (!liveConversation?.coordinator) {
          liveConversation = {
            projectId,
            coordinator: {
              profileId: configuredCoord.profileId,
              ...(configuredCoord.model ? { model: configuredCoord.model } : {}),
              sessionId: `coordinator-${++nextIdCounter}`,
              status: "idle",
            },
            ...(liveConversation?.acceptanceChecks
              ? { acceptanceChecks: liveConversation.acceptanceChecks }
              : {}),
          };
          conversationsByProject.set(projectId, liveConversation);
          emit({ type: "m8_conversation", revision: rev, conversation: liveConversation });
        }
        const coordSessionId = liveConversation.coordinator?.sessionId ?? "coordinator-1";
        if (payload.intent === "draft_board") {
          const turnId = `turn-draft-${++nextIdCounter}`;
          const startIso = now;
          const runningConv = projectConversationSchema.parse({
            ...liveConversation,
            coordinator: {
              ...liveConversation.coordinator,
              sessionId: coordSessionId,
              status: "running",
              activeTurnId: turnId,
              activity: {
                kind: "tool",
                toolKind: "search",
                turnStartedAt: startIso,
                lastStep: { kind: "looked", at: startIso },
              },
            },
          });
          conversationsByProject.set(projectId, runningConv);
          emit({ type: "m8_conversation", revision: rev, conversation: runningConv });

          cancelDraftTimers(projectId);
          const timers: ReturnType<typeof setTimeout>[] = [];
          const baseRev = boardViewByProject.get(projectId)?.boardRev ?? 0;
          const stepDelayMs = 450;
          for (let branchCount = 1; branchCount <= 4; branchCount += 1) {
            const timer = setTimeout(() => {
              const latest = conversationsByProject.get(projectId);
              if (latest?.coordinator?.activeTurnId !== turnId) return;
              const nextBoardRev = baseRev + branchCount;
              boardViewByProject.set(
                projectId,
                buildDemoDraftedBoardView(SHA_C, branchCount, nextBoardRev),
              );
              emit({ type: "board", projectId, rev: nextBoardRev });

              const stepRev = nextRev(projectId);
              const stepAt = nextDemoTimestamp(projectId);
              if (branchCount < 4) {
                const updatedConv = projectConversationSchema.parse({
                  ...latest,
                  coordinator: {
                    ...latest.coordinator,
                    activity: {
                      kind: "tool",
                      toolKind: "edit",
                      turnStartedAt: startIso,
                      lastStep: { kind: "board", at: stepAt },
                    },
                  },
                });
                conversationsByProject.set(projectId, updatedConv);
                emit({ type: "m8_conversation", revision: stepRev, conversation: updatedConv });
              } else {
                draftTimersByProject.delete(projectId);
                const latestEntries = getProjectEntries(projectId);
                const replySeq = (latestEntries.at(-1)?.seq ?? 0) + 1;
                const replyText =
                  getUiLocale() === "zh"
                    ? "已起草 4 个分支、8 个功能，并按组绑定了现有测试。"
                    : "Drafted 4 branches and 8 features, and bound the existing tests in groups.";
                const coordEntry: ConversationMessageEntry = {
                  id: `msg-${++nextIdCounter}`,
                  projectId,
                  seq: replySeq,
                  createdAt: nextDemoTimestamp(projectId),
                  kind: "message",
                  message: {
                    role: "coordinator",
                    text: replyText,
                    sessionId: coordSessionId,
                    status: "complete",
                  },
                };
                appendEntry(projectId, coordEntry, stepRev);
                const { activeTurnId: _doneTurn, activity: _doneAct, ...idleCoord } =
                  latest.coordinator;
                const idleConv = projectConversationSchema.parse({
                  ...latest,
                  coordinator: { ...idleCoord, status: "idle" },
                });
                conversationsByProject.set(projectId, idleConv);
                emit({ type: "m8_conversation", revision: stepRev, conversation: idleConv });
              }
            }, branchCount * stepDelayMs);
            (timer as { unref?: () => void }).unref?.();
            timers.push(timer);
          }
          draftTimersByProject.set(projectId, timers);
          return userEntry;
        }
        if (payload.intent === "bind_tests") {
          const view = boardViewByProject.get(projectId);
          if (view) {
            const targetFeatureId = payload.anchors?.[0]?.featureId;
            if (targetFeatureId) {
              const feature = view.features.find(f => f.id === targetFeatureId);
              const removed = new Set(
                (feature?.unboundTests ?? []).map(t => `${t.file}\n${t.name}`),
              );
              if (feature) feature.unboundTests = [];
              if (view.unboundTests) {
                view.unboundTests = view.unboundTests.filter(
                  t => !removed.has(`${t.file}\n${t.name}`),
                );
              }
            } else {
              for (const feature of view.features) feature.unboundTests = [];
              view.unboundTests = [];
            }
            view.boardRev += 1;
            emit({ type: "board", projectId, rev: view.boardRev });
          }
          const bindReply =
            getUiLocale() === "zh"
              ? "已将未绑定的测试按组绑定到看板样例。"
              : "Bound the unbound tests to Board samples.";
          const coordEntry: ConversationMessageEntry = {
            id: `msg-${++nextIdCounter}`,
            projectId,
            seq: seq + 1,
            createdAt: now,
            kind: "message",
            message: {
              role: "coordinator",
              text: bindReply,
              sessionId: coordSessionId,
              status: "complete",
            },
          };
          appendEntry(projectId, coordEntry, rev);
          return userEntry;
        }
        const anchorSummary = payload.anchors?.length
          ? ` (anchored to ${payload.anchors.map(a => a.sampleId ? `${a.featureId}/${a.sampleId}@r${a.boardRev}` : `${a.featureId}@r${a.boardRev}`).join(", ")})`
          : "";
        const coordText = forceCoordinator
          ? `Received by coordinator${anchorSummary} (bypassing Task routing): "${payload.text}". In demo mode, coordinator replies are simulated.`
          : `Acknowledged${anchorSummary}. In demo mode, coordinator replies are simulated; use #n to route directly or click any Task in the sidebar to inspect its Thread, Diff, Checks, and Merge.`;
        const coordEntry: ConversationMessageEntry = {
          id: `msg-${++nextIdCounter}`,
          projectId,
          seq: seq + 1,
          createdAt: now,
          kind: "message",
          message: {
            role: "coordinator",
            text: coordText,
            sessionId: coordSessionId,
            status: "complete",
          },
        };
        appendEntry(projectId, coordEntry, rev);
      }

      return userEntry;
    },

    async stopCoordinatorTurn(projectId, payload) {
      findProject(projectId);
      const parsed = stopCoordinatorTurnRequestSchema.parse(payload);
      const current = conversationsByProject.get(projectId);
      const coordinator = current?.coordinator;
      if (!coordinator || coordinator.activeTurnId !== parsed.turnId) {
        throw new ApiClientError(409, "This coordinator turn is no longer active");
      }
      cancelDraftTimers(projectId);
      // Stop drops what was waiting for the start it ends.
      if (projectId === TROUBLE_PROJECT && coordinator.status === "starting") {
        clearTimeout(startTimer);
        trouble = undefined;
      }

      const rev = nextRev(projectId);
      const entries = getProjectEntries(projectId);
      // The turn covered what was waiting for its start, or else the latest non-queued message to the coordinator without a reply.
      const queuedBeforeStop = current?.waitingMessageIds ?? [];
      const covered =
        coordinator.status === "starting"
          ? queuedBeforeStop
          : (() => {
              const activeId = unansweredMessageId(entries, new Set(queuedBeforeStop));
              return activeId ? [activeId] : [];
            })();
      const coveredSet = new Set(covered);
      const remainingHeldIds =
        coordinator.status === "starting"
          ? []
          : queuedBeforeStop.filter(id => !coveredSet.has(id));
      const remainingHeldSet = new Set(remainingHeldIds);
      for (const [index, entry] of entries.entries()) {
        if (entry.kind !== "message" || entry.message.role !== "user") continue;
        if (coveredSet.has(entry.id)) {
          const { held: _clearedHeld, ...restMsg } = entry.message;
          entries[index] = { ...entry, message: { ...restMsg, stopped: true } };
          emit({ type: "m8_conversation_entry", revision: rev, entry: entries[index] });
        } else if (remainingHeldSet.has(entry.id)) {
          entries[index] = { ...entry, message: { ...entry.message, held: true } };
          emit({ type: "m8_conversation_entry", revision: rev, entry: entries[index] });
        }
      }
      if (projectId === TROUBLE_PROJECT && remainingHeldIds.length > 0) {
        trouble = "stopped-held";
      } else if (projectId === TROUBLE_PROJECT && trouble === "running-queued") {
        trouble = undefined;
      }
      const { activeTurnId: _turnId, activity: _activity, ...restCoord } = coordinator;
      const nextConversation: ProjectConversation = projectConversationSchema.parse({
        projectId,
        coordinator: {
          ...restCoord,
          sessionId: null,
          status: "closed",
          detail: "Your next message starts the coordinator.",
        },
        ...(remainingHeldIds.length > 0 ? { waitingMessageIds: remainingHeldIds } : {}),
        ...(current?.acceptanceChecks ? { acceptanceChecks: current.acceptanceChecks } : {}),
      });
      conversationsByProject.set(projectId, nextConversation);
      emit({ type: "m8_conversation", revision: rev, conversation: nextConversation });

      const items = getProjectWorkItems(projectId);
      if (boardOptions.see === "work") {
        // Stopping the coordinator leaves any coordinator-handled Task to the person.
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i]!;
          if ((item.state === "interrupted" || item.state === "failed") && item.coordinatorHandles) {
            const { coordinatorHandles: _cleared, ...rest } = item;
            const left = workItemSchema.parse(rest);
            items[i] = left;
            emit({ type: "m8_work_item", revision: rev, workItem: localizeDemoWorkItem(left) });
          }
        }
      }
      const workingTaskNumbers = items
        .filter(item => item.state === "working" || item.state === "landing" || item.hostCheckRunning)
        .map(item => item.number)
        .sort((a, b) => a - b);

      return stopCoordinatorTurnResponseSchema.parse({
        turnId: parsed.turnId,
        workingTaskNumbers,
        runningAcceptanceChecks: current?.acceptanceChecks?.length ?? 0,
      });
    },

    async startCoordinator(projectId) {
      findProject(projectId);
      await new Promise(resolve => setTimeout(resolve, DEMO_START_MS));
      const conversation = conversationsByProject.get(projectId);
      const status = conversation?.coordinator?.status;
      if (status !== "error" && status !== "closed" && status !== "interrupted") {
        throw new ApiClientError(409, "The coordinator is already starting or active", "coordinator_active");
      }
      const waiting = conversation!.waitingMessageIds ?? [];
      if (!waiting.length) {
        throw new ApiClientError(409, "No message is waiting for the coordinator", "no_waiting_messages");
      }
      if (profileChanged(projectId)) throw refuseChanged();
      return beginStart(waiting);
    },

    async selectCoordinator(projectId, payload) {
      findProject(projectId);
      const settings = settingsByProject.get(projectId) ?? {
        projectId,
        coordinatorProfileId: null,
        instructions: "",
        decisions: "",
        maxConcurrentTasks: 2,
      };
      const currentProfileId = settings.coordinatorProfileId;
      const currentProfile = currentProfileId
        ? profiles.find(profile => profile.id === currentProfileId)
        : undefined;
      const nextProfile = profiles.find(profile => profile.id === payload.profileId);
      if (!nextProfile) {
        throw new Error(`Unknown profile ${payload.profileId}`);
      }
      assertSignedInIfAccount(nextProfile.id);

      if (
        currentProfile &&
        currentProfile.agentId !== nextProfile.agentId &&
        !payload.providerChangeConfirmation
      ) {
        const token = `confirm-${++nextIdCounter}`;
        pendingProviderConfirmations.set(token, {
          projectId,
          fromProfileId: currentProfile.id,
          toProfileId: nextProfile.id,
        });
        return {
          status: "confirmation_required",
          confirmation: {
            error: "Confirm switching coordinator provider",
            code: "provider_change_confirmation_required",
            confirmationToken: token,
            fromProfileId: currentProfile.id,
            toProfileId: nextProfile.id,
          },
        };
      }

      if (payload.providerChangeConfirmation) {
        pendingProviderConfirmations.delete(payload.providerChangeConfirmation);
      }

      if (profileChanged(projectId) && trouble === "changed-busy") {
        throw new ApiClientError(409, "Coordinator is busy");
      }

      const rev = nextRev(projectId);
      const nextChoice: AgentChoice = payload.model
        ? { profileId: nextProfile.id, model: payload.model }
        : { profileId: nextProfile.id };
      // As on a real server: the first coordinator also becomes the worker, unless a list was ever saved.
      const firstWorker = !currentProfileId && !settings.agents?.orchestration.workers &&
        !appAgentSettings.orchestration.workers && ["claude", "codex"].includes(nextProfile.agentId);
      const nextSettings: ProjectSettings = projectSettingsSchema.parse({
        ...settings,
        coordinatorProfileId: nextProfile.id,
        agents: {
          orchestration: {
            ...(settings.agents?.orchestration ?? {}),
            coordinator: nextChoice,
            ...(firstWorker ? { workers: [nextChoice] } : {}),
          },
        },
      });
      const prevConversation = conversationsByProject.get(projectId);
      const waiting = prevConversation?.waitingMessageIds ?? [];
      const previous = prevConversation?.coordinator;
      const changed = previous?.profileId !== nextProfile.id || previous?.model !== payload.model;
      if (projectId === TROUBLE_PROJECT && trouble && (changed || profileChanged(projectId))) {
        trouble = waiting.length ? "waiting" : undefined;
      }
      // A waiting message is not delivered by selecting: the person starts the coordinator.
      const nextConversation: ProjectConversation = {
        projectId,
        ...(waiting.length && { waitingMessageIds: waiting }),
        coordinator: {
          profileId: nextProfile.id,
          ...(payload.model ? { model: payload.model } : {}),
          sessionId: waiting.length ? null : `coordinator-${++nextIdCounter}`,
          status: waiting.length ? "closed" : "idle",
        },
        ...(prevConversation?.acceptanceChecks
          ? { acceptanceChecks: prevConversation.acceptanceChecks }
          : {}),
      };
      settingsByProject.set(projectId, nextSettings);
      conversationsByProject.set(projectId, nextConversation);
      emit({ type: "m8_project_settings", revision: rev, settings: nextSettings });
      emit({ type: "m8_conversation", revision: rev, conversation: nextConversation });

      return {
        status: "ok",
        data: { revision: rev, conversation: nextConversation, settings: nextSettings },
      };
    },

    async resolveApprovalCard(projectId, cardId, payload) {
      const entries = getProjectEntries(projectId);
      const target = entries.find(
        (entry): entry is ConversationCardEntry =>
          entry.id === cardId && entry.kind === "card" && entry.card.kind === "approval",
      );
      if (!target || target.card.kind !== "approval") {
        throw new Error(`Approval card ${cardId} not found`);
      }
      if (!target.card.options.some(option => option.optionId === payload.optionId)) {
        throw new Error(`Unknown approval option ${payload.optionId}`);
      }

      const rev = nextRev(projectId);
      const now = nextDemoTimestamp(projectId);
      const updatedEntry: ConversationCardEntry & { card: Extract<ConversationCardEntry["card"], { kind: "approval" }> } = {
        ...target,
        card: {
          ...target.card,
          resolution: { optionId: payload.optionId, resolvedAt: now },
        },
      };
      const idx = entries.findIndex(entry => entry.id === cardId);
      entries[idx] = updatedEntry;
      emit({ type: "m8_conversation_entry", revision: rev, entry: updatedEntry });

      if (updatedEntry.card.workItemId) {
        const items = getProjectWorkItems(projectId);
        const task = items.find(item => item.id === updatedEntry.card.workItemId);
        if (task && task.state === "waiting") {
          const { wait: _wait, ...rest } = task;
          updateWorkItem({ ...rest, state: "working", updatedAt: now, lastActivityAt: now }, rev);
        }
      }
      for (const item of getProjectWorkItems(projectId)) {
        if (item.state === "reviewing" && item.blockedBy?.cardId === cardId) {
          const { blockedBy: _blockedBy, ...rest } = item;
          updateWorkItem({ ...rest, updatedAt: now, lastActivityAt: now }, rev);
        }
      }
      emitBoardM8(projectId, rev);

      return updatedEntry;
    },

    async answerQuestionCard(projectId, cardId, payload) {
      const entries = getProjectEntries(projectId);
      const target = entries.find(
        (entry): entry is ConversationCardEntry =>
          entry.id === cardId && entry.kind === "card" && entry.card.kind === "question",
      );
      if (!target || target.card.kind !== "question") {
        throw new Error(`Question card ${cardId} not found`);
      }
      if (target.card.taskConfirmation && payload.text !== "confirm" && payload.text !== "decline") {
        throw new ApiClientError(400, "Reply with confirm or decline");
      }
      // As on a real server, a worker's question doesn't go through the coordinator.
      if (!target.card.workItemId && profileChanged(projectId)) throw refuseChanged();

      const rev = nextRev(projectId);
      const now = nextDemoTimestamp(projectId);
      const answerId = `msg-${++nextIdCounter}`;
      const seq = (entries.at(-1)?.seq ?? 0) + 1;
      const answerEntry: ConversationMessageEntry = {
        id: answerId,
        projectId,
        seq,
        createdAt: now,
        kind: "message",
        message: {
          role: "user",
          text: payload.text,
          anchors: [],
          questionCardId: cardId,
        },
      };
      const resolvedCard: ConversationCardEntry = {
        ...target,
        card: {
          ...target.card,
          resolution: { status: "answered", messageId: answerId, resolvedAt: now },
        },
      };
      const idx = entries.findIndex(entry => entry.id === cardId);
      entries[idx] = resolvedCard;
      emit({ type: "m8_conversation_entry", revision: rev, entry: resolvedCard });
      appendEntry(projectId, answerEntry, rev);

      if (target.card.workItemId) {
        const items = getProjectWorkItems(projectId);
        const task = items.find(item => item.id === target.card.workItemId);
        if (task && task.state === "waiting") {
          const { wait: _wait, ...rest } = task;
          updateWorkItem({ ...rest, state: "working", updatedAt: now, lastActivityAt: now }, rev);
        }
      }
      emitBoardM8(projectId, rev);

      return answerEntry;
    },

    async getProjectSettings(projectId) {
      findProject(projectId);
      return {
        revision: projectRevisions.get(projectId) ?? 0,
        settings: settingsByProject.get(projectId) ?? {
          projectId,
          coordinatorProfileId: null,
          instructions: "",
          decisions: "",
          maxConcurrentTasks: 2,
        },
      };
    },

    async updateProjectSettings(projectId, payload) {
      findProject(projectId);
      const parsedPatch = updateProjectSettingsRequestSchema.parse(payload);
      assertSignedInIfAccount(parsedPatch.agents?.orchestration?.coordinator?.profileId);
      for (const worker of parsedPatch.agents?.orchestration?.workers ?? []) {
        assertSignedInIfAccount(worker.profileId);
      }
      const current = settingsByProject.get(projectId) ?? {
        projectId,
        coordinatorProfileId: null,
        instructions: "",
        decisions: "",
        maxConcurrentTasks: 2,
      };
      const rev = nextRev(projectId);
      const updated: ProjectSettings = projectSettingsSchema.parse({
        ...current,
        ...parsedPatch,
      });
      settingsByProject.set(projectId, updated);
      emit({ type: "m8_project_settings", revision: rev, settings: updated });
      return { revision: rev, settings: updated };
    },

    async listTaskOutcomes(projectId) {
      return [...(forcedAcceptanceOutcomes.get(projectId) ?? [])];
    },

    async listWorkItems(projectId) {
      const items = [...getProjectWorkItems(projectId)]
        .map(localizeDemoWorkItem)
        .sort((a, b) => a.number - b.number);
      return {
        revision: projectRevisions.get(projectId) ?? 0,
        workItems: items,
      };
    },

    async getWorkItemDetail(projectId, taskId) {
      const items = getProjectWorkItems(projectId);
      const rawWorkItem = items.find(item => item.id === taskId);
      if (!rawWorkItem) throw new Error(`Task ${taskId} not found`);
      const workItem = localizeDemoWorkItem(rawWorkItem);
      const entries = getProjectEntries(projectId);
      const cards = entries
        .filter(
          (entry): entry is ConversationCardEntry =>
            entry.kind === "card" &&
            (entry.card.workItemId === taskId ||
              (entry.card.kind === "task_routed" && entry.card.previousWorkItemId === taskId)),
        )
        .map(entry => localizeDemoEntry(entry) as ConversationCardEntry);
      const legacy =
        workItem.candidateSha && !workItem.commit
          ? {
              legacyCommits: [
                {
                  sha: workItem.tipSha ?? SHA_1,
                  subject: "wip: initial implementation",
                  author: { name: "Yggdrasill", email: "ygg@localhost" },
                },
                {
                  sha: workItem.candidateSha,
                  subject: `Merge Task #${workItem.number}: ${workItem.title}`,
                  author: { name: "Yggdrasill", email: "ygg@localhost" },
                },
              ],
              legacyBoardChanged: true,
            }
          : {};
      const lineDiff = lineDiffsByTaskId.get(taskId);
      const isUnfinished = unfinishedDiffsByTaskId.has(taskId) && workItem.state === "working";
      const isTruncated = truncatedDiffsByTaskId.has(taskId);
      return {
        revision: projectRevisions.get(projectId) ?? 0,
        workItem,
        messages: [...(taskMessagesByTaskId.get(taskId) ?? [])],
        cards,
        diff: diffsByTaskId.get(taskId) ?? null,
        ...(isUnfinished ? { unfinished: true as const } : {}),
        ...(isTruncated ? { diffTruncated: true as const } : {}),
        ...(lineDiff && workItem.candidateSha === lineDiff.candidateSha ? { lineDiff } : {}),
        ...legacy,
      };
    },

    async messageWorkItem(projectId, taskId, payload) {
      const items = getProjectWorkItems(projectId);
      const task = items.find(item => item.id === taskId);
      if (!task) throw new Error(`Task ${taskId} not found`);
      if (task.hostCheckRunning) {
        throw new ApiClientError(409, "A host check is already running for this Task");
      }
      const now = nextDemoTimestamp(projectId);
      const rev = nextRev(projectId);
      const message: WorkItemMessage = workItemMessageSchema.parse({
        id: `wm-${++nextIdCounter}`,
        workItemId: taskId,
        source: "user",
        text: payload.text,
        createdAt: now,
        delivery: "delivered",
      });
      const list = taskMessagesByTaskId.get(taskId) ?? [];
      list.push(message);
      taskMessagesByTaskId.set(taskId, list);

      if (task.state === "ready" || task.state === "reviewing") {
        const {
          candidateSha: _c,
          targetSha: _t,
          tipSha: _tip,
          diffStat: _ds,
          diffFlags: _df,
          checks: _chk,
          hostCheck: _hc,
          hostCheckRunning: _hcr,
          falsification: _f,
          reviewVerdict: _rv,
          baseBehindBy: _bb,
          landRefusal: _lr,
          personInstructionCount: _pic,
          ...rest
        } = task;
        updateWorkItem(
          workItemSchema.parse({
            ...rest,
            state: "working",
            updatedAt: now,
            lastActivityAt: now,
          }),
          rev,
        );
        // Upper Tasks building on this candidate leave Ready and wait for it to be checked again.
        const affectedIds = new Set<string>([task.id]);
        for (const other of getProjectWorkItems(projectId)) {
          if (
            (other.state === "ready" || other.state === "reviewing") &&
            other.buildsOn &&
            affectedIds.has(other.buildsOn.workItemId)
          ) {
            affectedIds.add(other.id);
            const {
              candidateSha: _oc,
              targetSha: _ot,
              tipSha: _otip,
              diffStat: _ods,
              diffFlags: _odf,
              checks: _ochk,
              hostCheck: _ohc,
              hostCheckRunning: _ohcr,
              falsification: _of,
              reviewVerdict: _orv,
              baseBehindBy: _obb,
              landRefusal: _olr,
              mergeLine: _oml,
              mergeLineResult: _omlr,
              mergeFirst: _omf,
              ...otherRest
            } = other;
            updateWorkItem(
              workItemSchema.parse({
                ...otherRest,
                state: "waiting",
                wait: {
                  reason: "dependency",
                  dependency: {
                    code: "changed",
                    workItemId: task.id,
                    taskNumber: task.number,
                  },
                  detail: `Waiting for #${task.number} to be checked again`,
                  owner: { kind: "work_item", workItemId: task.id },
                  since: now,
                  nextCheckAt: now,
                },
                updatedAt: now,
              }),
              nextRev(projectId),
            );
          }
        }
      } else if (task.state === "interrupted") {
        const {
          candidateSha: _c,
          checks: _chk,
          detail: _det,
          ...rest
        } = task;
        updateWorkItem(
          workItemSchema.parse({
            ...rest,
            state: "working",
            updatedAt: now,
            lastActivityAt: now,
          }),
          rev,
        );
      } else {
        updateWorkItem({ ...task, updatedAt: now, lastActivityAt: now }, rev);
      }

      if (task.sessionId) {
        const envelope: EventEnvelope = {
          seq: nextSeq++,
          sessionId: task.sessionId,
          ts: now,
          event: {
            kind: "agent_message",
            messageId: `w-reply-${nextIdCounter}`,
            text: `Received follow-up: "${payload.text}". Working on it now.`,
            final: true,
          },
        };
        const existingEvents = sessionEvents.get(task.sessionId) ?? [];
        existingEvents.push(envelope);
        sessionEvents.set(task.sessionId, existingEvents);
        emit({ type: "event", envelope });
      }

      return message;
    },

    async reassignWorkItem(projectId, _taskId, payload) {
      const entries = getProjectEntries(projectId);
      const routeEntry = entries.find(
        (entry): entry is ConversationCardEntry =>
          entry.id === payload.routeCardId &&
          entry.kind === "card" &&
          entry.card.kind === "task_routed",
      );
      if (!routeEntry || routeEntry.card.kind !== "task_routed") {
        throw new Error(`Route card ${payload.routeCardId} not found`);
      }

      const routeCard = routeEntry.card;
      const oldTaskId = routeCard.workItemId;
      const items = getProjectWorkItems(projectId);
      const rev = nextRev(projectId);
      const now = nextDemoTimestamp(projectId);

      if ("target" in payload && payload.target === "coordinator") {
        if (routeCard.delivery !== "queued" || routeCard.source === "coordinator") {
          throw new ApiClientError(409, "Only a queued person message can be redirected to the coordinator");
        }
        if (profileChanged(projectId)) throw refuseChanged();
        const oldMsgs = taskMessagesByTaskId.get(oldTaskId) ?? [];
        const movedMsgIdx = oldMsgs.findIndex(m => m.id === routeCard.workItemMessageId);
        if (movedMsgIdx >= 0 && oldMsgs[movedMsgIdx]) {
          oldMsgs[movedMsgIdx] = { ...oldMsgs[movedMsgIdx]!, delivery: "cancelled" };
        }
        const updatedCard: ConversationCardEntry & {
          card: Extract<ConversationCardEntry["card"], { kind: "task_routed" }>;
        } = {
          ...routeEntry,
          card: {
            ...routeCard,
            delivery: "cancelled",
            reassignedTo: "coordinator",
          },
        };
        const entryIdx = entries.findIndex(entry => entry.id === routeEntry.id);
        entries[entryIdx] = updatedCard;
        emit({ type: "m8_conversation_entry", revision: rev, entry: updatedCard });

        const prevTask = items.find(item => item.id === oldTaskId);
        if (prevTask) updateWorkItem({ ...prevTask, updatedAt: now }, rev);

        const conv = conversationsByProject.get(projectId);
        if (conv?.coordinator) {
          const origMsg = entries.find(
            (e): e is ConversationMessageEntry => e.kind === "message" && e.id === routeCard.messageId,
          );
          const coordEntry: ConversationMessageEntry = {
            id: `msg-${++nextIdCounter}`,
            projectId,
            seq: (entries.at(-1)?.seq ?? 0) + 1,
            createdAt: now,
            kind: "message",
            message: {
              role: "coordinator",
              text: `Received redirected message from Task #${routeCard.taskNumber}: "${origMsg?.message.text ?? ""}".`,
              sessionId: conv.coordinator.sessionId ?? "coordinator-1",
              status: "complete",
            },
          };
          appendEntry(projectId, coordEntry, rev);
        }

        return updatedCard;
      }

      const targetTask = items.find(item => item.id === payload.targetWorkItemId);
      if (!targetTask) {
        throw new Error(`Target task ${payload.targetWorkItemId} not found`);
      }

      const oldMsgs = taskMessagesByTaskId.get(oldTaskId) ?? [];
      const movedMsgIdx = oldMsgs.findIndex(m => m.id === routeCard.workItemMessageId);
      if (movedMsgIdx >= 0) {
        const [movedMsg] = oldMsgs.splice(movedMsgIdx, 1);
        if (movedMsg) {
          const targetMsgs = taskMessagesByTaskId.get(targetTask.id) ?? [];
          targetMsgs.push({ ...movedMsg, workItemId: targetTask.id });
          taskMessagesByTaskId.set(targetTask.id, targetMsgs);
        }
      }

      const updatedCard: ConversationCardEntry & {
        card: Extract<ConversationCardEntry["card"], { kind: "task_routed" }>;
      } = {
        ...routeEntry,
        card: {
          ...routeCard,
          previousWorkItemId: oldTaskId,
          workItemId: targetTask.id,
          taskNumber: targetTask.number,
        },
      };
      const entryIdx = entries.findIndex(entry => entry.id === routeEntry.id);
      entries[entryIdx] = updatedCard;
      emit({ type: "m8_conversation_entry", revision: rev, entry: updatedCard });

      const prevTask = items.find(item => item.id === oldTaskId);
      if (prevTask) updateWorkItem({ ...prevTask, updatedAt: now }, rev);
      updateWorkItem({ ...targetTask, updatedAt: now }, rev);

      return updatedCard;
    },

    async cancelWorkItem(projectId, taskId) {
      const items = getProjectWorkItems(projectId);
      const task = items.find(item => item.id === taskId);
      if (!task) throw new Error(`Task ${taskId} not found`);
      if (task.state === "cancelled") return task;
      const rev = nextRev(projectId);
      const now = nextDemoTimestamp(projectId);
      const { wait: _wait, ...rest } = task as WorkItem & { wait?: unknown };
      const cancelled = workItemSchema.parse({
        ...rest,
        state: "cancelled",
        updatedAt: now,
      });
      updateWorkItem(cancelled, rev);
      return cancelled;
    },

    async discardWorkItem(projectId, taskId) {
      const items = getProjectWorkItems(projectId);
      const task = items.find(item => item.id === taskId);
      if (!task) throw new Error(`Task ${taskId} not found`);
      if (task.hostCheckRunning) {
        throw new ApiClientError(409, "A host check is already running for this Task");
      }
      if (task.state === "discarded") return task;
      const rev = nextRev(projectId);
      const now = nextDemoTimestamp(projectId);
      const { wait: _wait, ...rest } = task as WorkItem & { wait?: unknown };
      const discarded = workItemSchema.parse({
        ...rest,
        state: "discarded",
        updatedAt: now,
      });
      updateWorkItem(discarded, rev);
      return discarded;
    },

    async rebaseRetestWorkItem(projectId, taskId, payload) {
      const items = getProjectWorkItems(projectId);
      const task = items.find(item => item.id === taskId);
      if (!task) throw new Error(`Task ${taskId} not found`);
      if (task.state !== "ready" || task.candidateSha !== payload.candidateSha) {
        return {
          status: "candidate_changed",
          error: {
            error: "Candidate changed",
            code: "candidate_changed",
            candidateSha: task.candidateSha ?? null,
          },
        };
      }
      if (task.hostCheckRunning) {
        throw new ApiClientError(409, "A host check is already running for this Task");
      }
      if (task.mergeFirst !== undefined) {
        throw new ApiClientError(
          409,
          `Merge #${task.mergeFirst} first`,
          "merge_first",
        );
      }
      const rev = nextRev(projectId);
      const now = nextDemoTimestamp(projectId);
      const {
        baseBehindBy: _bb,
        hostCheck: _hc,
        hostCheckRunning: _hcr,
        falsification: _f,
        detail: _detail,
        landRefusal: _lr,
        ...rest
      } = task;
      const nextCandidate = SHA_3;
      const updated = workItemSchema.parse({
        ...rest,
        targetSha: SHA_E,
        candidateSha: nextCandidate,
        checks: {
          outcome: "passed",
          candidateSha: nextCandidate,
          command: "bun test",
          cwd: ".",
          timeoutSec: 900,
          exitCode: 0,
          finishedAt: now,
        },
        updatedAt: now,
      });
      updateWorkItem(updated, rev);
      const entries = getProjectEntries(projectId);
      const readyCard: ConversationCardEntry = {
        id: `card-${++nextCardCounter}`,
        projectId,
        seq: (entries.at(-1)?.seq ?? 0) + 1,
        createdAt: now,
        kind: "card",
        card: {
          kind: "task_ready",
          workItemId: updated.id,
          taskNumber: updated.number,
          candidate: {
            baseSha: updated.baseSha!,
            tipSha: updated.tipSha!,
            targetSha: updated.targetSha!,
            candidateSha: updated.candidateSha!,
            diffStat: updated.diffStat!,
            checks: updated.checks as Extract<
              NonNullable<typeof updated.checks>,
              { outcome: "passed" | "partial" | "unavailable" }
            >,
          },
        },
      };
      appendEntry(projectId, readyCard, rev);
      return { status: "accepted", workItem: updated };
    },

    async runHostCheckWorkItem(projectId, taskId, payload) {
      const items = getProjectWorkItems(projectId);
      const task = items.find(item => item.id === taskId);
      if (!task) throw new ApiClientError(404, `Task ${taskId} not found`);
      if (task.candidateSha !== payload.candidateSha) {
        return {
          status: "candidate_changed",
          error: {
            error: "The Task candidate changed",
            code: "candidate_changed",
            candidateSha: task.candidateSha ?? null,
          },
        };
      }
      if (task.state !== "ready") {
        throw new ApiClientError(409, "The Task is not ready");
      }
      if (task.hostCheckRunning) {
        throw new ApiClientError(409, "A host check is already running for this Task");
      }

      const rev = nextRev(projectId);
      const now = nextDemoTimestamp(projectId);
      const runningTask = workItemSchema.parse({
        ...task,
        hostCheckRunning: true,
        updatedAt: now,
      });
      updateWorkItem(runningTask, rev);

      if (typeof window !== "undefined") {
        window.setTimeout(() => {
          const latestItems = getProjectWorkItems(projectId);
          const latest = latestItems.find(item => item.id === taskId);
          if (!latest || latest.state !== "ready" || latest.candidateSha !== payload.candidateSha) {
            return;
          }
          const finishRev = nextRev(projectId);
          const finishedAt = nextDemoTimestamp(projectId);
          const passedTotal =
            latest.checks.outcome === "partial"
              ? latest.checks.counts.passed + latest.checks.counts.skipped
              : 35;
          const hostCheck: WorkItemHostCheck = {
            boundary: "host",
            outcome: "passed",
            candidateSha: latest.candidateSha,
            command: latest.checks.outcome === "unavailable" ? "bun test" : latest.checks.command,
            cwd: latest.checks.outcome === "unavailable" ? "." : latest.checks.cwd,
            timeoutSec: latest.checks.outcome === "unavailable" ? 900 : latest.checks.timeoutSec,
            exitCode: 0,
            finishedAt,
            counts: { passed: passedTotal, failed: 0, skipped: 0 },
            setup: {
              outcome: "passed",
              command: "bun install --frozen-lockfile --ignore-scripts",
              durationMs: 980,
              exitCode: 0,
            },
          };
          const { hostCheckRunning: _hcr, ...latestRest } = latest;
          const completed = workItemSchema.parse({
            ...latestRest,
            hostCheck,
            updatedAt: finishedAt,
          });
          updateWorkItem(completed, finishRev);
          const entries = getProjectEntries(projectId);
          const readyCard: ConversationCardEntry = {
            id: `card-${++nextCardCounter}`,
            projectId,
            seq: (entries.at(-1)?.seq ?? 0) + 1,
            createdAt: finishedAt,
            kind: "card",
            card: {
              kind: "task_ready",
              workItemId: completed.id,
              taskNumber: completed.number,
              candidate: {
                baseSha: latest.baseSha,
                tipSha: latest.tipSha,
                targetSha: latest.targetSha,
                candidateSha: latest.candidateSha,
                diffStat: latest.diffStat,
                ...(latest.diffFlags ? { diffFlags: latest.diffFlags } : {}),
                checks: latest.checks,
                hostCheck,
              },
            },
          };
          appendEntry(projectId, readyCard, finishRev);
        }, 1200);
      }

      return { status: "accepted", workItem: runningTask };
    },

    async takeBackMerge(projectId, taskId) {
      const task = getProjectWorkItems(projectId).find(item => item.id === taskId);
      if (!task) throw new Error(`Task ${taskId} not found`);
      if (task.state === "landing" || task.state === "landed") {
        throw new ApiClientError(409, "The merge has already started", "merge_started");
      }
      if (!task.pendingMerge) {
        throw new ApiClientError(409, "No merge is waiting for this Task", "no_pending_merge");
      }
      const at = nextDemoTimestamp(projectId);
      const { pendingMerge: _taken, ...rest } = task;
      const mergeFallback = { code: "taken_back" as const, reason: "You took the merge back.", at };
      const taken = workItemSchema.parse({ ...rest, mergeFallback, updatedAt: at });
      updateWorkItem(taken, nextRev(projectId));
      // Clicks that waited for this one no longer do.
      for (const other of getProjectWorkItems(projectId)) {
        if (other.pendingMerge?.afterTaskNumber !== task.number) continue;
        const { clickedAt } = other.pendingMerge;
        updateWorkItem(workItemSchema.parse({ ...other, pendingMerge: { clickedAt } }), nextRev(projectId));
      }
      // The rebuild still finishes, and the Task waits at Ready.
      const before = rebuiltFrom.get(taskId);
      if (taken.state === "working" && before && typeof window !== "undefined") {
        window.setTimeout(() => {
          const latest = getProjectWorkItems(projectId).find(item => item.id === taskId);
          if (latest?.state !== "working" || latest.mergeFallback?.at !== at) return;
          const readyAt = nextDemoTimestamp(projectId);
          updateWorkItem(workItemSchema.parse({ ...before, mergeFallback, readyAt, updatedAt: readyAt }), nextRev(projectId));
        }, 2500);
      }
      return taken;
    },

    async landWorkItem(projectId, taskId, payload) {
      const items = getProjectWorkItems(projectId);
      const task = items.find(item => item.id === taskId);
      if (!task) throw new Error(`Task ${taskId} not found`);
      if (
        (task.state !== "ready" && task.state !== "reviewing") ||
        task.candidateSha !== payload.candidateSha
      ) {
        return {
          status: "candidate_changed",
          error: {
            error: "Candidate changed",
            code: "candidate_changed",
            candidateSha: task.candidateSha ?? null,
          },
        };
      }
      if (task.hostCheckRunning) {
        throw new ApiClientError(409, "A host check is already running for this Task");
      }
      if (task.mergeFirst !== undefined) {
        throw new ApiClientError(
          409,
          `Merge #${task.mergeFirst} first`,
          "merge_first",
        );
      }
      const failed = Boolean(task.acceptance && acceptanceResult(task.acceptance)?.outcome !== "pass");
      if (failed && !payload.confirmAcceptanceFailed) {
        return {
          status: "confirmation_required",
          confirmation: {
            error: "Confirm merging with failed acceptance",
            code: "acceptance_failed_confirmation_required",
            candidateSha: task.candidateSha,
          },
        };
      }
      if (task.checks.outcome === "unavailable" && !payload.confirmChecksUnavailable) {
        return {
          status: "confirmation_required",
          confirmation: {
            error: "Confirm merging without automated checks",
            code: "checks_unavailable_confirmation_required",
            candidateSha: task.candidateSha,
          },
        };
      }
      const hostPassed = hasPassedHostCheck(task.hostCheck, task.candidateSha);
      if (
        task.checks.outcome === "partial" &&
        !isCleanCheck(task.checks) &&
        !hostPassed &&
        !payload.confirmPartialChecks
      ) {
        return {
          status: "confirmation_required",
          confirmation: {
            error: "Confirm merging with partial checks",
            code: "partial_checks_confirmation_required",
            candidateSha: task.candidateSha,
            skippedCount: task.checks.counts.skipped,
            ...(task.checks.skips ? { skips: task.checks.skips } : {}),
          },
        };
      }
      if (task.state === "reviewing" && !payload.confirmUnreviewed) {
        return {
          status: "confirmation_required",
          confirmation: {
            error: "Confirm merging before coordinator review",
            code: "unreviewed_confirmation_required",
            candidateSha: task.candidateSha,
          },
        };
      }

      const rev = nextRev(projectId);
      const now = nextDemoTimestamp(projectId);

      // Demo scenario: Merge on Task #1's initial candidate is refused because the checkout is dirty.
      if (projectId === "records" && task.id === "task-1" && task.candidateSha === SHA_D) {
        const refusalDetails = {
          kind: "local_changes" as const,
          paths: [".DS_Store"],
          more: 0,
          hasTracked: false,
        };
        const refusalDetail =
          "The checkout has local files in .DS_Store. Move these files out of the checkout, then click Merge again.";
        const { detail: _prevDetail, landRefusal: _prevRefusal, ...cleanTask } = task;
        const applyRefusal = (refuseRev: number, refusedAt: string) => {
          const refusedTask = workItemSchema.parse({
            ...cleanTask,
            state: "ready",
            detail: refusalDetail,
            landRefusal: {
              ...refusalDetails,
              candidateSha: cleanTask.candidateSha!,
              reason: refusalDetail,
              at: refusedAt,
            },
            updatedAt: refusedAt,
          });
          updateWorkItem(refusedTask, refuseRev);
          const entries = getProjectEntries(projectId);
          const refusedCard: ConversationCardEntry = {
            id: `card-${++nextCardCounter}`,
            projectId,
            seq: (entries.at(-1)?.seq ?? 0) + 1,
            createdAt: refusedAt,
            kind: "card",
            card: {
              kind: "task_failed",
              workItemId: refusedTask.id,
              taskNumber: refusedTask.number,
              detail: refusalDetail,
              failure: {
                kind: "land_refused",
                candidateSha: refusedTask.candidateSha!,
                refusal: refusalDetails,
              },
            },
          };
          appendEntry(projectId, refusedCard, refuseRev);
          return refusedTask;
        };

        if (typeof window !== "undefined") {
          const landingTask = workItemSchema.parse({
            ...cleanTask,
            state: "landing",
            updatedAt: now,
          });
          updateWorkItem(landingTask, rev);
          window.setTimeout(() => {
            const latest = getProjectWorkItems(projectId).find(item => item.id === taskId);
            if (!latest || latest.state !== "landing" || latest.candidateSha !== payload.candidateSha) {
              return;
            }
            applyRefusal(nextRev(projectId), nextDemoTimestamp(projectId));
          }, 250);
          return { status: "accepted", workItem: landingTask };
        }

        const refusedTask = applyRefusal(rev, now);
        return { status: "accepted", workItem: refusedTask };
      }

      // Demo scenario: Merge on Task #19 hits a moved target branch and rebuilds/retests.
      if (projectId === "records" && task.id === "task-19" && task.candidateSha === SHA_9 && !task.mergeFallback) {
        if (typeof window !== "undefined") {
          const landingTask = workItemSchema.parse({
            ...task,
            state: "landing",
            updatedAt: now,
          });
          updateWorkItem(landingTask, rev);
          window.setTimeout(() => {
            const latest = getProjectWorkItems(projectId).find(item => item.id === taskId);
            if (!latest || latest.state !== "landing" || latest.candidateSha !== payload.candidateSha) {
              return;
            }
            rememberRebuild(task, nextRev(projectId), nextDemoTimestamp(projectId));
          }, 250);
          return { status: "accepted", workItem: landingTask };
        }

        return { status: "accepted", workItem: rememberRebuild(task, rev, now) };
      }

      const {
        detail: _clearedDetail,
        landRefusal: _clearedRefusal,
        mergeFallback: _clearedFallback,
        mergeFirst: _clearedMergeFirst,
        mergeLine: _clearedMergeLine,
        mergeLineResult: _clearedMergeLineResult,
        ...landableTask
      } = task;
      const landed = workItemSchema.parse({
        ...landableTask,
        state: "landed",
        landedAt: now,
        updatedAt: now,
      });
      if (failed) {
        recordForcedAcceptance(projectId, landed, now);
        const view = boardViewByProject.get(projectId);
        if (view) emit({ type: "board", projectId, rev: ++view.boardRev });
      }
      updateWorkItem(landed, rev);

      // Clear mergeFirst on any Task directly built on this landed candidate, and trim mergeLine.
      for (const other of getProjectWorkItems(projectId)) {
        if (other.id === landed.id) continue;
        let nextOther = other;
        let changedOther = false;
        if (other.buildsOn?.workItemId === landed.id && other.mergeFirst !== undefined) {
          const { mergeFirst: _mf, ...restOther } = nextOther;
          nextOther = workItemSchema.parse({ ...restOther, updatedAt: now });
          changedOther = true;
        }
        if (nextOther.mergeLine?.enabled) {
          const remaining = nextOther.mergeLine.candidates.filter(c => c.workItemId !== landed.id);
          if (remaining.length !== nextOther.mergeLine.candidates.length) {
            const { mergeLine: _ml, ...restOther } = nextOther;
            nextOther = workItemSchema.parse({
              ...restOther,
              ...(remaining.length >= 2 ? { mergeLine: { enabled: true, candidates: remaining } } : {}),
              updatedAt: now,
            });
            changedOther = true;
          }
        }
        if (changedOther) {
          updateWorkItem(nextOther, nextRev(projectId));
        }
      }

      const entries = getProjectEntries(projectId);
      const landedCard: ConversationCardEntry = {
        id: `card-${++nextCardCounter}`,
        projectId,
        seq: (entries.at(-1)?.seq ?? 0) + 1,
        createdAt: now,
        kind: "card",
        card: {
          kind: "task_landed",
          workItemId: landed.id,
          taskNumber: landed.number,
          candidateSha: landed.candidateSha!,
          targetBranch: landed.targetBranch,
        },
      };
      appendEntry(projectId, landedCard, rev);
      return { status: "accepted", workItem: landed };
    },

    async landLine(projectId, taskId, payload) {
      const parsed = landLineRequestSchema.parse(payload);
      const items = getProjectWorkItems(projectId);
      const top = items.find(item => item.id === taskId);
      if (!top) throw new ApiClientError(404, `Task ${taskId} not found`);
      if (parsed.candidates.at(-1)?.workItemId !== taskId) {
        throw new ApiClientError(400, "Last candidate must match taskId");
      }

      const now = nextDemoTimestamp(projectId);
      const originalCandidates = top.mergeLine?.enabled ? top.mergeLine.candidates : parsed.candidates;
      const merged: { workItemId: string; taskNumber: number; candidateSha: string }[] = [];
      let stopped:
        | {
            workItemId: string;
            taskNumber: number;
            candidateSha: string;
            code:
              | "candidate_changed"
              | "not_ready"
              | "confirmation_required"
              | "target_moved"
              | "land_refused"
              | "interrupted";
            reason: string;
            refusal?: {
              kind: "local_changes";
              paths: string[];
              more: number;
              hasTracked: boolean;
            };
          }
        | undefined;

      for (let idx = 0; idx < parsed.candidates.length; idx += 1) {
        const entry = parsed.candidates[idx]!;
        const live = getProjectWorkItems(projectId).find(item => item.id === entry.workItemId);
        if (!live || live.state !== "ready") {
          stopped = {
            workItemId: entry.workItemId,
            taskNumber: live?.number ?? top.number,
            candidateSha: entry.candidateSha,
            code: "not_ready",
            reason: "Task is no longer Ready.",
          };
          break;
        }
        if (live.candidateSha !== entry.candidateSha) {
          stopped = {
            workItemId: live.id,
            taskNumber: live.number,
            candidateSha: entry.candidateSha,
            code: "candidate_changed",
            reason: "Candidate changed.",
          };
          break;
        }
        if (boardOptions.chain === "stop" && idx === 1) {
          stopped = {
            workItemId: live.id,
            taskNumber: live.number,
            candidateSha: live.candidateSha,
            code: "land_refused",
            reason:
              "The checkout has local changes in src/query-index.ts. Commit or move these changes, then click Merge again.",
            refusal: {
              kind: "local_changes",
              paths: ["src/query-index.ts"],
              more: 0,
              hasTracked: true,
            },
          };
          break;
        }

        const landingRev = nextRev(projectId);
        updateWorkItem(
          workItemSchema.parse({
            ...live,
            state: "landing",
            updatedAt: now,
          }),
          landingRev,
        );
        const currentTop = getProjectWorkItems(projectId).find(item => item.id === taskId);
        if (currentTop && currentTop.state === "ready" && currentTop.id !== live.id) {
          updateWorkItem(
            workItemSchema.parse({
              ...currentTop,
              mergeLine: {
                enabled: false,
                taskNumber: live.number,
                code: "busy",
                reason: `Task #${live.number} is busy.`,
              },
              updatedAt: now,
            }),
            nextRev(projectId),
          );
        }
        await new Promise(resolve => setTimeout(resolve, 60));

        const rev = nextRev(projectId);
        const {
          detail: _cd,
          landRefusal: _cr,
          mergeFallback: _cf,
          mergeFirst: _cmf,
          mergeLine: _cml,
          mergeLineResult: _cmlr,
          ...rest
        } = live;
        const landed = workItemSchema.parse({
          ...rest,
          state: "landed",
          landedAt: now,
          updatedAt: now,
        });
        updateWorkItem(landed, rev);
        const entries = getProjectEntries(projectId);
        appendEntry(
          projectId,
          {
            id: `card-${++nextCardCounter}`,
            projectId,
            seq: (entries.at(-1)?.seq ?? 0) + 1,
            createdAt: now,
            kind: "card",
            card: {
              kind: "task_landed",
              workItemId: landed.id,
              taskNumber: landed.number,
              candidateSha: landed.candidateSha!,
              targetBranch: landed.targetBranch,
            },
          },
          rev,
        );
        merged.push({
          workItemId: landed.id,
          taskNumber: landed.number,
          candidateSha: landed.candidateSha!,
        });

        for (const other of getProjectWorkItems(projectId)) {
          if (other.buildsOn?.workItemId === landed.id && other.mergeFirst !== undefined) {
            const { mergeFirst: _mf, ...otherRest } = other;
            updateWorkItem(workItemSchema.parse({ ...otherRest, updatedAt: now }), nextRev(projectId));
          } else if (
            other.state === "waiting" &&
            other.wait.reason === "dependency" &&
            other.wait.dependency?.workItemId === landed.id
          ) {
            const { wait: _w, ...otherRest } = other;
            updateWorkItem(
              workItemSchema.parse({ ...otherRest, state: "queued", updatedAt: now }),
              nextRev(projectId),
            );
          }
        }
      }

      const result = landLineResponseSchema.parse({
        merged,
        ...(stopped ? { stopped } : {}),
        at: now,
      });

      const latestTop = getProjectWorkItems(projectId).find(item => item.id === taskId);
      if (latestTop && latestTop.state === "ready") {
        const mergedIds = new Set(merged.map(m => m.workItemId));
        const remaining = originalCandidates.filter(c => !mergedIds.has(c.workItemId));
        const { mergeLine: _oldMl, ...topRest } = latestTop;
        updateWorkItem(
          workItemSchema.parse({
            ...topRest,
            ...(remaining.length >= 2 ? { mergeLine: { enabled: true, candidates: remaining } } : {}),
            mergeLineResult: result,
            updatedAt: now,
          }),
          nextRev(projectId),
        );
      }

      return result;
    },

    async updateWorkItemCommitMessage(projectId, taskId, payload) {
      const items = getProjectWorkItems(projectId);
      const task = items.find(item => item.id === taskId);
      if (!task) {
        return { status: "refused", code: "not_found", message: `Task ${taskId} not found` };
      }

      const parsed = updateWorkItemCommitMessageRequestSchema.safeParse(payload);
      if (!parsed.success) {
        return {
          status: "refused",
          code: "invalid_request",
          message: "Invalid request body",
          issues: parsed.error.issues.map(issue => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        };
      }

      if (
        boardOptions.commit === "refuse-changed" &&
        task.id === "task-1" &&
        task.candidateSha === SHA_D
      ) {
        const nextSha = SHA_28;
        const rev = nextRev(projectId);
        const now = nextDemoTimestamp(projectId);
        const refreshed = workItemSchema.parse({
          ...task,
          candidateSha: nextSha,
          checks: task.checks ? { ...task.checks, candidateSha: nextSha } : undefined,
          hostCheck: undefined,
          landRefusal: undefined,
          updatedAt: now,
        });
        updateWorkItem(refreshed, rev);
        return {
          status: "refused",
          code: "candidate_changed",
          message: "The Task candidate changed",
          candidateSha: nextSha,
        };
      }

      if (task.candidateSha !== parsed.data.candidateSha) {
        return {
          status: "refused",
          code: "candidate_changed",
          message: "The Task candidate changed",
          candidateSha: task.candidateSha ?? null,
        };
      }

      if (task.state !== "ready") {
        return {
          status: "refused",
          code: "task_not_ready",
          message: "The Task is not ready",
        };
      }

      if (task.hostCheckRunning) {
        return {
          status: "refused",
          code: "host_check_running",
          message:
            "A host check is already running for this Task. This request left it running. Wait for the result, then try again.",
        };
      }

      if (boardOptions.commit === "refuse-queued") {
        return {
          status: "refused",
          code: "queued_follow_up",
          message: "The Task has a queued follow-up",
        };
      }

      if (
        boardOptions.commit === "refuse-private" ||
        /\bsk-[a-z0-9]{8,}\b/i.test(`${parsed.data.subject}\n${parsed.data.body ?? ""}`)
      ) {
        return {
          status: "refused",
          code: "private_commit_message",
          message: "Remove private data and internal identifiers from the message",
        };
      }

      const rev = nextRev(projectId);
      const now = nextDemoTimestamp(projectId);
      const previousCommit = task.commit ?? {
        subject: parsed.data.subject,
        author: { name: "Lin Chen", email: "lin@records.dev" },
        committer: { name: "Lin Chen", email: "lin@records.dev" },
        identityFallback: false,
        signingRequested: false,
      };
      const nextCommit = {
        ...previousCommit,
        subject: parsed.data.subject,
        ...(parsed.data.body !== undefined ? { body: parsed.data.body } : { body: undefined }),
      };
      if (nextCommit.body === undefined) delete nextCommit.body;

      const {
        candidateSha: _c,
        targetSha: _t,
        diffStat: _ds,
        diffFlags: _df,
        checks: _chk,
        hostCheck: _hc,
        hostCheckRunning: _hcr,
        falsification: _f,
        landRefusal: _lr,
        pendingMerge: _pm,
        mergeFallback: _mf,
        baseBehindBy: _bb,
        readyAt: _ra,
        ...rebuildingBase
      } = task;

      const rebuilding = workItemSchema.parse({
        ...rebuildingBase,
        commit: undefined,
        state: "working",
        phase: "checking",
        detail: "Rebuilding and checking on the current target",
        updatedAt: now,
        lastActivityAt: now,
      });
      updateWorkItem(rebuilding, rev);

      const nextSha = `${(++nextIdCounter).toString(16).padStart(8, "0")}${"a".repeat(32)}`;
      const finishRecheck = () => {
        const latest = getProjectWorkItems(projectId).find(item => item.id === taskId);
        if (!latest || latest.state !== "working") return;
        const doneRev = nextRev(projectId);
        const doneAt = nextDemoTimestamp(projectId);
        const ready = workItemSchema.parse({
          ...task,
          state: "ready",
          phase: undefined,
          detail: undefined,
          landRefusal: undefined,
          pendingMerge: undefined,
          mergeFallback: undefined,
          hostCheck: undefined,
          hostCheckRunning: undefined,
          candidateSha: nextSha,
          commit: nextCommit,
          checks: {
            outcome: "passed",
            candidateSha: nextSha,
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: doneAt,
          },
          readyAt: doneAt,
          updatedAt: doneAt,
          lastActivityAt: doneAt,
        });
        updateWorkItem(ready, doneRev);
      };

      if (typeof window !== "undefined") {
        window.setTimeout(finishRecheck, 450);
      }

      return { status: "accepted", workItem: rebuilding };
    },
  };

  const api: ApiClient = {
    async listProjects() {
      return { data: projectList(), notImplemented: false, status: 200 };
    },
    async addProject(path, options) {
      const trimmed = path.trim();
      const lower = trimmed.toLowerCase();
      if (!trimmed.startsWith("/")) {
        throw new ApiClientError(400, "Choose an absolute folder path.");
      }
      if (lower === "/workspace/home" || lower.endsWith("/home")) {
        throw new ApiClientError(400, "Choose a folder other than your home folder or its parents.");
      }
      if (lower === "/workspace/inside-repo" || lower.endsWith("/inside-repo")) {
        throw new ApiClientError(
          400,
          "This folder is inside a Git repository. Choose the repository root.",
        );
      }
      if (lower === "/workspace/missing" || lower.endsWith("/missing")) {
        throw new ApiClientError(400, "Choose an existing folder.");
      }
      if (lower === "/workspace/no-parent/new-folder" || lower.includes("/no-parent/")) {
        throw new ApiClientError(
          400,
          "The folder “/workspace/no-parent” doesn't exist. Create it first, or choose another place.",
        );
      }
      if (
        !options?.createFolder &&
        (lower === "/workspace/new-folder" ||
          lower === "/workspace/missing-folder" ||
          lower.endsWith("/new-folder"))
      ) {
        throw new ApiClientError(400, "This folder doesn't exist yet.", "folder_missing");
      }
      if (
        !options?.initializeGit &&
        (lower === "/workspace/empty" ||
          lower === "/workspace/new-empty-folder" ||
          lower.endsWith("/empty"))
      ) {
        throw new ApiClientError(400, "This folder has no Git repository.", "not_git_repository");
      }
      if (
        !options?.initializeGit &&
        (lower === "/workspace/no-commits" ||
          lower === "/workspace/unborn-repo" ||
          lower.endsWith("/no-commits"))
      ) {
        throw new ApiClientError(400, "This branch has no commits.", "no_commits");
      }
      const name = trimmed.split("/").filter(Boolean).at(-1) || "Project";
      const id = `proj-${++nextIdCounter}`;
      const project: Project = {
        id,
        name,
        path: trimmed,
        addedAt: new Date().toISOString(),
      };
      projects.push(project);
      projectRevisions.set(id, 1);
      const copiedAgents: AgentSettings = structuredClone(appAgentSettings);
      settingsByProject.set(id, {
        projectId: id,
        coordinatorProfileId: copiedAgents.orchestration.coordinator?.profileId ?? null,
        agents: copiedAgents,
        instructions: "",
        decisions: "",
        maxConcurrentTasks: 2,
        workerAutonomy: "autonomous",
      });
      conversationsByProject.set(id, { projectId: id, coordinator: null });
      workItemsByProject.set(id, []);
      entriesByProject.set(id, []);
      emit({ type: "snapshot", sessions: [...legacySessions], projects: projectList() });
      return { ...project, waiting: waitingOf(id) };
    },
    async pickDirectory() {
      if (boardOptions.add === "manual") {
        return {
          status: "unsupported",
          message: "Folder picker is unavailable on this platform",
        };
      }
      if (boardOptions.add === "empty") {
        return pickDirectoryResponseSchema.parse({
          status: "picked",
          path: "/workspace/new-empty-folder",
        });
      }
      if (boardOptions.add === "no-commits") {
        return pickDirectoryResponseSchema.parse({
          status: "picked",
          path: "/workspace/unborn-repo",
        });
      }
      if (boardOptions.add === "missing") {
        return pickDirectoryResponseSchema.parse({
          status: "picked",
          path: "/workspace/new-folder",
        });
      }
      return pickDirectoryResponseSchema.parse({
        status: "picked",
        path: `/workspace/demo-repo-${projects.length + 1}`,
      });
    },
    async listAgents() {
      return { data: [...agents], notImplemented: false, status: 200 };
    },
    async listProfiles() {
      return { data: [...profiles], notImplemented: false, status: 200 };
    },
    async createProfile(payload) {
      const created: PublicProfile = {
        id: `prof:${++nextIdCounter}`,
        name: payload.name,
        agentId: payload.agentId,
        ...(payload.model ? { model: payload.model } : {}),
        ...(payload.defaultMode ? { defaultMode: payload.defaultMode } : {}),
        ...(payload.ownSignIn ? { ownSignIn: true, signedIn: false } : {}),
        env: payload.env.map(entry =>
          entry.secret
            ? { key: entry.key, secret: true as const, value: "••••" as const, hasValue: Boolean(entry.value) }
            : { key: entry.key, secret: false as const, value: entry.value },
        ),
      };
      profiles = [...profiles, created];
      return created;
    },
    async updateProfile(id, payload) {
      const existing = profiles.find(p => p.id === id);
      if (!existing) throw new Error("Profile not found");
      const updated: PublicProfile = {
        ...existing,
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.agentId !== undefined ? { agentId: payload.agentId } : {}),
        ...(payload.model !== undefined ? (payload.model ? { model: payload.model } : { model: undefined }) : {}),
        ...(payload.defaultMode !== undefined
          ? (payload.defaultMode ? { defaultMode: payload.defaultMode } : { defaultMode: undefined })
          : {}),
        ...(payload.env
          ? {
              env: payload.env.map(entry =>
                entry.secret
                  ? { key: entry.key, secret: true as const, value: "••••" as const, hasValue: Boolean(entry.value) }
                  : { key: entry.key, secret: false as const, value: entry.value },
              ),
            }
          : {}),
      } as PublicProfile;
      profiles = profiles.map(p => (p.id === id ? updated : p));
      profileChecks.delete(id);
      return updated;
    },
    async deleteProfile(id) {
      const existing = profiles.find(p => p.id === id);
      if (existing?.ownSignIn && workingAccountIds.has(id)) {
        throw new ApiClientError(409, "This account is in use by a working session", "profile_in_use");
      }
      profiles = profiles.filter(p => p.id !== id);
      profileChecks.delete(id);
      accountSignIns.delete(id);
    },
    async getProfileSignIn(id) {
      requireOwnSignInProfile(id);
      return profileSignInSchema.parse(resolveDemoSignInState(id));
    },
    async startProfileSignIn(id) {
      const profile = requireOwnSignInProfile(id);
      const current = resolveDemoSignInState(id);
      if (current.state === "starting" || current.state === "waiting" || current.state === "verifying") {
        return profileSignInSchema.parse(current);
      }
      if (profile.signedIn) {
        throw new ApiClientError(409, "Sign out before signing in again", "already_signed_in");
      }
      if (workingAccountIds.has(id)) {
        throw new ApiClientError(409, "This account is in use by a working session", "profile_in_use");
      }
      const signInId = demoSignInUuid();
      const linkState = `demo-state-${signInSeq}`;
      const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
      const url =
        `https://accounts.google.com/o/oauth2/auth?client_id=antigravity-demo` +
        `&redirect_uri=${encodeURIComponent("https://antigravity.google/oauth-callback")}` +
        `&response_type=code&state=${encodeURIComponent(linkState)}`;
      const waiting: ProfileSignIn = profileSignInSchema.parse({
        state: "waiting",
        signInId,
        expiresAt,
        url,
      });
      accountSignIns.set(id, { state: waiting, linkState });
      return waiting;
    },
    async answerProfileSignIn(id, payload) {
      requireOwnSignInProfile(id);
      const parsed = answerProfileSignInRequestSchema.parse(payload);
      const current = resolveDemoSignInState(id);
      const entry = accountSignIns.get(id);
      if (current.state !== "waiting" || !entry?.linkState || current.signInId !== parsed.signInId) {
        throw new ApiClientError(409, "This sign-in does not wait for a code", "sign_in_not_waiting");
      }
      const code = extractDemoSignInCode(entry.linkState, parsed.code);
      if (!code) {
        throw new ApiClientError(
          400,
          "Paste the code from Google's page, or the address of that page",
          "sign_in_code_invalid",
        );
      }
      if (code === "wrong") {
        const failed: ProfileSignIn = profileSignInSchema.parse({
          state: "failed",
          signInId: current.signInId,
          reason: "code_rejected",
          error: "Antigravity refused the code. Start the sign-in again.",
        });
        accountSignIns.set(id, { state: failed });
        return failed;
      }
      profiles = profiles.map(p => (p.id === id ? { ...p, signedIn: true } : p));
      profileChecks.set(
        id,
        profileCheckResultSchema.parse({
          profileId: id,
          auth: "authenticated",
          mcp: true,
          models: [
            { id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
            { id: "gemini-4-neon-high", name: "Gemini Neon (High)" },
            { id: "gemini-4-carbon-medium", name: "Gemini Carbon (Medium)" },
          ],
          currentModel: "gemini-4-neon-high",
          checkedAt: new Date().toISOString(),
        }),
      );
      const succeeded: ProfileSignIn = profileSignInSchema.parse({
        state: "succeeded",
        signInId: current.signInId,
      });
      accountSignIns.set(id, { state: succeeded });
      return succeeded;
    },
    async cancelProfileSignIn(id) {
      requireOwnSignInProfile(id);
      accountSignIns.set(id, { state: { state: "idle" } });
    },
    async signOutProfile(id) {
      requireOwnSignInProfile(id);
      if (workingAccountIds.has(id)) {
        throw new ApiClientError(409, "This account is in use by a working session", "profile_in_use");
      }
      profiles = profiles.map(p => (p.id === id ? { ...p, signedIn: false } : p));
      profileChecks.delete(id);
      accountSignIns.delete(id);
    },
    async getAgentSettings() {
      return agentSettingsResponseSchema.parse({
        revision: appAgentSettingsRevision,
        settings: appAgentSettings,
      });
    },
    async updateAgentSettings(payload) {
      const parsed = updateAgentSettingsRequestSchema.parse(payload);
      assertSignedInIfAccount(parsed.orchestration?.coordinator?.profileId);
      for (const worker of parsed.orchestration?.workers ?? []) {
        assertSignedInIfAccount(worker.profileId);
      }
      appAgentSettingsRevision += 1;
      const orchestration = parsed.orchestration ?? appAgentSettings.orchestration;
      const firstDefault = appAgentSettings.orchestration.coordinator ? undefined : orchestration.coordinator;
      const firstAgent = profiles.find(item => item.id === firstDefault?.profileId)?.agentId;
      appAgentSettings = agentSettingsSchema.parse({
        orchestration: firstDefault && !orchestration.workers && ["claude", "codex"].includes(firstAgent ?? "")
          ? { ...orchestration, workers: [firstDefault] }
          : orchestration,
      });
      // Mirror server behavior: projects without a coordinator inherit updated App defaults.
      const defaultCoord = appAgentSettings.orchestration.coordinator;
      if (defaultCoord) {
        for (const [projId, current] of settingsByProject.entries()) {
          if (current.coordinatorProfileId || current.agents?.orchestration?.coordinator) continue;
          const nextSettings = projectSettingsSchema.parse({
            ...current,
            coordinatorProfileId: defaultCoord.profileId,
            agents: {
              orchestration: {
                coordinator: { ...defaultCoord },
                ...(appAgentSettings.orchestration.workers
                  ? { workers: appAgentSettings.orchestration.workers.map(w => ({ ...w })) }
                  : {}),
              },
            },
          });
          settingsByProject.set(projId, nextSettings);
          const rev = projectRevisions.get(projId) ?? 0;
          emit({ type: "m8_project_settings", revision: rev, settings: nextSettings });
        }
      }
      return agentSettingsResponseSchema.parse({
        revision: appAgentSettingsRevision,
        settings: appAgentSettings,
      });
    },
    async listProfileChecks() {
      return profileChecksResponseSchema.parse({
        checks: listedChecks(),
      }).checks;
    },
    async checkProfile(profileId, payload) {
      const profile = profiles.find(item => item.id === profileId);
      if (!profile) {
        throw new ApiClientError(404, `Unknown profile ${profileId}`);
      }
      const agent = agents.find(item => item.id === profile.agentId);
      if (!agent?.available) {
        throw new ApiClientError(409, agent?.reason ?? "Agent unavailable");
      }
      const parsed = checkProfileRequestSchema.parse(payload);
      const existing = profileChecks.get(profileId);
      const nowIso = new Date().toISOString();
      if (profileId === "default:kimi" && !kimiAnswers) {
        kimiAnswers = true;
        throw new ApiClientError(502, "The agent did not answer");
      }
      const failed = failedChecks.get(profileId);
      if (failed && profileId === "default:opencode") return { ...failed, checkedAt: nowIso };
      failedChecks.delete(profileId);
      const next = profileCheckResultSchema.parse({
        profileId,
        auth: existing?.auth ?? "unknown",
        ...(existing?.loginHint ? { loginHint: existing.loginHint } : {}),
        mcp: existing?.mcp ?? (agent.mcpSupported !== false),
        ...(existing?.models ? { models: existing.models } : {}),
        // The agent's own model, whichever one is checked.
        ...(existing?.currentModel ? { currentModel: existing.currentModel } : profile.model ? { currentModel: profile.model } : {}),
        checkedAt: nowIso,
      });
      profileChecks.set(profileId, next);
      return next;
    },
    async listPresets() {
      return { data: [...legacyPresets], notImplemented: false, status: 200 };
    },
    async createPreset() {
      throw new Error("Presets are read-only in M8 demo");
    },
    async updatePreset() {
      throw new Error("Presets are read-only in M8 demo");
    },
    async deletePreset() {
      throw new Error("Presets are read-only in M8 demo");
    },
    async listRuns(projectId) {
      const data = projectId ? legacyRuns.filter(r => r.projectId === projectId) : [...legacyRuns];
      return { data, notImplemented: false, status: 200 };
    },
    async createRun() {
      throw new Error("Legacy runs are read-only in M8 demo");
    },
    async cancelRun() {
      return undefined;
    },
    async mergeWorktree() {
      return { ok: false, conflicts: [], message: "Use Merge in Task panel" };
    },
    async discardWorktree() {
      return { ok: false, conflicts: [], message: "Use Discard in Task panel" };
    },
    async listSessions(projectId) {
      const data = projectId
        ? legacySessions.filter(s => s.projectId === projectId)
        : [...legacySessions];
      return { data, notImplemented: false, status: 200 };
    },
    async createSession() {
      throw new Error("Legacy sessions are read-only in M8 demo");
    },
    async sendPrompt() {},
    async cancelSession() {},
    async setSessionMode() {},
    async resolveApproval() {},
    async resumeSession() {
      return undefined;
    },
    async closeSession() {},
    async getSessionEvents(sessionId) {
      return [...(sessionEvents.get(sessionId) ?? [])];
    },
    async getBoardScene(projectId) {
      const result = buildBoardSceneWithBase(projectId, true);
      if (!result) return { status: "not_found", message: "No board found for this project." };
      return { status: "ok", scene: result.scene, baseSeq: result.base.seq };
    },
    async getBoardSceneM8(projectId, options) {
      const result = buildBoardSceneWithBase(projectId, Boolean(options?.fresh));
      if (!result) return { status: "not_found", message: "No board found for this project." };
      return { status: "ok", data: result };
    },
    async getBoardSampleScene(projectId, featureId, sampleId) {
      const view = boardViewByProject.get(projectId);
      const feature = view?.features.find(f => f.id === featureId);
      const sample = feature?.samples.find(s => s.id === sampleId);
      if (!view || !feature || !sample) {
        return { status: "not_found", message: "Sample not found" };
      }
      const result = sample.result;
      const statusText =
        sample.status === "passed_verified"
          ? "passed · verified"
          : sample.status === "passed_unfalsified"
            ? "passed · unverified"
            : sample.status;
      const verifyDisabledReason = view.runningRun
        ? "Board tests are already running"
        : view.runningVerify
          ? "Board verification is already running"
          : sample.covers && !sample.test
            ? "A group of tests gets no independent proof"
            : !sample.test && sample.verification?.source !== "acceptance"
              ? "The sample has no bound test"
              : null;
      const verifyIntent = verifyDisabledReason === null
        ? {
            code: "verify_sample" as const,
            params: { featureId, sampleId },
            enabled: true as const,
            disabledReason: null,
          }
        : {
            code: "verify_sample" as const,
            params: { featureId, sampleId },
            enabled: false as const,
            disabledReason: verifyDisabledReason,
          };
      const samplePayload = boardSampleSceneSchema.safeParse({
        version: 1,
        language: view.language,
        featureId,
        id: sample.id,
        text: sample.text,
        layer: { code: sample.layer, text: sample.layer === "verdict" ? "decided by human" : null },
        input: sample.input,
        output: sample.output,
        ...(sample.covers && !sample.test ? { covers: sample.covers } : {}),
        ...(sample.tests ? { tests: sample.tests } : {}),
        ...(() => {
          const groupTests = buildDemoSampleGroupTests(sample);
          return groupTests ? { groupTests } : {};
        })(),
        status: {
          code: sample.status,
          text: statusText,
        },
        reasons: sample.reasons.map(code => ({
          code,
          text: code === "feature_code_changed_since_run"
            ? "The feature code changed after the test ran."
            : code === "skipped"
              ? "The test was skipped."
              : "No test is bound to this sample.",
        })),
        boundBy: sample.test ? `${sample.test.file} :: ${sample.test.name}` : null,
        failureMessage: sample.status === "failed" ? result?.message ?? null : null,
        ...(sample.status === "failed" && result?.failureKind
          ? { failureKind: result.failureKind }
          : {}),
        ...(sample.verification ? { verification: sample.verification } : {}),
        ...(featureId === "lookup" && sampleId === "exact-match" && { frozenBindingRev: DEMO_FROZEN_BINDING_REV }),
        ...(view.runningVerify ? { runningVerify: structuredClone(view.runningVerify) } : {}),
        verifyIntent,
        source: sample.test
          ? {
              code: "found",
              file: sample.test.file,
              startLine: 12,
              endLine: 17,
              commit: view.head,
              text: `test("${sample.test.name}", () => {\n  expect(lookupRecordById(records, "rec-42")?.id).toBe("rec-42");\n});`,
            }
          : sample.covers
            ? { code: "not_found", text: "This sample stands for a group of tests." }
            : { code: "not_found", text: "Source not found." },
        history: sample.test || sample.covers ? [
          {
            commit: SHA_C,
            startedAt: "2026-12-03T08:58:00.000Z",
            result: {
              code: result?.status ?? "passed",
              text: result?.status ?? "passed",
              ...(result?.status === "failed" && result.failureKind
                ? { failureKind: result.failureKind }
                : {}),
            },
            durationMs: result?.durationMs ?? 14.2,
          },
        ] : [],
        intents: [
          { code: "zoom_to_feature", params: { featureId }, enabled: true, disabledReason: null },
          { code: "zoom_out", enabled: true, disabledReason: null },
          {
            code: "ask_agent",
            params: { anchor: { featureId, sampleId } },
            enabled: true,
            disabledReason: null,
          },
        ],
      });
      if (!samplePayload.success) {
        return { status: "error", message: "Invalid demo sample scene payload" };
      }
      return {
        status: "ok",
        sample: samplePayload.data,
      };
    },
    async verifyBoardSample(projectId, payload) {
      const parsed = boardVerifyRequestSchema.parse(payload);
      const view = boardViewByProject.get(projectId);
      if (!view) {
        return { status: "error", httpStatus: 404, message: "Board not found" };
      }
      if (view.runningRun) {
        return {
          status: "conflict",
          kind: "run",
          runId: view.runningRun.id,
          message: "Board tests are already running.",
        };
      }
      if (view.runningVerify) {
        return {
          status: "conflict",
          kind: "verify",
          verifyId: view.runningVerify.id,
          message: "Board verification is already running.",
        };
      }
      const feature = view.features.find(f => f.id === parsed.featureId);
      const sample = feature?.samples.find(s => s.id === parsed.sampleId);
      if (!feature || !sample) {
        return { status: "error", httpStatus: 404, message: "Sample not found in the committed Board" };
      }
      if (!sample.test && sample.verification?.source !== "acceptance") {
        return { status: "error", httpStatus: 400, message: "The sample has no bound test" };
      }
      const verifyId = `verify-${++nextIdCounter}`;
      view.runningVerify = {
        id: verifyId,
        startedAt: new Date().toISOString(),
        featureId: parsed.featureId,
        sampleId: parsed.sampleId,
        head: view.head,
        baseSha: parsed.baseSha ?? SHA_C,
      };
      view.boardRev += 1;
      emit({ type: "board", projectId, rev: view.boardRev });
      return { status: "started", verifyId };
    },
    async runBoardTests(projectId) {
      const view = boardViewByProject.get(projectId);
      if (view) {
        view.boardRev += 1;
        emit({ type: "board", projectId, rev: view.boardRev });
      }
      return { status: "started", runId: `board-run-${++nextIdCounter}` };
    },
    async markBoardSeen(projectId, payload) {
      const view = boardViewByProject.get(projectId);
      if (view) {
        seenCommitByProject.set(projectId, payload.commit);
        view.sinceLastSeen = null;
        if (projectId === "records") {
          for (const entry of acceptanceConcerns.values()) entry.unseen = false;
        }
        view.boardRev += 1;
        emit({ type: "board", projectId, rev: view.boardRev });
      }
    },
    async rearrangeBoardGraph(projectId) {
      const view = boardViewByProject.get(projectId);
      if (!view) return { status: "error", message: "Board not found" };
      view.boardRev += 1;
      return { status: "ok", boardRev: view.boardRev, boardView: view };
    },
    async moveBoardFeature(projectId, featureId, slot) {
      const view = boardViewByProject.get(projectId);
      if (!view) return { status: "error", message: "Board not found" };
      const feat = view.features.find(f => f.id === featureId);
      if (!feat) return { status: "error", message: "Feature not found" };
      feat.branchId = slot.branchId;
      feat.place = slot.place;
      view.boardRev += 1;
      markDemoBoardEdited(view);
      return { status: "ok", boardRev: view.boardRev, boardView: view };
    },
    async syncBoard(projectId, intent) {
      return syncDemoBoard(boardViewByProject.get(projectId), intent);
    },
    async listBrowserSessions() {
      return [];
    },
    async createPairingLink() {
      return {
        url: "http://127.0.0.1:4317/pair#token=DEMO23456789",
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      };
    },
    async revokeBrowserSession() {},
    async logoutBrowserSession() {},
  };

  function connect(
    onMessage: (message: WebServerMessage) => void,
    onStatus: (status: ConnectionStatus, reconnect: ReconnectState) => void,
  ): () => void {
    listeners.add(onMessage);
    const connectedState: ReconnectState = {
      status: "Connected",
      attempt: 0,
      maxSeq: nextSeq - 1,
      nextDelayMs: null,
      hasConnected: true,
      shouldRetry: true,
    };
    onStatus("Connected", connectedState);
    onMessage({
      type: "snapshot",
      sessions: [...legacySessions],
      projects: projectList(),
    } as M8ServerMessage);

    for (const envelopes of sessionEvents.values()) {
      for (const envelope of envelopes) {
        onMessage({ type: "event", envelope });
      }
    }
    onMessage({ type: "m8_ready" });
    const arrivals = boardOptions.waiting === "arrive"
      ? [setTimeout(() => askInConduit("approval"), DEMO_ARRIVE_MS),
        setTimeout(() => askInConduit("question"), DEMO_ARRIVE_MS + 1_000)]
      : [];

    // Demo running Task activity: walks through several kinds and ends on null,
    // or in `see=work` keeps #2 silent 40s after edits while growing its unfinished diff
    // and resuming coordinator-handled #10 on its own.
    const activityTimers: ReturnType<typeof setTimeout>[] = [];
    const demoRecordsItems = workItemsByProject.get("records") ?? [];
    if (boardOptions.merge === "conflict-repair") {
      onMessage({
        type: "m8_task_activity",
        projectId: "records",
        workItemId: "task-5",
        activity: "thinking",
        changedFiles: 2,
        lastStep: { kind: "edit", at: new Date(demoNow - 8_000).toISOString() },
      });
    } else if (boardOptions.tasks === "also-touches") {
      onMessage({
        type: "m8_task_activity",
        projectId: "records",
        workItemId: "also-1",
        activity: "edit",
        changedFiles: 6,
      });
    } else if (boardOptions.tasks === "recent-step") {
      onMessage({
        type: "m8_task_activity",
        projectId: "records",
        workItemId: "task-2",
        activity: "thinking",
        changedFiles: 4,
        lastStep: { kind: "edit", at: new Date(demoNow - 5_000).toISOString() },
      });
    } else if (boardOptions.see === "work") {
      const silentAtIso = new Date(demoNow - 40_000).toISOString();
      onMessage({
        type: "m8_task_activity",
        projectId: "records",
        workItemId: "task-2",
        activity: "thinking",
        changedFiles: 12,
        lastStep: { kind: "edit", at: silentAtIso },
      });
      onMessage({
        type: "m8_task_activity",
        projectId: "records",
        workItemId: "task-32",
        activity: "edit",
        changedFiles: 7,
      });

      const growthFiles = [
        {
          count: 13,
          path: "src/help-shortcuts.ts",
          lines: [
            'export const SHORTCUT_SUMMARY = "Press / to search, Enter to open, Esc to clear.";',
            'export const SHORTCUT_KEY_LIST = ["/", "Enter", "Escape"] as const;',
          ],
        },
        {
          count: 14,
          path: "test/help-shortcuts.test.ts",
          lines: [
            'test("formats shortcut summary", () => {',
            '  expect(SHORTCUT_SUMMARY).toContain("/");',
            "});",
          ],
        },
      ] as const;

      growthFiles.forEach((step, idx) => {
        const timer = setTimeout(() => {
          const current = (workItemsByProject.get("records") ?? []).find(item => item.id === "task-2");
          if (current?.state !== "working") return;
          const prevDiff = diffsByTaskId.get("task-2") ?? "";
          if (!prevDiff.includes(step.path)) {
            const addedChunk = [
              `diff --git a/${step.path} b/${step.path}`,
              "new file mode 100644",
              "--- /dev/null",
              `+++ b/${step.path}`,
              `@@ -0,0 +1,${step.lines.length} @@`,
              ...step.lines.map(line => `+${line}`),
            ].join("\n");
            diffsByTaskId.set("task-2", prevDiff ? `${prevDiff}\n${addedChunk}` : addedChunk);
          }
          onMessage({
            type: "m8_task_activity",
            projectId: "records",
            workItemId: "task-2",
            activity: "thinking",
            changedFiles: step.count,
            lastStep: { kind: "edit", at: silentAtIso },
          });
        }, (idx + 1) * 4_500);
        (timer as { unref?: () => void }).unref?.();
        activityTimers.push(timer);
      });

      // Coordinator leaves Task #10 after a few seconds (if still coordinator-handled),
      // moving it from Working to Needs you on Conversation, sidebar, live bar, and Board.
      const leaveHandledTimer = setTimeout(() => {
        const items = workItemsByProject.get("records") ?? [];
        const handled = items.find(item => item.id === "task-10");
        if (!handled || handled.state !== "interrupted" || !handled.coordinatorHandles) return;
        const { coordinatorHandles: _cleared, ...rest } = handled;
        const left: WorkItem = workItemSchema.parse(rest);
        const idx = items.findIndex(item => item.id === "task-10");
        if (idx >= 0) items[idx] = left;
        const rev = nextRev("records");
        emit({ type: "m8_work_item", revision: rev, workItem: localizeDemoWorkItem(left) });
      }, 7_500);
      (leaveHandledTimer as { unref?: () => void }).unref?.();
      activityTimers.push(leaveHandledTimer);

      // Worker #2 finishes shortly after the 9.0s edit, replacing its unfinished checkout diff
      // with the final candidate diff without reload.
      const finishTask2Timer = setTimeout(() => {
        const items = workItemsByProject.get("records") ?? [];
        const current = items.find(item => item.id === "task-2");
        if (!current || current.state !== "working") return;
        unfinishedDiffsByTaskId.delete("task-2");
        const finishedAtIso = new Date(demoNow - 120_000).toISOString();
        const readyTask2: WorkItem = workItemSchema.parse({
          ...current,
          state: "ready",
          phase: undefined,
          tipSha: "2222222222222222222222222222222222222222",
          candidateSha: "2222222222222222222222222222222222222222",
          targetSha: SHA_A,
          readyAt: finishedAtIso,
          updatedAt: finishedAtIso,
          lastActivityAt: finishedAtIso,
          diffStat:
            " src/help.ts | 24 ++++++++++++++++++++++++\n src/shortcuts.ts | 24 ++++++++++++++++++++++++\n src/empty-state.ts | 2 ++\n src/help-shortcuts.ts | 2 ++\n test/help-shortcuts.test.ts | 3 +++\n 5 files changed, 55 insertions(+)",
          commitMessage: {
            subject: "docs: improve help copy and shortcut hints",
            source: "worker",
          },
          checks: {
            outcome: "passed",
            candidateSha: "2222222222222222222222222222222222222222",
            command: "bun test",
            cwd: ".",
            timeoutSec: 900,
            exitCode: 0,
            finishedAt: finishedAtIso,
            counts: { passed: 15, failed: 0, skipped: 0 },
          },
          review: {
            verdict: "approved",
            candidateSha: "2222222222222222222222222222222222222222",
            summary: "Help copy and shortcut hints are concise and covered by tests.",
            reviewedAt: finishedAtIso,
          },
        });
        const idx = items.findIndex(item => item.id === "task-2");
        if (idx >= 0) items[idx] = readyTask2;
        const rev = nextRev("records");
        onMessage({
          type: "m8_task_activity",
          projectId: "records",
          workItemId: "task-2",
          activity: null,
        });
        emit({ type: "m8_work_item", revision: rev, workItem: localizeDemoWorkItem(readyTask2) });
      }, 13_500);
      (finishTask2Timer as { unref?: () => void }).unref?.();
      activityTimers.push(finishTask2Timer);
    } else {
      const demoActivityTask =
        demoRecordsItems.find(item => item.id === "task-2" && item.state === "working") ??
        demoRecordsItems.find(item => item.id === "loose-1" && item.state === "working");
      if (demoActivityTask) {
        const activitySteps = [
          "thinking",
          "read",
          "search",
          "edit",
          "execute",
          null,
        ] as const;
        const activityStepMs = 2_500;
        const workItemId = demoActivityTask.id;
        onMessage({
          type: "m8_task_activity",
          projectId: "records",
          workItemId,
          activity: activitySteps[0],
        });
        for (let i = 1; i < activitySteps.length; i += 1) {
          const nextActivity = activitySteps[i]!;
          const timer = setTimeout(() => {
            const current = (workItemsByProject.get("records") ?? []).find(item => item.id === workItemId);
            if (nextActivity !== null && current?.state !== "working") return;
            onMessage({
              type: "m8_task_activity",
              projectId: "records",
              workItemId,
              activity: nextActivity,
            });
          }, i * activityStepMs);
          (timer as { unref?: () => void }).unref?.();
          activityTimers.push(timer);
        }
      }
    }

    return () => {
      arrivals.forEach(clearTimeout);
      activityTimers.forEach(clearTimeout);
      cancelAllDraftTimers();
      listeners.delete(onMessage);
    };
  }

  return {
    api,
    m8,
    connect,
    now: () => demoNow + (Date.now() - createdAtMs),
    initialProfileChecks: listedChecks(),
  };
}
