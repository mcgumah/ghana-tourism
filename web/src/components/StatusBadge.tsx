import type { ApiStatus } from "@/lib/api-status";

const labels: Record<ApiStatus, string> = {
  ok: "All systems running",
  degraded: "Some services are unavailable",
  unreachable: "Service unreachable",
};

export function StatusBadge({ status }: { status: ApiStatus }) {
  return (
    <p role="status" className={`status status--${status}`}>
      <span className="status__dot" aria-hidden="true" />
      {labels[status]}
    </p>
  );
}
