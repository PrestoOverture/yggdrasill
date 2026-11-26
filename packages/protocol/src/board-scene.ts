import { z } from "zod";
import {
  boardViewSchema, featureSchema, layerSchema, sampleStatusSchema, testResultSchema,
  type Behaviour, type BoardView, type FeatureView, type SampleStatus, type SampleView,
} from "./board.js";

const rectSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const slotSchema = featureSchema.shape.slot;
const statusTokenSchema = z.object({
  code: z.enum([...sampleStatusSchema.options, "passed_verified"]),
  text: z.string(),
});
const layerTokenSchema = z.object({ code: layerSchema, text: z.string().nullable() });
const reasonTokenSchema = z.object({ code: z.string(), text: z.string() });
const lifecycleSchema = z.object({
  code: z.enum(["draft", "confirmed", "retired"]),
  text: z.string().nullable(),
});
const salienceSchema = z.enum(["urgent", "active", "changed", "normal", "quiet"]);
const sessionSchema = z.object({ sessionId: z.string(), title: z.string() });
const lastRunSchema = boardViewSchema.shape.lastRun.unwrap().extend({ text: z.string() });
const commitSchema = z.object({ sha: z.string(), subject: z.string() });
const coverageSchema = z.object({ count: z.number(), paths: z.array(z.string()).max(5) });

const intentAvailability = z.union([
  z.object({ enabled: z.literal(true), disabledReason: z.null() }),
  z.object({ enabled: z.literal(false), disabledReason: z.string() }),
]);
const featureParams = z.object({ featureId: z.string() });
const sampleParams = featureParams.extend({ sampleId: z.string() });
const featureWriteParams = featureParams.extend({ expectedRev: z.number() });
const itemWriteParams = featureWriteParams.extend({ itemId: z.string() });

export const boardIntentSchema = z.discriminatedUnion("code", [
  z.object({ code: z.enum(["zoom_to_map", "zoom_out", "run_tests", "mark_seen"]) }),
  z.object({ code: z.literal("zoom_to_feature"), params: featureParams }),
  z.object({ code: z.literal("zoom_to_sample"), params: sampleParams }),
  z.object({ code: z.literal("set_lens"), params: z.object({ lens: z.enum(["all", "attention"]) }) }),
  z.object({ code: z.literal("draft_board"), params: z.object({ profileId: z.string().optional() }) }),
  z.object({ code: z.literal("confirm_all_drafts"), params: z.object({ expectedRev: z.number() }) }),
  z.object({ code: z.enum(["confirm_feature", "reject_feature"]), params: featureWriteParams }),
  z.object({ code: z.enum(["confirm_intent", "reject_intent"]), params: itemWriteParams }),
  z.object({ code: z.literal("move_feature"), params: featureWriteParams.extend({ slot: slotSchema.optional() }) }),
  z.object({ code: z.literal("ask_agent"), params: z.object({ anchor: sampleParams.partial({ sampleId: true }) }) }),
]).and(intentAvailability);

const intentsSchema = z.array(boardIntentSchema);
const intentLinkSchema = z.object({ text: z.string(), intent: boardIntentSchema });
const attentionItemSchema = z.discriminatedUnion("code", [
  intentLinkSchema.extend({ code: z.enum(["needs_decision", "failed"]) }),
  intentLinkSchema.extend({ code: z.literal("active"), sessions: z.array(sessionSchema) }),
  intentLinkSchema.extend({ code: z.literal("changed_since_seen"), commitCount: z.number() }),
  coverageSchema.extend({ code: z.literal("coverage_gap"), text: z.string() }),
]);
const signalSchema = z.discriminatedUnion("code", [
  z.object({ code: z.enum(["needs_decision", "failed_since_seen"]), text: z.string() }),
  z.object({ code: z.literal("active"), text: z.string(), sessions: z.array(sessionSchema) }),
  z.object({ code: z.literal("changed_since_seen"), text: z.string(), commitCount: z.number() }),
]);
const sampleCountsSchema = z.object({
  failed: z.number(), stale: z.number(), untested: z.number(), passed_unfalsified: z.number(),
});
const itemSchema = z.object({
  id: z.string(), text: z.string(), layer: layerTokenSchema, proposalLabel: z.literal("proposed").nullable(),
});
const sampleSceneFields = itemSchema.extend({
  input: z.string().optional(), output: z.string().optional(), status: statusTokenSchema,
  reasons: z.array(reasonTokenSchema),
});
const sampleDetailSchema = sampleSceneFields.extend({ summary: z.string().nullable(), intents: intentsSchema });
const countAndItems = <T extends z.ZodType>(item: T) => z.object({
  count: z.number(), visibleCount: z.number(), items: z.array(item),
});
const featureDetailSchema = z.object({
  featureId: z.string(), title: z.string(), status: statusTokenSchema, statusSentence: z.string(), intents: intentsSchema,
  decisions: z.array(z.object({ text: z.string(), intents: intentsSchema })),
  sinceLastSeen: z.object({
    commits: z.array(commitSchema).max(5), remainingCommits: z.number(),
    sampleStatusChanges: z.array(z.object({
      sampleId: z.string(), text: z.string(), before: statusTokenSchema, now: statusTokenSchema,
      intent: boardIntentSchema,
    })),
  }).nullable(),
  workingNow: z.array(sessionSchema),
  behaviours: countAndItems(itemSchema),
  samples: countAndItems(sampleDetailSchema),
  paths: countAndItems(z.string()),
});

export const boardSceneSchema = z.object({
  version: z.literal(1),
  hud: z.object({
    counts: z.object({
      needsDecision: z.number(), failed: z.number(), stale: z.number(), untested: z.number(),
      passed: z.number(), changed: z.number(), active: z.number(),
    }),
    head: z.string(), lastRun: lastRunSchema.nullable(), running: z.boolean(),
    coverageGap: z.number(), intents: intentsSchema,
  }),
  map: z.object({
    bounds: rectSchema,
    freeSlots: z.array(z.object({ slot: slotSchema, rect: rectSchema })),
    regions: z.tuple([]),
    cards: z.array(z.object({
      featureId: z.string(), rect: rectSchema, lifecycle: lifecycleSchema, salience: salienceSchema,
      lines: z.tuple([
        z.object({ title: z.string(), status: statusTokenSchema }),
        z.object({ oneLine: z.string().max(80) }),
        z.object({ sampleCounts: sampleCountsSchema, primaryReason: reasonTokenSchema.nullable() }),
        z.object({ signal: signalSchema.nullable() }),
      ]),
      intents: intentsSchema,
    })),
    intents: intentsSchema,
  }),
  rail: z.object({
    attention: z.array(attentionItemSchema),
    empty: z.object({ text: z.string(), lastRunLine: z.string() }).nullable(),
    features: z.array(featureDetailSchema),
  }),
});

export const boardSampleSceneSchema = sampleSceneFields.extend({
  version: z.literal(1),
  featureId: z.string(),
  boundBy: z.string().nullable(),
  failureMessage: z.string().nullable(),
  source: z.discriminatedUnion("code", [
    z.object({
      code: z.literal("found"), file: z.string(), startLine: z.int().positive(), endLine: z.int().positive(),
      commit: z.string(), text: z.string(),
    }),
    z.object({ code: z.literal("not_found"), text: z.literal("Source not found.") }),
  ]),
  history: z.array(z.object({
    commit: z.string(), startedAt: z.string(),
    result: z.object({ code: testResultSchema.shape.status, text: z.string() }),
    durationMs: z.number().nullable(),
  })).max(5),
  intents: intentsSchema,
});

export type BoardIntent = z.infer<typeof boardIntentSchema>;
export type BoardScene = z.infer<typeof boardSceneSchema>;
export type BoardSampleScene = z.infer<typeof boardSampleSceneSchema>;
type Signal = z.infer<typeof signalSchema>;
type AttentionItem = z.infer<typeof attentionItemSchema>;
type FeatureDetail = z.infer<typeof featureDetailSchema>;
type SceneCommit = z.infer<typeof commitSchema>;

export type BoardSceneOptions = {
  hasTestCommand?: boolean;
  /** Git pathspec matches, keyed by feature ID. The view alone supports literal path and directory mappings. */
  commitShasByFeature?: ReadonlyMap<string, readonly string[]>;
};

const STATUS_TEXT: Record<SampleStatus, string> = {
  failed: "failed", stale: "stale", untested: "untested", passed_unfalsified: "passed · not falsified",
};
const LAYER_TEXT: Record<Behaviour["layer"], string | null> = {
  intent: null, fact: "fact", inference: null, hypothesis: "unverified", verdict: "decided by human",
};
const REASON_TEXT = new Map([
  ["test_changed_since_binding", "The test changed after it was bound."],
  ["test_changed_since_run", "The test changed after it ran."],
  ["feature_code_changed_since_run", "The feature code changed after the test ran."],
  ["run_had_uncommitted_changes", "The test run included uncommitted changes."],
  ["no_test_bound", "No test is bound to this sample."],
  ["not_in_last_run", "The test was absent from the last run."],
  ["skipped", "The test was skipped."],
  ["no_run_yet", "The tests have not run yet."],
]);

function statusToken(code: SampleStatus) {
  return { code, text: STATUS_TEXT[code] };
}

function reasons(sample: SampleView) {
  return sample.reasons.map(code => ({ code, text: REASON_TEXT.get(code) ?? "The reason is unavailable." }));
}

function itemFields(item: Behaviour) {
  return {
    id: item.id, text: item.text, layer: { code: item.layer, text: LAYER_TEXT[item.layer] },
    proposalLabel: item.layer === "intent" && item.proposed ? "proposed" as const : null,
  };
}

export function boardSampleSceneFields(sample: SampleView): z.infer<typeof sampleSceneFields> {
  return {
    ...itemFields(sample),
    ...(sample.input !== undefined && { input: sample.input }),
    ...(sample.output !== undefined && { output: sample.output }),
    status: statusToken(sample.status), reasons: reasons(sample),
  };
}

const available = { enabled: true, disabledReason: null } as const;

function availability(disabledReason?: string) {
  return disabledReason === undefined ? available : { enabled: false as const, disabledReason };
}

function zoomToFeature(featureId: string) {
  return { code: "zoom_to_feature" as const, params: { featureId }, ...available };
}

function zoomToSample(featureId: string, sampleId: string) {
  return { code: "zoom_to_sample" as const, params: { featureId, sampleId }, ...available };
}

function oneLine(text: string, limit = 80): string {
  const line = text.trim().replace(/\s+/gu, " ");
  if (line.length <= limit) return line;
  // Do not split a surrogate pair at the truncation point.
  return line.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, "").trimEnd() + "…";
}

function commitsFor(feature: FeatureView, view: BoardView, opts: BoardSceneOptions): SceneCommit[] {
  const commits = view.sinceLastSeen?.commits ?? [];
  const shas = new Set(opts.commitShasByFeature?.get(feature.id));
  const paths = feature.paths.filter(path => !path.startsWith(":") && !/[*?[\]\\]/.test(path))
    .map(path => path.replace(/\/+$/g, "").replace(/^(?:\.\/)+/g, ""));
  return commits.filter(({ sha, files }) => opts.commitShasByFeature ? shas.has(sha) :
    files.some(file => paths.some(path => path === "." || file === path || file.startsWith(path + "/"))))
    .map(({ sha, subject }) => ({ sha, subject }));
}

function slotRect({ row, col }: FeatureView["slot"]) {
  return { x: col * 3, y: row * 2, w: 3, h: 2 };
}

function mapLayout(features: readonly FeatureView[]): Pick<BoardScene["map"], "bounds" | "freeSlots"> {
  let left = 0, top = 0, right = 4, bottom = 1;
  const occupied = new Set<string>();
  for (const { slot: { row, col } } of features) {
    left = Math.min(left, Math.floor(col));
    top = Math.min(top, Math.floor(row));
    right = Math.max(right, Math.ceil(col + 1));
    bottom = Math.max(bottom, Math.ceil(row + 2));
    occupied.add(`${row},${col}`);
  }
  const freeSlots: BoardScene["map"]["freeSlots"] = [];
  for (let row = top; row < bottom; row++) {
    for (let col = left; col < right; col++) {
      if (occupied.has(`${row},${col}`)) continue;
      const slot = { row, col };
      freeSlots.push({ slot, rect: slotRect(slot) });
    }
  }
  return { bounds: { x: left * 3, y: top * 2, w: (right - left) * 3, h: (bottom - top) * 2 }, freeSlots };
}

function lastRunText(run: NonNullable<BoardView["lastRun"]>): string {
  const results = `${run.resultCount} ${run.resultCount === 1 ? "result" : "results"}`;
  const outcome = run.timedOut
    ? `timed out${run.timeoutSec === undefined ? "" : ` after ${run.timeoutSec} s`}`
    : run.exitCode ? `failed (exit ${run.exitCode})`
      : run.error ? "failed" : run.exitCode === null ? "did not finish" : "completed";
  return `Last run ${outcome} · ${run.commit.slice(0, 7)} · ${run.startedAt} · ${results}${run.error ? ` · ${oneLine(run.error)}` : ""}`;
}

function statusSentence(feature: FeatureView, sampleCounts: z.infer<typeof sampleCountsSchema>): string {
  const total = feature.samples.length;
  if (!total) return "No samples yet.";
  const firstReason = feature.samples.find(sample => sample.status === feature.status && sample.reasons.length);
  const count = sampleCounts[feature.status];
  const phrase = feature.status === "passed_unfalsified" ? `passed and ${count === 1 ? "remains" : "remain"} unfalsified`
    : feature.status === "failed" ? "failed" : `${count === 1 ? "is" : "are"} ${feature.status}`;
  const subject = `${count} of ${total} ${total === 1 ? "sample" : "samples"} ${phrase}`;
  const explanation = firstReason && reasons(firstReason)[0].text;
  return explanation ? `${subject}: ${explanation[0].toLowerCase()}${explanation.slice(1)}` : `${subject}.`;
}

function collapse<T>(items: T[], limit: number) {
  return { count: items.length, visibleCount: Math.min(limit, items.length), items };
}

export function compileBoardScene(view: BoardView, opts: BoardSceneOptions = {}): BoardScene {
  const counts = { needsDecision: 0, failed: 0, stale: 0, untested: 0, passed: 0, changed: 0, active: 0 };
  const lastRun = view.lastRun ? lastRunSchema.parse({ ...view.lastRun, text: lastRunText(view.lastRun) }) : null;
  const running = Boolean(view.runningRun);
  const runTests = {
    code: "run_tests" as const,
    ...availability(running ? "Tests are already running." : opts.hasTestCommand === false ? "No test command is configured." : undefined),
  };
  const changedIds = new Set(view.sinceLastSeen?.changedFeatureIds);
  const changesByFeature = new Map<string, NonNullable<NonNullable<BoardView["sinceLastSeen"]>["sampleStatusChanges"]>>();
  for (const change of view.sinceLastSeen?.sampleStatusChanges ?? []) {
    const changes = changesByFeature.get(change.featureId) ?? [];
    changes.push(change);
    changesByFeature.set(change.featureId, changes);
  }

  const cards: BoardScene["map"]["cards"] = [];
  const features: FeatureDetail[] = [];
  const decisions: AttentionItem[] = [], failures: AttentionItem[] = [], active: AttentionItem[] = [], changed: AttentionItem[] = [];
  for (const feature of view.features) {
    const { id: featureId, title, status, confirmed } = feature;
    const zoom = zoomToFeature(featureId);
    const params = { featureId, expectedRev: view.boardRev };
    const draftIntents: BoardIntent[] = confirmed ? [] : [
      { code: "confirm_feature", params, ...available },
      { code: "reject_feature", params, ...available },
    ];
    const featureDecisions: FeatureDetail["decisions"] = confirmed ? [...feature.behaviours, ...feature.samples]
      .filter(item => item.layer === "intent" && item.proposed)
      .map(({ id: itemId, text }) => ({
        text,
        intents: [
          { code: "confirm_intent", params: { ...params, itemId }, ...available },
          { code: "reject_intent", params: { ...params, itemId }, ...available },
        ],
      })) : [{ text: "Confirm this draft.", intents: draftIntents }];
    const sampleCounts = { failed: 0, stale: 0, untested: 0, passed_unfalsified: 0 };
    let primaryReason: z.infer<typeof reasonTokenSchema> | null = null;
    const samples = feature.samples.map(sample => {
      sampleCounts[sample.status]++;
      const fields = boardSampleSceneFields(sample);
      const sampleZoom = zoomToSample(featureId, sample.id);
      if (sample.status === "stale") primaryReason ??= fields.reasons[0] ?? null;
      if (sample.status === "failed") {
        failures.push({ code: "failed", text: `${title} · ${sample.text}`, intent: sampleZoom });
      }
      const summary = sample.status === "failed" ? sample.result?.message?.trim() || "The test failed." : fields.reasons[0]?.text;
      return { ...fields, summary: summary ? oneLine(summary) : null, intents: [sampleZoom] };
    });
    const samplesById = new Map(samples.map(sample => [sample.id, sample]));
    const statusChanges = (changesByFeature.get(featureId) ?? []).flatMap(({ sampleId, before, now }) => {
      const sample = samplesById.get(sampleId);
      return sample ? [{ sampleId, text: sample.text, before: statusToken(before), now: statusToken(now),
        intent: zoomToSample(featureId, sampleId) }] : [];
    });

    const commits = commitsFor(feature, view, opts);
    const sessions = feature.active ? (feature.activeBy ?? []).map(({ sessionId, title }) => ({ sessionId, title })) : [];
    const workingText = sessions.length ? `Working now · ${sessions.map(session => session.title).join(", ")}` : "Working now";
    const changedSinceSeen = feature.changedSinceSeen || changedIds.has(featureId);
    const changedText = commits.length ? `+${commits.length} ${commits.length === 1 ? "commit" : "commits"}` : "Changed since you last looked";
    const needsDecision = featureDecisions.length > 0;
    if (needsDecision) {
      counts.needsDecision += featureDecisions.length;
      for (const decision of featureDecisions) {
        decisions.push({ code: "needs_decision", text: `${title} · ${decision.text}`, intent: zoom });
      }
    }
    if (feature.active) {
      counts.active++;
      active.push({ code: "active", text: `${title} · ${workingText}`, sessions, intent: zoom });
    }
    if (changedSinceSeen) {
      counts.changed++;
      changed.push({ code: "changed_since_seen", text: `${title} · ${changedText}`, commitCount: commits.length, intent: zoom });
    }
    counts[status === "passed_unfalsified" ? "passed" : status]++;

    const signal: Signal | null = needsDecision ? { code: "needs_decision", text: "Needs your decision" }
      : statusChanges.some(({ now }) => now.code === "failed") ? { code: "failed_since_seen", text: "Failed since you last looked" }
        : feature.active ? { code: "active", text: workingText, sessions }
          : changedSinceSeen ? { code: "changed_since_seen", text: changedText, commitCount: commits.length } : null;

    cards.push({
      featureId, rect: slotRect(feature.slot),
      lifecycle: confirmed ? { code: "confirmed", text: null } : { code: "draft", text: "draft" },
      salience: needsDecision || status === "failed" ? "urgent" : feature.active ? "active" : changedSinceSeen ? "changed" : "normal",
      lines: [
        { title, status: statusToken(status) },
        { oneLine: oneLine(feature.summary?.trim() || feature.behaviours[0]?.text || "") },
        { sampleCounts, primaryReason },
        { signal },
      ],
      intents: [zoom, { code: "move_feature", params, ...available }],
    });
    features.push({
      featureId, title, status: statusToken(status), statusSentence: statusSentence(feature, sampleCounts),
      intents: [
        { code: "zoom_out", ...available }, { code: "zoom_to_map", ...available },
        { code: "ask_agent", params: { anchor: { featureId } }, ...available }, runTests, ...draftIntents,
      ],
      decisions: featureDecisions,
      sinceLastSeen: commits.length || statusChanges.length ? {
        commits: commits.slice(0, 5), remainingCommits: Math.max(0, commits.length - 5), sampleStatusChanges: statusChanges,
      } : null,
      workingNow: sessions,
      behaviours: collapse(feature.behaviours.filter(item => item.layer === "intent").map(itemFields), 8),
      samples: collapse(samples, 8),
      paths: collapse([...feature.paths], 0),
    });
  }

  if (cards.some(card => card.salience !== "normal")) {
    for (const card of cards) {
      if (card.salience === "normal" && card.lines[0].status.code === "passed_unfalsified") card.salience = "quiet";
    }
  }

  const attention = [...decisions, ...failures, ...active, ...changed];
  if (view.coverageGap.count) {
    const { count, paths } = view.coverageGap;
    attention.push({
      code: "coverage_gap", text: `${count} tracked ${count === 1 ? "file" : "files"} outside the board`,
      count, paths: paths.slice(0, 5),
    });
  }
  return {
    version: 1,
    hud: {
      counts, head: view.head, lastRun, running, coverageGap: view.coverageGap.count,
      intents: [
        runTests,
        { code: "mark_seen", ...availability(view.head ? undefined : "There is no project commit to mark.") },
        { code: "draft_board", params: {}, ...available },
        { code: "confirm_all_drafts", params: { expectedRev: view.boardRev },
          ...availability(view.features.some(feature => !feature.confirmed) ? undefined : "There are no drafts to confirm.") },
      ],
    },
    map: {
      ...mapLayout(view.features), regions: [], cards,
      intents: [
        { code: "set_lens", params: { lens: "all" }, ...available },
        { code: "set_lens", params: { lens: "attention" }, ...available },
      ],
    },
    rail: { attention, empty: attention.length ? null : {
      text: "Nothing needs you.", lastRunLine: lastRun?.text ?? "No test runs yet.",
    }, features },
  };
}
