-- Attribution (UTM) for a brand's registration, captured once at sign-up from
-- the gc_utm cookie the frontend sets on landing. Lets the admin see which
-- campaign or message (source=notification, medium=email/whatsapp/push for our
-- own links) brought a brand to register.
--
-- Nullable columns with no default do not rewrite the table and take no lock,
-- so this is safe to apply while the API is serving.
ALTER TABLE "BrandProfile" ADD COLUMN "utmSource" TEXT;
ALTER TABLE "BrandProfile" ADD COLUMN "utmMedium" TEXT;
ALTER TABLE "BrandProfile" ADD COLUMN "utmCampaign" TEXT;
