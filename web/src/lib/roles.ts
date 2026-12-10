export type Role = "visitor" | "operator_staff" | "agency_editor" | "insights_viewer" | "admin";

export type MfaStatus = "not_required" | "setup_required" | "required" | "verified";

export interface Me {
  user: {
    id: string;
    name: string | null;
    phone: string | null;
    role: Role;
    mfaEnabled: boolean;
  };
  mfa: MfaStatus;
}

export const roleLabels: Record<Role, string> = {
  visitor: "Visitor",
  operator_staff: "Operator staff",
  agency_editor: "Agency data editor",
  insights_viewer: "Insights viewer",
  admin: "Admin",
};

/**
 * Each role's area of the site. The API enforces the same rules on every request;
 * these only decide which links to show and which pages to render.
 */
export const areas = {
  operator: { path: "/operator", label: "Operator tools", roles: ["operator_staff", "admin"] },
  dataEditor: {
    path: "/data-editor",
    label: "Data editing",
    roles: ["agency_editor", "admin"],
  },
  insights: { path: "/insights", label: "Insights", roles: ["insights_viewer", "admin"] },
  admin: { path: "/admin", label: "Admin console", roles: ["admin"] },
} as const satisfies Record<string, { path: string; label: string; roles: readonly Role[] }>;

export type Area = keyof typeof areas;

export function canAccess(area: Area, role: Role): boolean {
  return (areas[area].roles as readonly Role[]).includes(role);
}

/** Sign-in is complete once any authenticator check the role needs has passed. */
export function signInComplete(me: Me): boolean {
  return me.mfa === "not_required" || me.mfa === "verified";
}

/** A post-sign-in destination from the query string, if it is a path on this site. */
export function safeNext(value: string | null | undefined, fallback = "/account"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  return value;
}
