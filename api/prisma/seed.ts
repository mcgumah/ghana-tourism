import "dotenv/config";
import { createPrisma } from "../src/lib/prisma.js";

/**
 * Seed data for local development and demos only. Safe to run more than once.
 * Dataset entries are catalogue records with no figures; real figures come from agencies in M6.
 */
const datasets = [
  {
    slug: "international-arrivals",
    title: "International arrivals",
    description: "Visitors arriving in Ghana by country of residence and port of entry.",
    sourceAgency: "Ghana Immigration Service",
    licence: "To be agreed with the source agency",
    updateFrequency: "Monthly",
  },
  {
    slug: "licensed-accommodation",
    title: "Licensed accommodation",
    description:
      "Hotels, guest houses and other accommodation licensed by the Ghana Tourism Authority.",
    sourceAgency: "Ghana Tourism Authority",
    licence: "To be agreed with the source agency",
    updateFrequency: "Quarterly",
  },
  {
    slug: "tourism-receipts",
    title: "Tourism receipts",
    description: "Spending by international visitors in Ghana.",
    sourceAgency: "Bank of Ghana",
    licence: "To be agreed with the source agency",
    updateFrequency: "Annual",
  },
];

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const prisma = createPrisma(url);

  try {
    for (const dataset of datasets) {
      await prisma.dataset.upsert({
        where: { slug: dataset.slug },
        update: dataset,
        create: dataset,
      });
    }

    const campaignName = "Democracy Cup (demo)";
    const existing = await prisma.campaign.findFirst({ where: { name: campaignName } });
    if (!existing) {
      await prisma.campaign.create({
        data: {
          name: campaignName,
          sponsor: "Parliament of Ghana",
          startDate: new Date("2027-01-01"),
          links: {
            create: [{ code: "dc-demo-poster", channel: "poster", targetUrl: "/democracy-cup" }],
          },
        },
      });
    }

    process.stdout.write(`Seeded ${datasets.length} datasets and the demo campaign.\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exit(1);
});
