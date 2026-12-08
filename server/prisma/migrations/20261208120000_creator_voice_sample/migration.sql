-- Mandatory portfolio voice sample for creators.
--
-- The creator reads one of the platform scripts aloud during profile
-- completion. Brands hear the voice they are booking, and an admin reviewing
-- the profile gets a live-recorded artefact that a scraped or resold profile
-- cannot supply.
--
-- All columns are nullable: every CreatorProfile that already exists predates
-- the requirement, and the Go-Live checklist is what enforces it going
-- forward. Backfilling is deliberately not attempted — there is nothing to
-- backfill from, and already-listed creators keep their `completeProfile`
-- latch (it never reverts), so this does not de-list anyone. They are asked
-- for a sample the next time they edit their profile.
--
-- `voiceSampleScriptId` stores only the script's stable id, so the copy of a
-- script can be rewritten without invalidating recordings already on file.

-- AlterTable
ALTER TABLE "CreatorProfile"
  ADD COLUMN "voiceSampleKey"             TEXT,
  ADD COLUMN "voiceSampleUrl"             TEXT,
  ADD COLUMN "voiceSampleScriptId"        TEXT,
  ADD COLUMN "voiceSampleDurationSeconds" INTEGER,
  ADD COLUMN "voiceSampleRecordedAt"      TIMESTAMP(3);
