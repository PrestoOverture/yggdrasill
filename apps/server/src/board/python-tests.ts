type Line = { indent: number; text: string; code: string };
type Block = { indent: number; name: string; header: string; isDef: boolean };

const quote = /^(?:'''|"""|'|")/;

/**
 * The statements of a Python source: a line with everything its open brackets, strings and backslashes pull in. `code`
 * is the statement without comments and string contents. Nothing when a bracket or a string stays open.
 */
function statements(source: string): Line[] | undefined {
  const lines: Line[] = [];
  let index = 0;
  while (index < source.length) {
    let indent = 0;
    for (; source[index] === " " || source[index] === "\t" || source[index] === "\f"; index++) {
      indent = source[index] === "\t" ? indent + 8 - indent % 8 : source[index] === " " ? indent + 1 : 0;
    }
    const start = index;
    let depth = 0;
    let code = "";
    let end: number | undefined;
    while (index < source.length) {
      const char = source[index];
      if (char === "#") {
        const newline = source.indexOf("\n", index);
        index = newline < 0 ? source.length : newline;
      } else if (char === "'" || char === '"') {
        const delimiter = quote.exec(source.slice(index, index + 3))![0];
        index += delimiter.length;
        while (!source.startsWith(delimiter, index)) {
          if (index >= source.length || (delimiter.length === 1 && source[index] === "\n")) return;
          index += source[index] === "\\" ? 2 : 1;
        }
        index += delimiter.length;
        code += '""';
      } else if (char === "\\" && (source[index + 1] === "\n" || source.startsWith("\r\n", index + 1))) {
        index += source[index + 1] === "\n" ? 2 : 3;
        code += " ";
      } else if (char === "\n" && !depth) {
        break;
      } else {
        if ("([{".includes(char)) depth++;
        else if (")]}".includes(char) && --depth < 0) return;
        code += char;
        index++;
      }
      end = index;
    }
    if (depth) return;
    index++;
    if (code.trim()) lines.push({ indent, text: source.slice(start, end).trimEnd(), code: code.trim() });
  }
  return lines;
}

// What switches tests off without touching them.
const switches = /\b(?:pytestmark|__test__)\b|\b(?:importorskip|pytest\.skip)\s*\(|^del\s+[Tt]est|^[Tt]est[\w.]*\s*=\s*None\b/;

/**
 * Each test of a Python file with its decorators, the blocks around it and the module's or class's skip switches. The
 * keys say whether a test changed. Nothing when the file can't be read this way.
 */
export function pythonTestBodies(source: string): Map<string, number> | undefined {
  const lines = statements(source.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n"));
  if (!lines) return;
  const stack: Block[] = [];
  const tests: { scope: Block[]; name: string; body: string[] }[] = [];
  const marks: { scope: string[]; text: string }[] = [];
  let decorators: Line[] = [];
  let open: { indent: number; body: string[] } | undefined;
  const relative = (line: Line, indent: number) => " ".repeat(Math.max(0, line.indent - indent)) + line.text;

  for (const line of lines) {
    if (open && line.indent > open.indent) {
      open.body.push(relative(line, open.indent));
      continue;
    }
    open = undefined;
    while (stack.length && stack.at(-1)!.indent >= line.indent) stack.pop();
    if (line.code.startsWith("@")) {
      decorators.push(line);
      continue;
    }
    const [, isDef, defined] = /^(?:async\s+)?(?:(def)|class)\s+([\p{ID_Start}_]\p{ID_Continue}*)/u.exec(line.code) ?? [];
    const decorated = [...decorators.map(decorator => decorator.text), line.text].join("\n");
    decorators = [];
    const inFunction = stack.some(block => block.isDef);
    if (isDef && !inFunction && defined.startsWith("test")) {
      open = { indent: line.indent, body: [decorated] };
      tests.push({ scope: [...stack], name: defined, body: open.body });
      continue;
    }
    if (!inFunction && switches.test(line.code)) marks.push({ scope: stack.map(block => block.header), text: line.text });
    if (line.code.endsWith(":") || defined) {
      const name = defined && !isDef ? `class ${defined}` : line.code;
      stack.push({ indent: line.indent, name, header: decorated, isDef: Boolean(isDef) });
    }
  }
  if (!tests.length) return;

  const bodies = new Map<string, number>();
  const names = new Set<string>();
  for (const { scope, name, body } of tests) {
    // Python keeps only the last definition of a name, so a second one silences the first.
    const identity = JSON.stringify([scope.map(block => block.name), name]);
    if (names.has(identity)) return;
    names.add(identity);
    const headers = scope.map(block => block.header);
    const applying = marks.filter(mark => mark.scope.every((header, level) => headers[level] === header));
    bodies.set(JSON.stringify([headers, name, body.join("\n"), applying.map(mark => mark.text)]), 1);
  }
  return bodies;
}
