-- Campaign (UTM) attribution for an order, last-touch, read from a cookie the
-- frontend sets on landing. Notification links set these (source=notification,
-- medium=email/whatsapp/push, campaign=event) so the admin can see an order
-- that followed a message; any other campaign link lands here too.
--
-- Nullable columns with no default do not rewrite the table and take no lock,
-- so this is safe to apply while the API is serving.
ALTER TABLE "Order" ADD COLUMN "utmSource" TEXT;
ALTER TABLE "Order" ADD COLUMN "utmMedium" TEXT;
ALTER TABLE "Order" ADD COLUMN "utmCampaign" TEXT;
