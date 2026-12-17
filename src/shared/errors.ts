type Code = "forbidden" | "not_found" | "invalid_request" | "needs_clarification";

export class ToolError extends Error {
  constructor(
    readonly code: Code,
    message: string,
  ) {
    super(message);
  }
}

export function fail(code: Code, message: string): never {
  throw new ToolError(code, message);
}
