-- Explicit dynamic WhatsApp URL buttons per event.
--
-- A WhatsApp template can have more than one button, and a dynamic (variable)
-- button is not always the first one. The single `whatsappSendActionButton`
-- flag could only fill one button at index 0. This JSON array lets an admin
-- place each dynamic button at its real index and choose which link fills it;
-- static buttons take no entry. Empty (the default) keeps the flag's behaviour,
-- so existing events are unchanged.

ALTER TABLE "NotificationEvent"
  ADD COLUMN "whatsappButtons" JSONB NOT NULL DEFAULT '[]';
