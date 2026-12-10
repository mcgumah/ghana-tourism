import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OperatorDecisionForm } from "./OperatorDecisionForm";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => refresh.mockReset());
afterEach(() => vi.unstubAllGlobals());

describe("OperatorDecisionForm", () => {
  it("needs a reason for anything but approval, then sends the decision", async () => {
    const fetchMock = vi.fn(async () => Response.json({ operator: {} }));
    vi.stubGlobal("fetch", fetchMock);
    render(
      <OperatorDecisionForm
        operatorId="op-1"
        decisions={["approve", "request_info", "reject"]}
        readyToApprove
      />,
    );

    fireEvent.click(screen.getByLabelText("Reject"));
    const reason = screen.getByLabelText("Reason (the operator will see this)");
    expect(reason).toBeRequired();

    fireEvent.change(reason, { target: { value: "  The licence is not genuine.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/admin/operators/op-1/decision");
    expect(JSON.parse(init.body as string)).toEqual({
      decision: "reject",
      reason: "The licence is not genuine.",
    });
  });

  it("does not offer approval while documents are missing or the licence has expired", () => {
    render(
      <OperatorDecisionForm
        operatorId="op-1"
        decisions={["approve", "request_info", "reject"]}
        readyToApprove={false}
      />,
    );
    fireEvent.click(screen.getByLabelText("Approve"));
    expect(screen.getByText(/cannot be approved yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
    expect(screen.getByLabelText("Note (optional)")).not.toBeRequired();
  });

  it("shows the API's refusal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          {
            error: { code: "invalid_transition", message: "Someone else has just reviewed this." },
          },
          { status: 409 },
        ),
      ),
    );
    render(<OperatorDecisionForm operatorId="op-1" decisions={["approve"]} readyToApprove />);
    fireEvent.click(screen.getByLabelText("Approve"));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Someone else has just reviewed this.",
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says when there is nothing to decide", () => {
    render(<OperatorDecisionForm operatorId="op-1" decisions={[]} readyToApprove />);
    expect(screen.getByText(/nothing to decide/)).toBeInTheDocument();
  });
});
