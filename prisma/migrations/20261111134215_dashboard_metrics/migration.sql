-- AlterTable
ALTER TABLE "public"."AccountMetric" ADD COLUMN     "followsGained" INTEGER,
ADD COLUMN     "followsLost" INTEGER,
ADD COLUMN     "interactions" INTEGER,
ADD COLUMN     "profileViews" INTEGER,
ADD COLUMN     "views" INTEGER;

-- AlterTable
ALTER TABLE "public"."SocialAccount" ADD COLUMN     "metricsError" TEXT,
ADD COLUMN     "metricsSyncedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "public"."ContentItem" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "caption" TEXT,
    "permalink" TEXT,
    "thumbnailUrl" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "saves" INTEGER,
    "reach" INTEGER,
    "views" INTEGER,
    "interactions" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentItem_accountId_publishedAt_idx" ON "public"."ContentItem"("accountId", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContentItem_accountId_externalId_key" ON "public"."ContentItem"("accountId", "externalId");

-- AddForeignKey
ALTER TABLE "public"."ContentItem" ADD CONSTRAINT "ContentItem_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "public"."SocialAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
