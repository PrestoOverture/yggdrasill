export const PROMPT_ERROR_PREFIX = "Agent prompt failed";
/** An error text longer than this isn't compared or searched for data. */
const maxTextChars = 16 * 1024;
/** A shorter part of an error can also be the start of an answer. */
const minRepeatedChars = 8;

function isData(text: string) {
  // A cut text ends with an ellipsis, so its data can't be parsed.
  if (text.endsWith("…")) return true;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function withoutTrailingData(text: string): string {
  if (text.length > maxTextChars) return text;
  // An object, or a list of objects. Other brackets, such as in "line [1]", belong to the text.
  for (const { index } of text.matchAll(/\{\s*(?:"|\})|\[\s*\{\s*"/g)) {
    if (isData(text.slice(index))) return withoutTrailingData(text.slice(0, index).replace(/[\s:,;]+$/, ""));
  }
  return text;
}

/** An error text for the person: without technical prefixes and trailing JSON data, unless nothing else is left. */
export function readableFailure(text: string): string {
  const trimmed = text.trim();
  const reason = (trimmed.startsWith(`${PROMPT_ERROR_PREFIX}: `) && trimmed.slice(PROMPT_ERROR_PREFIX.length + 1).trim()) || trimmed;
  const plain = withoutTrailingData(reason) || reason;
  return plain.replace(/^(?:Internal error:\s*)+/i, "") || plain;
}

/** Whether an agent's last message is the text of the error that ended its turn, and not the start of an answer. */
export function repeatsFailure(message: string, error: string): boolean {
  if (!message.trim() || !error.trim() || message.length > maxTextChars) return false;
  const [reply, reason] = [message, error].map(text => readableFailure(text.replace(/\s+/g, " "))) as [string, string];
  return reply === reason || (reply.length >= minRepeatedChars && reason.includes(reply));
}
