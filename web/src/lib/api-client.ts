/** An error the API explained, with its code (e.g. "invalid_code") and a message to show. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Calls the API from the browser through this site's /api proxy, so the session cookie
 * is first-party. Returns the parsed JSON, or null for an empty response.
 */
export async function api<T = unknown>(
  path: string,
  options: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? "GET",
      credentials: "same-origin",
      headers: options.body === undefined ? {} : { "content-type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, "network", "Could not reach the server. Check your connection.");
  }

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const error = data?.error ?? {};
    const detail = Array.isArray(error.details) ? error.details[0]?.message : undefined;
    throw new ApiError(
      res.status,
      error.code ?? "unknown",
      detail ?? error.message ?? "Something went wrong. Please try again.",
    );
  }
  return data as T;
}
