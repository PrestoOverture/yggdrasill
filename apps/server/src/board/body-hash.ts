import { createHash } from "node:crypto";
import { extname } from "node:path";
import ts from "typescript";

function parseTestSource(file: string, source: string): ts.SourceFile | undefined {
  if (!/^\.[cm]?[jt]sx?$/.test(extname(file))) return undefined;
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
}

export function bodyHash(file: string, source: string, name: string): string | undefined {
  const tree = parseTestSource(file, source);
  if (tree) return hashTestBody(tree, name);
}

function hashTestBody(tree: ts.SourceFile, name: string): string | undefined {
  const block = findTestCall(tree, name);
  if (block) return createHash("sha256").update(tree.text.slice(block.open, block.end)).digest("hex").slice(0, 12);
}

export function testSourceBlock(file: string, source: string, name: string) {
  const tree = parseTestSource(file, source);
  const block = tree && findTestCall(tree, name);
  if (!tree || !block) return;
  return {
    startLine: tree.getLineAndCharacterOfPosition(block.start).line + 1,
    endLine: tree.getLineAndCharacterOfPosition(block.end - 1).line + 1,
    text: source.slice(block.start, block.end),
  };
}

function findTestCall(tree: ts.SourceFile, name: string) {
  const title = name.split(" > ").at(-1);
  const blocks: { start: number; open: number; end: number }[] = [];
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)
        && (node.expression.text === "test" || node.expression.text === "it")) {
      const [label] = node.arguments;
      if (label && ts.isStringLiteralLike(label) && label.text === title) {
        const children = node.getChildren(tree);
        const open = children.find(child => child.kind === ts.SyntaxKind.OpenParenToken);
        const close = children.at(-1);
        if (open && close?.kind === ts.SyntaxKind.CloseParenToken && close.getWidth(tree)) {
          blocks.push({ start: node.getStart(tree), open: open.getStart(tree), end: close.end });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  // The last segment alone cannot distinguish duplicate test names in one file.
  if (blocks.length === 1) return blocks[0];
}

function testCallKind(callee: ts.Expression): string | undefined {
  // Parameterized declarations call the function returned by `.each(table)` or `.each` tagged with a table.
  if (ts.isCallExpression(callee) || ts.isTaggedTemplateExpression(callee)) {
    const each = ts.isCallExpression(callee) ? callee.expression : callee.tag;
    if (!ts.isPropertyAccessExpression(each) || each.name.text !== "each") return undefined;
    callee = each.expression;
  }
  if (ts.isPropertyAccessExpression(callee) && (callee.name.text === "only" || callee.name.text === "skip")) {
    callee = callee.expression;
  }
  if (ts.isIdentifier(callee)) return callee.text;
}

function editDistance(requested: string, candidate: string): number {
  let row = Array.from({ length: requested.length + 1 }, (_, index) => index);
  for (let i = 0; i < candidate.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < requested.length; j++) {
      next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(requested[j] !== candidate[i])));
    }
    row = next;
  }
  return row[requested.length];
}

export function inspectTestBinding(file: string, source: string, name: string):
  { verified: boolean; bodyHash?: string } | { suggestions: string[] } {
  const tree = parseTestSource(file, source);
  if (!tree) return { verified: false };

  const names = new Set<string>();
  let complete = true;
  function visit(node: ts.Node, suites: string[] | undefined) {
    // TypeScript can return a recovered tree even when the source has syntax errors.
    if (node.flags & ts.NodeFlags.ThisNodeHasError) complete = false;
    if (ts.isCallExpression(node)) {
      const kind = testCallKind(node.expression);
      const [label, callback] = node.arguments;
      const title = label && ts.isStringLiteralLike(label) ? label.text : undefined;
      if (kind === "describe" && callback) {
        const nested = suites && title !== undefined ? [...suites, title] : undefined;
        ts.forEachChild(node, child => visit(child, child === callback ? nested : suites));
        return;
      }
      if (kind === "it" || kind === "test") {
        if (suites && title !== undefined) names.add([...suites, title].join(" > "));
        else complete = false;
      }
    }
    ts.forEachChild(node, child => visit(child, suites));
  }
  visit(tree, []);

  if (names.has(name)) return { verified: complete, bodyHash: hashTestBody(tree, name) };
  if (!complete) return { verified: false };

  const suggestions = [...names].map(title => ({ title, distance: editDistance(name, title) }))
    .sort((a, b) => a.distance - b.distance).slice(0, 3).map(({ title }) => title);
  return { suggestions };
}
