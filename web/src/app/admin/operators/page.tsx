import type { Metadata } from "next";
import Link from "next/link";
import { NoAccess } from "@/components/SiteHeader";
import {
  formatDate,
  operatorTypeLabels,
  statusLabels,
  type OperatorStatus,
  type OperatorType,
} from "@/lib/operators";
import { apiGet, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Operator review" };

interface QueueItem {
  id: string;
  legalName: string;
  type: OperatorType;
  region: string;
  gtaLicenceNo: string;
  licenceExpiry: string;
  licenceValid: boolean;
  status: OperatorStatus;
  submittedAt: string | null;
}

const TABS: OperatorStatus[] = [
  "pending",
  "info_requested",
  "verified",
  "suspended",
  "rejected",
  "draft",
];

export default async function AdminOperatorsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { allowed } = await requireUser("/admin/operators", "admin");
  if (!allowed) return <NoAccess />;

  const requested = (await searchParams).status;
  const status = TABS.find((tab) => tab === requested) ?? "pending";
  const { operators, counts } = await apiGet<{
    operators: QueueItem[];
    counts: Partial<Record<OperatorStatus, number>>;
  }>(`/admin/operators?status=${status}`);

  return (
    <main className="page page--wide">
      <h1>Operator review</h1>
      <nav aria-label="Operator status" className="tabs">
        <ul>
          {TABS.map((tab) => (
            <li key={tab}>
              <Link
                href={`/admin/operators?status=${tab}`}
                aria-current={tab === status ? "page" : undefined}
              >
                {statusLabels[tab]} <span className="tabs__count">{counts[tab] ?? 0}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {operators.length === 0 ? (
        <p>No operators here.</p>
      ) : (
        <div className="table-wrap">
          <table className="users">
            <thead>
              <tr>
                <th scope="col">Business</th>
                <th scope="col">Type</th>
                <th scope="col">Region</th>
                <th scope="col">Licence expires</th>
                <th scope="col">Sent for review</th>
              </tr>
            </thead>
            <tbody>
              {operators.map((operator) => (
                <tr key={operator.id}>
                  <td>
                    <Link href={`/admin/operators/${operator.id}`}>{operator.legalName}</Link>
                  </td>
                  <td>{operatorTypeLabels[operator.type]}</td>
                  <td>{operator.region}</td>
                  <td>
                    {formatDate(operator.licenceExpiry)}
                    {!operator.licenceValid && <strong className="text-bad"> (expired)</strong>}
                  </td>
                  <td>{operator.submittedAt ? formatDate(operator.submittedAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
