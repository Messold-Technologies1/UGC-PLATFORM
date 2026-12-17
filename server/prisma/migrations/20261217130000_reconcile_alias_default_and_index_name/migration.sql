-- Two pieces of drift between the migration history and schema.prisma, each
-- of which `prisma migrate dev` would otherwise offer to "fix" in whatever
-- migration a developer happened to be writing at the time.
--
-- Neither changes behaviour. Both make a database built from these migrations
-- match the schema exactly, so the next generated migration contains only what
-- its author meant to put in it.

-- 1. CreatorFacetOptionAlias.id carries a database-side DEFAULT
-- gen_random_uuid(), written by hand in 20260819120000_facet_option_alias_status.
-- The model declares @default(uuid()), which Prisma generates in the client, so
-- it expects no default on the column — and every other uuid primary key in
-- this schema has none. Nothing inserts into this table without an id: every
-- write goes through Prisma Client (facet-other-resolver.service.ts and the two
-- cleanup scripts), and there is no raw SQL insert anywhere against it.
ALTER TABLE "CreatorFacetOptionAlias" ALTER COLUMN "id" DROP DEFAULT;

-- 2. The InstagramMediaItem keyset index was created with the full 71-character
-- name Prisma writes in SQL, which Postgres silently truncates to 63. Prisma
-- itself truncates differently — it keeps the "_idx" suffix — so the index in
-- the database and the one the schema describes have had different names since
-- the day it was created.
--
-- A rename, not a rebuild: the index itself is exactly right, only its name is
-- not. IF EXISTS so this is a no-op on any database whose index already carries
-- the expected name.
ALTER INDEX IF EXISTS "InstagramMediaItem_connectionId_mediaProductType_postedAt_igMed"
  RENAME TO "InstagramMediaItem_connectionId_mediaProductType_postedAt_i_idx";
