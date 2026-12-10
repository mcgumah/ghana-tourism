import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ListingKind, type Listing, type Operator } from "../../generated/prisma/client.js";
import { requireAuth } from "../../lib/access.js";
import { writeAudit } from "../../lib/audit.js";
import { AppError } from "../../lib/errors.js";
import { GHANA_REGIONS } from "../../lib/regions.js";
import type { Services } from "../../lib/services.js";
import { canList, licenceValid, listableOperatorWhere } from "../operators/rules.js";
import { requireOwnOperator } from "../operators/routes.js";

/**
 * The smallest listing feature needed to prove who may list (M2). The real editor, photos,
 * availability and search arrive in M3.
 */

const staffOnly = { access: { roles: ["operator_staff"] } } as const;

const ListingParams = z.object({ id: z.uuid() });
const NewListing = z.object({
  kind: z.enum(ListingKind),
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(10).max(5000),
  region: z.enum(GHANA_REGIONS),
  location: z.string().trim().min(2).max(200),
});
const PublicQuery = z.object({
  region: z.enum(GHANA_REGIONS).optional(),
  kind: z.enum(ListingKind).optional(),
});

/** Why an operator's listings are not shown, or null when they may be. */
function listingBlock(operator: Operator): { code: string; message: string } | null {
  if (canList(operator)) return null;
  if (operator.status !== "verified") {
    return {
      code: "operator_not_verified",
      message: "Your business must be verified before listings can be published.",
    };
  }
  if (!licenceValid(operator.licenceExpiry)) {
    return {
      code: "licence_expired",
      message: "Your licence has expired. Update it and send your business for review again.",
    };
  }
  return { code: "operator_cannot_list", message: "Listings cannot be published now." };
}

function ownListingView(listing: Listing, operator: Operator) {
  return {
    id: listing.id,
    kind: listing.kind,
    title: listing.title,
    description: listing.description,
    region: listing.region,
    location: listing.location,
    status: listing.status,
    // Published and actually shown to visitors, given the operator's current standing.
    visible: listing.status === "published" && canList(operator),
    updatedAt: listing.updatedAt.toISOString(),
  };
}

export async function listingRoutes(app: FastifyInstance, { db }: Services): Promise<void> {
  app.get("/operator/listings", { config: staffOnly }, async (request) => {
    const operator = await requireOwnOperator(db, requireAuth(request).user);
    const listings = await db.listing.findMany({
      where: { operatorId: operator.id },
      orderBy: { createdAt: "desc" },
    });
    return {
      listings: listings.map((listing) => ownListingView(listing, operator)),
      block: listingBlock(operator),
    };
  });

  app.post("/operator/listings", { config: staffOnly }, async (request, reply) => {
    const { user } = requireAuth(request);
    const operator = await requireOwnOperator(db, user);
    const input = NewListing.parse(request.body);
    const listing = await db.$transaction(async (tx) => {
      const created = await tx.listing.create({
        data: { ...input, operatorId: operator.id, status: "draft" },
      });
      await writeAudit(tx, {
        actorId: user.id,
        action: "listing.created",
        entity: "Listing",
        entityId: created.id,
        after: { operatorId: operator.id, kind: created.kind, title: created.title },
      });
      return created;
    });
    return reply.status(201).send({ listing: ownListingView(listing, operator) });
  });

  for (const action of ["publish", "unpublish"] as const) {
    app.post(`/operator/listings/:id/${action}`, { config: staffOnly }, async (request) => {
      const { user } = requireAuth(request);
      const operator = await requireOwnOperator(db, user);
      const { id } = ListingParams.parse(request.params);
      const listing = await db.listing.findFirst({ where: { id, operatorId: operator.id } });
      if (!listing) throw new AppError(404, "listing_not_found", "No listing with that ID.");

      if (action === "publish") {
        const block = listingBlock(operator);
        if (block) throw new AppError(409, block.code, block.message);
      }
      const status = action === "publish" ? "published" : "draft";
      if (listing.status === status) return { listing: ownListingView(listing, operator) };

      const updated = await db.$transaction(async (tx) => {
        const result = await tx.listing.update({ where: { id }, data: { status } });
        await writeAudit(tx, {
          actorId: user.id,
          action: `listing.${action}ed`,
          entity: "Listing",
          entityId: id,
          before: { status: listing.status },
          after: { status },
        });
        return result;
      });
      return { listing: ownListingView(updated, operator) };
    });
  }

  // Public. Only published listings of operators who may list today.
  app.get("/listings", { config: { access: "public" } }, async (request) => {
    const { region, kind } = PublicQuery.parse(request.query);
    const listings = await db.listing.findMany({
      where: {
        status: "published",
        operator: listableOperatorWhere(),
        ...(region ? { region } : {}),
        ...(kind ? { kind } : {}),
      },
      include: { operator: { select: { legalName: true } } },
      orderBy: { updatedAt: "desc" },
      take: 50,
    });
    return { listings: listings.map(publicListingView) };
  });

  app.get("/listings/:id", { config: { access: "public" } }, async (request) => {
    const { id } = ListingParams.parse(request.params);
    const listing = await db.listing.findFirst({
      where: { id, status: "published", operator: listableOperatorWhere() },
      include: { operator: { select: { legalName: true } } },
    });
    if (!listing) throw new AppError(404, "listing_not_found", "No listing with that ID.");
    return { listing: publicListingView(listing) };
  });
}

function publicListingView(listing: Listing & { operator: { legalName: string } }) {
  return {
    id: listing.id,
    kind: listing.kind,
    title: listing.title,
    description: listing.description,
    region: listing.region,
    location: listing.location,
    operatorName: listing.operator.legalName,
  };
}
