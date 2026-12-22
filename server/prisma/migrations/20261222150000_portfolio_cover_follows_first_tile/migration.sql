-- Re-cover the cards whose lead video just changed.
--
-- The card preview is now encoded from the first tile of the creator's own
-- arrangement rather than their newest public upload (PreviewVideoService
-- .resolveSourceKey). For almost everyone those are the same video: the
-- position backfill froze the gallery newest-first, so the first tile IS the
-- newest upload. The exception is a creator with Brand Collab tiles, which the
-- previous migration moved to the back — their card is still showing a collab
-- that no longer leads their gallery.
--
-- A rendition already marked `ready` is never revisited on its own, so those
-- creators are marked pending here and the reconcile cron (or
-- `npm run backfill:preview-videos`) rebuilds them. A rebuild that resolves the
-- same source key costs no encode — the generator compares the stored key and
-- just flips the row back to ready.
--
-- Creators with an intro video are left alone: the intro wins over the
-- portfolio, so their cover cannot have changed. So are rows that are not
-- `ready` — they are already owed a build, and resetting their attempt count
-- would re-drive failures this migration has nothing to do with.

UPDATE "CreatorProfile" AS c
SET "previewVideoStatus" = 'pending',
    "previewVideoAttempts" = 0,
    "previewVideoUpdatedAt" = now()
WHERE c."introVideoKey" IS NULL
  AND c."previewVideoStatus" = 'ready'
  AND EXISTS (
    SELECT 1
    FROM "CreatorPortfolioVideo" AS collab
    WHERE collab."creatorId" = c."id"
      AND collab."source" = 'ORDER'::"PortfolioVideoSource"
  );
