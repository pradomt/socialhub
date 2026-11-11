-- CreateEnum
CREATE TYPE "public"."TargetKind" AS ENUM ('POST', 'REEL');

-- AlterTable
ALTER TABLE "public"."Post" ADD COLUMN     "firstComment" TEXT,
ADD COLUMN     "notes" TEXT;

-- AlterTable
ALTER TABLE "public"."PostTarget" ADD COLUMN     "caption" TEXT,
ADD COLUMN     "kind" "public"."TargetKind" NOT NULL DEFAULT 'POST';
