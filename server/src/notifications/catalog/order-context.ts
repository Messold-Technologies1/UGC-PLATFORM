import type { Prisma } from '@prisma/client';
import {
  resolveBrandMailAddress,
  resolveBrandMailDisplayName,
} from '../../mail/brand-mail.recipient';
import type {
  EventContext,
  ResolvedRecipient,
  TemplateVars,
} from './define-events';

/**
 * Shared loading, recipient resolution and formatting for every order event.
 *
 * Ported from the private helpers on OrderMailNotifier so the migrated events
 * address exactly the same people and render exactly the same strings. The
 * difference is *when*: this runs at send time, so a reminder that fires days
 * later reflects the order as it stands then.
 */

export const orderSelect = {
  id: true,
  status: true,
  packageNameSnapshot: true,
  priceAmountSnapshot: true,
  currency: true,
  revisionCount: true,
  maxRevisionsSnapshot: true,
  usageRightsExtraDays: true,
  courierName: true,
  trackingId: true,
  dispatchedAt: true,
  deliveryDueAt: true,
  deliveredAt: true,
  autoAcceptAt: true,
  briefSubmittedAt: true,
  briefAcceptedAt: true,
  cancellationReason: true,
  cancelledAt: true,
  refundedAt: true,
  brand: {
    select: {
      id: true,
      brandName: true,
      contactEmail: true,
      contactPhone: true,
      contactFullName: true,
      userId: true,
    },
  },
  // An order has exactly one buyer: a standalone brand or an agency. Both
  // columns are nullable, so every buyer-side helper below checks the agency
  // first and falls back to the brand.
  agency: {
    select: {
      id: true,
      name: true,
      contactEmail: true,
      contactPhone: true,
      contactFullName: true,
      ownerUserId: true,
    },
  },
  /**
   * The agency that placed this on a linked brand's behalf, if any.
   *
   * Distinct from `agency` above: there the agency IS the buyer, here the
   * brand owns the order and the agency merely acted. Only the latter should
   * ever produce a "your agency did this" notice.
   */
  placedByAgency: { select: { id: true, name: true } },
  creator: {
    select: {
      id: true,
      displayName: true,
      contactEmail: true,
      // The public-profile slug, for the {{creatorPublicUrl}} variable.
      publicSlug: true,
      user: { select: { id: true, email: true, name: true, phone: true } },
    },
  },
} as const satisfies Prisma.OrderSelect;

export type OrderRow = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

export async function loadOrder(
  ctx: EventContext,
  orderId: string,
): Promise<OrderRow | null> {
  return ctx.prisma.order.findUnique({
    where: { id: orderId },
    select: orderSelect,
  });
}

/**
 * Counterparty label for creator-facing copy (`{{brandName}}`). Agency orders
 * must show the agency name — never the client brand behind it.
 */
export function brandDisplayName(order: OrderRow): string {
  if (order.agency?.name?.trim()) return order.agency.name.trim();
  if (!order.brand) return 'Brand';
  return resolveBrandMailDisplayName({
    contactFullName: order.brand.contactFullName,
    brandName: order.brand.brandName,
    fallback: 'Brand',
  });
}

export function creatorDisplayName(order: OrderRow): string {
  return (
    order.creator.displayName?.trim() ||
    order.creator.user.name?.trim() ||
    'Creator'
  );
}

/** Contact email first, account email second — matching the notifier. */
export function creatorEmail(order: OrderRow): string | null {
  return (
    order.creator.contactEmail?.trim() ||
    order.creator.user.email?.trim() ||
    null
  );
}

/** The order creator's public profile page — the {{creatorPublicUrl}} variable. */
export const orderCreatorPublicUrl = (
  ctx: EventContext,
  order: OrderRow,
): string => `${ctx.frontendBaseUrl}/creators/${order.creator.publicSlug}`;

/** Addresses the creator side of an order. */
export function toCreator(
  ctx: EventContext,
  order: OrderRow,
  vars: TemplateVars,
): ResolvedRecipient {
  return {
    userId: order.creator.user.id,
    profileType: 'creator',
    profileId: order.creator.id,
    email: creatorEmail(order),
    phone: order.creator.user.phone,
    vars: {
      recipientName: creatorDisplayName(order),
      creatorPublicUrl: orderCreatorPublicUrl(ctx, order),
      ...vars,
    },
  };
}

/**
 * Addresses the buyer side of an order.
 *
 * An agency order goes to the agency owner, gated on the agency. A brand order
 * goes through BrandAccessService rather than reading `brand.userId` directly,
 * so the two notifiers and this catalog always agree on who the brand's account
 * is — and it stays right if that rule ever grows past a single column.
 */
export async function toBrand(
  ctx: EventContext,
  order: OrderRow,
  vars: TemplateVars,
): Promise<ResolvedRecipient> {
  if (order.agency) {
    const owner = await ctx.prisma.user.findUnique({
      where: { id: order.agency.ownerUserId },
      select: { id: true, email: true, name: true, phone: true },
    });
    return {
      userId: owner?.id ?? null,
      profileType: 'agency',
      profileId: order.agency.id,
      email: resolveBrandMailAddress({
        contactEmail: order.agency.contactEmail,
        accountEmail: owner?.email,
      }),
      phone: order.agency.contactPhone?.trim() || owner?.phone?.trim() || null,
      vars: {
        recipientName: resolveBrandMailDisplayName({
          contactFullName: order.agency.contactFullName,
          brandName: order.agency.name,
          accountName: owner?.name,
        }),
        creatorPublicUrl: orderCreatorPublicUrl(ctx, order),
        ...vars,
      },
    };
  }

  // Neither buyer set: the row is unusable, so address nobody. The step service
  // skips a recipient with no address rather than sending into the void.
  if (!order.brand) {
    return {
      userId: null,
      email: null,
      phone: null,
      vars: {
        recipientName: 'Brand',
        creatorPublicUrl: orderCreatorPublicUrl(ctx, order),
        ...vars,
      },
    };
  }

  const brandUserId = await ctx.brandAccess.resolveBrandActorUserIdForProfile(
    order.brand.id,
  );
  const user = await ctx.prisma.user.findUnique({
    where: { id: brandUserId },
    select: { id: true, email: true, name: true, phone: true },
  });

  const name = resolveBrandMailDisplayName({
    contactFullName: order.brand.contactFullName,
    brandName: order.brand.brandName,
    accountName: user?.name,
  });

  return {
    userId: user?.id ?? null,
    profileType: 'brand',
    profileId: order.brand.id,
    email: resolveBrandMailAddress({
      contactEmail: order.brand.contactEmail,
      accountEmail: user?.email,
    }),
    // The brand's stated contact phone wins over the account phone.
    phone: order.brand.contactPhone?.trim() || user?.phone?.trim() || null,
    vars: {
      recipientName: name,
      creatorPublicUrl: orderCreatorPublicUrl(ctx, order),
      ...vars,
    },
  };
}

// ---- links ----

/**
 * The buyer's own order page. An agency order lives under /agency, which is the
 * only workspace its owner can open — /brand/orders/:id 404s for them.
 *
 * Takes the row rather than an id so the buyer cannot be left out by accident.
 * The legacy notifier threads `order.agency?.id` through thirteen separate call
 * sites instead, which is one place per event to forget it.
 */
export const brandOrderUrl = (ctx: EventContext, order: OrderRow): string =>
  `${ctx.frontendBaseUrl}/${order.agency ? 'agency' : 'brand'}/orders/${order.id}`;

export const creatorOrderUrl = (ctx: EventContext, orderId: string): string =>
  `${ctx.frontendBaseUrl}/creator/orders/${orderId}`;

export const creatorOrderBriefUrl = (
  ctx: EventContext,
  orderId: string,
): string => `${ctx.frontendBaseUrl}/creator/orders/${orderId}/brief`;

export function creatorOrderListUrl(
  ctx: EventContext,
  orderId: string,
  tab?: string,
): string {
  const params = new URLSearchParams({ orderId });
  if (tab) params.set('tab', tab);
  return `${ctx.frontendBaseUrl}/creator/orders?${params.toString()}`;
}

// ---- formatting ----

/** IST, matching every existing template's rendered dates. */
export function formatDate(d: Date | null | undefined): string {
  if (!d) return '';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

export function formatMoney(amount: Prisma.Decimal, currency: string): string {
  const value = Number.parseFloat(amount.toString());
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(
    value,
  );
}

/** Drops empty optional vars so a template's `{{#if}}` blocks behave as before. */
export function omitBlank(vars: TemplateVars): TemplateVars {
  const out: TemplateVars = {};
  for (const [k, v] of Object.entries(vars)) {
    if (v === null || v === undefined || v === '') continue;
    out[k] = v;
  }
  return out;
}
