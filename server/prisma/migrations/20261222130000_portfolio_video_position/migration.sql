-- Creator-chosen order for portfolio videos.
--
-- Until now every gallery read was `ORDER BY "createdAt" DESC`, so the only
-- arrangement a creator had was the order they happened to upload in. This adds
-- the position they drag tiles into, ascending, with `createdAt DESC` still
-- breaking ties.
--
-- That tie-break is what keeps every create path untouched: a new upload, an
-- Instagram import or an auto-published Brand Collab tile takes the default 0
-- and still sorts to the front of the gallery, exactly as it did before, without
-- any of those paths having to claim a position.

-- AlterTable
ALTER TABLE "CreatorPortfolioVideo"
  ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;

-- Backfill: freeze the order each creator sees today (newest first) so nobody's
-- gallery rearranges itself the moment this ships. A reorder renumbers the
-- portfolio 0..n-1 the same way.
UPDATE "CreatorPortfolioVideo" AS v
SET "position" = ranked."rowNumber" - 1
FROM (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "creatorId"
      ORDER BY "createdAt" DESC, "id" ASC
    ) AS "rowNumber"
  FROM "CreatorPortfolioVideo"
) AS ranked
WHERE v."id" = ranked."id";

-- CreateIndex
-- Every gallery read is "this creator's videos, in their arrangement".
CREATE INDEX "CreatorPortfolioVideo_creatorId_position_createdAt_idx"
  ON "CreatorPortfolioVideo"("creatorId", "position", "createdAt");
