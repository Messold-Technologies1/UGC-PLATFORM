import { NotificationRecipientRole, OrderStatus } from '@prisma/client';
import { CREATOR_OWES_DELIVERY_STATUSES } from '../../orders/delivery-deadline.util';
import { ALWAYS_RELEVANT, defineEvents } from './define-events';
import {
  brandDisplayName,
  brandOrderUrl,
  creatorDisplayName,
  creatorOrderBriefUrl,
  creatorOrderListUrl,
  creatorOrderUrl,
  formatDate,
  formatMoney,
  loadOrder,
  omitBlank,
  toBrand,
  toCreator,
} from './order-context';

const { CREATOR, BRAND } = NotificationRecipientRole;

/**
 * Vars every order template receives, buyer- and creator-facing. The order
 * facts here are resolved centrally in `sharedOrderVars` (order-context.ts) and
 * injected by `toCreator`/`toBrand`, so declaring them here is what lets a
 * template use them and the admin picker offer them. They are brand-safe — the
 * creator's name and payout are NOT here; those live in `creatorOrderVarsSpec`
 * on creator-facing events only.
 */
const commonVars = {
  recipientName: { type: 'string', example: 'Ananya R' },
  orderId: { type: 'string', example: 'ord_8f21c4' },
  packageName: { type: 'string', example: 'Standard — 3 reels' },
  actionUrl: { type: 'url', example: '/creator/orders/ord_8f21c4' },
  // The order's creator public profile page. Available on every order event,
  // creator- and brand-facing, pointing at that order's creator.
  creatorPublicUrl: {
    type: 'url',
    example: 'https://gocollab.io/creators/ananya-r',
  },
  // Order facts always available (blank when not applicable to the order yet).
  brandName: { type: 'string', example: 'Acme Beauty' },
  agencyName: { type: 'string', example: 'Northstar Media' },
  orderStatus: { type: 'string', example: 'Accepted' },
  orderAmount: { type: 'money', example: '₹4,999.00' },
  refundAmount: { type: 'money', example: '₹4,999.00' },
  deliveredAt: { type: 'date', example: '02 Oct 2026, 1:15 pm' },
  deliveryDueAt: { type: 'date', example: '05 Oct 2026, 6:00 pm' },
  dispatchedAt: { type: 'date', example: '28 Sep 2026, 11:00 am' },
  trackingId: { type: 'string', example: 'DL1234567890' },
  courierName: { type: 'string', example: 'Delhivery' },
} as const;

/**
 * Order facts declared ONLY on creator-facing events: the creator's own name
 * and net payout. Kept off buyer-facing events so the admin variable picker
 * cannot offer them there and a brand-facing template referencing them fails
 * validation — the same guard that keeps `creatorName` off a brand's lock
 * screen. `toCreator` is the only resolver that fills them in.
 */
const creatorOrderVarsSpec = {
  creatorName: { type: 'string', example: 'Ananya R' },
  amountPayableToCreator: { type: 'money', example: '₹3,999.20' },
  daysLeftForSubmission: { type: 'number', example: '2' },
} as const;

/** The only outcome the resolve path currently emits (the no-refund path). */
const DISPUTE_CONTINUED_MESSAGE =
  'The order will continue from the stage it was in before the dispute.';

const brandNameVar = {
  brandName: { type: 'string', example: 'Acme Beauty' },
} as const;

/** The end of the grace window, for the "deadline missed" notice. */
const graceDeadlineVar = {
  graceDeadline: { type: 'date', example: '07 Oct 2026, 6:00 pm' },
} as const;

/**
 * A delivery reminder is still warranted only while the creator still owes the
 * delivery and the deadline is still ahead — so a copy delayed by an admin row
 * never nudges someone who already delivered, or arrives after the deadline it
 * was warning about (that moment is the grace notice's, not a reminder's).
 */
const creatorStillOwesBeforeDeadline = async (
  ctx: Parameters<typeof loadOrder>[0],
  id: string,
): Promise<boolean | null> => {
  const order = await ctx.prisma.order.findUnique({
    where: { id },
    select: { status: true, deliveryDueAt: true },
  });
  if (!order) return null;
  return (
    CREATOR_OWES_DELIVERY_STATUSES.includes(order.status) &&
    order.deliveryDueAt != null &&
    order.deliveryDueAt > new Date()
  );
};

/**
 * Order lifecycle events.
 *
 * One entry per template key, so the key names the recipient exactly as the
 * templates already do. Several of today's `notify*` methods mail both parties
 * from one call; those become two events, which is what lets an admin turn one
 * side off without the other.
 *
 * Every `resolve()` is a port of the corresponding notifier method, minus the
 * send. Values that used to arrive as call arguments are re-read from the row
 * instead — all of them are persisted (courier and tracking, revision notes,
 * cancellation reason, refunded-at), which is what makes resolving at send
 * time possible.
 */
export const orderEvents = defineEvents({
  // ---- brief ----

  'order-placed-for-brand': {
    label: 'Order placed — to buyer',
    description:
      'Confirms to whoever placed the order — the brand, or the agency that ' +
      'submitted the brief on its behalf — that the order and brief are in and ' +
      'the creator has been notified.',
    recipient: BRAND,
    vars: { ...commonVars },
    // Addresses the buyer via toBrand: the agency owner for an agency order,
    // the brand otherwise — i.e. whoever actually submitted the brief.
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(ctx, order, {
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        actionUrl: brandOrderUrl(ctx, order),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-brief-submitted-for-creator': {
    label: 'Brief submitted — to creator',
    description:
      'Brand submitted the creative brief; the creator must accept or reject it.',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      briefSubmittedAt: { type: 'date', example: '28 Sep 2026, 4:30 pm' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(ctx, order, {
        brandName: brandDisplayName(order),
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        briefSubmittedAt: formatDate(order.briefSubmittedAt),
        actionUrl: creatorOrderBriefUrl(ctx, order.id),
      });
    },
    // The nudge stops the moment the creator acts on the brief.
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { status: true },
      });
      // null, not false: a missing order is 'I cannot see it', which is
      // not the same answer as 'they already acted'.
      if (!order) return null;
      return order.status === OrderStatus.BRIEF_SUBMITTED;
    },
  },

  'order-brief-accepted-for-brand': {
    label: 'Brief accepted — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      deliveryDueAt: { type: 'date', example: '05 Oct 2026, 6:00 pm' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(
        ctx,
        order,
        omitBlank({
          orderId: order.id,
          deliveryDueAt: formatDate(order.deliveryDueAt),
          actionUrl: brandOrderUrl(ctx, order),
        }),
      );
    },
    // The ship-the-product prompt stops once the product is on its way.
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { status: true },
      });
      // null, not false: a missing order is 'I cannot see it', which is
      // not the same answer as 'they already acted'.
      if (!order) return null;
      return order.status === OrderStatus.BRIEF_ACCEPTED;
    },
  },

  'order-brief-rejected-for-brand': {
    label: 'Brief rejected by creator — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      rejectionNote: { type: 'string', example: 'Outside my content niche.' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          rejectionNote: order.cancellationReason ?? '',
          actionUrl: brandOrderUrl(ctx, order),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-brief-rejected-for-creator': {
    label: 'Brief rejected by creator — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      rejectionNote: { type: 'string', example: 'Outside my content niche.' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          rejectionNote: order.cancellationReason ?? '',
          brandName: brandDisplayName(order),
          actionUrl: creatorOrderUrl(ctx, order.id),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  // ---- shipping ----

  'order-product-shipped-for-creator': {
    label: 'Product shipped — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      courierName: { type: 'string', example: 'Delhivery' },
      trackingId: { type: 'string', example: 'DL1234567890' },
      dispatchedAt: { type: 'date', example: '28 Sep 2026, 11:00 am' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(
        ctx,
        order,
        omitBlank({
          brandName: brandDisplayName(order),
          orderId: order.id,
          courierName: order.courierName ?? '',
          // A dash rather than a blank, so the template can print it
          // unconditionally. The alternative is {{#if trackingId}} inside the
          // details block, and an inline conditional is what stops a body
          // opening in the visual editor — so the default belongs here, where
          // it is also the one place that knows a courier may not give one.
          trackingId: order.trackingId?.trim() || '—',
          dispatchedAt: formatDate(order.dispatchedAt),
          actionUrl: creatorOrderUrl(ctx, order.id),
        }),
      );
    },
    // Stops once the creator confirms the parcel arrived.
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { status: true },
      });
      // null, not false: a missing order is 'I cannot see it', which is
      // not the same answer as 'they already acted'.
      if (!order) return null;
      return order.status === OrderStatus.PRODUCT_SHIPPED;
    },
  },

  'order-product-received-for-brand': {
    label: 'Product received by creator — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      deliveryDueAt: { type: 'date', example: '05 Oct 2026, 6:00 pm' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(ctx, order, {
        orderId: order.id,
        deliveryDueAt: formatDate(order.deliveryDueAt),
        actionUrl: brandOrderUrl(ctx, order),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-product-received-for-creator': {
    label: 'Product received, order started — to creator',
    description:
      'Confirms to the creator that they marked the product received, so the ' +
      'order has officially started and the delivery clock is running. Ships ' +
      'with no bundled template — author one in the admin UI.',
    recipient: CREATOR,
    vars: { ...commonVars, ...creatorOrderVarsSpec },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      // brandName, deliveryDueAt and the creator-only vars are injected by
      // toCreator, so only the order-specific action link is set here.
      return toCreator(ctx, order, {
        orderId: order.id,
        packageName: order.packageNameSnapshot,
        actionUrl: creatorOrderUrl(ctx, order.id),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  // ---- revisions ----

  'order-revision-requested-for-creator': {
    label: 'Revision requested — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      revisionNumber: { type: 'number', example: '1' },
      revisionsRemaining: { type: 'number', example: '2' },
      revisionNote: { type: 'string', example: 'Please reshoot the opening.' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      // The note used to arrive as an argument; it lives on the revision row.
      const revision = await ctx.prisma.orderRevision.findFirst({
        where: { orderId: order.id },
        orderBy: { revisionNumber: 'desc' },
        select: { note: true },
      });
      return toCreator(
        ctx,
        order,
        omitBlank({
          brandName: brandDisplayName(order),
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          revisionNumber: String(order.revisionCount),
          revisionsRemaining: String(
            Math.max(0, order.maxRevisionsSnapshot - order.revisionCount),
          ),
          revisionNote: revision?.note?.trim() ?? '',
          actionUrl: creatorOrderListUrl(ctx, order.id, 'revisions'),
        }),
      );
    },
    // Stops once the creator submits the revision that was asked for.
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { status: true },
      });
      // null, not false: a missing order is 'I cannot see it', which is
      // not the same answer as 'they already acted'.
      if (!order) return null;
      return order.status === OrderStatus.REVISION_REQUESTED;
    },
  },

  'order-extra-revisions-purchased-for-creator': {
    label: 'Extra revisions purchased — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      revisionsAdded: { type: 'number', example: '2' },
      maxRevisions: { type: 'number', example: '5' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      const purchase = await ctx.prisma.orderRevisionPurchase.findFirst({
        where: { orderId: order.id },
        orderBy: { createdAt: 'desc' },
        select: { revisionsAdded: true },
      });
      return toCreator(ctx, order, {
        brandName: brandDisplayName(order),
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        revisionsAdded: String(purchase?.revisionsAdded ?? 0),
        maxRevisions: String(order.maxRevisionsSnapshot),
        actionUrl: creatorOrderListUrl(ctx, order.id, 'revisions'),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-extra-revisions-purchased-for-brand': {
    label: 'Extra revisions purchased — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      ...brandNameVar,
      revisionsAdded: { type: 'number', example: '2' },
      maxRevisions: { type: 'number', example: '5' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      const purchase = await ctx.prisma.orderRevisionPurchase.findFirst({
        where: { orderId: order.id },
        orderBy: { createdAt: 'desc' },
        select: { revisionsAdded: true },
      });
      return toBrand(ctx, order, {
        brandName: brandDisplayName(order),
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        revisionsAdded: String(purchase?.revisionsAdded ?? 0),
        maxRevisions: String(order.maxRevisionsSnapshot),
        actionUrl: brandOrderUrl(ctx, order),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  // ---- usage rights ----

  'order-extra-usage-rights-purchased-for-brand': {
    label: 'Extra usage rights purchased — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      ...brandNameVar,
      daysAdded: { type: 'number', example: '30' },
      totalUsageDays: { type: 'number', example: '60' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      const purchase = await ctx.prisma.orderUsageRightsPurchase.findFirst({
        where: { orderId: order.id },
        orderBy: { createdAt: 'desc' },
        select: { daysAdded: true },
      });
      return toBrand(ctx, order, {
        brandName: brandDisplayName(order),
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        daysAdded: String(purchase?.daysAdded ?? 0),
        // The base licence is 30 days; extras accumulate on the order.
        totalUsageDays: String(30 + order.usageRightsExtraDays),
        actionUrl: brandOrderUrl(ctx, order),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-extra-usage-rights-purchased-for-creator': {
    label: 'Extra usage rights purchased — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      daysAdded: { type: 'number', example: '30' },
      totalUsageDays: { type: 'number', example: '60' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      const purchase = await ctx.prisma.orderUsageRightsPurchase.findFirst({
        where: { orderId: order.id },
        orderBy: { createdAt: 'desc' },
        select: { daysAdded: true },
      });
      return toCreator(ctx, order, {
        brandName: brandDisplayName(order),
        creatorName: creatorDisplayName(order),
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        daysAdded: String(purchase?.daysAdded ?? 0),
        totalUsageDays: String(30 + order.usageRightsExtraDays),
        actionUrl: creatorOrderListUrl(ctx, order.id, 'completed'),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  // ---- delivery deadline reminders ----
  //
  // Emitted by OrderDeliveryReminderService, an hourly sweep that walks
  // deliveryDueAt, NOT by a population spec — a reminder nobody triggers is not
  // a reminder. The sweep keys each emit on the deadline it is warning about,
  // so the creator hears about it once and a deadline restarted by a revision
  // earns a fresh warning.

  'order-delivery-reminder-2d-for-creator': {
    label: 'Delivery due in 2 days — to creator',
    description:
      'Reminds the creator their content is due in two days, while they can ' +
      'still act on it.',
    recipient: CREATOR,
    vars: { ...commonVars, ...brandNameVar },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(ctx, order, {
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        actionUrl: creatorOrderUrl(ctx, order.id),
      });
    },
    stillRelevant: (ctx, id) => creatorStillOwesBeforeDeadline(ctx, id),
  },

  'order-delivery-reminder-1d-for-creator': {
    label: 'Delivery due tomorrow — to creator',
    description: 'Reminds the creator their content is due in one day.',
    recipient: CREATOR,
    vars: { ...commonVars, ...brandNameVar },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(ctx, order, {
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        actionUrl: creatorOrderUrl(ctx, order.id),
      });
    },
    stillRelevant: (ctx, id) => creatorStillOwesBeforeDeadline(ctx, id),
  },

  'order-delivery-due-today-for-creator': {
    label: 'Delivery due today — to creator',
    description:
      'Reminds the creator the content is due today, before the deadline falls.',
    recipient: CREATOR,
    vars: { ...commonVars, ...brandNameVar },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(ctx, order, {
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        actionUrl: creatorOrderUrl(ctx, order.id),
      });
    },
    stillRelevant: (ctx, id) => creatorStillOwesBeforeDeadline(ctx, id),
  },

  'order-delivery-overdue-grace-for-creator': {
    label: 'Delivery deadline missed, grace period started — to creator',
    description:
      'Tells the creator the delivery deadline has passed and a short grace ' +
      'period has begun, with the date it ends.',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...graceDeadlineVar,
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(ctx, order, {
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        graceDeadline: formatDate(order.deliveryGraceDeadlineAt),
        actionUrl: creatorOrderUrl(ctx, order.id),
      });
    },
    // Stops once the creator delivers (status leaves the owes-delivery set) or
    // the grace window itself runs out.
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: {
          status: true,
          deliveryDueAt: true,
          deliveryGraceDeadlineAt: true,
        },
      });
      if (!order) return null;
      // The same window `inGracePeriodWhere` counts, cut at the same instants.
      const now = new Date();
      return (
        CREATOR_OWES_DELIVERY_STATUSES.includes(order.status) &&
        order.deliveryDueAt != null &&
        order.deliveryDueAt <= now &&
        order.deliveryGraceDeadlineAt != null &&
        order.deliveryGraceDeadlineAt > now
      );
    },
  },

  'order-overdue-after-grace-for-creator': {
    label: 'Grace period over, still not delivered — to creator',
    description:
      'A firmer nudge to a creator who still has not delivered even after the ' +
      'grace period ended, while the brand has not cancelled. Fires while the ' +
      'order still owes delivery and the grace deadline is already past; stops ' +
      'the moment they deliver or the order is cancelled/disputed.',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      ...graceDeadlineVar,
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(ctx, order, {
        brandName: brandDisplayName(order),
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        graceDeadline: formatDate(order.deliveryGraceDeadlineAt),
        actionUrl: creatorOrderUrl(ctx, order.id),
      });
    },
    // Relevant only while the creator still owes delivery AND the grace
    // deadline has already passed (the in-grace window is the grace notice's).
    // Delivering, or the order being cancelled/disputed, ends it.
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { status: true, deliveryGraceDeadlineAt: true },
      });
      if (!order) return null;
      return (
        CREATOR_OWES_DELIVERY_STATUSES.includes(order.status) &&
        order.deliveryGraceDeadlineAt != null &&
        order.deliveryGraceDeadlineAt <= new Date()
      );
    },
  },

  'order-brief-no-response-for-creator': {
    label: 'Brief still awaiting your response — to creator',
    description:
      'Reminds a creator who has not yet accepted or rejected a submitted ' +
      'brief. Fires while the order sits in Brief Submitted; stops the moment ' +
      'the creator acts on the brief.',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      briefSubmittedAt: { type: 'date', example: '28 Sep 2026, 4:30 pm' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(ctx, order, {
        brandName: brandDisplayName(order),
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        briefSubmittedAt: formatDate(order.briefSubmittedAt),
        actionUrl: creatorOrderBriefUrl(ctx, order.id),
      });
    },
    // The nudge stops the moment the creator acts on the brief (status leaves
    // BRIEF_SUBMITTED).
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { status: true },
      });
      if (!order) return null;
      return order.status === OrderStatus.BRIEF_SUBMITTED;
    },
  },

  // ---- delivery and completion ----

  'order-content-delivered-for-brand': {
    label: 'Content delivered — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      deliveredAt: { type: 'date', example: '02 Oct 2026, 1:15 pm' },
      revisionNumber: { type: 'number', example: '1' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      const delivery = await ctx.prisma.orderDelivery.findFirst({
        where: { orderId: order.id },
        orderBy: { createdAt: 'desc' },
        select: { revisionNumber: true, createdAt: true },
      });
      return toBrand(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          deliveredAt: formatDate(delivery?.createdAt ?? order.deliveredAt),
          // Only set past the first delivery, matching the template's `{{#if}}`.
          revisionNumber:
            delivery && delivery.revisionNumber > 0
              ? String(delivery.revisionNumber)
              : '',
          actionUrl: brandOrderUrl(ctx, order),
        }),
      );
    },
    // A delayed copy is the nudge to review it, so it stops once the brand
    // has — by accepting, by asking for a revision, or by disputing.
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { status: true },
      });
      if (!order) return null;
      return (
        order.status === OrderStatus.DELIVERED ||
        order.status === OrderStatus.REVISION_SUBMITTED
      );
    },
  },

  /**
   * The nudge before an order closes itself. Emitted by the auto-accept sweep,
   * which already walks `autoAcceptAt` hourly — NOT by a `population` spec,
   * because those only run when an admin presses the sweep button and a
   * reminder nobody triggers is not a reminder.
   *
   * The sweep keys each emit on the deadline it is warning about, so a brand
   * hears about it once and a clock restarted by a revision earns a new nudge.
   */
  'order-auto-accept-reminder-for-brand': {
    label: 'Order approves itself soon — to brand',
    description:
      'Warns the brand that a delivered order will be approved automatically ' +
      'unless they review it. Sent once per deadline, shortly before it falls.',
    recipient: BRAND,
    vars: {
      ...commonVars,
      deliveredAt: { type: 'date', example: '10 Mar 2026, 1:15 pm' },
      autoAcceptAt: { type: 'date', example: '15 Mar 2026, 9:00 am' },
    },
    /**
     * Both dates reach WhatsApp as `{{2}}` and `{{3}}`. A nudge that cannot say
     * when the work arrived or when the window shuts is just noise — the whole
     * message is those two dates — so this is the one event worth coupling to
     * an approved template with more than the universal `{{1}}`.
     */
    whatsappBodyVars: ['deliveredAt', 'autoAcceptAt'],
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(ctx, order, {
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        deliveredAt: formatDate(order.deliveredAt),
        autoAcceptAt: formatDate(order.autoAcceptAt),
        actionUrl: brandOrderUrl(ctx, order),
      });
    },
    /**
     * Stop the moment the deadline is no longer running — the brand accepted,
     * asked for a revision, or opened a dispute, all of which clear
     * `autoAcceptAt`. Warning someone about a deadline that no longer exists
     * is worse than silence: it tells them to act on a closed order.
     */
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { autoAcceptAt: true },
      });
      // null, not false: a missing order means the worker cannot see it, which
      // is a different thing from a brand who acted.
      if (!order) return null;
      return order.autoAcceptAt !== null;
    },
  },

  'order-content-accepted-for-creator': {
    label: 'Content accepted — to creator',
    recipient: CREATOR,
    vars: { ...commonVars, ...brandNameVar, ...creatorOrderVarsSpec },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(ctx, order, {
        brandName: brandDisplayName(order),
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        actionUrl: creatorOrderUrl(ctx, order.id),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-completed-for-brand': {
    label: 'Order completed — to brand',
    recipient: BRAND,
    vars: { ...commonVars },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(ctx, order, {
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        actionUrl: brandOrderUrl(ctx, order),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-auto-accepted-for-brand': {
    label: 'Order auto-approved and completed — to brand',
    description:
      'The brand did not review the delivered content within the review ' +
      'window, so it was approved automatically and the order completed. Sent ' +
      'in place of the plain "order completed" notice for this case.',
    recipient: BRAND,
    vars: {
      ...commonVars,
      deliveredAt: { type: 'date', example: '02 Oct 2026, 1:15 pm' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(ctx, order, {
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        deliveredAt: formatDate(order.deliveredAt),
        actionUrl: brandOrderUrl(ctx, order),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  // ---- agency acting for a brand ----

  'order-placed-by-agency-for-brand': {
    label: 'Order placed by your agency — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      agencyName: { type: 'string', example: 'Northstar Media' },
    },
    /**
     * Only fires for an order a partner-linked agency placed on the brand's
     * behalf — the one case where money moved without the account owner doing
     * it. A brand placing its own order, or a legacy agency-direct order where
     * the agency IS the buyer, resolves to null and never sends.
     */
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order?.placedByAgency) return null;
      return toBrand(ctx, order, {
        agencyName: order.placedByAgency.name,
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        actionUrl: brandOrderUrl(ctx, order),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  // ---- rejection, cancellation, refund ----

  'order-rejected-for-brand': {
    label: 'Order rejected — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      resolutionNotes: { type: 'string', example: 'Refunded in full.' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          resolutionNotes: order.cancellationReason ?? '',
          actionUrl: brandOrderUrl(ctx, order),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-rejected-for-creator': {
    label: 'Order rejected — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      resolutionNotes: { type: 'string', example: 'Refunded in full.' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          resolutionNotes: order.cancellationReason ?? '',
          brandName: brandDisplayName(order),
          actionUrl: creatorOrderUrl(ctx, order.id),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-cancelled-for-brand': {
    label: 'Order cancelled by brand — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      cancellationNote: { type: 'string', example: 'Campaign postponed.' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          cancellationNote: order.cancellationReason ?? '',
          actionUrl: brandOrderUrl(ctx, order),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-cancelled-for-creator': {
    label: 'Order cancelled by brand — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...brandNameVar,
      ...creatorOrderVarsSpec,
      cancellationNote: { type: 'string', example: 'Campaign postponed.' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          cancellationNote: order.cancellationReason ?? '',
          brandName: brandDisplayName(order),
          actionUrl: creatorOrderUrl(ctx, order.id),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-cancelled-by-support-for-brand': {
    label: 'Order cancelled by support — to brand',
    description:
      'Support ended the order; neither party is named as the canceller.',
    recipient: BRAND,
    vars: {
      ...commonVars,
      cancellationNote: { type: 'string', example: 'Cancelled after review.' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          cancellationNote: order.cancellationReason ?? '',
          actionUrl: brandOrderUrl(ctx, order),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-cancelled-by-support-for-creator': {
    label: 'Order cancelled by support — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...creatorOrderVarsSpec,
      cancellationNote: { type: 'string', example: 'Cancelled after review.' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toCreator(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          cancellationNote: order.cancellationReason ?? '',
          actionUrl: creatorOrderUrl(ctx, order.id),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-refunded-for-brand': {
    label: 'Order refunded — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      refundAmount: { type: 'money', example: '₹12,500.00' },
      refundedAt: { type: 'date', example: '29 Sep 2026, 10:00 am' },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      return toBrand(ctx, order, {
        packageName: order.packageNameSnapshot,
        orderId: order.id,
        refundAmount: formatMoney(order.priceAmountSnapshot, order.currency),
        refundedAt: formatDate(order.refundedAt),
        actionUrl: brandOrderUrl(ctx, order),
      });
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  // ---- disputes ----

  'order-dispute-opened-for-brand': {
    label: 'Dispute opened — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      raisedByLabel: { type: 'string', example: 'Creator' },
      reason: {
        type: 'string',
        example: 'Deliverables do not match the brief.',
      },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      const dispute = await ctx.prisma.orderDispute.findFirst({
        where: { orderId: order.id },
        orderBy: { openedAt: 'desc' },
        select: { openedBy: true, reason: true },
      });
      return toBrand(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          raisedByLabel: dispute?.openedBy === 'BRAND' ? 'Brand' : 'Creator',
          reason: dispute?.reason?.trim() ?? '',
          actionUrl: brandOrderUrl(ctx, order),
        }),
      );
    },
    // Stops the moment the dispute is resolved either way.
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { status: true },
      });
      // null, not false: a missing order is 'I cannot see it', which is
      // not the same answer as 'they already acted'.
      if (!order) return null;
      return order.status === OrderStatus.DISPUTED;
    },
  },

  'order-dispute-opened-for-creator': {
    label: 'Dispute opened — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...creatorOrderVarsSpec,
      raisedByLabel: { type: 'string', example: 'Brand' },
      reason: {
        type: 'string',
        example: 'Deliverables do not match the brief.',
      },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      const dispute = await ctx.prisma.orderDispute.findFirst({
        where: { orderId: order.id },
        orderBy: { openedAt: 'desc' },
        select: { openedBy: true, reason: true },
      });
      return toCreator(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          raisedByLabel: dispute?.openedBy === 'BRAND' ? 'Brand' : 'Creator',
          reason: dispute?.reason?.trim() ?? '',
          actionUrl: creatorOrderUrl(ctx, order.id),
        }),
      );
    },
    // Stops the moment the dispute is resolved either way.
    stillRelevant: async (ctx, id) => {
      const order = await ctx.prisma.order.findUnique({
        where: { id },
        select: { status: true },
      });
      // null, not false: a missing order is 'I cannot see it', which is
      // not the same answer as 'they already acted'.
      if (!order) return null;
      return order.status === OrderStatus.DISPUTED;
    },
  },

  'order-dispute-resolved-for-brand': {
    label: 'Dispute resolved — to brand',
    recipient: BRAND,
    vars: {
      ...commonVars,
      outcomeMessage: {
        type: 'string',
        example:
          'The order will continue from the stage it was in before the dispute.',
      },
      resolutionNotes: {
        type: 'string',
        example: 'Both parties agreed to continue.',
      },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      const dispute = await ctx.prisma.orderDispute.findFirst({
        where: { orderId: order.id },
        orderBy: { openedAt: 'desc' },
        select: { resolutionNotes: true },
      });
      return toBrand(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          outcomeMessage: DISPUTE_CONTINUED_MESSAGE,
          resolutionNotes: dispute?.resolutionNotes?.trim() ?? '',
          actionUrl: brandOrderUrl(ctx, order),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },

  'order-dispute-resolved-for-creator': {
    label: 'Dispute resolved — to creator',
    recipient: CREATOR,
    vars: {
      ...commonVars,
      ...creatorOrderVarsSpec,
      outcomeMessage: {
        type: 'string',
        example:
          'The order will continue from the stage it was in before the dispute.',
      },
      resolutionNotes: {
        type: 'string',
        example: 'Both parties agreed to continue.',
      },
    },
    resolve: async (ctx, id) => {
      const order = await loadOrder(ctx, id);
      if (!order) return null;
      const dispute = await ctx.prisma.orderDispute.findFirst({
        where: { orderId: order.id },
        orderBy: { openedAt: 'desc' },
        select: { resolutionNotes: true },
      });
      return toCreator(
        ctx,
        order,
        omitBlank({
          packageName: order.packageNameSnapshot,
          orderId: order.id,
          outcomeMessage: DISPUTE_CONTINUED_MESSAGE,
          resolutionNotes: dispute?.resolutionNotes?.trim() ?? '',
          actionUrl: creatorOrderUrl(ctx, order.id),
        }),
      );
    },
    // A record of something that happened, so a delayed copy is still true.
    stillRelevant: ALWAYS_RELEVANT,
  },
});
