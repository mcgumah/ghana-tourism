import type { FastifyInstance } from "fastify";
import { requireAuth } from "../../lib/access.js";

/**
 * Entry points for each role's area. Placeholders until the milestones that fill them
 * (operators M2-M5, data editing M6, insights M7); they exist now so the permission
 * tests prove each role reaches only its own area. Admins can see every area.
 */
export async function areaRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/operator/overview",
    { config: { access: { roles: ["operator_staff", "admin"] } } },
    async (request) => ({ area: "operator", role: requireAuth(request).user.role }),
  );

  app.get(
    "/data-editor/overview",
    { config: { access: { roles: ["agency_editor", "admin"] } } },
    async (request) => ({ area: "data-editor", role: requireAuth(request).user.role }),
  );

  app.get(
    "/insights/overview",
    { config: { access: { roles: ["insights_viewer", "admin"] } } },
    async (request) => ({ area: "insights", role: requireAuth(request).user.role }),
  );
}
