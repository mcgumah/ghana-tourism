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

  return readResponse<T>(res);
}

/** Uploads one file as multipart/form-data through the /api proxy. */
export async function apiUpload<T = unknown>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  let res: Response;
  try {
    // No content-type header: the browser sets it with the multipart boundary.
    res = await fetch(`/api${path}`, { method: "POST", credentials: "same-origin", body: form });
  } catch {
    throw new ApiError(0, "network", "Could not reach the server. Check your connection.");
  }
  return readResponse<T>(res);
}

async function readResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: ReturnType<typeof JSON.parse>;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // A proxy or gateway answered with HTML (for example, a body too large for it).
    throw new ApiError(res.status, "bad_response", "Something went wrong. Please try again.");
  }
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
