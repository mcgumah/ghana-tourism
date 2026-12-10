/**
 * Makes a user an admin, creating the account if needed. For the first admin only;
 * after that, admins change roles in the admin console.
 *
 *   npm run admin:create -- --phone 0241234567
 *
 * The new admin signs in with that phone and sets up an authenticator app on first sign-in.
 */
import "dotenv/config";
import { parseArgs } from "node:util";
import { normalizePhone } from "../lib/phone.js";
import { createPrisma } from "../lib/prisma.js";
import { makeAdmin } from "../modules/admin/make-admin.js";

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { phone: { type: "string" } } });
  const phone = values.phone ? normalizePhone(values.phone) : null;
  if (!phone) {
    throw new Error("Usage: npm run admin:create -- --phone <phone number>");
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");

  const db = createPrisma(databaseUrl);
  try {
    await makeAdmin(db, phone);
    process.stdout.write(`${phone} is an admin. Sign in with it to set up the authenticator.\n`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
