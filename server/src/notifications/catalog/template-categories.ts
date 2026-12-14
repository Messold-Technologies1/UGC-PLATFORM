import type { NotificationTemplateCategory } from '@prisma/client';
import type { NotificationVarSpec } from './define-events';

/**
 * The canonical variables each audience always provides.
 *
 * A standalone template an admin creates is not linked to an event yet, so
 * there is nothing to derive its variables from. The category the admin picks
 * when creating it stands in: it names the audience, and these are the
 * variables that audience's events always resolve. The editor offers this
 * palette and the validator allows it.
 *
 * Deliberately the SMALL, guaranteed set — the variables present on every event
 * of that kind — not the union of every optional one. A template that only ever
 * uses these stays valid whichever event of that audience it is later wired to.
 * (Admin-defined custom variables are available on top of these, everywhere.)
 */

const RECIPIENT_NAME: NotificationVarSpec = {
  type: 'string',
  example: 'Ananya R',
};
const ACTION_URL: NotificationVarSpec = {
  type: 'url',
  example: '/creator/account',
};
const CREATOR_PUBLIC_URL: NotificationVarSpec = {
  type: 'url',
  example: 'https://gocollab.io/creators/ananya-r',
};

export const CATEGORY_VARS: Record<
  NotificationTemplateCategory,
  Record<string, NotificationVarSpec>
> = {
  CREATOR: {
    recipientName: RECIPIENT_NAME,
    actionUrl: ACTION_URL,
    creatorPublicUrl: CREATOR_PUBLIC_URL,
  },
  BRAND: {
    recipientName: { type: 'string', example: 'Rohit S' },
    actionUrl: { type: 'url', example: '/brand/creators' },
  },
  AGENCY: {
    recipientName: { type: 'string', example: 'North Star' },
    actionUrl: { type: 'url', example: '/agency/creators' },
  },
  ORDER: {
    recipientName: RECIPIENT_NAME,
    orderId: { type: 'string', example: 'ord_8f21c4' },
    packageName: { type: 'string', example: 'Standard — 3 reels' },
    actionUrl: { type: 'url', example: '/creator/orders/ord_8f21c4' },
    creatorPublicUrl: CREATOR_PUBLIC_URL,
    // Order facts available on every order send.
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
    // Resolved only on creator-facing sends; blank if an order template using
    // them is wired to a buyer-facing event (never shown to a brand).
    creatorName: { type: 'string', example: 'Ananya R' },
    amountPayableToCreator: { type: 'money', example: '₹3,999.20' },
    daysLeftForSubmission: { type: 'number', example: '2' },
  },
};

/** The variable palette for a category, or none when a template has no category. */
export function categoryVars(
  category: NotificationTemplateCategory | null | undefined,
): Record<string, NotificationVarSpec> {
  return category ? CATEGORY_VARS[category] : {};
}
