-- Serves the per-order delivery log on the admin order page.
--
-- Every existing index on "NotificationLog" leads with eventKey, recipientUserId,
-- status or providerMessageId, so "every row for this order" had nothing to read
-- but the whole table — on a log that grows with every send and is never pruned.
--
-- entityId is already the order's own id for every order event (the chat ones
-- included), so this index is the whole cost of making an order answerable on
-- its own: no new column, no change to the write path, and it works on rows
-- logged long before the page existed.
CREATE INDEX "NotificationLog_entityId_queuedAt_idx"
    ON "NotificationLog"("entityId", "queuedAt");
