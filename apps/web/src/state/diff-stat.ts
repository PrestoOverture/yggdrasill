import { getUiLocale, type UiLocale } from "../i18n/strings.js";

export type ParsedGitShortStat = {
  files: number;
  insertions?: number;
  deletions?: number;
};

const GIT_SHORTSTAT_RE =
  /^\s*(\d+)\s+files?\s+changed(?:,\s*(\d+)\s+insertions?\(\+\))?(?:,\s*(\d+)\s+deletions?\(-\))?\s*$/i;

/**
 * Parses a Git `--shortstat` summary line such as
 * `"4 files changed, 116 insertions(+), 29 deletions(-)"`.
 */
export function parseGitShortStat(line: string): ParsedGitShortStat | null {
  const match = GIT_SHORTSTAT_RE.exec(line);
  if (!match) return null;
  const files = Number(match[1]);
  if (!Number.isFinite(files)) return null;
  const insertions = match[2] !== undefined ? Number(match[2]) : undefined;
  const deletions = match[3] !== undefined ? Number(match[3]) : undefined;
  return {
    files,
    ...(insertions !== undefined ? { insertions } : {}),
    ...(deletions !== undefined ? { deletions } : {}),
  };
}

function formatParsedShortStat(parsed: ParsedGitShortStat, locale: UiLocale): string {
  const filesPart =
    locale === "zh"
      ? `${parsed.files} 个文件`
      : `${parsed.files} ${parsed.files === 1 ? "file" : "files"}`;
  const deltaParts: string[] = [];
  if (parsed.insertions !== undefined) deltaParts.push(`+${parsed.insertions}`);
  if (parsed.deletions !== undefined) deltaParts.push(`−${parsed.deletions}`);
  return deltaParts.length > 0 ? `${filesPart} · ${deltaParts.join(" ")}` : filesPart;
}

/**
 * Formats Git change summary text in the active interface language.
 * Handles both standalone shortstat strings and multi-line `git diff --stat` output
 * by translating any Git shortstat summary line and leaving unparsed lines untouched.
 */
export function formatDiffStat(
  raw: string | null | undefined,
  locale: UiLocale = getUiLocale(),
): string {
  if (!raw) return "";
  const single = parseGitShortStat(raw);
  if (single) return formatParsedShortStat(single, locale);

  if (!raw.includes("\n")) return raw;

  let changed = false;
  const lines = raw.split("\n").map(line => {
    const parsed = parseGitShortStat(line);
    if (!parsed) return line;
    changed = true;
    return formatParsedShortStat(parsed, locale);
  });
  return changed ? lines.join("\n") : raw;
}
