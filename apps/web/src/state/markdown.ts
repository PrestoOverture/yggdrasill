import { Marked, type Token, type Tokens } from "marked";
import markedCjkFriendly from "marked-cjk-friendly";

const markdownParser = new Marked({ gfm: true, breaks: false }, markedCjkFriendly());

export const MAX_MARKDOWN_LENGTH = 65_536;

const MAX_NESTING_DEPTH = 64;
const EXCESSIVE_BLOCKQUOTE_DEPTH_RE = /(?:^|\n)[ \t]*(?:>[ \t]*){65,}/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const ALLOWED_SCHEME_RE = /^(?:https?:\/\/|mailto:)/i;
const IPV4_LITERAL_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const NUMERIC_TLD_RE = /^(?:\d+|0x[0-9a-f]+)$/i;
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const MAILTO_LOCAL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const RESERVED_LOCAL_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".home.arpa",
] as const;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  colon: ":",
  tab: "\t",
  newline: "\n",
};

export type AllowedMarkdownLink = {
  href: string;
  host: string;
};

export type MarkdownAlign = "left" | "center" | "right" | null;

export type MarkdownInlineNode =
  | { kind: "text"; text: string }
  | { kind: "strong"; children: MarkdownInlineNode[] }
  | { kind: "em"; children: MarkdownInlineNode[] }
  | { kind: "del"; children: MarkdownInlineNode[] }
  | { kind: "codespan"; text: string }
  | { kind: "br" }
  | { kind: "checkbox"; checked: boolean }
  | { kind: "image"; alt: string }
  | {
      kind: "link";
      href: string;
      safeLink: AllowedMarkdownLink | null;
      children: MarkdownInlineNode[];
    };

export type MarkdownListItem = {
  task: boolean;
  checked: boolean;
  children: MarkdownBlockNode[];
};

export type MarkdownTableCell = {
  align: MarkdownAlign;
  children: MarkdownInlineNode[];
};

export type MarkdownBlockNode =
  | { kind: "paragraph"; children: MarkdownInlineNode[] }
  | { kind: "inline_group"; children: MarkdownInlineNode[] }
  | { kind: "heading"; depth: 1 | 2 | 3 | 4 | 5 | 6; children: MarkdownInlineNode[] }
  | { kind: "code"; lang: string | null; text: string }
  | { kind: "blockquote"; children: MarkdownBlockNode[] }
  | { kind: "list"; ordered: boolean; start: number; allTask: boolean; items: MarkdownListItem[] }
  | { kind: "table"; header: MarkdownTableCell[]; rows: MarkdownTableCell[][] }
  | { kind: "hr" }
  | { kind: "html_text"; text: string };

export type MarkdownDocument =
  | { kind: "plain"; text: string }
  | { kind: "blocks"; blocks: MarkdownBlockNode[] };

export function decodeHtmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(
    /&(?:#x([0-9a-fA-F]+);?|#(\d+);?|([a-zA-Z]+);)/g,
    (match, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
      if (hex !== undefined) {
        const code = Number.parseInt(hex, 16);
        if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return match;
      }
      if (dec !== undefined) {
        const code = Number.parseInt(dec, 10);
        if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return match;
      }
      if (named !== undefined) {
        const replacement = NAMED_HTML_ENTITIES[named.toLowerCase()];
        if (replacement !== undefined) return replacement;
      }
      return match;
    },
  );
}

const BASIC_HTML_ENTITY_RE = /&(?:lt|gt|quot|apos|amp|#39|#x27);/gi;
const BARE_HTML_BR_RE = /^<br\s*\/?>$/i;

export function decodeBasicHtmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(BASIC_HTML_ENTITY_RE, match => {
    switch (match.toLowerCase()) {
      case "&lt;":
        return "<";
      case "&gt;":
        return ">";
      case "&quot;":
        return '"';
      case "&apos;":
      case "&#39;":
      case "&#x27;":
        return "'";
      case "&amp;":
        return "&";
      default:
        return match;
    }
  });
}

export function isExternalHostname(rawHostname: string): boolean {
  if (!rawHostname || CONTROL_CHAR_RE.test(rawHostname)) return false;
  const lowered = rawHostname.toLowerCase();
  if (lowered.startsWith("[") || lowered.includes(":") || lowered.startsWith(".") || lowered.includes("..")) {
    return false;
  }

  const host = lowered.endsWith(".") ? lowered.slice(0, -1) : lowered;
  if (!host || host.length > 253) return false;
  if (host === "localhost") return false;
  if (IPV4_LITERAL_RE.test(host)) return false;

  for (const suffix of RESERVED_LOCAL_SUFFIXES) {
    if (host.endsWith(suffix)) return false;
  }

  const labels = host.split(".");
  if (labels.length < 2) return false;

  const tld = labels[labels.length - 1]!;
  if (NUMERIC_TLD_RE.test(tld)) return false;

  for (const label of labels) {
    if (!DNS_LABEL_RE.test(label)) return false;
  }

  return true;
}

function evaluateMailtoUrl(candidate: string): AllowedMarkdownLink | null {
  const rest = candidate.slice("mailto:".length);
  if (!rest || rest.startsWith("//") || /\s/.test(rest)) return null;

  const queryIndex = rest.indexOf("?");
  const addressPart = queryIndex === -1 ? rest : rest.slice(0, queryIndex);
  const queryPart = queryIndex === -1 ? "" : rest.slice(queryIndex);

  if (!addressPart || addressPart.includes("/") || addressPart.includes("\\") || addressPart.includes("#")) {
    return null;
  }

  const atIndex = addressPart.indexOf("@");
  if (atIndex <= 0 || atIndex !== addressPart.lastIndexOf("@")) return null;

  const localPart = addressPart.slice(0, atIndex);
  const domainPart = addressPart.slice(atIndex + 1);
  if (!MAILTO_LOCAL_RE.test(localPart) || !domainPart) return null;

  let domainUrl: URL;
  try {
    domainUrl = new URL(`https://${domainPart}`);
  } catch {
    return null;
  }

  if (
    domainUrl.username !== "" ||
    domainUrl.password !== "" ||
    domainUrl.port !== "" ||
    domainUrl.pathname !== "/" ||
    domainUrl.search !== "" ||
    domainUrl.hash !== ""
  ) {
    return null;
  }

  if (!isExternalHostname(domainUrl.hostname)) return null;

  try {
    const parsedMailto = new URL(candidate);
    if (parsedMailto.protocol !== "mailto:") return null;
  } catch {
    return null;
  }

  const normalizedHost = domainUrl.hostname.toLowerCase();
  return {
    href: `mailto:${localPart}@${normalizedHost}${queryPart}`,
    host: normalizedHost,
  };
}

export function evaluateMarkdownUrl(
  rawHref: string,
  opts: { autolink?: boolean } = {},
): AllowedMarkdownLink | null {
  if (!rawHref || rawHref !== rawHref.trim() || CONTROL_CHAR_RE.test(rawHref)) {
    return null;
  }
  if (!ALLOWED_SCHEME_RE.test(rawHref)) {
    return null;
  }

  const candidate = opts.autolink ? rawHref : decodeHtmlEntities(rawHref);
  if (!candidate || candidate !== candidate.trim() || CONTROL_CHAR_RE.test(candidate)) {
    return null;
  }
  if (!ALLOWED_SCHEME_RE.test(candidate)) {
    return null;
  }

  if (candidate.slice(0, 7).toLowerCase() === "mailto:") {
    return evaluateMailtoUrl(candidate);
  }

  const schemeEnd = candidate.indexOf("://");
  if (schemeEnd === -1) return null;
  const afterScheme = candidate.slice(schemeEnd + 3);
  const authorityEnd = afterScheme.search(/[/?#\\]/);
  const rawAuthority = authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
  if (!rawAuthority || rawAuthority.includes("@") || afterScheme.startsWith("\\")) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;
  if (!isExternalHostname(parsed.hostname)) return null;

  return {
    href: parsed.href,
    host: parsed.host,
  };
}

function extractInlinePlainText(tokens: readonly Token[] | undefined, fallback: string): string {
  if (!tokens || tokens.length === 0) return decodeBasicHtmlEntities(fallback);
  let out = "";
  for (const token of tokens) {
    switch (token.type) {
      case "text": {
        const textToken = token as Tokens.Text;
        if (textToken.tokens && textToken.tokens.length > 0) {
          out += extractInlinePlainText(textToken.tokens, textToken.text);
        } else {
          out += decodeBasicHtmlEntities(textToken.text);
        }
        break;
      }
      case "escape":
      case "codespan":
      case "html":
        out += (token as Tokens.Escape | Tokens.Codespan | Tokens.HTML).text;
        break;
      case "br":
        out += " ";
        break;
      case "strong":
      case "em":
      case "del":
      case "link":
      case "image": {
        const container = token as Tokens.Strong | Tokens.Em | Tokens.Del | Tokens.Link | Tokens.Image;
        out += extractInlinePlainText(container.tokens, container.text);
        break;
      }
      default:
        out += token.raw ?? "";
        break;
    }
  }
  return out;
}

type NormalizeInlineOptions = {
  allowHtmlBr?: boolean;
};

function normalizeInlineTokens(
  tokens: readonly Token[] | undefined,
  depth: number,
  opts?: NormalizeInlineOptions,
): MarkdownInlineNode[] {
  if (!tokens || tokens.length === 0) return [];
  if (depth > MAX_NESTING_DEPTH) {
    return [{ kind: "text", text: tokens.map(token => token.raw ?? "").join("") }];
  }

  const result: MarkdownInlineNode[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case "text": {
        const textToken = token as Tokens.Text;
        if (textToken.tokens && textToken.tokens.length > 0) {
          result.push(...normalizeInlineTokens(textToken.tokens, depth + 1, opts));
        } else {
          const text = decodeBasicHtmlEntities(textToken.text);
          if (text) result.push({ kind: "text", text });
        }
        break;
      }
      case "escape": {
        const escapeToken = token as Tokens.Escape;
        if (escapeToken.text) result.push({ kind: "text", text: escapeToken.text });
        break;
      }
      case "html": {
        const htmlToken = token as Tokens.HTML | Tokens.Tag;
        if (opts?.allowHtmlBr && BARE_HTML_BR_RE.test(htmlToken.text.trim())) {
          result.push({ kind: "br" });
        } else if (htmlToken.text) {
          result.push({ kind: "text", text: htmlToken.text });
        }
        break;
      }
      case "strong": {
        const strongToken = token as Tokens.Strong;
        result.push({
          kind: "strong",
          children: normalizeInlineTokens(strongToken.tokens, depth + 1, opts),
        });
        break;
      }
      case "em": {
        const emToken = token as Tokens.Em;
        result.push({
          kind: "em",
          children: normalizeInlineTokens(emToken.tokens, depth + 1, opts),
        });
        break;
      }
      case "del": {
        const delToken = token as Tokens.Del;
        result.push({
          kind: "del",
          children: normalizeInlineTokens(delToken.tokens, depth + 1, opts),
        });
        break;
      }
      case "codespan": {
        const codeToken = token as Tokens.Codespan;
        result.push({ kind: "codespan", text: codeToken.text });
        break;
      }
      case "br": {
        result.push({ kind: "br" });
        break;
      }
      case "checkbox": {
        const checkboxToken = token as Tokens.Checkbox;
        result.push({ kind: "checkbox", checked: Boolean(checkboxToken.checked) });
        break;
      }
      case "image": {
        const imageToken = token as Tokens.Image;
        const alt = extractInlinePlainText(imageToken.tokens, imageToken.text);
        result.push({ kind: "image", alt });
        break;
      }
      case "link": {
        const linkToken = token as Tokens.Link;
        const autolink = Boolean(linkToken.autolink);
        const safeLink = evaluateMarkdownUrl(linkToken.href, { autolink });
        const children = autolink
          ? [{ kind: "text" as const, text: linkToken.text }]
          : normalizeInlineTokens(linkToken.tokens, depth + 1, opts);
        result.push({
          kind: "link",
          href: linkToken.href,
          safeLink,
          children:
            children.length > 0
              ? children
              : [{ kind: "text", text: decodeBasicHtmlEntities(linkToken.text) }],
        });
        break;
      }
      default: {
        if (typeof token.raw === "string" && token.raw.length > 0) {
          result.push({ kind: "text", text: token.raw });
        }
        break;
      }
    }
  }
  return result;
}

function clampHeadingDepth(depth: number): 1 | 2 | 3 | 4 | 5 | 6 {
  if (depth <= 1) return 1;
  if (depth === 2) return 2;
  if (depth === 3) return 3;
  if (depth === 4) return 4;
  if (depth === 5) return 5;
  return 6;
}

function normalizeListItemTokens(tokens: readonly Token[], depth: number): MarkdownBlockNode[] {
  const blocks: MarkdownBlockNode[] = [];
  let pendingInline: MarkdownInlineNode[] = [];

  const flushInline = () => {
    if (pendingInline.length > 0) {
      blocks.push({ kind: "inline_group", children: pendingInline });
      pendingInline = [];
    }
  };

  for (const token of tokens) {
    if (token.type === "checkbox") {
      const checkboxToken = token as Tokens.Checkbox;
      pendingInline.push({ kind: "checkbox", checked: Boolean(checkboxToken.checked) });
      continue;
    }
    if (token.type === "text") {
      const textToken = token as Tokens.Text;
      if (textToken.tokens && textToken.tokens.length > 0) {
        pendingInline.push(...normalizeInlineTokens(textToken.tokens, depth + 1));
      } else {
        const text = decodeBasicHtmlEntities(textToken.text);
        if (text) pendingInline.push({ kind: "text", text });
      }
      continue;
    }

    flushInline();
    blocks.push(...normalizeBlockTokens([token], depth + 1));
  }

  flushInline();
  return blocks;
}

function normalizeBlockTokens(tokens: readonly Token[], depth: number): MarkdownBlockNode[] {
  if (tokens.length === 0) return [];
  if (depth > MAX_NESTING_DEPTH) {
    const raw = tokens.map(token => token.raw ?? "").join("");
    return raw ? [{ kind: "paragraph", children: [{ kind: "text", text: raw }] }] : [];
  }

  const blocks: MarkdownBlockNode[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case "space":
      case "def":
        break;
      case "paragraph": {
        const paragraphToken = token as Tokens.Paragraph;
        blocks.push({
          kind: "paragraph",
          children: normalizeInlineTokens(paragraphToken.tokens, depth + 1),
        });
        break;
      }
      case "heading": {
        const headingToken = token as Tokens.Heading;
        blocks.push({
          kind: "heading",
          depth: clampHeadingDepth(headingToken.depth),
          children: normalizeInlineTokens(headingToken.tokens, depth + 1),
        });
        break;
      }
      case "code": {
        const codeToken = token as Tokens.Code;
        const rawLang = codeToken.lang?.trim() ?? "";
        const lang = rawLang ? rawLang.split(/\s+/)[0] ?? null : null;
        const text = codeToken.escaped ? decodeBasicHtmlEntities(codeToken.text) : codeToken.text;
        blocks.push({ kind: "code", lang, text });
        break;
      }
      case "blockquote": {
        const quoteToken = token as Tokens.Blockquote;
        blocks.push({
          kind: "blockquote",
          children: normalizeBlockTokens(quoteToken.tokens, depth + 1),
        });
        break;
      }
      case "list": {
        const listToken = token as Tokens.List;
        const items: MarkdownListItem[] = listToken.items.map(item => ({
          task: Boolean(item.task),
          checked: Boolean(item.checked),
          children: normalizeListItemTokens(item.tokens, depth + 1),
        }));
        const allTask = items.length > 0 && items.every(item => item.task);
        blocks.push({
          kind: "list",
          ordered: Boolean(listToken.ordered),
          start: typeof listToken.start === "number" ? listToken.start : 1,
          allTask,
          items,
        });
        break;
      }
      case "table": {
        const tableToken = token as Tokens.Table;
        const tableInlineOpts: NormalizeInlineOptions = { allowHtmlBr: true };
        const header: MarkdownTableCell[] = tableToken.header.map(cell => ({
          align: cell.align ?? null,
          children: normalizeInlineTokens(cell.tokens, depth + 1, tableInlineOpts),
        }));
        const rows: MarkdownTableCell[][] = tableToken.rows.map(row =>
          row.map(cell => ({
            align: cell.align ?? null,
            children: normalizeInlineTokens(cell.tokens, depth + 1, tableInlineOpts),
          })),
        );
        blocks.push({ kind: "table", header, rows });
        break;
      }
      case "hr": {
        blocks.push({ kind: "hr" });
        break;
      }
      case "html": {
        const htmlToken = token as Tokens.HTML | Tokens.Tag;
        if (htmlToken.text) {
          blocks.push({ kind: "html_text", text: htmlToken.text });
        }
        break;
      }
      case "text": {
        const textToken = token as Tokens.Text;
        const children = textToken.tokens
          ? normalizeInlineTokens(textToken.tokens, depth + 1)
          : [{ kind: "text" as const, text: decodeBasicHtmlEntities(textToken.text) }];
        blocks.push({ kind: "paragraph", children });
        break;
      }
      case "checkbox": {
        const checkboxToken = token as Tokens.Checkbox;
        blocks.push({
          kind: "inline_group",
          children: [{ kind: "checkbox", checked: Boolean(checkboxToken.checked) }],
        });
        break;
      }
      default: {
        if (typeof token.raw === "string" && token.raw.length > 0) {
          blocks.push({
            kind: "paragraph",
            children: [{ kind: "text", text: token.raw }],
          });
        }
        break;
      }
    }
  }
  return blocks;
}

export function parseMarkdownDocument(text: string): MarkdownDocument {
  if (text.length === 0) {
    return { kind: "blocks", blocks: [] };
  }
  if (text.length > MAX_MARKDOWN_LENGTH || EXCESSIVE_BLOCKQUOTE_DEPTH_RE.test(text)) {
    return { kind: "plain", text };
  }
  try {
    const tokens = markdownParser.lexer(text);
    return {
      kind: "blocks",
      blocks: normalizeBlockTokens(tokens, 0),
    };
  } catch {
    return { kind: "plain", text };
  }
}

export type UserMessageSegment =
  | { kind: "text"; text: string }
  | { kind: "code"; lang: string | null; text: string };

export type UserInlineNode =
  | { kind: "text"; text: string }
  | { kind: "codespan"; text: string };

const FENCE_OPEN_RE = /^[ \t]{0,3}(`{3,})([^`]*)$/;
const FENCE_CLOSE_RE = /^[ \t]{0,3}(`{3,})[ \t]*$/;

/**
 * Parses backtick-delimited inline code spans in person-authored prose while keeping
 * all other syntax (bold, links, headings, HTML-like text, newlines) completely literal.
 * Runs in O(n) worst-case time and returns `null` when no balanced inline code span exists
 * (or when `text` exceeds `MAX_MARKDOWN_LENGTH`).
 */
export function parseUserInlineNodes(text: string): readonly UserInlineNode[] | null {
  if (!text || text.length > MAX_MARKDOWN_LENGTH || !text.includes("`")) {
    return null;
  }

  const runs: Array<{ start: number; len: number }> = [];
  for (let i = 0; i < text.length; ) {
    if (text.charCodeAt(i) === 96 /* ` */) {
      const start = i;
      while (i < text.length && text.charCodeAt(i) === 96) {
        i += 1;
      }
      runs.push({ start, len: i - start });
    } else {
      i += 1;
    }
  }

  if (runs.length < 2) {
    return null;
  }

  const indicesByLen = new Map<number, number[]>();
  for (let idx = 0; idx < runs.length; idx += 1) {
    const len = runs[idx]!.len;
    const list = indicesByLen.get(len);
    if (list) {
      list.push(idx);
    } else {
      indicesByLen.set(len, [idx]);
    }
  }

  const cursorByLen = new Map<number, number>();
  const nodes: UserInlineNode[] = [];
  let pos = 0;
  let sawCodeSpan = false;

  for (let r = 0; r < runs.length; r += 1) {
    const open = runs[r]!;
    const list = indicesByLen.get(open.len);
    if (!list) continue;

    let cursor = cursorByLen.get(open.len) ?? 0;
    while (cursor < list.length && list[cursor]! <= r) {
      cursor += 1;
    }
    cursorByLen.set(open.len, cursor);

    if (cursor >= list.length) {
      continue;
    }

    const closeIdx = list[cursor]!;
    const close = runs[closeIdx]!;
    const raw = text.slice(open.start + open.len, close.start);
    // Do not let an unclosed backtick span across a blank-line paragraph break.
    if (raw.includes("\n\n") || raw.includes("\r\n\r\n")) {
      continue;
    }

    if (open.start > pos) {
      nodes.push({ kind: "text", text: text.slice(pos, open.start) });
    }

    let content = raw;
    if (
      content.length >= 2 &&
      content.startsWith(" ") &&
      content.endsWith(" ") &&
      /[^ ]/.test(content)
    ) {
      content = content.slice(1, -1);
    }
    nodes.push({ kind: "codespan", text: content });
    sawCodeSpan = true;
    pos = close.start + close.len;
    r = closeIdx;
  }

  if (!sawCodeSpan) {
    return null;
  }

  if (pos < text.length) {
    nodes.push({ kind: "text", text: text.slice(pos) });
  }

  return nodes;
}

/**
 * Splits a user message into literal text segments and fenced code blocks when
 * triple-backtick fences are present. Returns `null` when no fenced code block
 * is found (or above `MAX_MARKDOWN_LENGTH`) so ordinary user messages stay verbatim.
 */
export function parseUserMessageSegments(text: string): readonly UserMessageSegment[] | null {
  if (!text || text.length > MAX_MARKDOWN_LENGTH || !text.includes("```")) {
    return null;
  }

  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const segments: UserMessageSegment[] = [];
  let textLines: string[] = [];
  let inFence = false;
  let fenceLen = 0;
  let fenceLang: string | null = null;
  let codeLines: string[] = [];
  let sawCodeBlock = false;

  const flushText = () => {
    if (textLines.length === 0) return;
    const joined = textLines.join("\n");
    if (joined.length > 0) {
      segments.push({ kind: "text", text: joined });
    }
    textLines = [];
  };

  for (const line of lines) {
    if (!inFence) {
      const openMatch = line.match(FENCE_OPEN_RE);
      if (openMatch) {
        flushText();
        inFence = true;
        sawCodeBlock = true;
        fenceLen = openMatch[1]!.length;
        const rawInfo = openMatch[2]!.trim();
        fenceLang = rawInfo ? (rawInfo.split(/\s+/)[0] ?? null) : null;
        codeLines = [];
        continue;
      }
      textLines.push(line);
      continue;
    }

    const closeMatch = line.match(FENCE_CLOSE_RE);
    if (closeMatch && closeMatch[1]!.length >= fenceLen) {
      segments.push({ kind: "code", lang: fenceLang, text: codeLines.join("\n") });
      inFence = false;
      fenceLen = 0;
      fenceLang = null;
      codeLines = [];
      continue;
    }
    codeLines.push(line);
  }

  if (inFence) {
    segments.push({ kind: "code", lang: fenceLang, text: codeLines.join("\n") });
  } else {
    flushText();
  }

  return sawCodeBlock ? segments : null;
}

export type MarkdownCopyState = "idle" | "copied" | "failed";

export const MARKDOWN_COPY_FEEDBACK_MS = 1800;

export type ClipboardLike = {
  writeText: (text: string) => Promise<void> | void;
};

export type CopyMarkdownOptions = {
  clipboard?: ClipboardLike | null;
  fallbackCopy?: (text: string) => boolean;
};

export type MarkdownCopyStrings = {
  readonly copyLabel: string;
  readonly copyAriaLabel: string;
  readonly copiedLabel: string;
  readonly copyFailedLabel: string;
};

export function getCopyMarkdownLabel(
  state: MarkdownCopyState,
  strings: MarkdownCopyStrings,
): string {
  switch (state) {
    case "copied":
      return strings.copiedLabel;
    case "failed":
      return strings.copyFailedLabel;
    case "idle":
      return strings.copyLabel;
  }
}

export function getCopyMarkdownAriaLabel(
  state: MarkdownCopyState,
  strings: MarkdownCopyStrings,
): string {
  switch (state) {
    case "copied":
      return `${strings.copyAriaLabel}: ${strings.copiedLabel}`;
    case "failed":
      return `${strings.copyAriaLabel}: ${strings.copyFailedLabel}`;
    case "idle":
      return strings.copyAriaLabel;
  }
}

function fallbackExecCommandCopy(text: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;
  if (typeof document.execCommand !== "function") return false;
  const previousActive =
    typeof HTMLElement !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.tabIndex = -1;
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  try {
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return Boolean(document.execCommand("copy"));
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (previousActive && previousActive.isConnected) {
      previousActive.focus({ preventScroll: true });
    }
  }
}

export async function copyMarkdownSource(
  text: string,
  options: CopyMarkdownOptions = {},
): Promise<boolean> {
  const clipboard =
    options.clipboard !== undefined
      ? options.clipboard
      : typeof navigator !== "undefined"
        ? (navigator.clipboard ?? null)
        : null;

  if (clipboard && typeof clipboard.writeText === "function") {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to fallback copy below.
    }
  }

  try {
    if (options.fallbackCopy) {
      return Boolean(options.fallbackCopy(text));
    }
    return fallbackExecCommandCopy(text);
  } catch {
    return false;
  }
}

export type CopyMarkdownController = {
  copy: () => Promise<boolean>;
  reset: () => void;
  dispose: () => void;
};

export function createCopyMarkdownController(options: {
  getText: () => string;
  onStateChange: (state: MarkdownCopyState) => void;
  clipboard?: ClipboardLike | null;
  fallbackCopy?: (text: string) => boolean;
  feedbackMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}): CopyMarkdownController {
  let active = true;
  let attempt = 0;
  let timerId: unknown = null;

  const clearPendingTimer = () => {
    if (timerId !== null) {
      if (options.clearTimer) {
        options.clearTimer(timerId);
      } else {
        clearTimeout(timerId as ReturnType<typeof setTimeout>);
      }
      timerId = null;
    }
  };

  const reset = () => {
    attempt += 1;
    clearPendingTimer();
    if (active) {
      options.onStateChange("idle");
    }
  };

  const copy = async (): Promise<boolean> => {
    const currentAttempt = ++attempt;
    clearPendingTimer();
    const ok = await copyMarkdownSource(options.getText(), {
      clipboard: options.clipboard,
      fallbackCopy: options.fallbackCopy,
    });
    if (!active || currentAttempt !== attempt) {
      return ok;
    }
    options.onStateChange(ok ? "copied" : "failed");
    const delayMs = options.feedbackMs ?? MARKDOWN_COPY_FEEDBACK_MS;
    const schedule = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    timerId = schedule(() => {
      timerId = null;
      if (active && currentAttempt === attempt) {
        options.onStateChange("idle");
      }
    }, delayMs);
    return ok;
  };

  const dispose = () => {
    active = false;
    attempt += 1;
    clearPendingTimer();
  };

  return { copy, reset, dispose };
}
