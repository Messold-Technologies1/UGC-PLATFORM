-- Audit trail for hand-made stage moves (the admin stage control).
--
-- Every other transition leaves its own timestamp on "Order" — briefAcceptedAt,
-- dispatchedAt, productReceivedAt — and those columns are the record for it.
-- This table covers the moves those columns cannot explain: a stage set by a
-- person, and the stamps that move cleared on the way.
--
-- A new table with no backfill: stage moves made before this existed were only
-- ever written to the application log, and inventing rows for them would put
-- guesses in an audit trail.

CREATE TABLE "OrderStageChange" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "fromStatus" "OrderStatus" NOT NULL,
    "toStatus" "OrderStatus" NOT NULL,
    "changedByUserId" UUID,
    "notified" BOOLEAN NOT NULL,
    "cleared" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderStageChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OrderStageChange_orderId_createdAt_idx"
    ON "OrderStageChange"("orderId", "createdAt");

-- "which orders did this admin touch, and when" — the question an audit trail
-- is read with when the order is not the starting point.
CREATE INDEX "OrderStageChange_changedByUserId_createdAt_idx"
    ON "OrderStageChange"("changedByUserId", "createdAt");

ALTER TABLE "OrderStageChange"
    ADD CONSTRAINT "OrderStageChange_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- SET NULL, not CASCADE: deleting a user must not delete the record of what
-- they did to somebody else's order.
ALTER TABLE "OrderStageChange"
    ADD CONSTRAINT "OrderStageChange_changedByUserId_fkey"
    FOREIGN KEY ("changedByUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
