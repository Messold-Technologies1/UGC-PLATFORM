-- Attribution (UTM) for an agency's registration, captured once at sign-up
-- from the gc_utm cookie the frontend sets on landing. Mirrors BrandProfile.
--
-- Nullable columns with no default do not rewrite the table and take no lock,
-- so this is safe to apply while the API is serving.
ALTER TABLE "Agency" ADD COLUMN "utmSource" TEXT;
ALTER TABLE "Agency" ADD COLUMN "utmMedium" TEXT;
ALTER TABLE "Agency" ADD COLUMN "utmCampaign" TEXT;
