import {
  parseMarkdownDocument,
  type MarkdownBlockNode,
  type MarkdownInlineNode,
} from "./markdown.js";
import { stripControlCodes } from "./terminal-text.js";

/**
 * Maximum visual weight for a collapsed Q/A question preview.
 * Wide CJK / fullwidth code points count as 2; narrow code points count as 1.
 * ~96 units fits ~48 CJK characters or ~96 Latin characters on one calm line.
 */
export const QA_PREVIEW_MAX_WEIGHT = 96;

const PURE_FENCE_OR_RULE_LINE_RE = /^(?:`{3,}.*|~{3,}.*|[-*_]{3,})$/;

export type CollapsedQuestionInlineSummary = {
  /** Raw first meaningful line extracted from the question. */
  firstLine: string;
  /** Safe inline Markdown AST nodes for the first line, cut with "…" if long. */
  nodes: MarkdownInlineNode[];
  /** Plain-text rendering of `nodes` (useful for tests and inspection). */
  previewText: string;
  /** True when the first line itself exceeded `maxWeight` and was cut with "…". */
  lineCut: boolean;
  /** True when the question had more non-empty lines after the first. */
  hasMoreLines: boolean;
  /** True when either `lineCut` or `hasMoreLines`. */
  truncated: boolean;
};

function isWideCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x115f) ||
    (codePoint >= 0x2e80 && codePoint <= 0x303e) ||
    (codePoint >= 0x3041 && codePoint <= 0x33ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xa000 && codePoint <= 0xa4cf) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe10 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    codePoint >= 0x20000
  );
}

function charVisualWeight(ch: string): number {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return 0;
  return isWideCodePoint(cp) ? 2 : 1;
}

function flattenBlocksToInlineNodes(blocks: readonly MarkdownBlockNode[]): MarkdownInlineNode[] {
  const out: MarkdownInlineNode[] = [];
  blocks.forEach((block, index) => {
    if (index > 0) {
      out.push({ kind: "text", text: " " });
    }
    switch (block.kind) {
      case "paragraph":
      case "inline_group":
      case "heading":
        out.push(...block.children);
        break;
      case "code":
        out.push({ kind: "codespan", text: block.text });
        break;
      case "blockquote":
        out.push(...flattenBlocksToInlineNodes(block.children));
        break;
      case "list":
        block.items.forEach((item, itemIndex) => {
          if (itemIndex > 0) {
            out.push({ kind: "text", text: "; " });
          }
          out.push(...flattenBlocksToInlineNodes(item.children));
        });
        break;
      case "table": {
        const allRows = [block.header, ...block.rows];
        allRows.forEach((row, rowIndex) => {
          if (rowIndex > 0) out.push({ kind: "text", text: " | " });
          row.forEach((cell, cellIndex) => {
            if (cellIndex > 0) out.push({ kind: "text", text: " · " });
            out.push(...cell.children);
          });
        });
        break;
      }
      case "hr":
        out.push({ kind: "text", text: "—" });
        break;
      case "html_text":
        out.push({ kind: "text", text: block.text });
        break;
    }
  });
  return out;
}

function sliceStringToWeight(
  text: string,
  budget: number,
): { text: string; weightUsed: number; cut: boolean } {
  const chars = Array.from(text);
  let totalWeight = 0;
  for (const ch of chars) {
    totalWeight += charVisualWeight(ch);
  }
  if (totalWeight <= budget) {
    return { text, weightUsed: totalWeight, cut: false };
  }

  let acc = 0;
  let end = 0;
  let lastSpaceEnd = -1;
  let lastSpaceWeight = 0;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i]!;
    const w = charVisualWeight(ch);
    if (acc + w > budget) break;
    acc += w;
    end = i + 1;
    if (/\s/.test(ch)) {
      lastSpaceEnd = i;
      lastSpaceWeight = acc - w;
    }
  }

  // Prefer breaking on a nearby ASCII word boundary when we didn't stop right after whitespace
  // or a wide character.
  let chosenEnd = end;
  if (
    lastSpaceEnd > 0 &&
    end < chars.length &&
    !/\s/.test(chars[end]!) &&
    charVisualWeight(chars[end]!) === 1 &&
    acc - lastSpaceWeight <= 16
  ) {
    chosenEnd = lastSpaceEnd;
  }

  const sliced = chars.slice(0, chosenEnd).join("").replace(/\s+$/u, "");
  return { text: sliced, weightUsed: budget, cut: true };
}

function trimTrailingWhitespaceInNodes(nodes: MarkdownInlineNode[]): void {
  while (nodes.length > 0) {
    const last = nodes[nodes.length - 1]!;
    if (last.kind === "text") {
      const trimmed = last.text.replace(/\s+$/u, "");
      if (trimmed.length === 0) {
        nodes.pop();
        continue;
      }
      last.text = trimmed;
      return;
    }
    if (
      last.kind === "strong" ||
      last.kind === "em" ||
      last.kind === "del" ||
      last.kind === "link"
    ) {
      trimTrailingWhitespaceInNodes(last.children);
      if (last.children.length === 0) {
        nodes.pop();
        continue;
      }
      return;
    }
    return;
  }
}

function endsWithEllipsis(nodes: readonly MarkdownInlineNode[]): boolean {
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i]!;
    if (node.kind === "text") return node.text.endsWith("…");
    if (node.kind === "codespan") return node.text.endsWith("…");
    if (
      node.kind === "strong" ||
      node.kind === "em" ||
      node.kind === "del" ||
      node.kind === "link"
    ) {
      return endsWithEllipsis(node.children);
    }
    return false;
  }
  return false;
}

function truncateInlineNodes(
  nodes: readonly MarkdownInlineNode[],
  maxWeight: number,
): { nodes: MarkdownInlineNode[]; truncated: boolean } {
  let remaining = Math.max(1, maxWeight);
  let truncated = false;

  function walk(list: readonly MarkdownInlineNode[]): MarkdownInlineNode[] {
    const out: MarkdownInlineNode[] = [];
    for (const node of list) {
      if (truncated) break;
      switch (node.kind) {
        case "text": {
          if (remaining <= 0) {
            if (node.text.trim().length > 0) truncated = true;
            break;
          }
          const res = sliceStringToWeight(node.text, remaining);
          remaining = Math.max(0, remaining - res.weightUsed);
          if (res.text.length > 0) {
            out.push({ kind: "text", text: res.text });
          }
          if (res.cut) truncated = true;
          break;
        }
        case "codespan": {
          if (remaining <= 0) {
            if (node.text.length > 0) truncated = true;
            break;
          }
          const res = sliceStringToWeight(node.text, remaining);
          remaining = Math.max(0, remaining - res.weightUsed);
          if (res.text.length > 0) {
            out.push({ kind: "codespan", text: res.text });
          }
          if (res.cut) truncated = true;
          break;
        }
        case "strong":
        case "em":
        case "del": {
          const children = walk(node.children);
          if (children.length > 0) {
            out.push({ kind: node.kind, children });
          }
          break;
        }
        case "link": {
          const children = walk(node.children);
          if (children.length > 0) {
            out.push({ ...node, children });
          }
          break;
        }
        case "image": {
          const label = node.alt.trim() ? `[Image: ${node.alt}]` : "[Image]";
          if (remaining <= 0) {
            truncated = true;
            break;
          }
          const res = sliceStringToWeight(label, remaining);
          remaining = Math.max(0, remaining - res.weightUsed);
          if (res.cut) {
            if (res.text.length > 0) out.push({ kind: "text", text: res.text });
            truncated = true;
          } else {
            out.push(node);
          }
          break;
        }
        case "br": {
          if (remaining > 0) {
            out.push({ kind: "text", text: " " });
            remaining -= 1;
          }
          break;
        }
        case "checkbox":
          break;
      }
    }
    return out;
  }

  const result = walk(nodes);
  if (truncated) {
    trimTrailingWhitespaceInNodes(result);
    if (!endsWithEllipsis(result)) {
      result.push({ kind: "text", text: "…" });
    }
  }
  return { nodes: result, truncated };
}

function inlineNodesToPlainText(nodes: readonly MarkdownInlineNode[]): string {
  let out = "";
  for (const node of nodes) {
    switch (node.kind) {
      case "text":
      case "codespan":
        out += node.text;
        break;
      case "strong":
      case "em":
      case "del":
      case "link":
        out += inlineNodesToPlainText(node.children);
        break;
      case "image":
        out += node.alt.trim() ? `[Image: ${node.alt}]` : "[Image]";
        break;
      case "br":
        out += " ";
        break;
      case "checkbox":
        break;
    }
  }
  return out;
}

/**
 * Extracts the first meaningful line of a resolved/cancelled question for the
 * collapsed Q/A entry, keeping safe inline Markdown formatting and cutting with
 * "…" when the first line is long.
 */
export function summarizeCollapsedQuestion(
  rawText: string,
  maxWeight: number = QA_PREVIEW_MAX_WEIGHT,
): CollapsedQuestionInlineSummary {
  const cleaned = stripControlCodes(rawText).replace(/\r\n?/g, "\n");
  const nonEmptyLines = cleaned
    .split("\n")
    .map(line => line.trim())
    .filter(line => line.length > 0);

  if (nonEmptyLines.length === 0) {
    return {
      firstLine: "",
      nodes: [],
      previewText: "",
      lineCut: false,
      hasMoreLines: false,
      truncated: false,
    };
  }

  let firstIndex = 0;
  if (nonEmptyLines.length > 1 && PURE_FENCE_OR_RULE_LINE_RE.test(nonEmptyLines[0]!)) {
    const contentIndex = nonEmptyLines.findIndex(line => !PURE_FENCE_OR_RULE_LINE_RE.test(line));
    if (contentIndex >= 0) firstIndex = contentIndex;
  }

  const firstLine = nonEmptyLines[firstIndex]!;
  const hasMoreLines = nonEmptyLines.length > 1;
  const doc = parseMarkdownDocument(firstLine);
  const baseNodes: MarkdownInlineNode[] =
    doc.kind === "plain"
      ? [{ kind: "text", text: doc.text }]
      : flattenBlocksToInlineNodes(doc.blocks);

  const { nodes, truncated: lineCut } = truncateInlineNodes(baseNodes, maxWeight);
  const previewText = inlineNodesToPlainText(nodes);
  return {
    firstLine,
    nodes,
    previewText,
    lineCut,
    hasMoreLines,
    truncated: lineCut || hasMoreLines,
  };
}
