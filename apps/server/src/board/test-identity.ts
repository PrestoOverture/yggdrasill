/**
 * What makes two report results the same test: its file, its class or suite where the name leaves that out (pytest), and
 * its name.
 */
export function testIdentityKey({ file, suite, name }: { file?: string; suite?: string; name?: string }): string {
  return JSON.stringify([file ?? "", suite ?? "", name ?? ""]);
}
