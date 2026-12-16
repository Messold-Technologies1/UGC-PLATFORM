-- The option the brand picked from the cancel dialog, beside the human
-- sentence already stored in "cancellationReason".
--
-- Nullable with no default, so this adds no table rewrite and no lock: every
-- existing order keeps a NULL code, which is correct — those orders were
-- cancelled through a free-text box and there is no option to infer.
CREATE TYPE "OrderCancellationReason" AS ENUM (
  'PLACED_BY_MISTAKE',
  'CAMPAIGN_POSTPONED',
  'CREATOR_SLOW_TO_ACCEPT',
  'CREATOR_NOT_THE_RIGHT_FIT',
  'WRONG_ADD_ONS',
  'OTHER'
);

ALTER TABLE "Order" ADD COLUMN "cancellationReasonCode" "OrderCancellationReason";
