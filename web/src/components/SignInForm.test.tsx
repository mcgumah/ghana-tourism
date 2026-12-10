import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignInForm } from "./SignInForm";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }) }));

type Reply = { status: number; body?: unknown };

function stubApi(replies: Record<string, Reply>) {
  const fetchMock = vi.fn(async (url: string) => {
    const reply = replies[url];
    if (!reply) throw new Error(`Unexpected call to ${url}`);
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  replace.mockReset();
  refresh.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function enterPhoneAndCode(code = "123456") {
  fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "024 123 4567" } });
  fireEvent.click(screen.getByRole("button", { name: "Send code" }));
  const codeInput = await screen.findByLabelText("Code");
  fireEvent.change(codeInput, { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("SignInForm", () => {
  it("asks for the phone, then the code, then goes to the account page", async () => {
    const fetchMock = stubApi({
      "/api/auth/otp/request": { status: 202, body: { status: "sent" } },
      "/api/auth/otp/verify": { status: 200, body: { user: {}, mfa: "not_required" } },
    });
    render(<SignInForm />);
    await enterPhoneAndCode();

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/account"));
    const verifyBody = JSON.parse(
      (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(verifyBody).toEqual({ phone: "024 123 4567", code: "123456" });
  });

  it("sends admins on to the authenticator step, keeping where they were going", async () => {
    stubApi({
      "/api/auth/otp/request": { status: 202, body: { status: "sent" } },
      "/api/auth/otp/verify": { status: 200, body: { user: {}, mfa: "setup_required" } },
    });
    render(<SignInForm next="/admin/users" />);
    await enterPhoneAndCode();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in/mfa?next=%2Fadmin%2Fusers"));
  });

  it("shows the API's message when the code is wrong", async () => {
    stubApi({
      "/api/auth/otp/request": { status: 202, body: { status: "sent" } },
      "/api/auth/otp/verify": {
        status: 401,
        body: { error: { code: "invalid_code", message: "That code is wrong or has expired." } },
      },
    });
    render(<SignInForm />);
    await enterPhoneAndCode("000000");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That code is wrong or has expired.",
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it("keeps digits only in the code box and waits for all six", async () => {
    stubApi({ "/api/auth/otp/request": { status: 202, body: { status: "sent" } } });
    render(<SignInForm />);
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "0241234567" } });
    fireEvent.click(screen.getByRole("button", { name: "Send code" }));
    const codeInput = await screen.findByLabelText("Code");
    fireEvent.change(codeInput, { target: { value: "12a4" } });
    expect(codeInput).toHaveValue("124");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
  });

  it("ignores an unsafe next address", async () => {
    stubApi({
      "/api/auth/otp/request": { status: 202, body: { status: "sent" } },
      "/api/auth/otp/verify": { status: 200, body: { user: {}, mfa: "not_required" } },
    });
    render(<SignInForm next="//evil.example" />);
    await enterPhoneAndCode();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/account"));
  });
});
