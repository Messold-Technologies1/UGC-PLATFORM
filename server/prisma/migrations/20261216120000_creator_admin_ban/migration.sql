-- Admin creator ban.
--
-- A ban is a window in time, not a state change: `bannedUntil` in the future
-- means the creator is hidden from browse, 404s on their public profile and
-- cannot be ordered. Nothing else about the profile is touched, so when the
-- window lapses they are back in whatever stage they were already in and there
-- is no job to run and nothing to restore.
--
-- Nullable columns with no default do not rewrite the table and take no lock,
-- so this is safe to apply while the API is serving.
ALTER TABLE "CreatorProfile" ADD COLUMN "bannedUntil" TIMESTAMP(3);
ALTER TABLE "CreatorProfile" ADD COLUMN "bannedAt" TIMESTAMP(3);
ALTER TABLE "CreatorProfile" ADD COLUMN "bannedReason" TEXT;
ALTER TABLE "CreatorProfile" ADD COLUMN "bannedDays" INTEGER;
ALTER TABLE "CreatorProfile" ADD COLUMN "bannedById" UUID;

-- Every browse and admin-segment query carries a bannedUntil predicate now.
CREATE INDEX "CreatorProfile_bannedUntil_idx" ON "CreatorProfile"("bannedUntil");
