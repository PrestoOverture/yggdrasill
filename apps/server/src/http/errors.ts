import type { ZodType } from "zod";

type FieldIssue = { path: string; message: string };

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly issues?: FieldIssue[]) {
    super(message);
  }

  toResponse(): Response {
    return Response.json({ error: this.message, issues: this.issues }, { status: this.status });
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
