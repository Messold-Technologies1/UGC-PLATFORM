import { NotificationRecipientRole, type Prisma } from '@prisma/client';
import {
  resolveBrandMailAddress,
  resolveBrandMailDisplayName,
} from '../../mail/brand-mail.recipient';
import {
  ALWAYS_RELEVANT,
  defineEvents,
  type EventContext,
  type ResolvedRecipient,
} from './define-events';

/**
 * Agency lifecycle / re-engagement events.
 *
 * These mirror the brand drips in profile.events.ts, one-to-one, for the
 * agency buyer: welcome, "saved creators but never ordered", "signed up but
 * never ordered", a 30-day win-back and a 180-day retention push.
 *
 * "The agency placed an order" always means an order the agency OWNS —
 * `Order.agencyId = <agency>`, a pure-agency purchase. Orders an agency places
 * on a linked brand's behalf are owned by the brand (`placedByAgencyId` is
 * attribution only), so they never count here, which is exactly right: those
 * are the brand's activity, not the agency's.
 *
 * There is no AGENCY recipient role, so every event uses BRAND — the same
 * convention agency-link.events.ts follows. The real gate is `profileType:
 * 'agency'`, which routes the opt-in check to the Agency's own preference
 * columns.
 */

const { BRAND } = NotificationRecipientRole;

const agencySelect = {
  id: true,
  name: true,
  contactFullName: true,
  contactEmail: true,
  contactPhone: true,
  ownerUserId: true,
} as const satisfies Prisma.AgencySelect;

async function loadAgency(ctx: EventContext, id: string) {
  return ctx.prisma.agency.findUnique({ where: { id }, select: agencySelect });
}

type AgencyRow = NonNullable<Awaited<ReturnType<typeof loadAgency>>>;

/** Addresses the agency through its owner account for email/phone fallback. */
async function toAgencyRecipient(
  ctx: EventContext,
  agency: AgencyRow,
  vars: Record<string, string | number | boolean | null>,
): Promise<ResolvedRecipient> {
  const owner = await ctx.prisma.user.findUnique({
    where: { id: agency.ownerUserId },
    select: { id: true, email: true, name: true, phone: true },
  });

  return {
    userId: agency.ownerUserId,
    profileType: 'agency',
    profileId: agency.id,
    email: resolveBrandMailAddress({
      contactEmail: agency.contactEmail,
      accountEmail: owner?.email,
    }),
    phone: agency.contactPhone?.trim() || owner?.phone?.trim() || null,
    vars: {
      recipientName: resolveBrandMailDisplayName({
        contactFullName: agency.contactFullName,
        brandName: agency.name,
        accountName: owner?.name,
        fallback: 'there',
      }),
      ...vars,
    },
  };
}

/** Paid orders the agency owns outright (pure-agency purchases). */
function countPaidAgencyOrders(ctx: EventContext, id: string): Promise<number> {
  return ctx.prisma.order.count({
    where: { agencyId: id, paidAt: { not: null } },
  });
}

/** Creators the agency has saved to any of its own shortlists. */
function countAgencySavedCreators(
  ctx: EventContext,
  id: string,
): Promise<number> {
  return ctx.prisma.brandWishlistCreator.count({
    where: { wishlist: { agencyId: id } },
  });
}

export const agencyEvents = defineEvents({
  'agency-welcome': {
    label: 'Agency welcome',
    description:
      'Greets a newly registered agency and points them to finish their profile. Sent once, when the agency profile is created.',
    recipient: BRAND,
    vars: {
      recipientName: { type: 'string', example: 'North Star' },
      actionUrl: { type: 'url', example: '/agency/settings/profile' },
    },
    resolve: async (ctx, id) => {
      const a = await loadAgency(ctx, id);
      if (!a) return null;
      return toAgencyRecipient(ctx, a, {
        actionUrl: `${ctx.frontendBaseUrl}/agency/settings/profile`,
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'agency-wishlist-no-order': {
    label: 'Agency saved creators but never ordered',
    description:
      'Nudges an agency that has shortlisted creators but has not placed a paid order yet. Fired when the agency first saves a creator, and swept across every agency in that state; stops the moment they pay for an order or empty their shortlist.',
    recipient: BRAND,
    vars: {
      recipientName: { type: 'string', example: 'North Star' },
      actionUrl: { type: 'url', example: '/agency/wishlists' },
    },
    resolve: async (ctx, id) => {
      const a = await loadAgency(ctx, id);
      if (!a) return null;
      return toAgencyRecipient(ctx, a, {
        actionUrl: `${ctx.frontendBaseUrl}/agency/wishlists`,
      });
    },

    /**
     * Stop the moment the agency pays for an order. An abandoned, unpaid order
     * is NOT engagement, so paidAt — not merely a row — is the exit. An agency
     * that emptied its shortlist has nothing to be nudged about either, so that
     * ends it too. null, not false, when the agency is gone.
     */
    stillRelevant: async (ctx, id) => {
      const a = await ctx.prisma.agency.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!a) return null;

      if ((await countPaidAgencyOrders(ctx, id)) > 0) return false;
      return (await countAgencySavedCreators(ctx, id)) > 0;
    },

    /**
     * Enrols every agency that has saved a creator and not yet paid for an
     * order, with no time window so the whole backlog is reached. Turning the
     * drip on enrols existing agencies from that moment — stage 1 a day out —
     * rather than catching them up to a stage measured from an old save.
     */
    population: {
      cron: '0 11 * * *',
      page: async (ctx, cursor, take) => {
        const rows = await ctx.prisma.agency.findMany({
          where: {
            orders: { none: { paidAt: { not: null } } },
            wishlists: { some: { creators: { some: {} } } },
          },
          // Keyset, not OFFSET: offset paging degrades quadratically, and on
          // Neon that is real money.
          orderBy: { id: 'asc' },
          take,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: { id: true },
        });
        return rows.map((r) => ({ id: r.id }));
      },
    },
  },

  'agency-never-ordered': {
    label: 'Agency signed up but never ordered',
    description:
      "Re-engages an agency that registered but has never placed a paid order AND has shortlisted no creators — the 'cold' agencies. An agency that saves a creator moves to the wishlist nudge instead, so the two never overlap. Clocked from signup; stops once the agency pays for an order.",
    recipient: BRAND,
    vars: {
      recipientName: { type: 'string', example: 'North Star' },
      actionUrl: { type: 'url', example: '/agency/creators' },
    },
    resolve: async (ctx, id) => {
      const a = await loadAgency(ctx, id);
      if (!a) return null;
      return toAgencyRecipient(ctx, a, {
        actionUrl: `${ctx.frontendBaseUrl}/agency/creators`,
      });
    },

    /**
     * Stops once the agency pays for an order (abandoned, unpaid orders do not
     * count), OR once they save a creator — a shortlist means they are warm,
     * and the wishlist drip takes over so the two never both fire. null, not
     * false, when the agency is gone.
     */
    stillRelevant: async (ctx, id) => {
      const a = await ctx.prisma.agency.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!a) return null;

      if ((await countPaidAgencyOrders(ctx, id)) > 0) return false;
      return (await countAgencySavedCreators(ctx, id)) === 0;
    },

    /**
     * Enrols every agency that registered, never paid for an order and has
     * saved no creators. Turning the drip on enrols existing agencies from that
     * moment rather than from an old signup date.
     */
    population: {
      cron: '0 12 * * *',
      page: async (ctx, cursor, take) => {
        const rows = await ctx.prisma.agency.findMany({
          where: {
            orders: { none: { paidAt: { not: null } } },
            // No creator saved to any shortlist — a saved creator makes the
            // agency 'warm', and the wishlist drip owns those.
            wishlists: { none: { creators: { some: {} } } },
          },
          orderBy: { id: 'asc' },
          take,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: { id: true },
        });
        return rows.map((r) => ({ id: r.id }));
      },
    },
  },

  'agency-no-recent-order': {
    label: 'Agency has not ordered in 30 days',
    description:
      'Wins back an agency that has paid for an order before but not in the last 30 days. Fired off each paid order: 30 days later, if the agency still has not ordered again, the drip runs, and it stops the moment they do. Keyed per order, so an agency that comes back and lapses again is won back again. No backfill — it reaches agencies through their own order history.',
    recipient: BRAND,
    vars: {
      recipientName: { type: 'string', example: 'North Star' },
      actionUrl: { type: 'url', example: '/agency/creators' },
    },
    resolve: async (ctx, id) => {
      const a = await loadAgency(ctx, id);
      if (!a) return null;
      return toAgencyRecipient(ctx, a, {
        actionUrl: `${ctx.frontendBaseUrl}/agency/creators`,
      });
    },

    /**
     * Anchored at a paid order with +30d/+37d/+45d stages, so each stage asks:
     * has the agency paid for anything in the last 30 days? If yes they are
     * back — stop. If no they are still lapsed — send. The triggering order is
     * always older than 30 days by the time stage 1 fires, so it never counts
     * as "recent". null when the agency is gone.
     */
    stillRelevant: async (ctx, id) => {
      const a = await ctx.prisma.agency.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!a) return null;

      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const recentPaid = await ctx.prisma.order.count({
        where: { agencyId: id, paidAt: { gt: thirtyDaysAgo } },
      });
      if (recentPaid > 0) return false; // ordered again — no longer lapsed

      // Defensive: an agency that has never paid for anything is the
      // never-ordered event's target, not this win-back.
      return (await countPaidAgencyOrders(ctx, id)) > 0;
    },
  },

  'agency-inactive-180d': {
    label: 'Agency inactive 180 days (retention)',
    description:
      'A retention push for an agency that has ordered at least once but has gone quiet — no paid order in the last 180 days. Swept across every such agency and enrolled forward from the moment the backfill runs; stops the moment they order again.',
    recipient: BRAND,
    vars: {
      recipientName: { type: 'string', example: 'North Star' },
      actionUrl: { type: 'url', example: '/agency/creators' },
    },
    resolve: async (ctx, id) => {
      const a = await loadAgency(ctx, id);
      if (!a) return null;
      return toAgencyRecipient(ctx, a, {
        actionUrl: `${ctx.frontendBaseUrl}/agency/creators`,
      });
    },

    /**
     * Relevant only while the agency has ordered before AND has not ordered in
     * the last 180 days. A fresh order inside that window means they are active
     * again — stop. null when the agency is gone.
     */
    stillRelevant: async (ctx, id) => {
      const a = await ctx.prisma.agency.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!a) return null;

      const since = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
      const recentPaid = await ctx.prisma.order.count({
        where: { agencyId: id, paidAt: { gt: since } },
      });
      if (recentPaid > 0) return false; // active again

      return (await countPaidAgencyOrders(ctx, id)) > 0;
    },

    /**
     * Enrols every agency that has paid for an order at least once but not in
     * the last 180 days. Enrolled forward from the backfill moment, so a
     * long-lapsed agency starts the retention drip afresh rather than being
     * caught up.
     */
    population: {
      cron: '0 13 * * *',
      page: async (ctx, cursor, take) => {
        const since = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
        const rows = await ctx.prisma.agency.findMany({
          where: {
            // Has paid for something, but nothing in the last 180 days.
            orders: {
              some: { paidAt: { not: null } },
              none: { paidAt: { gt: since } },
            },
          },
          orderBy: { id: 'asc' },
          take,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: { id: true },
        });
        return rows.map((r) => ({ id: r.id }));
      },
    },
  },
});
