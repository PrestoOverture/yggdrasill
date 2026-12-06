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

// Test wrappers: names that declare a test the way `test` does, with a literal name first.
// Recognised from the file's top-level statements:
// - an alias of `test`/`it` (optionally `.skip`/`.only`), or a conditional between two such callees;
// - a function whose first parameter is passed as the name (alone or inside a template) to a test call;
// - an imported camelCase identifier ending in `Test`, such as `sandboxTest` or `confinedTest`.
// A wrapper's own body is its definition, not a declaration.
const importedWrapper = /^[a-z][A-Za-z0-9]*Test$/;

function testWrappers(tree: ts.SourceFile) {
  const names = new Set(["test", "it"]);
  const definitions = new Set<ts.Node>();
  const isTestCallee = (expression: ts.Expression): boolean => {
    while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
    if (ts.isConditionalExpression(expression)) return isTestCallee(expression.whenTrue) && isTestCallee(expression.whenFalse);
    const call = testCallKind(expression);
    return Boolean(call && !call.parameterized && names.has(call.kind));
  };
  const forwardsName = (fn: ts.SignatureDeclaration & { body?: ts.Node }) => {
    const [first] = fn.parameters;
    if (!first || !ts.isIdentifier(first.name) || !fn.body) return false;
    const param = first.name.text;
    const isParam = (node: ts.Node) => ts.isIdentifier(node) && node.text === param;
    let found = false;
    const search = (node: ts.Node) => {
      if (found) return;
      if (ts.isCallExpression(node)) {
        const call = testCallKind(node.expression);
        const [label] = node.arguments;
        if (call && names.has(call.kind) && label &&
            (isParam(label) || (ts.isTemplateExpression(label) && label.templateSpans.some(span => isParam(span.expression))))) {
          found = true;
          return;
        }
      }
      ts.forEachChild(node, search);
    };
    search(fn.body);
    return found;
  };
  // Repeat so a wrapper may build on an earlier one.
  for (let changed = true; changed;) {
    changed = false;
    const add = (name: string, definition?: ts.Node) => {
      if (definition) definitions.add(definition);
      if (names.has(name)) return;
      names.add(name);
      changed = true;
    };
    for (const statement of tree.statements) {
      if (ts.isImportDeclaration(statement)) {
        const bindings = statement.importClause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) {
          for (const element of bindings.elements) if (importedWrapper.test(element.name.text)) add(element.name.text);
        }
      } else if (ts.isFunctionDeclaration(statement) && statement.name && forwardsName(statement)) {
        add(statement.name.text, statement);
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          const { name, initializer } = declaration;
          if (!ts.isIdentifier(name) || !initializer) continue;
          if ((ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) && forwardsName(initializer)) {
            add(name.text, initializer);
          } else if (isTestCallee(initializer)) add(name.text);
        }
      }
    }
  }
  return { names, definitions };
}

function testDeclarations(tree: ts.SourceFile) {
  const declarations: { title: string; name?: string; node: ts.CallExpression; parameterized: boolean }[] = [];
  const wrappers = testWrappers(tree);
  let complete = true;
  function visit(node: ts.Node, suites: string[] | undefined) {
    if (node.flags & ts.NodeFlags.ThisNodeHasError) complete = false;
    if (wrappers.definitions.has(node)) return;
    if (ts.isCallExpression(node)) {
      const call = testCallKind(node.expression);
      const [label, callback] = node.arguments;
      const title = label && ts.isStringLiteralLike(label) ? label.text : undefined;
      if (call?.kind === "describe" && callback) {
        const nested = suites && title !== undefined ? [...suites, title] : undefined;
        ts.forEachChild(node, child => visit(child, child === callback ? nested : suites));
        return;
      }
      if (call && wrappers.names.has(call.kind)) {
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
