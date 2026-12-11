import api from "@/lib/api";
import { ENDPOINTS } from "@/lib/endpoints";
import { getMetaBrowserIds } from "@/lib/meta-pixel";
import { getUtmAttribution } from "@/lib/attribution";

export type CreateCheckoutPayload = {
  creatorId: string;
  packageId: string;
  addOnIds?: string[];
  /** Optional discount coupon code applied to this checkout. */
  couponCode?: string;
  /** Apply the brand's store credit ("Credits") toward this order. */
  useCredits?: boolean;
  /**
   * Identifies one checkout ATTEMPT. Resending the same key reuses that
   * attempt's draft order (so a double-click doesn't create a second one);
   * a new key creates a separate order, which is how a brand places two
   * orders with the same creator for two different briefs.
   */
  checkoutSessionKey?: string;
};

export type CheckoutSession = {
  orderId: string;
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
  razorpayKeyId: string;
  packageAmountPaise?: number;
  addOnsAmountPaise?: number;
  addOnsCount?: number;
  /** Pre-discount total (package + add-ons) in paise. */
  grossAmountPaise?: number;
  /** Coupon discount applied to the charge, in paise (0 when no coupon). */
  discountAmountPaise?: number;
  /** Applied coupon code, when a coupon reduced the charge. */
  couponCode?: string;
  /**
   * True when the net is ₹0 (e.g. a 100% coupon): the order is already placed
   * and no Razorpay payment is needed. The client skips the gateway.
   */
  free?: boolean;
  /** Store credit ("Credits") applied to this order, in paise (0 when none). */
  creditsAppliedPaise?: number;
  /**
   * True when store credit fully covered the order: it is already placed and
   * paid, no Razorpay payment is needed. The client skips the gateway.
   */
  paidFromCredits?: boolean;
};

export async function createCheckout(
  payload: CreateCheckoutPayload,
): Promise<CheckoutSession> {
  // _fbp/_fbc are readable only here, in the buyer's browser. The order stores
  // them so the Purchase conversion — fired server-side from a webhook, long
  // after this request — still attributes to the ad that brought them.
  const { fbp, fbc } = getMetaBrowserIds();
  // Campaign attribution captured on landing — stored on the order so the admin
  // can see what drove it (a notification message, an ad, a social post).
  const utm = getUtmAttribution();
  const { data } = await api.post<CheckoutSession>(ENDPOINTS.ORDERS.CHECKOUT, {
    ...payload,
    ...(fbp ? { metaFbp: fbp } : {}),
    ...(fbc ? { metaFbc: fbc } : {}),
    ...(utm.utmSource ? { utmSource: utm.utmSource } : {}),
    ...(utm.utmMedium ? { utmMedium: utm.utmMedium } : {}),
    ...(utm.utmCampaign ? { utmCampaign: utm.utmCampaign } : {}),
  });
  return data;
}
