-- A third way an order can reach ACCEPTED: support accepted it for a brand
-- that asked off-platform or stopped answering.
--
-- Additive, so nothing is backfilled and no existing row changes meaning:
-- every order accepted before today was genuinely accepted by the buyer or by
-- the auto-accept sweep, and still says so.
ALTER TYPE "OrderAcceptedBy" ADD VALUE IF NOT EXISTS 'ADMIN';
