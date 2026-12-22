-- Move existing Brand Collab tiles to the back of each gallery.
--
-- The previous migration froze the order creators see today, which is newest
-- first — so a tile auto-published from a completed order sits wherever its
-- completion date put it, usually at the very front, ahead of the reels the
-- creator chose to lead with. A collab tile is published by us, not placed by
-- the creator, so it belongs at the end; new ones are created there (see
-- OrderPortfolioSyncService), and this does the same for the ones already
-- stored.
--
-- Only creators who actually have a collab tile are touched. Within each of
-- those galleries the existing arrangement is preserved: the renumber keeps the
-- current `position`, then `createdAt DESC`, and only lifts the ORDER rows out
-- to the end (false sorts before true in Postgres).

UPDATE "CreatorPortfolioVideo" AS v
SET "position" = ranked."rowNumber" - 1
FROM (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "creatorId"
      ORDER BY
        ("source" = 'ORDER'::"PortfolioVideoSource") ASC,
        "position" ASC,
        "createdAt" DESC,
        "id" ASC
    ) AS "rowNumber"
  FROM "CreatorPortfolioVideo"
) AS ranked
WHERE v."id" = ranked."id"
  AND EXISTS (
    SELECT 1
    FROM "CreatorPortfolioVideo" AS collab
    WHERE collab."creatorId" = v."creatorId"
      AND collab."source" = 'ORDER'::"PortfolioVideoSource"
  );
