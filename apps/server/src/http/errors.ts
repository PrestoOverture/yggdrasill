import type { ZodType } from "zod";

type FieldIssue = { path: string; message: string };

export const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024;

export function limitRequestBody(request: Request, handle: (request: Request) => Response | Promise<Response>) {
  const tooLarge = () => Response.json({ error: `Request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes` }, { status: 413 });
  if (Number(request.headers.get("Content-Length")) > MAX_REQUEST_BODY_BYTES) return tooLarge();
  const body = request.body;
  if (!body) return handle(request);
  return (async () => {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_REQUEST_BODY_BYTES) {
          void reader.cancel().catch(() => {});
          return tooLarge();
        }
        chunks.push(value);
      }
    } catch {
      return Response.json({ error: "Could not read the request body" }, { status: 400 });
    } finally {
      reader.releaseLock();
    }
    return handle(new Request(request, { body: Buffer.concat(chunks, size) }));
  })();
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly issues?: FieldIssue[], readonly code?: string) {
    super(message);
  }

  toResponse(): Response {
    return Response.json({ error: this.message, code: this.code, issues: this.issues }, { status: this.status });
  }
}

export async function readRequestBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await request.json().catch(() => undefined), {
    // Zod's default type message can include the received value for non-finite numbers.
    error: issue => issue.code === "invalid_type" ? `Invalid input: expected ${issue.expected}` : undefined,
  });
  if (!parsed.success) {
    const issues = parsed.error.issues.map(({ path, message }) => ({ path: path.map(String).join("."), message }));
    throw new ApiError(400, "Invalid request body", issues);
  }
  return parsed.data;
}
