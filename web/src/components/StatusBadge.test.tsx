import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBadge } from "./StatusBadge";

describe("StatusBadge", () => {
  it("announces the status to screen readers", () => {
    render(<StatusBadge status="ok" />);
    expect(screen.getByRole("status")).toHaveTextContent("All systems running");
  });

  it("describes an unreachable API in plain words", () => {
    render(<StatusBadge status="unreachable" />);
    expect(screen.getByRole("status")).toHaveTextContent("Service unreachable");
  });
});
