-- Click tracking for notifications. The recipient's button routes through a
-- signed redirect that stamps these columns before forwarding to the real
-- page, so the admin can see which events and brands actually engage.
--
-- Nullable columns and an Int with a default do not rewrite the table under a
-- lock, so this is safe to apply while the API is serving.
ALTER TABLE "NotificationLog" ADD COLUMN "firstClickedAt" TIMESTAMP(3);
ALTER TABLE "NotificationLog" ADD COLUMN "lastClickedAt" TIMESTAMP(3);
ALTER TABLE "NotificationLog" ADD COLUMN "clickCount" INTEGER NOT NULL DEFAULT 0;

-- Serves the click report: clicked rows per event.
CREATE INDEX "NotificationLog_eventKey_firstClickedAt_idx" ON "NotificationLog"("eventKey", "firstClickedAt");
