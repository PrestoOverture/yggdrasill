const outputKept = 16 * 1024;
const maxReason = 300;
const maxLines = 3;

/** Lines that say that something failed and not why, warnings, stack frames and rulers. */
const noise = /^(?:npm (?:warn|notice) |\(node:\d+\) |\(Use `node |at .*:\d+:\d+\)?$|For help, run: |error: script ".*" exited with code |npm error A complete log )|\bELIFECYCLE\b|^[^\p{L}\p{N}]*$/u;

export const keepOutput = (tail: Buffer, chunk: Buffer): Buffer => Buffer.concat([tail, chunk]).subarray(-outputKept);

/** Why a command ended without results: the last telling lines of the output that `keepOutput` kept. */
export function failureReason(tail: Buffer, redact: (text: string) => string): string | undefined {
  // Redacted before it is cut, so that no cut through a secret leaves a part of it.
  let text = redact(tail.toString("utf8").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""))
    .replace(/\/\/[^\s/@]+@/g, "//••••@"); // Credentials inside a URL that is not itself a known value.
  // A full buffer can start inside a secret, which redaction then misses.
  if (tail.length === outputKept) {
    const first = text.indexOf("\n");
    text = first < 0 ? text.slice(-maxReason) : text.slice(first + 1);
  }
  const lines = text.split(/[\r\n]+/).map(line => line.trim()).filter(line => line && !noise.test(line));
  let reason = "";
  for (const line of lines.slice(-maxLines).reverse()) {
    const longer = reason ? `${line}\n${reason}` : line;
    if (longer.length > maxReason) {
      return reason || `${line.slice(0, maxReason - 1)}…`;
    }
    reason = longer;
  }
  return reason || undefined;
}
