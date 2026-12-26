/**
 * Agents and commands print for a terminal; the page shows their plain text. Cleaning happens when
 * text is shown, so stored text stays complete and old Tasks look right too.
 */

const NEEDS_CLEANING_RE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;

/** CSI, then strings such as window titles and links, then the short sequences. */
const ESCAPE_SEQUENCE_RE = new RegExp(
  [
    "(?:\\u001b\\[|\\u009b)[0-?]*[ -/]*[@-~]?",
    "(?:\\u001b[\\]PX^_]|[\\u0090\\u0098\\u009d-\\u009f])[^\\u0007\\u001b\\u009c\\n]*(?:\\u0007|\\u001b\\\\|\\u009c)?",
    "\\u001b[ -/]*[0-~]?",
  ].join("|"),
  "g",
);

const CONTROL_CHARACTERS_RE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/** Only a real escape character starts a sequence: without one, `[32m` is ordinary text. */
export function stripControlCodes(text: string): string {
  if (!NEEDS_CLEANING_RE.test(text)) return text;
  // A lone carriage return overwrites a line in the terminal; here each state is its own line.
  return text
    .replace(ESCAPE_SEQUENCE_RE, "")
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_CHARACTERS_RE, "");
}

const BARE_COLOUR_CODE_RE = /\[(\d{1,3}(?:;\d{1,3})*)?m/g;

const CLOSES: Readonly<Record<number, string>> = {
  22: "weight", 23: "italic", 24: "underline", 25: "blink", 27: "inverse", 28: "hidden", 29: "strike",
  39: "foreground", 49: "background",
};
const OPENS: Readonly<Record<number, string>> = {
  1: "weight", 2: "weight", 3: "italic", 4: "underline", 5: "blink", 6: "blink", 7: "inverse",
  8: "hidden", 9: "strike", 21: "underline",
};

function openedBy(code: number): string | undefined {
  if ((code >= 30 && code <= 38) || (code >= 90 && code <= 97)) return "foreground";
  if ((code >= 40 && code <= 48) || (code >= 100 && code <= 107)) return "background";
  return OPENS[code];
}

/**
 * For check output. Test reports in XML can't hold the escape character, so some tools drop it and
 * leave `[31m…[39m`. Such codes go only where one that starts a style is followed by its end.
 */
export function stripCheckOutput(text: string): string {
  // With an escape character in it, nothing dropped them.
  if (!text.includes("[") || /[\u001b\u009b]/.test(text)) return stripControlCodes(text);
  const paired = new Set<number>();
  const open = new Map<string, number[]>();
  const close = (style: string, at: number) => {
    const starts = open.get(style);
    if (!starts) return;
    for (const start of starts) paired.add(start);
    paired.add(at);
    open.delete(style);
  };
  for (const match of text.matchAll(BARE_COLOUR_CODE_RE)) {
    const at = match.index;
    const codes = (match[1] ?? "0").split(";").map(Number);
    for (let i = 0; i < codes.length; i += 1) {
      const code = codes[i]!;
      if (code === 0) {
        for (const style of [...open.keys()]) close(style, at);
        continue;
      }
      const closed = CLOSES[code];
      if (closed) {
        close(closed, at);
        continue;
      }
      const opened = openedBy(code);
      if (opened) open.set(opened, [...(open.get(opened) ?? []), at]);
      // 256 and true colours carry their value in the next numbers.
      if (code === 38 || code === 48) i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0;
    }
  }
  return stripControlCodes(
    text.replace(BARE_COLOUR_CODE_RE, (code, _numbers, at: number) => (paired.has(at) ? "" : code)),
  );
}

const SHELL_FENCE_RE = /^(`{3,})(?:sh|bash|zsh|shell|console)[ \t]*\n([\s\S]*?)\n\1$/i;

/** The command of a message that is nothing but one: a single shell block or a single code span. */
export function singleCommand(text: string): string | null {
  const trimmed = text.trim();
  const fenced = SHELL_FENCE_RE.exec(trimmed);
  if (fenced) return fenced[2]!.includes(fenced[1]!) ? null : fenced[2]!;
  return /^`([^`]+)`$/.exec(trimmed)?.[1] ?? null;
}
