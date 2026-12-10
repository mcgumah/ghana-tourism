/*
  Warnings:

  - Added the required column `contentType` to the `OperatorDocument` table without a default value. This is not possible if the table is not empty.
  - Added the required column `fileName` to the `OperatorDocument` table without a default value. This is not possible if the table is not empty.
  - Added the required column `sha256` to the `OperatorDocument` table without a default value. This is not possible if the table is not empty.
  - Added the required column `sizeBytes` to the `OperatorDocument` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "OperatorDecision" AS ENUM ('approve', 'reject', 'request_info', 'suspend', 'reinstate');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OperatorStatus" ADD VALUE 'draft';
ALTER TYPE "OperatorStatus" ADD VALUE 'info_requested';
ALTER TYPE "OperatorStatus" ADD VALUE 'rejected';

-- DropIndex
DROP INDEX "OperatorDocument_operatorId_idx";

-- AlterTable
ALTER TABLE "Operator" ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ALTER COLUMN "licenceExpiry" SET DATA TYPE DATE,
ALTER COLUMN "status" SET DEFAULT 'draft';

-- AlterTable
ALTER TABLE "OperatorDocument" ADD COLUMN     "contentType" TEXT NOT NULL,
ADD COLUMN     "fileName" TEXT NOT NULL,
ADD COLUMN     "sha256" TEXT NOT NULL,
ADD COLUMN     "sizeBytes" INTEGER NOT NULL,
ADD COLUMN     "uploadedById" TEXT;

-- CreateTable
CREATE TABLE "OperatorReview" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "decision" "OperatorDecision" NOT NULL,
    "fromStatus" "OperatorStatus" NOT NULL,
    "toStatus" "OperatorStatus" NOT NULL,
    "reason" TEXT,
    "reviewerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OperatorReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OperatorReview_operatorId_createdAt_idx" ON "OperatorReview"("operatorId", "createdAt");

-- CreateIndex
CREATE INDEX "OperatorDocument_operatorId_kind_createdAt_idx" ON "OperatorDocument"("operatorId", "kind", "createdAt");

-- AddForeignKey
ALTER TABLE "OperatorDocument" ADD CONSTRAINT "OperatorDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorReview" ADD CONSTRAINT "OperatorReview_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorReview" ADD CONSTRAINT "OperatorReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
