import { describe, expect, it, vi } from "vitest";
import { ArkeselSmsSender, FakeSmsSender, SmsDeliveryError } from "../src/lib/sms.js";

describe("ArkeselSmsSender", () => {
  function sender(response: Response | Error) {
    const fetchImpl = vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    });
    const sms = new ArkeselSmsSender({
      apiKey: "test-key",
      senderId: "GhTourism",
      sandbox: true,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    return { sms, fetchImpl };
  }

  it("posts to the v2 send endpoint with the key in a header", async () => {
    const { sms, fetchImpl } = sender(new Response("{}", { status: 200 }));
    await sms.send("+233241234567", "123456 is your code");

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sms.arkesel.com/api/v2/sms/send");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["api-key"]).toBe("test-key");
    expect(JSON.parse(init.body as string)).toEqual({
      sender: "GhTourism",
      message: "123456 is your code",
      recipients: ["233241234567"],
      sandbox: true,
    });
  });

  it("reports a refusal with the status only, never the message", async () => {
    const { sms } = sender(new Response("bad key", { status: 401 }));
    const error = await sms.send("+233241234567", "123456 is your code").catch((e) => e);
    expect(error).toBeInstanceOf(SmsDeliveryError);
    expect(error.status).toBe(401);
    expect(String(error)).not.toContain("123456");
  });

  it("hides network errors, which can quote the request", async () => {
    const { sms } = sender(new Error("socket hang up sending 123456"));
    const error = await sms.send("+233241234567", "123456 is your code").catch((e) => e);
    expect(error).toBeInstanceOf(SmsDeliveryError);
    expect(error.status).toBeNull();
    expect(String(error)).not.toContain("123456");
  });
});

describe("FakeSmsSender", () => {
  it("keeps the newest messages, up to its capacity", async () => {
    const sms = new FakeSmsSender(2);
    await sms.send("+233200000001", "one");
    await sms.send("+233200000002", "two");
    await sms.send("+233200000001", "three");
    expect(sms.messages().map((m) => m.message)).toEqual(["three", "two"]);
    expect(sms.lastTo("+233200000001")?.message).toBe("three");
  });
});
