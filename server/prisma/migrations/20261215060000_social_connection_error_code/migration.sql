-- Store the numeric error Meta actually returned, alongside its prose.
--
-- The Graph client already parses `error.code` and `error.error_subcode`
-- (InstagramClient.toError) and uses them in memory — code 190 is what marks a
-- connection as needing a reconnect. Both were then dropped on the way to the
-- database, leaving only `error.message`, so classifying a failure afterwards
-- meant pattern-matching Meta's English. That is fragile in a way that fails
-- silently: a reworded message stops matching, and the connection is quietly
-- bucketed as a generic sync failure instead of (say) a personal-account
-- switch. It also makes the obvious admin query impossible — you cannot count
-- failures by cause when the cause is only a sentence.
--
-- Both columns are nullable with no backfill: rows written before this keep
-- NULL and are still classified from their message text, which is why
-- describeInstagramConnection keeps its patterns as a fallback.
--
-- Nullable columns add no table rewrite and take no long lock, so this is safe
-- to apply while the API is serving.
ALTER TABLE "SocialConnection" ADD COLUMN "lastSyncErrorCode" INTEGER;
ALTER TABLE "SocialConnection" ADD COLUMN "lastSyncErrorSubcode" INTEGER;

-- Serves "group the current failures by cause", the question that prompted
-- this: counting ERROR rows per code.
CREATE INDEX "SocialConnection_status_lastSyncErrorCode_idx" ON "SocialConnection"("status", "lastSyncErrorCode");
