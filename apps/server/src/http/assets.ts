import { realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

export async function serveWebAsset(webRoot: string, pathname: string): Promise<Response> {
  const relativePath = pathname === "/" ? "/index.html" : pathname;
  if (relativePath !== "/index.html" && !/^\/assets\/[\w.-]+$/.test(relativePath)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const root = await realpath(webRoot);
    const path = await realpath(resolve(root, `.${relativePath}`));
    if (path.startsWith(root + sep)) {
      const file = Bun.file(path);
      if (await file.exists()) {
        const headers = new Headers({
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
        });
        if (file.type.startsWith("text/html")) {
          headers.set("Content-Security-Policy", contentSecurityPolicy);
        }
        return new Response(file, { headers });
      }
    }
  } catch {
    // The web build may be absent in development.
  }
  return new Response("Not found", { status: 404 });
}
