-- Per-event control over which WhatsApp parameters the send fills.
--
-- WhatsApp Cloud API rejects a send whose parameter count does not match the
-- approved Meta template (#132000). Until now every send passed the recipient
-- name as {{1}} and a dynamic URL button, so a template built without those
-- failed every time. These two flags let an admin match the template's shape.
-- Both default TRUE: every bundled template expects both, so existing events
-- are unchanged.

ALTER TABLE "NotificationEvent"
  ADD COLUMN "whatsappSendRecipientName" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "whatsappSendActionButton"  BOOLEAN NOT NULL DEFAULT true;
