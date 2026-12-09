import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Read directly (not with env()) so `prisma generate` also works where no database is set,
    // such as a fresh `npm install`. Commands that touch the database still need DATABASE_URL.
    url: process.env.DATABASE_URL ?? "",
  },
});
