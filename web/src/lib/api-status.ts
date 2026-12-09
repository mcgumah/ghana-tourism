export type ApiStatus = "ok" | "degraded" | "unreachable";

/** Asks the API for its health. Never throws: an unreachable API is a status, not a crash. */
export async function getApiStatus(
  apiUrl: string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<ApiStatus> {
  if (!apiUrl) return "unreachable";
  try {
    const res = await fetchImpl(`${apiUrl}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) return "ok";
    return res.status === 503 ? "degraded" : "unreachable";
  } catch {
    return "unreachable";
  }
}
