import { timingSafeEqual } from "node:crypto";

const devOrigins = new Set(["http://127.0.0.1:5173", "http://localhost:5173"]);

// The server binds 127.0.0.1; a browser that opened it as localhost on the same port is the same loopback page.
function localhostAlias(serverOrigin: string): string | undefined {
  const url = new URL(serverOrigin);
  return url.hostname === "127.0.0.1" ? `${url.protocol}//localhost:${url.port}` : undefined;
}

export function allowsOrigin(origin: string | null, serverOrigin: string, dev: boolean): boolean {
  return origin === null || origin === serverOrigin || origin === localhostAlias(serverOrigin) ||
    (dev && devOrigins.has(origin));
}

export function hasToken(candidate: string | null, token: string): boolean {
  if (candidate === null || candidate.length !== token.length) return false;
  const bytes = Buffer.from(candidate);
  const expected = Buffer.from(token);
  return bytes.length === expected.length && timingSafeEqual(bytes, expected);
}
