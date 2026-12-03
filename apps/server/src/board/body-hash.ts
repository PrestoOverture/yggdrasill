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
  const { declarations } = testDeclarations(tree);
  const exact = declarations.filter(test => test.name === name);
  const matches = exact.length ? exact : declarations.filter(test =>
    !test.parameterized && test.title === name.split(" > ").at(-1));
  if (matches.length !== 1) return;
  const { node, parameterized } = matches[0];
  const children = node.getChildren(tree);
  const open = children.find(child => child.kind === ts.SyntaxKind.OpenParenToken);
  const close = children.at(-1);
  const start = node.getStart(tree);
  if (open && close?.kind === ts.SyntaxKind.CloseParenToken && close.getWidth(tree)) {
    return { start, open: parameterized ? start : open.getStart(tree), end: close.end };
  }
}

function testCallKind(callee: ts.Expression) {
  let parameterized = false;
  // .each takes either a table argument or a tagged template table.
  if (ts.isCallExpression(callee) || ts.isTaggedTemplateExpression(callee)) {
    const each = ts.isCallExpression(callee) ? callee.expression : callee.tag;
    if (!ts.isPropertyAccessExpression(each) || each.name.text !== "each") return;
    callee = each.expression;
    parameterized = true;
  }
  if (ts.isPropertyAccessExpression(callee) && (callee.name.text === "only" || callee.name.text === "skip")) {
    callee = callee.expression;
  }
  if (ts.isIdentifier(callee)) return { kind: callee.text, parameterized };
}

function testDeclarations(tree: ts.SourceFile) {
  const declarations: { title: string; name?: string; node: ts.CallExpression; parameterized: boolean }[] = [];
  let complete = true;
  function visit(node: ts.Node, suites: string[] | undefined) {
    if (node.flags & ts.NodeFlags.ThisNodeHasError) complete = false;
    if (ts.isCallExpression(node)) {
      const call = testCallKind(node.expression);
      const [label, callback] = node.arguments;
      const title = label && ts.isStringLiteralLike(label) ? label.text : undefined;
      if (call?.kind === "describe" && callback) {
        const nested = suites && title !== undefined ? [...suites, title] : undefined;
        ts.forEachChild(node, child => visit(child, child === callback ? nested : suites));
        return;
      }
      if (call?.kind === "it" || call?.kind === "test") {
        if (!suites || title === undefined) complete = false;
        if (title !== undefined) declarations.push({
          title, name: suites && [...suites, title].join(" > "), node, parameterized: call.parameterized,
        });
      }
    }
    ts.forEachChild(node, child => visit(child, suites));
  }
  visit(tree, []);
  return { declarations, complete };
}

export function testBodies(file: string, source: string) {
  const tree = parseTestSource(file, source);
  if (!tree) return;
  const { declarations, complete } = testDeclarations(tree);
  if (!complete || !declarations.length) return;
  const bodies = new Map<string, number>();
  for (const { name, node } of declarations) {
    const key = JSON.stringify([name, node.getText(tree)]);
    bodies.set(key, (bodies.get(key) ?? 0) + 1);
  }
  return bodies;
}

export function testDeclaration(file: string, source: string, name: string) {
  const tree = parseTestSource(file, source);
  if (!tree) return;
  const matches = testDeclarations(tree).declarations.filter(test => test.name === name);
  return matches.find(test => test.parameterized) ?? matches[0];
}

export function testTemplates(file: string, source: string) {
  const tree = parseTestSource(file, source);
  if (!tree) return [];
  return testDeclarations(tree).declarations.flatMap(({ name, title, parameterized }) =>
    name !== undefined && parameterized ? [{ name, title }] : []);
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

  const { declarations, complete } = testDeclarations(tree);
  const names = new Set(declarations.flatMap(test => test.name === undefined ? [] : [test.name]));

  if (names.has(name)) return { verified: complete, bodyHash: hashTestBody(tree, name) };
  if (!complete) return { verified: false };

  const suggestions = [...names].map(title => ({ title, distance: editDistance(name, title) }))
    .sort((a, b) => a.distance - b.distance).slice(0, 3).map(({ title }) => title);
  return { suggestions };
}
