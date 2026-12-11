-- Attribution (UTM) for a creator's profile completion, captured once on the
-- first Go Live that latches completeProfile, read from the gc_utm cookie the
-- frontend sets on landing. Notification links set these (source=notification,
-- medium=email/whatsapp/push, campaign=event) so the admin can see which
-- message or campaign brought a creator to a finished profile.
--
-- Nullable columns with no default do not rewrite the table and take no lock,
-- so this is safe to apply while the API is serving.
ALTER TABLE "CreatorProfile" ADD COLUMN "utmSource" TEXT;
ALTER TABLE "CreatorProfile" ADD COLUMN "utmMedium" TEXT;
ALTER TABLE "CreatorProfile" ADD COLUMN "utmCampaign" TEXT;
