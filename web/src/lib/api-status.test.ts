import { describe, expect, it } from "vitest";
import { getApiStatus } from "./api-status";

const respond = (status: number) => (async () => new Response("{}", { status })) as typeof fetch;

describe("getApiStatus", () => {
  it("is ok when the API returns 200", async () => {
    expect(await getApiStatus("http://api", respond(200))).toBe("ok");
  });

  it("is degraded when the API returns 503", async () => {
    expect(await getApiStatus("http://api", respond(503))).toBe("degraded");
  });

  it("is unreachable when the request fails", async () => {
    const failing = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    expect(await getApiStatus("http://api", failing)).toBe("unreachable");
  });

  it("is unreachable when no API URL is configured", async () => {
    expect(await getApiStatus(undefined, respond(200))).toBe("unreachable");
  });
});
