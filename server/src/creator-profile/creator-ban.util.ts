import { OrderStatus, Prisma } from '@prisma/client';

/**
 * Admin creator ban.
 *
 * A ban is a WINDOW IN TIME, not a state change. `bannedUntil` in the future
 * means the creator is banned right now; nothing else on the profile is
 * touched. That is what makes the ban self-expiring: there is no job to run at
 * midnight, no flag to flip back, and no "previous stage" to remember, because
 * the stage was never changed. A creator who was Listed is Listed again the
 * moment the timestamp passes; one who was Pending is Pending again.
 *
 * Every query that decides whether the world can see a creator therefore
 * carries one of the two predicates below, rather than reading a boolean.
 */

/** Creators whose ban is currently in force. */
export function bannedCreatorWhere(
  now: Date = new Date(),
): Prisma.CreatorProfileWhereInput {
  return { bannedUntil: { gt: now } };
}

/**
 * Creators who are NOT banned right now: never banned, or banned and served
 * it. Written as an OR rather than `NOT bannedUntil > now` because Prisma's
 * NOT over a nullable column does not match NULL rows.
 */
export function notBannedCreatorWhere(
  now: Date = new Date(),
): Prisma.CreatorProfileWhereInput {
  return { OR: [{ bannedUntil: null }, { bannedUntil: { lte: now } }] };
}

/** AND the not-banned predicate onto an existing `where`. */
export function excludeBannedCreators(
  base: Prisma.CreatorProfileWhereInput,
  now: Date = new Date(),
): Prisma.CreatorProfileWhereInput {
  return { AND: [base, notBannedCreatorWhere(now)] };
}

/** Is this profile banned as of `now`? */
export function isCreatorBanned(
  profile: { bannedUntil?: Date | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  const until = profile?.bannedUntil;
  return until != null && until.getTime() > now.getTime();
}

/** Longest ban an admin can apply in one go. */
export const MAX_CREATOR_BAN_DAYS = 365;

/**
 * Order states that no longer need the creator: the money is settled or the
 * order never happened. Everything else is work in flight and blocks a ban,
 * so that banning someone can never strand a brand mid-order.
 *
 * ACCEPTED counts as finished because the brand has signed the work off — the
 * only thing left is the payout, which admin runs itself and which a ban does
 * not touch.
 */
export const BAN_SAFE_ORDER_STATUSES: readonly OrderStatus[] = [
  OrderStatus.ACCEPTED,
  OrderStatus.CREATOR_PAYMENT_DONE,
  OrderStatus.REJECTED,
  OrderStatus.REFUNDED,
  OrderStatus.CANCELLED_CREDITED,
  OrderStatus.PAYMENT_EXPIRED,
] as const;

/** The orders that stand between a creator and a ban. */
export function banBlockingOrdersWhere(
  creatorId: string,
): Prisma.OrderWhereInput {
  return {
    creatorId,
    status: { notIn: [...BAN_SAFE_ORDER_STATUSES] },
  };
}
