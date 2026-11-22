import { createHash } from "node:crypto";
import { extname } from "node:path";
import ts from "typescript";

export function bodyHash(file: string, source: string, name: string): string | undefined {
  if (!/^\.[cm]?[jt]sx?$/.test(extname(file))) return undefined;

  const title = name.split(" > ").at(-1);
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hashes: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)
        && (node.expression.text === "test" || node.expression.text === "it")) {
      const [label] = node.arguments;
      if (label && ts.isStringLiteralLike(label) && label.text === title) {
        const children = node.getChildren(tree);
        const open = children.find(child => child.kind === ts.SyntaxKind.OpenParenToken);
        const close = children.at(-1);
        if (open && close?.kind === ts.SyntaxKind.CloseParenToken && close.getWidth(tree)) {
          const block = source.slice(open.getStart(tree), close.end);
          hashes.push(createHash("sha256").update(block).digest("hex").slice(0, 12));
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  // The last segment alone cannot distinguish duplicate test names in one file.
  if (hashes.length === 1) return hashes[0];
}
