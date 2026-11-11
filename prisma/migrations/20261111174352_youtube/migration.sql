-- AlterEnum
ALTER TYPE "public"."Network" ADD VALUE 'YOUTUBE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "public"."TargetKind" ADD VALUE 'SHORT';
ALTER TYPE "public"."TargetKind" ADD VALUE 'VIDEO';

-- AlterTable
ALTER TABLE "public"."PostTarget" ADD COLUMN     "privacy" TEXT,
ADD COLUMN     "title" TEXT;
