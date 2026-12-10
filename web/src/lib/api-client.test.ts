import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, apiUpload } from "./api-client";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("api", () => {
  it("calls the API through this site's /api proxy with JSON", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }));
    await expect(api("/me", { method: "PATCH", body: { name: "Ama" } })).resolves.toEqual({
      ok: true,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/me");
    expect(init).toMatchObject({
      method: "PATCH",
      credentials: "same-origin",
      body: '{"name":"Ama"}',
    });
  });

  it("returns null for an empty response", async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(api("/auth/sign-out", { method: "POST" })).resolves.toBeNull();
  });

  it("turns API errors into ApiError with the API's message", async () => {
    stubFetch(
      Response.json(
        { error: { code: "invalid_code", message: "That code is wrong or has expired." } },
        { status: 401 },
      ),
    );
    const request = api("/auth/otp/verify", { method: "POST", body: {} });
    await expect(request).rejects.toBeInstanceOf(ApiError);
    await expect(request).rejects.toMatchObject({
      status: 401,
      code: "invalid_code",
      message: "That code is wrong or has expired.",
    });
  });

  it("shows the first validation problem", async () => {
    stubFetch(
      Response.json(
        {
          error: {
            code: "validation_failed",
            message: "The request is not valid.",
            details: [{ path: "phone", message: "Enter a valid phone number, e.g. 024 123 4567" }],
          },
        },
        { status: 400 },
      ),
    );
    await expect(api("/auth/otp/request", { method: "POST", body: {} })).rejects.toThrow(
      "Enter a valid phone number",
    );
  });

  it("explains a network failure in plain words", async () => {
    stubFetch(new TypeError("Failed to fetch"));
    await expect(api("/auth/me")).rejects.toMatchObject({ code: "network" });
  });
});

describe("apiUpload", () => {
  it("posts the file as multipart form data and lets the browser set the boundary", async () => {
    const fetchMock = stubFetch(Response.json({ document: { id: "d1" } }, { status: 201 }));
    const file = new File(["%PDF-1.4"], "licence.pdf", { type: "application/pdf" });
    await expect(apiUpload("/operator/documents/licence", file)).resolves.toEqual({
      document: { id: "d1" },
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/operator/documents/licence");
    expect(init.method).toBe("POST");
    expect(init.headers).toBeUndefined();
    expect((init.body as FormData).get("file")).toBeInstanceOf(File);
  });

  it("explains a refusal from the API", async () => {
    stubFetch(
      Response.json(
        { error: { code: "file_type_not_allowed", message: "Upload a PDF, JPEG or PNG file." } },
        { status: 415 },
      ),
    );
    const file = new File(["<html>"], "licence.pdf");
    await expect(apiUpload("/operator/documents/licence", file)).rejects.toMatchObject({
      status: 415,
      code: "file_type_not_allowed",
      message: "Upload a PDF, JPEG or PNG file.",
    });
  });

  it("copes with a proxy answering in HTML", async () => {
    stubFetch(new Response("<html>413 Request Entity Too Large</html>", { status: 413 }));
    await expect(
      apiUpload("/operator/documents/licence", new File(["x"], "x.pdf")),
    ).rejects.toMatchObject({
      status: 413,
      code: "bad_response",
    });
  });
});
