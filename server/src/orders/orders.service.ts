import * as Sentry from '@sentry/nestjs';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  RoleName,
  OrderStatus,
  OrderDisputeStatus,
  OrderDisputeOpenedBy,
  OrderAcceptedBy,
  OrderCancellationReason,
} from '@prisma/client';
import type { CreatorAddOn } from '@prisma/client';
import {
  buildCancellationReasonText,
  cancellationReasonRequiresNote,
} from './order-cancellation-reasons';
import type { AdminOrdersListResponseDto } from './dto/admin-orders-list-response.dto';
import type { AdminAttributionSummaryDto } from './dto/admin-attribution-summary.dto';
import type { AdminOrderListItemDto } from './dto/admin-order-list-item.dto';
import type { OrderActionActorDto } from './dto/order-action-actor.dto';
import type { BrandOrdersListResponseDto } from './dto/brand-orders-list-response.dto';
import type { BrandOrderListItemDto } from './dto/brand-order-list-item.dto';
import type { CreatorOrdersListResponseDto } from './dto/creator-orders-list-response.dto';
import type { CreatorOrderListItemDto } from './dto/creator-order-list-item.dto';
import type { AcceptBriefResponseDto } from './dto/accept-brief-response.dto';
import type { MarkProductReceivedResponseDto } from './dto/mark-product-received-response.dto';
import type { AdminOrderStageResponseDto } from './dto/admin-order-stage-response.dto';
import {
  ADMIN_STAGE_CHANGE_ALLOWED_FROM,
  stageChangeBlockedReason,
  type AdminSettableOrderStage,
} from './admin-order-stage.util';
import type { OrderBriefResponseDto } from './dto/order-brief-response.dto';
import type { OrderListSummaryDto } from './dto/order-list-summary.dto';
import type { AdminOrderDetailsResponseDto } from './dto/admin-order-details-response.dto';
import type { BrandOrderDetailsResponseDto } from './dto/brand-order-details-response.dto';
import type { CreatorOrderDetailsResponseDto } from './dto/creator-order-details-response.dto';
import type { OrderDetailsPublicDto } from './dto/order-details-public.dto';
import type { OrderDetailsAdminDto } from './dto/order-details-admin.dto';
import {
  computeOrderPricingLedger,
  PLATFORM_FEE_RATE,
} from './order-pricing-ledger.util';
import { resolveOrderCompletionCreditPaise } from './order-completion-credit.util';
import {
  MetaCapiService,
  purchaseEventId,
  splitFullName,
} from '../meta-capi/meta-capi.service';
import type { PresignDeliveryUploadDto } from './dto/presign-delivery-upload.dto';
import type {
  AbortDeliveryMultipartUploadDto,
  CompleteDeliveryMultipartUploadDto,
  CompleteDeliveryMultipartUploadResponseDto,
  CreateDeliveryMultipartUploadDto,
  CreateDeliveryMultipartUploadResponseDto,
  SignDeliveryMultipartPartDto,
  SignDeliveryMultipartPartResponseDto,
} from './dto/multipart-delivery-upload.dto';
import type { PresignDeliveryUploadResponseDto } from './dto/presign-delivery-upload-response.dto';
import type {
  SubmitDeliveryDto,
  SubmitDeliveryResponseDto,
} from './dto/submit-delivery.dto';
import {
  computeAutoAcceptAt,
  computeDeliveryDeadlines,
  computeRevisionDeadlines,
  dueTodayWhere,
  inGracePeriodWhere,
  isOverdueWhere,
  awaitingProductShipmentWhere,
  resolveAutoAcceptDays,
} from './delivery-deadline.util';
import { buildAdminOrdersSearchWhere } from './admin-orders-search.util';
import { mapUnavailabilityToPublicAvailability } from '../creator-profile/creator-unavailability.util';
import { ON_LOCATION_SHOOT_OPTION_SLUG } from '../creator-profile/on-location-shoot.util';
import { isCreatorBanned } from '../creator-profile/creator-ban.util';
import type { OrderDeliveriesResponseDto } from './dto/order-deliveries-response.dto';
import type { OrderDeliveryItemDto } from './dto/order-delivery-item.dto';
import type { OrderDeliveryAssetDto } from './dto/order-delivery-asset.dto';
import type {
  CreatorDeliveriesResponseDto,
  CreatorDeliveryItemDto,
} from './dto/creator-deliveries-response.dto';
import type {
  OrderRevisionsResponseDto,
  OrderRevisionItemDto,
} from './dto/order-revisions-response.dto';
import { BrandAccessService } from '../brand-access/brand-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { RazorpayService } from '../razorpay/razorpay.service';
import { NotificationEventsService } from '../notifications/dispatch/notification-events.service';
import { OrderRealtimeNotifier } from '../realtime/order-realtime.notifier';
import { StorageService } from '../storage/storage.service';
import { WatermarkQueueService } from '../jobs/watermark-queue.service';
import { OrderPortfolioSyncService } from '../creator-portfolio/order-portfolio-sync.service';
import { withOrderInboxActivityOnUpdate } from '../order-chat/order-chat-order-snapshot';
import { CouponsService } from '../coupons/coupons.service';
import { WalletService } from '../wallet/wallet.service';

/**
 * Normalize the Meta attribution cookies a checkout carries into order write
 * data. Blank or absent becomes null — an ad-blocked browser has no cookies to
 * send, and a null is honest about that where an empty string is not.
 */
function metaAttributionWriteData(source: {
  metaFbp?: string | null;
  metaFbc?: string | null;
}): { metaFbp: string | null; metaFbc: string | null } {
  return {
    metaFbp: source.metaFbp?.trim() || null,
    metaFbc: source.metaFbc?.trim() || null,
  };
}

/**
 * Normalize the campaign (UTM) attribution a checkout carries into order write
 * data. Blank or absent becomes null, the same as the Meta cookies above.
 */
function utmAttributionWriteData(source: {
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
}): {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
} {
  return {
    utmSource: source.utmSource?.trim() || null,
    utmMedium: source.utmMedium?.trim() || null,
    utmCampaign: source.utmCampaign?.trim() || null,
  };
}

/**
 * Nested `BrandProfile` fields for order API brand snapshots.
 * Cast so Prisma accepts the select object even if generated types lag (run `npx prisma generate` in `server/` after schema changes).
 */
const orderBrandSnapshotSelect = {
  id: true,
  brandName: true,
  logoUrl: true,
} as Prisma.BrandProfileSelect;

const adminOrderBrandSnapshotSelect = {
  id: true,
  brandName: true,
  logoUrl: true,
  contactFullName: true,
  contactEmail: true,
  user: { select: { name: true, email: true } },
} as Prisma.BrandProfileSelect;

/**
 * Enough of the acting user to render "who accepted/cancelled" in admin views:
 * a display name and their roles (to resolve ADMIN = support vs the party
 * themselves). Admin-only — never selected into brand/creator responses.
 */
const orderActionActorSelect = {
  name: true,
  email: true,
  primaryRole: { select: { name: true } },
  userRoles: { select: { role: { select: { name: true } } } },
} as const;

/**
 * The brand must not see the creator's real identity anywhere in the order
 * flow. Both brand-facing order snapshots (details + list) expose this generic
 * label in place of the creator's displayName, so the real name is never sent
 * to the brand's browser. Admin and creator views are unaffected.
 */
const BRAND_HIDDEN_CREATOR_NAME = 'Creator';

type OrderBrandSnapshotDto = {
  id: string;
  brandName: string | null;
  logoUrl: string | null;
  contactFullName?: string | null;
  contactEmail?: string | null;
  /** Present when the order was placed by an agency. */
  agencyName?: string | null;
  agencyLogoUrl?: string | null;
  /** Client brand name from the attached brief (agency orders). */
  clientBrandName?: string | null;
  /**
   * The agency running this brand's account, when one placed the order.
   *
   * Deliberately separate from `agencyName`, which means the agency IS the
   * buyer. Here the brand owns the order and the agency merely acted, so
   * merging the two would make a brand-owned order read as agency-owned.
   */
  placedByAgencyName?: string | null;
};

function toOrderBrandSnapshotDto(
  brand: unknown,
  extras?: {
    agencyName?: string | null;
    agencyLogoUrl?: string | null;
    clientBrandName?: string | null;
    placedByAgencyName?: string | null;
  },
): OrderBrandSnapshotDto {
  const b = (brand ?? {}) as OrderBrandSnapshotDto;
  const clientBrandName = extras?.clientBrandName?.trim() || null;
  const agencyName = extras?.agencyName?.trim() || null;
  return {
    id: b.id ?? '',
    // For agency orders, brandName is the client brand the creator is shooting for.
    // For standalone brands, brandName is the brand profile name.
    brandName: clientBrandName || b.brandName || agencyName || null,
    logoUrl: extras?.agencyLogoUrl ?? b.logoUrl ?? null,
    agencyName,
    agencyLogoUrl: extras?.agencyLogoUrl ?? null,
    clientBrandName,
    placedByAgencyName: extras?.placedByAgencyName?.trim() || null,
  };
}

/** What `adminOrderBrandSnapshotSelect` returns for a brand-placed order. */
type AdminOrderBrandSnapshot = {
  id: string;
  brandName?: string | null;
  logoUrl?: string | null;
  contactFullName?: string | null;
  contactEmail?: string | null;
  user?: { name?: string | null; email?: string | null } | null;
};

function toAgencyOrderSnapshotDto(params: {
  agency: {
    id: string;
    name: string;
    logoUrl: string | null;
  };
  clientBrandName?: string | null;
}): OrderBrandSnapshotDto {
  const clientBrandName = params.clientBrandName?.trim() || null;
  return {
    id: params.agency.id,
    brandName: clientBrandName || params.agency.name,
    logoUrl: params.agency.logoUrl,
    agencyName: params.agency.name,
    agencyLogoUrl: params.agency.logoUrl,
    clientBrandName,
  };
}

/**
 * Admin view of the brand that placed an order.
 *
 * Takes a non-null brand on purpose. `Order.brandId` is null for every
 * agency-placed order, and the previous `unknown` parameter plus a cast
 * asserted that away — so an agency order reached this function as `null` and
 * threw on the first property read. Callers must branch on the buyer first;
 * the compiler now holds them to it.
 */
function toAdminOrderBrandSnapshotDto(
  brand: AdminOrderBrandSnapshot,
): OrderBrandSnapshotDto {
  const contactFullName =
    brand.contactFullName?.trim() || brand.user?.name?.trim() || null;
  const contactEmail =
    brand.contactEmail?.trim() || brand.user?.email?.trim() || null;
  return {
    id: brand.id,
    brandName: brand.brandName ?? null,
    logoUrl: brand.logoUrl ?? null,
    contactFullName,
    contactEmail,
  };
}

function toPaise(amount: Prisma.Decimal): number {
  // priceAmount has 2 decimals; paise = * 100
  const n = Number.parseFloat(amount.toString());
  return Math.round(n * 100);
}

/** Revisions granted per "Revision" add-on — one at initial checkout and one per
 *  paid mid-order top-up purchase. */
export const REVISIONS_PER_ADDON = 1;
/** Base revisions every package includes, regardless of add-ons (fixed). */
export const BASE_INCLUDED_REVISIONS = 2;
/**
 * Catalog slug whose creator-set price is used as the unit price for buying
 * extra revisions on an order. `CreatorAddOn` has no slug column, so we resolve
 * this option's name and match the creator's row by name.
 */
const EXTRA_REVISION_OPTION_SLUG = 'extra_revision';

/** Usage-rights days granted per paid "extra usage rights" block. */
export const USAGE_RIGHTS_DAYS_PER_ADDON = 30;
/** Base content usage-rights window every order includes (descriptive text today). */
export const BASE_USAGE_RIGHTS_DAYS = 30;
/**
 * Catalog slug whose creator-set price is the unit price for buying extra
 * usage-rights time on a completed order. Resolved by name like the revision
 * add-on (`CreatorAddOn` has no slug column).
 */
const EXTRA_USAGE_RIGHTS_OPTION_SLUG = 'paid_ads_usage_30_days';

/**
 * Catalog slug for the creator's optional "Travel within City" add-on.
 * Shared with the browse card, which advertises the same thing — see
 * on-location-shoot.util.
 */

/**
 * Shoot locations that put the creator on the road. A brief asking for one of
 * these needs the travel add-on on the order — see assertTravelAddOnSatisfied.
 */
const TRAVEL_REQUIRING_SHOOT_LOCATIONS = new Set([
  'OUTDOOR_PUBLIC_LOCATION',
  'BRAND_SELECTED_LOCATION',
]);

/**
 * Razorpay rejects charges below ₹1. When store credit covers all but a tiny
 * remainder, credit absorbs that remainder so the Razorpay charge is either ₹0
 * (fully credit-paid) or at least ₹1. Mirrors coupons' MIN_NET_PAISE.
 */
const RAZORPAY_MIN_CHARGE_PAISE = 100;

/**
 * Stages an admin can force-cancel from. Everything an order can still be
 * doing, which is "any stage" in the sense that matters — the five left out are
 * the ones where there is nothing left to cancel:
 *
 * - REJECTED / REFUNDED / CANCELLED_CREDITED / PAYMENT_EXPIRED are already
 *   terminal.
 * - CREATOR_PAYMENT_DONE has paid the creator, so crediting the brand the full
 *   amount would be a platform loss rather than a cancellation.
 *
 * ACCEPTED is deliberately IN: the brand has signed the work off but the payout
 * has not run, so there is still money on the platform to give back and the
 * call is admin's to make.
 */
const ADMIN_FORCE_CANCELLABLE_STATUSES = [
  OrderStatus.PENDING_PAYMENT,
  OrderStatus.BRIEF_SUBMISSION_PENDING,
  OrderStatus.BRIEF_SUBMITTED,
  OrderStatus.BRIEF_ACCEPTED,
  OrderStatus.PRODUCT_SHIPPED,
  OrderStatus.PRODUCT_RECEIVED,
  OrderStatus.DELIVERED,
  OrderStatus.REVISION_REQUESTED,
  OrderStatus.REVISION_SUBMITTED,
  OrderStatus.DISPUTED,
  OrderStatus.ACCEPTED,
] as const;

/**
 * Everything an acceptance needs to read, whoever triggers it: ownership for
 * the brand path, the preconditions, the figures the completion credit is sized
 * from, and `lastChatMessageId` so the inbox bump survives the conditional
 * write. Shared so the manual and automatic paths cannot drift apart.
 */
const ACCEPTANCE_SELECT = {
  id: true,
  brandId: true,
  agencyId: true,
  status: true,
  acceptedAt: true,
  autoAcceptAt: true,
  expectedAmountPaise: true,
  isFreeOrder: true,
  lastChatMessageId: true,
} as const;

type AcceptanceCandidate = Prisma.OrderGetPayload<{
  select: typeof ACCEPTANCE_SELECT;
}>;

/**
 * Written on drafts replaced within a single checkout attempt (the brand
 * changed package mid-checkout, or retried). These reach the REJECTED terminal
 * state without ever being charged, so the note states the money implication
 * outright — an admin reviewing the refund queue must not mistake a replaced
 * draft for a cancelled purchase.
 */
const SUPERSEDED_CHECKOUT_REASON =
  'Duplicate checkout — replaced during the same checkout attempt. ' +
  'The brand was never charged for this order; no refund or credit is due.';

/**
 * Written when a partial-credit checkout fails at the gateway. The reserved
 * store credit is returned to the wallet before the draft is closed, so the
 * brand is already whole.
 */
const PAYMENT_FAILED_CREDIT_RETURNED_REASON =
  'Payment failed at the gateway — the reserved store credit was returned to ' +
  'the brand wallet and this checkout was closed. The brand was never ' +
  'charged; no refund is due.';

/**
 * The third way an order ends: an admin resolving a dispute in the brand's
 * favour (adminRejectOrder). It credits the brand and closes the order just
 * like a cancellation, but nobody cancelled it — the money moved on a ruling,
 * so `cancelledOnBehalfOf` is deliberately left unset.
 *
 * Matched by the resolved dispute rather than by the missing side alone. A
 * dispute resolved the other way restores the order, and the brand can then
 * cancel it normally, which DOES record a side — so pairing the two clauses
 * keeps this disjoint from the BRAND and CREATOR filters however an order
 * got here.
 */
const DISPUTE_TERMINATION_WHERE = {
  cancelledOnBehalfOf: null,
  disputes: { some: { status: 'RESOLVED_REFUNDED' } },
} as const satisfies Prisma.OrderWhereInput;

/**
 * Order states a late `payment.captured` may be credited out of: ones the
 * brand never paid for, closed by us. Everything else either already holds the
 * brand's money (so crediting would double-pay) or is a live order.
 */
const LATE_CAPTURE_CREDITABLE_STATUSES: readonly string[] = [
  'PAYMENT_EXPIRED',
  'REJECTED',
];

// ─── Razorpay-driven refund flow (disabled — kept for reference) ──────────
// Refunds are now issued manually by an admin (see adminTriggerRefund
// below); the old Razorpay refund-API + webhook flow is preserved here,
// commented out, in case we bring it back. If reinstating, also restore
// `ConflictException`/`ServiceUnavailableException` to the import at the top
// of this file, `refundPayment`/`getKeyMode` on RazorpayService, and the
// `refund.processed`/`refund.failed` branches in WebhooksService.
//
// function razorpayRefundErrorMessage(err: unknown): string {
//   if (
//     err &&
//     typeof err === 'object' &&
//     'error' in err &&
//     err.error &&
//     typeof err.error === 'object' &&
//     'description' in err.error &&
//     typeof (err.error as { description: unknown }).description === 'string'
//   ) {
//     return (err.error as { description: string }).description;
//   }
//   if (err instanceof Error) return err.message;
//   return 'Razorpay refund failed';
// }
//
// /**
//  * Serialize the COMPLETE Razorpay error payload for diagnostic logging.
//  *
//  * Razorpay API errors carry a structured `error` object
//  * ({ code, description, source, step, reason, field, metadata }) that pinpoints
//  * *why* a request was rejected far better than the human `description` alone
//  * (e.g. a generic "invalid request sent" whose `field`/`reason`/`step` name the
//  * real cause). We dump the whole thing (plus the HTTP `statusCode` when the SDK
//  * attaches one) so nothing is lost. Serialization is best-effort and never
//  * throws — logging a bad refund must not itself crash the request.
//  */
// function razorpayErrorDetail(err: unknown): string {
//   try {
//     if (
//       err &&
//       typeof err === 'object' &&
//       'error' in err &&
//       (err as { error?: unknown }).error
//     ) {
//       const out: Record<string, unknown> = {
//         error: (err as { error: unknown }).error,
//       };
//       const statusCode = (err as { statusCode?: unknown }).statusCode;
//       if (statusCode !== undefined) out.statusCode = statusCode;
//       return JSON.stringify(out);
//     }
//     if (err instanceof Error) {
//       return JSON.stringify({ name: err.name, message: err.message });
//     }
//     return JSON.stringify(err);
//   } catch {
//     return String(err);
//   }
// }

function mapDeliverablesSnapshot(value: Prisma.JsonValue): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function mapDeliveryAssets(value: Prisma.JsonValue): OrderDeliveryAssetDto[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) =>
      v && typeof v === 'object' && !Array.isArray(v) ? (v as any) : null,
    )
    .filter(Boolean)
    .map((a: any) => ({
      key: typeof a.key === 'string' ? a.key : '',
      kind: a.kind === 'video' || a.kind === 'image' ? a.kind : null,
      url: typeof a.url === 'string' ? a.url : '',
    }))
    .filter(
      (a) => a.key && a.url && (a.kind === 'video' || a.kind === 'image'),
    );
}

/**
 * Brand-facing asset mapping with watermark gating.
 *
 * - Order accepted  → return the original file URL (brand has paid, full access).
 * - Not yet accepted → return the watermarked preview URL. If the preview is
 *   still being generated, `url` is empty and `previewStatus` tells the client
 *   to show a "preview generating" state instead of the original.
 */
/**
 * Map the watermark pipeline's internal status vocabulary
 * (`pending|processing|ready|failed|dead`) onto the brand-facing DTO's
 * (`pending|ready|failed`). `processing` is still "generating"; the terminal
 * `dead` surfaces as `failed`.
 */
function normalizeBrandPreviewStatus(
  status?: string | null,
): 'pending' | 'ready' | 'failed' {
  switch (status) {
    case 'ready':
      return 'ready';
    case 'failed':
    case 'dead':
      return 'failed';
    case 'processing':
    case 'pending':
    default:
      return 'pending';
  }
}

function mapBrandDeliveryAssets(
  value: Prisma.JsonValue,
  opts: { accepted: boolean; previewStatus?: string | null },
): OrderDeliveryAssetDto[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) =>
      v && typeof v === 'object' && !Array.isArray(v) ? (v as any) : null,
    )
    .filter(Boolean)
    .map((a: any) => {
      const kind: 'video' | 'image' | null =
        a.kind === 'video' || a.kind === 'image' ? a.kind : null;
      const key = typeof a.key === 'string' ? a.key : '';
      const originalUrl = typeof a.url === 'string' ? a.url : '';
      const previewUrl = typeof a.previewUrl === 'string' ? a.previewUrl : '';

      if (opts.accepted) {
        return { key, kind, url: originalUrl };
      }
      return {
        key,
        kind,
        // Never expose the original URL before acceptance.
        url: previewUrl,
        watermarked: true,
        // Collapse internal pipeline states to the brand-facing vocabulary:
        // `processing` still reads as "generating" (pending); the terminal
        // `dead` reads as failed.
        previewStatus: previewUrl
          ? 'ready'
          : normalizeBrandPreviewStatus(opts.previewStatus),
      };
    })
    .filter((a) => a.key && (a.kind === 'video' || a.kind === 'image')) as any;
}

/** Calendar day YYYY-MM-DD as UTC midnight (validated). */
function parseDispatchDateUtcYmd(ymd: string): Date {
  const parts = ymd.split('-').map((p) => Number(p));
  if (parts.length !== 3) throw new BadRequestException('Invalid dispatchDate');
  const [y, m, d] = parts;
  if (
    !Number.isFinite(y) ||
    !Number.isFinite(m) ||
    !Number.isFinite(d) ||
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > 31
  ) {
    throw new BadRequestException('Invalid dispatchDate');
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new BadRequestException('Invalid dispatchDate');
  }
  return dt;
}

/**
 * Where to put an order whose dispute is being unwound but whose
 * `preDisputeStatus` is NULL — every dispute opened before that column was
 * added.
 *
 * The old fallback was a flat DELIVERED, which told the rest of the system
 * content existed when none did — see
 * {@link OrdersService.restoreOrderFromDispute}. A delivered order still goes
 * back to DELIVERED; one with nothing submitted lands in whichever state
 * {@link canCreatorUploadOrSubmitDelivery} lets its creator submit from, so it
 * returns to the creator's court rather than the brand's.
 */
function disputeRestoreFallbackStatus(order: {
  deliveredAt: Date | null;
  requiresPhysicalProductShipment: boolean;
}): OrderStatus {
  if (order.deliveredAt) return 'DELIVERED';
  return order.requiresPhysicalProductShipment
    ? 'PRODUCT_RECEIVED'
    : 'BRIEF_ACCEPTED';
}

function canCreatorUploadOrSubmitDelivery(order: {
  status: OrderStatus | string;
  requiresPhysicalProductShipment: boolean;
}): boolean {
  const st = String(order.status);
  if (st === 'REVISION_REQUESTED' || st === 'REVISION_SUBMITTED') return true;
  if (st === 'DELIVERED') return true;
  if (order.requiresPhysicalProductShipment) return st === 'PRODUCT_RECEIVED';
  return st === 'BRIEF_ACCEPTED';
}

function extractAddOnIdsFromSnapshot(snapshot: Prisma.JsonValue): string[] {
  if (!Array.isArray(snapshot)) return [];
  return snapshot
    .map((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return '';
      const id = (item as { id?: unknown }).id;
      return typeof id === 'string' ? id : '';
    })
    .filter(Boolean)
    .sort();
}

function sortedAddOnIdsEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((id, index) => id === b[index]);
}

type CheckoutSessionResult = {
  orderId: string;
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
  razorpayKeyId: string;
  packageAmountPaise: number;
  addOnsAmountPaise: number;
  addOnsCount: number;
  /** Pre-discount total (package + add-ons) in paise. */
  grossAmountPaise: number;
  /** Coupon discount applied to the charge, in paise (0 when no coupon). */
  discountAmountPaise: number;
  /** Applied coupon code, when a coupon reduced the charge. */
  couponCode?: string;
  /**
   * True when the net is ₹0 (e.g. a 100% coupon): the order is already placed,
   * no Razorpay payment is needed. The client skips the gateway and redirects.
   */
  free?: boolean;
  /** Store credit applied to this order at checkout, in paise (0 when none). */
  creditsAppliedPaise?: number;
  /**
   * True when store credit fully covered the order: it is already placed and
   * paid, no Razorpay payment is needed. The client skips the gateway like
   * `free`, but shows "paid from credits" rather than "free".
   */
  paidFromCredits?: boolean;
};

type BulkCheckoutSkippedItem = {
  creatorId: string;
  packageId?: string;
  reason: string;
};

type BulkCheckoutSessionResult = {
  batchId: string;
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
  razorpayKeyId: string;
  orderCount: number;
  orderIds: string[];
  skipped: BulkCheckoutSkippedItem[];
  /** Pre-discount cart total in paise. */
  grossAmountPaise: number;
  /** Cart-level coupon discount applied to the charge, in paise. */
  discountAmountPaise: number;
  /** Applied coupon code, when a coupon reduced the cart charge. */
  couponCode?: string;
  /** True when the cart net is ₹0: orders are already placed, no Razorpay. */
  free?: boolean;
};

/**
 * Split a cart-level discount across child orders in proportion to each order's
 * gross, using the largest-remainder method so the shares sum EXACTLY to the
 * total discount (no rounding drift). Each share is clamped to its order's gross.
 */
function allocateDiscountAcrossOrders(
  grossPaises: number[],
  totalDiscountPaise: number,
): number[] {
  const grossTotal = grossPaises.reduce((a, b) => a + b, 0);
  if (totalDiscountPaise <= 0 || grossTotal <= 0) {
    return grossPaises.map(() => 0);
  }
  const raw = grossPaises.map((g) => (g * totalDiscountPaise) / grossTotal);
  const shares = raw.map((r) => Math.floor(r));
  let remainder = totalDiscountPaise - shares.reduce((a, b) => a + b, 0);
  const byFraction = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < byFraction.length && remainder > 0; k++) {
    shares[byFraction[k].i] += 1;
    remainder -= 1;
  }
  return shares.map((s, i) => Math.min(grossPaises[i], Math.max(0, s)));
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly razorpay: RazorpayService,
    private readonly orderRealtime: OrderRealtimeNotifier,
    private readonly storage: StorageService,
    private readonly brandAccess: BrandAccessService,
    private readonly watermarkQueue: WatermarkQueueService,
    private readonly orderPortfolioSync: OrderPortfolioSyncService,
    private readonly coupons: CouponsService,
    private readonly wallet: WalletService,
    private readonly events: NotificationEventsService,
    private readonly config: ConfigService,
    private readonly metaCapi: MetaCapiService,
  ) {}

  /**
   * Send the Meta "Purchase" conversion via the Conversions API, once an order
   * has actually been paid for — the moment it reaches
   * `BRIEF_SUBMISSION_PENDING` with a `paidAt`.
   *
   * Server-side only: an order is marked paid by a Razorpay webhook, or placed
   * outright when a coupon or store credit covers it, so there is no browser
   * moment to fire from and nothing to deduplicate against. The event id is
   * derived from the order instead, so webhook redelivery, a retried call or
   * two paid paths meeting on the same order are all counted once by Meta.
   *
   * Re-reads the order rather than trusting the caller, so the status guard is
   * checked against committed state. Best-effort and fire-and-forget: never
   * blocks or fails a payment. No-op when the brand dataset is not configured.
   */
  private async firePurchaseMetaEvent(orderId: string): Promise<void> {
    if (!this.metaCapi.enabledFor('brand')) return;
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: {
          status: true,
          paidAt: true,
          creatorId: true,
          currency: true,
          expectedAmountPaise: true,
          creditsAppliedPaise: true,
          discountAmountPaise: true,
          grossAmountPaise: true,
          couponCodeSnapshot: true,
          packageNameSnapshot: true,
          isFreeOrder: true,
          metaFbp: true,
          metaFbc: true,
          brand: {
            select: {
              brandName: true,
              contactFullName: true,
              contactEmail: true,
              contactPhone: true,
              user: { select: { email: true } },
            },
          },
          agency: {
            select: {
              name: true,
              contactFullName: true,
              contactEmail: true,
              contactPhone: true,
            },
          },
        },
      });
      // The caller fires on the paid transition; this guard keeps the event
      // honest if it is ever reached from somewhere the order isn't paid.
      if (!order || !order.paidAt) return;
      if (order.status !== 'BRIEF_SUBMISSION_PENDING') return;

      const { agency, brand } = order;
      const accountName = agency ? agency.name : brand?.brandName;
      const contactFullName = agency
        ? agency.contactFullName
        : brand?.contactFullName;
      const email = agency
        ? agency.contactEmail
        : brand?.contactEmail || brand?.user?.email;
      const phone = agency ? agency.contactPhone : brand?.contactPhone;

      await this.metaCapi.sendEvent({
        audience: 'brand',
        eventName: 'Purchase',
        eventId: purchaseEventId(orderId),
        // The purchase happened on the website even though a webhook reports it.
        actionSource: 'website',
        eventTime: Math.floor(order.paidAt.getTime() / 1000),
        userData: {
          email,
          phone,
          ...splitFullName(contactFullName),
          // Captured in the buyer's browser at checkout: this event fires from
          // a webhook, so they are the only ad-click signal it can carry.
          fbp: order.metaFbp,
          fbc: order.metaFbc,
        },
        customData: {
          account_type: agency ? 'agency' : 'brand',
          ...(accountName ? { brand_name: accountName } : {}),
          content_ids: [order.creatorId],
          content_type: 'product',
          num_items: 1,
          // What the brand pays for this order in total. Store credit is a
          // payment method, not a discount, so it stays inside `value`; the
          // breakdown rides along for reconciliation.
          value: order.expectedAmountPaise / 100,
          currency: order.currency || 'INR',
          gross_value: order.grossAmountPaise / 100,
          credits_applied: order.creditsAppliedPaise / 100,
          discount: order.discountAmountPaise / 100,
          free_order: order.isFreeOrder,
          package_label: order.packageNameSnapshot,
          ...(order.couponCodeSnapshot
            ? { coupon_code: order.couponCodeSnapshot }
            : {}),
        },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to send Purchase Meta event for order ${orderId}: ${(error as Error).message}`,
      );
    }
  }

  private async resolveBrandActor(params: {
    actorUserId: string;
    brandProfileId?: string | null;
  }) {
    return this.brandAccess.resolveOrderActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId ?? null,
    });
  }

  private ownerCreateData(
    actor: Awaited<ReturnType<BrandAccessService['resolveOrderActor']>>,
  ) {
    return this.brandAccess.orderOwnerCreateData(actor);
  }

  /**
   * Who acted, for the attribution columns.
   *
   * Kept separate from `ownerCreateData()` on purpose: that result is spread
   * into WHERE clauses as well as creates, and a `placedByAgencyId` leaking
   * into a filter would silently hide every brand-placed order. This one is
   * only ever spread into a create.
   */
  private attributionCreateData(
    actor: Awaited<ReturnType<BrandAccessService['resolveOrderActor']>>,
  ) {
    return this.brandAccess.actorAttributionCreateData(actor);
  }

  /**
   * Tell the brand owner that their agency just spent their money.
   *
   * Fired from every path where an order becomes paid, because that — not
   * order creation — is the moment money actually moves; an unpaid order the
   * buyer abandons should never produce this mail. Emitting more than once for
   * one order is harmless: the occurrence key is the order id, so the dispatch
   * layer treats a repeat as a duplicate and drops it.
   *
   * The event itself resolves to null unless `placedByAgencyId` is set, so a
   * brand's own order and a legacy agency-direct order both send nothing. The
   * cheap check here just avoids queueing work that would be discarded.
   */
  async notifyBrandOfAgencyPlacedOrder(orderId: string): Promise<void> {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: { placedByAgencyId: true },
      });
      if (!order?.placedByAgencyId) return;

      void this.events.emit('order-placed-by-agency-for-brand', {
        entityId: orderId,
      });
    } catch (err) {
      // Never let an alert break a payment that already succeeded.
      this.logger.warn(
        `[agency-link] could not queue agency-purchase notice order=${orderId}: ${String(err)}`,
      );
    }
  }

  private ownerWhere(
    actor: Awaited<ReturnType<BrandAccessService['resolveOrderActor']>>,
  ) {
    return this.brandAccess.orderOwnerWhere(actor);
  }

  private buildCheckoutSessionResult(params: {
    orderId: string;
    razorpayOrderId: string;
    amountPaise: number;
    currency: string;
    packageAmountPaise: number;
    addOnsAmountPaise: number;
    addOnsCount: number;
    grossAmountPaise?: number;
    discountAmountPaise?: number;
    couponCode?: string;
    free?: boolean;
    creditsAppliedPaise?: number;
    paidFromCredits?: boolean;
  }): CheckoutSessionResult {
    const discountAmountPaise = params.discountAmountPaise ?? 0;
    const creditsAppliedPaise = params.creditsAppliedPaise ?? 0;
    return {
      orderId: params.orderId,
      razorpayOrderId: params.razorpayOrderId,
      amountPaise: params.amountPaise,
      currency: params.currency,
      razorpayKeyId: this.razorpay.getPublicKeyId(),
      packageAmountPaise: params.packageAmountPaise,
      addOnsAmountPaise: params.addOnsAmountPaise,
      addOnsCount: params.addOnsCount,
      grossAmountPaise:
        params.grossAmountPaise ??
        params.amountPaise + creditsAppliedPaise + discountAmountPaise,
      discountAmountPaise,
      creditsAppliedPaise,
      ...(params.couponCode ? { couponCode: params.couponCode } : {}),
      ...(params.free ? { free: true } : {}),
      ...(params.paidFromCredits ? { paidFromCredits: true } : {}),
    };
  }

  /**
   * Place an already-created order as a zero-rupee (fully discounted) order:
   * mark it paid without Razorpay, consume the coupon, and fan out the same
   * realtime "order placed" event a captured payment would. Used when a 100%
   * coupon drives the net to ₹0.
   */
  private async placeZeroRupeeOrder(params: {
    orderId: string;
    brandId?: string | null;
    agencyId?: string | null;
    couponId: string | null;
    discountAmountPaise: number;
  }): Promise<void> {
    await this.updateOrder({
      where: { id: params.orderId },
      data: { status: 'BRIEF_SUBMISSION_PENDING', paidAt: new Date() },
    });
    if (params.couponId && params.brandId) {
      await this.coupons.recordRedemption({
        couponId: params.couponId,
        brandId: params.brandId,
        orderId: params.orderId,
        discountAmountPaise: params.discountAmountPaise,
      });
    }
    await this.orderRealtime.emitOrderPayment({
      orderId: params.orderId,
      kind: 'captured',
      audience: 'brand_and_creator',
      meta: { zeroRupee: true },
    });
    void this.notifyBrandOfAgencyPlacedOrder(params.orderId);
    void this.firePurchaseMetaEvent(params.orderId);
    this.logger.log(
      `[checkout] zero-rupee order placed order=${params.orderId} (no Razorpay)`,
    );
  }

  /**
   * "First order free" eligibility for a brand + creator: the creator has the
   * promo enabled AND the brand has no prior placed order with them (any order
   * that reached paidAt — free or paid — consumes the promo). Returns the set of
   * eligible creator ids for the given candidates in one batched pair of queries.
   */
  private async firstOrderFreeEligibleCreatorIds(
    owner: { brandId?: string | null; agencyId?: string | null },
    creatorIds: string[],
  ): Promise<Set<string>> {
    const ids = [...new Set(creatorIds)];
    if (ids.length === 0) return new Set();
    const enabled = await this.prisma.creatorProfile.findMany({
      where: { id: { in: ids }, firstOrderFreeEnabled: true },
      select: { id: true },
    });
    const enabledIds = enabled.map((c) => c.id);
    if (enabledIds.length === 0) return new Set();
    const ownerFilter = owner.agencyId
      ? { agencyId: owner.agencyId }
      : { brandId: owner.brandId! };
    const priorOrders = await this.prisma.order.findMany({
      where: {
        ...ownerFilter,
        creatorId: { in: enabledIds },
        paidAt: { not: null },
      },
      select: { creatorId: true },
      distinct: ['creatorId'],
    });
    const usedIds = new Set(priorOrders.map((o) => o.creatorId));
    return new Set(enabledIds.filter((id) => !usedIds.has(id)));
  }

  /**
   * Reject other awaiting-payment orders for the same brand+creator pair, so a
   * brand can't pay a stale Razorpay link for a checkout they've replaced. Any
   * store credit those superseded orders had reserved is returned to the brand
   * before they are rejected.
   *
   * Scoped to ONE checkout attempt: only drafts carrying the same
   * checkoutSessionKey are closed. A brand who deliberately starts a second
   * checkout with the same creator gets a new key, so their first draft
   * survives and they end up with two orders — which is the point. Within a
   * single attempt (a double-click, a retry after a failed payment, a changed
   * package) the older draft is stale and is closed.
   *
   * A null key matches only other keyless drafts: requests from a client that
   * predates the key keep exactly the previous behaviour among themselves, and
   * never reach into a keyed attempt.
   *
   * Bulk-checkout children are never swept: they belong to an OrderCheckoutBatch
   * the brand pays as ONE Razorpay order, and the batch total does not shrink
   * when a child is rejected. Sweeping one would charge the brand for an order
   * they never receive, because markBulkPaidFromWebhook only marks children
   * still in PENDING_PAYMENT as paid.
   */
  private async rejectOtherPendingOrdersForBrandCreator(
    owner: { brandId?: string | null; agencyId?: string | null },
    creatorId: string,
    keepOrderId: string,
    checkoutSessionKey: string | null,
  ): Promise<void> {
    const ownerFilter = owner.agencyId
      ? { agencyId: owner.agencyId }
      : { brandId: owner.brandId! };
    const others = await this.prisma.order.findMany({
      where: {
        ...ownerFilter,
        creatorId,
        status: 'PENDING_PAYMENT',
        checkoutBatchId: null,
        checkoutSessionKey,
        NOT: { id: keepOrderId },
      },
      select: { id: true, creditsAppliedPaise: true },
    });
    if (others.length === 0) return;

    await this.prisma.$transaction(async (tx) => {
      for (const other of others) {
        if (
          other.creditsAppliedPaise > 0 &&
          (owner.brandId || owner.agencyId)
        ) {
          await this.wallet.releaseCheckoutReservation(
            {
              brandId: owner.brandId,
              agencyId: owner.agencyId,
              orderId: other.id,
              amountPaise: other.creditsAppliedPaise,
            },
            tx,
          );
        }
      }
      await tx.order.updateMany({
        where: { id: { in: others.map((o) => o.id) } },
        data: {
          status: 'REJECTED',
          creditsAppliedPaise: 0,
          // No human rejected these — they are drafts the brand replaced — so
          // there is no actor to record in cancelledByUserId. Spell out the
          // money implication instead: admins see REJECTED orders in the
          // refund queue and need to know at a glance that this one was never
          // charged.
          cancelledAt: new Date(),
          cancellationReason: SUPERSEDED_CHECKOUT_REASON,
        },
      });
    });
  }

  private async createRazorpayOrderForPlatformOrder(params: {
    orderId: string;
    amountPaise: number;
    currency: string;
    brandProfileId: string;
    creatorProfileId: string;
    creatorPackageId: string;
  }): Promise<string> {
    const rzpOrder = await this.razorpay.createOrder({
      amountPaise: params.amountPaise,
      currency: params.currency,
      receipt: params.orderId,
      notes: {
        platformOrderId: params.orderId,
        brandProfileId: params.brandProfileId,
        creatorProfileId: params.creatorProfileId,
        creatorPackageId: params.creatorPackageId,
      },
    });
    return rzpOrder.id;
  }

  /**
   * Validate and price a single (creator, package, add-ons) item and produce
   * the fields to snapshot onto an Order. Pure computation + reads only — no
   * writes. Shared by the single-order `createCheckout` and the multi-order
   * `createBulkCheckout` so both price and validate identically. Throws
   * NotFound/BadRequest on an invalid item.
   */
  private async computeOrderDraftForItem(params: {
    creatorId: string;
    /**
     * Optional. When omitted, the creator's package is resolved by creatorId —
     * each creator has exactly one package (CreatorPackage.creatorId is unique),
     * so this is unambiguous. Lets bulk checkout work even when the client
     * doesn't have the package id (e.g. an older wishlist response).
     */
    packageId?: string;
    addOnIds?: string[];
  }): Promise<{
    pkg: Prisma.CreatorPackageGetPayload<{
      include: { creator: { include: { unavailability: true } } };
    }>;
    /** Whether the creator is currently available (not on an unavailability
     * schedule covering today). Callers decide policy — bulk checkout skips
     * unavailable creators; single checkout ignores this. */
    available: boolean;
    addOnRows: CreatorAddOn[];
    effectiveDeliveryDays: number;
    packageAmountPaise: number;
    addOnsAmountPaise: number;
    addOnsTotalDecimal: Prisma.Decimal | null;
    amountPaise: number;
    addOnsSnapshot: Array<{
      id: string;
      name: string;
      priceAmount: string;
      description: string | null;
    }>;
    /** Revision cap for the order: BASE_INCLUDED_REVISIONS + 1 per selected
     * "Revision" add-on. */
    maxRevisionsSnapshot: number;
  }> {
    const pkg = await this.prisma.creatorPackage.findFirst({
      where: params.packageId
        ? { id: params.packageId, creatorId: params.creatorId }
        : { creatorId: params.creatorId },
      include: { creator: { include: { unavailability: true } } },
    });
    if (!pkg) {
      throw new NotFoundException('Creator package not found');
    }
    // Banned creators stay listed underneath (a ban is a window in time, not a
    // delisting), so the only thing stopping an order is this check. It sits in
    // the shared package resolver, which every checkout path goes through —
    // single, multi-creator and the free/zero-rupee one.
    if (isCreatorBanned(pkg.creator)) {
      throw new BadRequestException(
        'This creator is not accepting orders right now',
      );
    }

    const addOnIdList = [...new Set((params.addOnIds ?? []).filter(Boolean))];
    let addOnRows: CreatorAddOn[] = [];
    if (addOnIdList.length > 0) {
      addOnRows = await this.prisma.creatorAddOn.findMany({
        where: {
          id: { in: addOnIdList },
          creatorId: pkg.creatorId,
        },
      });
      if (addOnRows.length !== addOnIdList.length) {
        throw new BadRequestException(
          'One or more add-ons are invalid or do not belong to this creator',
        );
      }
    }

    const effectiveDeliveryDays = pkg.deliveryDays;

    const packageAmountPaise = toPaise(pkg.priceAmount);
    const addOnsTotalDecimal =
      addOnRows.length > 0
        ? addOnRows.reduce(
            (sum, a) => sum.add(a.priceAmount),
            new Prisma.Decimal(0),
          )
        : null;
    const addOnsAmountPaise =
      addOnsTotalDecimal === null ? 0 : toPaise(addOnsTotalDecimal);
    const amountPaise = packageAmountPaise + addOnsAmountPaise;
    if (packageAmountPaise <= 0) {
      throw new BadRequestException('Invalid package amount');
    }
    if (amountPaise <= 0) {
      throw new BadRequestException('Invalid checkout amount');
    }

    const addOnsSnapshot = addOnRows.map((a) => ({
      id: a.id,
      name: a.name,
      priceAmount: a.priceAmount.toString(),
      description: a.description ?? null,
    }));

    // Revision cap: every package includes BASE_INCLUDED_REVISIONS, and each
    // selected "Revision" add-on grants REVISIONS_PER_ADDON more. The add-on has
    // no slug on CreatorAddOn, so match by the catalog option's name.
    const revisionOption = await this.prisma.creatorAddOnOption.findUnique({
      where: { slug: EXTRA_REVISION_OPTION_SLUG },
      select: { name: true },
    });
    const revisionAddOnCount = revisionOption
      ? addOnRows.filter((a) => a.name === revisionOption.name).length
      : 0;
    const maxRevisionsSnapshot =
      BASE_INCLUDED_REVISIONS + revisionAddOnCount * REVISIONS_PER_ADDON;

    return {
      pkg,
      available: mapUnavailabilityToPublicAvailability(
        pkg.creator.unavailability ?? null,
      ).available,
      addOnRows,
      effectiveDeliveryDays,
      packageAmountPaise,
      addOnsAmountPaise,
      addOnsTotalDecimal,
      amountPaise,
      addOnsSnapshot,
      maxRevisionsSnapshot,
    };
  }

  async createCheckout(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    creatorId: string;
    packageId: string;
    addOnIds?: string[];
    couponCode?: string | null;
    /** Apply the brand's store credit ("Credits") toward this order. */
    useCredits?: boolean;
    /**
     * Identifies this checkout ATTEMPT (see Order.checkoutSessionKey). Retries
     * of one attempt resend the same key and reuse its draft; a deliberate
     * second checkout sends a new key and gets its own order, letting a brand
     * hold two unpaid orders with the same creator. Optional: a client that
     * predates it keeps the previous behaviour, matching only keyless drafts.
     */
    checkoutSessionKey?: string | null;
    /**
     * Meta attribution cookies from the buyer's browser, stored on the order so
     * the server-side Purchase conversion can replay them (see
     * {@link firePurchaseMetaEvent}).
     */
    metaFbp?: string | null;
    metaFbc?: string | null;
    utmSource?: string | null;
    utmMedium?: string | null;
    utmCampaign?: string | null;
  }): Promise<CheckoutSessionResult> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);
    const checkoutSessionKey = params.checkoutSessionKey ?? null;
    // Written on every order this checkout creates, and refreshed when it
    // reuses a draft, so the newest click an order is attributed to wins.
    const metaWriteData = metaAttributionWriteData(params);
    const utmWriteData = utmAttributionWriteData(params);

    const {
      pkg,
      addOnRows,
      effectiveDeliveryDays,
      packageAmountPaise,
      addOnsAmountPaise,
      addOnsTotalDecimal,
      amountPaise: grossAmountPaise,
      addOnsSnapshot,
      maxRevisionsSnapshot,
    } = await this.computeOrderDraftForItem({
      creatorId: params.creatorId,
      packageId: params.packageId,
      addOnIds: params.addOnIds,
    });

    // Apply a coupon (if supplied). The discount reduces the amount charged;
    // expectedAmountPaise (verified on capture) becomes the net. gross + coupon
    // are snapshotted on the order so the admin can settle payout/refund manually.
    const resolvedCoupon = await this.coupons.resolveForCheckout({
      code: params.couponCode,
      ...owner,
      grossPaise: grossAmountPaise,
    });
    const discountAmountPaise = resolvedCoupon?.discountAmountPaise ?? 0;
    const netAmountPaise = grossAmountPaise - discountAmountPaise;
    const couponWriteData = {
      couponId: resolvedCoupon?.couponId ?? null,
      couponCodeSnapshot: resolvedCoupon?.code ?? null,
      couponNameSnapshot: resolvedCoupon?.name ?? null,
      discountTypeSnapshot: resolvedCoupon?.discountType ?? null,
      discountAmountPaise,
      grossAmountPaise,
    };
    const couponResultData = {
      grossAmountPaise,
      discountAmountPaise,
      ...(resolvedCoupon ? { couponCode: resolvedCoupon.code } : {}),
    };

    // "First order free": this brand's first order with a promo creator is free
    // (₹0, creator paid ₹0) — independent of any coupon.
    const firstOrderFree = (
      await this.firstOrderFreeEligibleCreatorIds(owner, [pkg.creatorId])
    ).has(pkg.creatorId);

    // Zero-rupee checkout: either a first-order-free creator, or a full-value
    // (e.g. 100%) coupon drove the net to ₹0. Nothing to charge → skip Razorpay
    // and place the order directly.
    if (firstOrderFree || netAmountPaise === 0) {
      // First-order-free: no coupon, no payout (creator does it free) → gross 0.
      // 100% coupon: keep the coupon snapshot + gross (platform funds the payout).
      const zeroWriteData = firstOrderFree
        ? {
            couponId: null,
            couponCodeSnapshot: null,
            couponNameSnapshot: null,
            discountTypeSnapshot: null,
            discountAmountPaise: 0,
            grossAmountPaise: 0,
            isFreeOrder: true,
          }
        : { ...couponWriteData, isFreeOrder: false };
      const created = await this.prisma.order.create({
        data: {
          ...owner,
          ...this.attributionCreateData(actor),
          creatorId: pkg.creatorId,
          creatorPackageId: pkg.id,
          status: 'BRIEF_SUBMISSION_PENDING',
          paidAt: new Date(),
          packageNameSnapshot: pkg.name,
          deliverablesSnapshot:
            pkg.deliverables as unknown as Prisma.InputJsonValue,
          priceAmountSnapshot: pkg.priceAmount,
          currency: 'INR',
          deliveryDaysSnapshot: effectiveDeliveryDays,
          maxRevisionsSnapshot,
          addOnsSnapshot: addOnsSnapshot,
          addOnsTotalSnapshot: addOnsTotalDecimal,
          expectedAmountPaise: 0,
          checkoutSessionKey,
          ...metaWriteData,
          ...utmWriteData,
          ...zeroWriteData,
        },
        select: { id: true, currency: true },
      });
      await this.rejectOtherPendingOrdersForBrandCreator(
        owner,
        pkg.creatorId,
        created.id,
        checkoutSessionKey,
      );
      await this.placeZeroRupeeOrder({
        orderId: created.id,
        ...owner,
        couponId: firstOrderFree ? null : (resolvedCoupon?.couponId ?? null),
        discountAmountPaise: firstOrderFree ? 0 : discountAmountPaise,
      });
      return this.buildCheckoutSessionResult({
        orderId: created.id,
        razorpayOrderId: '',
        amountPaise: 0,
        currency: created.currency,
        packageAmountPaise,
        addOnsAmountPaise,
        addOnsCount: addOnRows.length,
        ...(firstOrderFree
          ? { grossAmountPaise: 0, discountAmountPaise: 0 }
          : couponResultData),
        free: true,
      });
    }

    // Store credit ("Credits") applied after any coupon, to the net payable.
    // creditsToApply is bounded by the available balance and the net, and never
    // leaves a Razorpay charge in the impossible (₹0, ₹1) range.
    let creditsToApply = 0;
    if (params.useCredits && netAmountPaise > 0) {
      // Only the SPENDABLE balance (excludes funds held for pending withdrawals).
      const { availablePaise } = await this.wallet.getBalance(owner);
      creditsToApply = Math.min(availablePaise, netAmountPaise);
      const remainder = netAmountPaise - creditsToApply;
      if (remainder > 0 && remainder < RAZORPAY_MIN_CHARGE_PAISE) {
        creditsToApply = netAmountPaise - RAZORPAY_MIN_CHARGE_PAISE;
      }
    }
    const razorpayChargePaise = netAmountPaise - creditsToApply;

    if (creditsToApply > 0) {
      // Fresh order + reserve credit atomically; no pending-order reuse for
      // credit checkouts (simpler and avoids re-reservation bookkeeping).
      const created = await this.prisma.$transaction(async (tx) => {
        const order = await tx.order.create({
          data: {
            ...owner,
            ...this.attributionCreateData(actor),
            creatorId: pkg.creatorId,
            creatorPackageId: pkg.id,
            status:
              razorpayChargePaise === 0
                ? 'BRIEF_SUBMISSION_PENDING'
                : 'PENDING_PAYMENT',
            ...(razorpayChargePaise === 0 ? { paidAt: new Date() } : {}),
            packageNameSnapshot: pkg.name,
            deliverablesSnapshot:
              pkg.deliverables as unknown as Prisma.InputJsonValue,
            priceAmountSnapshot: pkg.priceAmount,
            currency: 'INR',
            deliveryDaysSnapshot: effectiveDeliveryDays,
            maxRevisionsSnapshot,
            addOnsSnapshot,
            addOnsTotalSnapshot: addOnsTotalDecimal,
            expectedAmountPaise: netAmountPaise,
            creditsAppliedPaise: creditsToApply,
            checkoutSessionKey,
            ...metaWriteData,
            ...utmWriteData,
            ...couponWriteData,
          },
          select: { id: true, currency: true },
        });
        // Reserve (debit) the credit against this order; throws if the balance
        // moved below creditsToApply since we read it, rolling back the order.
        await this.wallet.reserveForCheckout(
          {
            ...owner,
            orderId: order.id,
            amountPaise: creditsToApply,
            createdByUserId: params.actorUserId,
          },
          tx,
        );
        // Full coverage → payment "succeeded" via credit; consume the coupon now.
        if (razorpayChargePaise === 0 && resolvedCoupon?.couponId) {
          await this.coupons.recordRedemption(
            {
              couponId: resolvedCoupon.couponId,
              ...owner,
              orderId: order.id,
              discountAmountPaise,
            },
            tx,
          );
        }
        return order;
      });

      await this.rejectOtherPendingOrdersForBrandCreator(
        owner,
        pkg.creatorId,
        created.id,
        checkoutSessionKey,
      );

      if (razorpayChargePaise === 0) {
        void this.notifyBrandOfAgencyPlacedOrder(created.id);
        await this.orderRealtime.emitOrderPayment({
          orderId: created.id,
          kind: 'captured',
          audience: 'brand_and_creator',
          meta: { creditPaid: true },
        });
        void this.firePurchaseMetaEvent(created.id);
        this.logger.log(
          `[checkout] credit-paid order placed order=${created.id} credits=${creditsToApply} (no Razorpay)`,
        );
        return this.buildCheckoutSessionResult({
          orderId: created.id,
          razorpayOrderId: '',
          amountPaise: 0,
          currency: created.currency,
          packageAmountPaise,
          addOnsAmountPaise,
          addOnsCount: addOnRows.length,
          ...couponResultData,
          creditsAppliedPaise: creditsToApply,
          paidFromCredits: true,
        });
      }

      const razorpayOrderId = await this.createRazorpayOrderForPlatformOrder({
        orderId: created.id,
        amountPaise: razorpayChargePaise,
        currency: created.currency,
        brandProfileId: actor.brandId ?? actor.agencyId!,
        creatorProfileId: pkg.creatorId,
        creatorPackageId: pkg.id,
      });
      await this.updateOrder({
        where: { id: created.id },
        data: { razorpayOrderId },
      });
      this.logger.log(
        `[checkout] partial credit order=${created.id} credits=${creditsToApply} razorpayCharge=${razorpayChargePaise}`,
      );
      return this.buildCheckoutSessionResult({
        orderId: created.id,
        razorpayOrderId,
        amountPaise: razorpayChargePaise,
        currency: created.currency,
        packageAmountPaise,
        addOnsAmountPaise,
        addOnsCount: addOnRows.length,
        ...couponResultData,
        creditsAppliedPaise: creditsToApply,
      });
    }

    const sortedAddOnIds = [...addOnRows.map((a) => a.id)].sort();

    const pendingForCreator = await this.prisma.order.findMany({
      where: {
        ...owner,
        creatorId: pkg.creatorId,
        status: 'PENDING_PAYMENT',
        // Only drafts from THIS checkout attempt are reusable. Without this a
        // brand deliberately ordering a second video from the same creator was
        // handed the first order's id and payment link, paid once, and got one
        // order believing they had bought two.
        checkoutSessionKey,
        // A bulk cart's children are paid as one batch; never fold one into a
        // single checkout.
        checkoutBatchId: null,
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        creatorPackageId: true,
        addOnsSnapshot: true,
        expectedAmountPaise: true,
        currency: true,
        razorpayOrderId: true,
        couponId: true,
        creditsAppliedPaise: true,
      },
    });

    const matchingPackageOrder = pendingForCreator.find(
      (order) => order.creatorPackageId === pkg.id,
    );

    if (matchingPackageOrder) {
      const existingAddOnIds = extractAddOnIdsFromSnapshot(
        matchingPackageOrder.addOnsSnapshot,
      );
      const sameCart =
        sortedAddOnIdsEqual(existingAddOnIds, sortedAddOnIds) &&
        matchingPackageOrder.expectedAmountPaise === netAmountPaise &&
        (matchingPackageOrder.couponId ?? null) ===
          (resolvedCoupon?.couponId ?? null) &&
        // This branch is only reached when no credit is being applied
        // (credit checkouts return above), so never reuse a credit-reserved
        // pending order as-is — its Razorpay charge was for the reduced amount.
        (matchingPackageOrder.creditsAppliedPaise ?? 0) === 0;

      if (sameCart) {
        let razorpayOrderId = matchingPackageOrder.razorpayOrderId;
        if (!razorpayOrderId) {
          razorpayOrderId = await this.createRazorpayOrderForPlatformOrder({
            orderId: matchingPackageOrder.id,
            amountPaise: netAmountPaise,
            currency: matchingPackageOrder.currency,
            brandProfileId: actor.brandId ?? actor.agencyId!,
            creatorProfileId: pkg.creatorId,
            creatorPackageId: pkg.id,
          });
          await this.updateOrder({
            where: { id: matchingPackageOrder.id },
            data: { razorpayOrderId },
          });
        }

        await this.rejectOtherPendingOrdersForBrandCreator(
          owner,
          pkg.creatorId,
          matchingPackageOrder.id,
          checkoutSessionKey,
        );

        this.logger.debug(
          `checkout reused pending order=${matchingPackageOrder.id}`,
        );

        return this.buildCheckoutSessionResult({
          orderId: matchingPackageOrder.id,
          razorpayOrderId,
          amountPaise: matchingPackageOrder.expectedAmountPaise,
          currency: matchingPackageOrder.currency,
          packageAmountPaise,
          addOnsAmountPaise,
          addOnsCount: addOnRows.length,
          ...couponResultData,
        });
      }

      // Re-pricing a pending order that previously reserved credit (brand toggled
      // credit off, or changed the cart): return that reservation before the
      // order is refreshed to a full-cash charge.
      if ((matchingPackageOrder.creditsAppliedPaise ?? 0) > 0) {
        await this.wallet.releaseCheckoutReservation({
          ...owner,
          orderId: matchingPackageOrder.id,
          amountPaise: matchingPackageOrder.creditsAppliedPaise,
        });
      }

      const razorpayOrderId = await this.createRazorpayOrderForPlatformOrder({
        orderId: matchingPackageOrder.id,
        amountPaise: netAmountPaise,
        currency: matchingPackageOrder.currency,
        brandProfileId: actor.brandId ?? actor.agencyId!,
        creatorProfileId: pkg.creatorId,
        creatorPackageId: pkg.id,
      });

      await this.updateOrder({
        where: { id: matchingPackageOrder.id },
        data: {
          packageNameSnapshot: pkg.name,
          deliverablesSnapshot:
            pkg.deliverables as unknown as Prisma.InputJsonValue,
          priceAmountSnapshot: pkg.priceAmount,
          deliveryDaysSnapshot: effectiveDeliveryDays,
          maxRevisionsSnapshot,
          addOnsSnapshot: addOnsSnapshot,
          addOnsTotalSnapshot: addOnsTotalDecimal,
          expectedAmountPaise: netAmountPaise,
          creditsAppliedPaise: 0,
          ...metaWriteData,
          ...utmWriteData,
          ...couponWriteData,
          razorpayOrderId,
        },
      });

      await this.rejectOtherPendingOrdersForBrandCreator(
        owner,
        pkg.creatorId,
        matchingPackageOrder.id,
        checkoutSessionKey,
      );

      this.logger.debug(
        `checkout refreshed pending order=${matchingPackageOrder.id}`,
      );

      return this.buildCheckoutSessionResult({
        orderId: matchingPackageOrder.id,
        razorpayOrderId,
        amountPaise: netAmountPaise,
        currency: matchingPackageOrder.currency,
        packageAmountPaise,
        addOnsAmountPaise,
        addOnsCount: addOnRows.length,
        ...couponResultData,
      });
    }

    const created = await this.prisma.order.create({
      data: {
        ...owner,
        ...this.attributionCreateData(actor),
        creatorId: pkg.creatorId,
        creatorPackageId: pkg.id,
        status: 'PENDING_PAYMENT',
        packageNameSnapshot: pkg.name,
        deliverablesSnapshot:
          pkg.deliverables as unknown as Prisma.InputJsonValue,
        priceAmountSnapshot: pkg.priceAmount,
        currency: 'INR',
        deliveryDaysSnapshot: effectiveDeliveryDays,
        maxRevisionsSnapshot,
        addOnsSnapshot: addOnsSnapshot,
        addOnsTotalSnapshot: addOnsTotalDecimal,
        expectedAmountPaise: netAmountPaise,
        checkoutSessionKey,
        ...metaWriteData,
        ...utmWriteData,
        ...couponWriteData,
      },
      select: { id: true, currency: true },
    });

    const razorpayOrderId = await this.createRazorpayOrderForPlatformOrder({
      orderId: created.id,
      amountPaise: netAmountPaise,
      currency: created.currency,
      brandProfileId: actor.brandId ?? actor.agencyId!,
      creatorProfileId: pkg.creatorId,
      creatorPackageId: pkg.id,
    });

    await this.updateOrder({
      where: { id: created.id },
      data: { razorpayOrderId },
    });

    await this.rejectOtherPendingOrdersForBrandCreator(
      owner,
      pkg.creatorId,
      created.id,
      checkoutSessionKey,
    );

    return this.buildCheckoutSessionResult({
      orderId: created.id,
      razorpayOrderId,
      amountPaise: netAmountPaise,
      currency: created.currency,
      packageAmountPaise,
      addOnsAmountPaise,
      addOnsCount: addOnRows.length,
      ...couponResultData,
    });
  }

  /**
   * Bulk checkout: place one order per item (e.g. every creator selected from a
   * wishlist) but collect a SINGLE payment. Each item is validated + priced
   * independently via {@link computeOrderDraftForItem}; invalid items are
   * skipped (returned in `skipped`), not fatal. All valid orders are created in
   * one transaction and linked to a new OrderCheckoutBatch, which owns the one
   * Razorpay order for the grand total. The single-order flow is unaffected.
   */
  async createBulkCheckout(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    items: Array<{
      creatorId: string;
      packageId?: string;
      addOnIds?: string[];
    }>;
    couponCode?: string | null;
    /** See {@link createCheckout} — replayed on each child order's Purchase. */
    metaFbp?: string | null;
    metaFbc?: string | null;
    utmSource?: string | null;
    utmMedium?: string | null;
    utmCampaign?: string | null;
  }): Promise<BulkCheckoutSessionResult> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    type DraftForItem = Awaited<
      ReturnType<OrdersService['computeOrderDraftForItem']>
    >;
    const drafts: Array<{ draft: DraftForItem }> = [];
    const skipped: BulkCheckoutSkippedItem[] = [];

    for (const item of params.items) {
      try {
        const draft = await this.computeOrderDraftForItem({
          creatorId: item.creatorId,
          packageId: item.packageId,
          addOnIds: item.addOnIds,
        });
        // Offline / on-a-break creators stay in the wishlist but can't be
        // ordered — skip them so the rest of the cart still checks out.
        if (!draft.available) {
          skipped.push({
            creatorId: item.creatorId,
            packageId: item.packageId,
            reason: 'Creator is currently unavailable',
          });
          continue;
        }
        drafts.push({ draft });
      } catch (err) {
        skipped.push({
          creatorId: item.creatorId,
          packageId: item.packageId,
          reason: err instanceof Error ? err.message : 'Invalid item',
        });
      }
    }

    if (drafts.length === 0) {
      throw new BadRequestException('No valid creators to checkout');
    }

    const currency = 'INR';
    type DraftForBulk = (typeof drafts)[number]['draft'];

    // "First order free": each promo creator's first order for this brand is
    // free (₹0). Only the first occurrence per creator in this cart is free.
    const freeSet = await this.firstOrderFreeEligibleCreatorIds(
      owner,
      drafts.map((d) => d.draft.pkg.creatorId),
    );
    const consumedFree = new Set<string>();
    const enriched = drafts.map(({ draft }) => {
      const creatorId = draft.pkg.creatorId;
      const free = freeSet.has(creatorId) && !consumedFree.has(creatorId);
      if (free) consumedFree.add(creatorId);
      return { draft, free, childGross: draft.amountPaise };
    });

    // A cart-level coupon applies only to the PAID (non-free) items. Its discount
    // is split across those in proportion to their gross.
    const paidIndexes = enriched
      .map((e, i) => (e.free ? -1 : i))
      .filter((i) => i >= 0);
    const couponGrossTotalPaise = paidIndexes.reduce(
      (sum, i) => sum + enriched[i].childGross,
      0,
    );
    const resolvedCoupon =
      couponGrossTotalPaise > 0
        ? await this.coupons.resolveForCheckout({
            code: params.couponCode,
            ...owner,
            grossPaise: couponGrossTotalPaise,
          })
        : null;
    const totalDiscountPaise = resolvedCoupon?.discountAmountPaise ?? 0;
    const paidDiscounts = allocateDiscountAcrossOrders(
      paidIndexes.map((i) => enriched[i].childGross),
      totalDiscountPaise,
    );
    const discountByIndex = new Map<number, number>();
    paidIndexes.forEach((i, k) => discountByIndex.set(i, paidDiscounts[k]));

    type PlanItem = {
      draft: DraftForBulk;
      free: boolean;
      childGross: number;
      childDiscount: number;
      childNet: number;
    };
    const plan: PlanItem[] = enriched.map((e, i) => {
      const childDiscount = e.free ? 0 : (discountByIndex.get(i) ?? 0);
      const childNet = e.free ? 0 : e.childGross - childDiscount;
      return { ...e, childDiscount, childNet };
    });
    const netTotalPaise = plan.reduce((sum, p) => sum + p.childNet, 0);

    // Per-child order fields (status/paidAt/checkoutBatchId are added per branch).
    const buildChildData = (p: PlanItem) => ({
      ...owner,
      ...this.attributionCreateData(actor),
      creatorId: p.draft.pkg.creatorId,
      creatorPackageId: p.draft.pkg.id,
      packageNameSnapshot: p.draft.pkg.name,
      deliverablesSnapshot: p.draft.pkg
        .deliverables as unknown as Prisma.InputJsonValue,
      priceAmountSnapshot: p.draft.pkg.priceAmount,
      currency,
      deliveryDaysSnapshot: p.draft.effectiveDeliveryDays,
      maxRevisionsSnapshot: p.draft.maxRevisionsSnapshot,
      addOnsSnapshot: p.draft.addOnsSnapshot,
      addOnsTotalSnapshot: p.draft.addOnsTotalDecimal,
      expectedAmountPaise: p.childNet,
      isFreeOrder: p.free,
      couponId: p.free ? null : (resolvedCoupon?.couponId ?? null),
      couponCodeSnapshot: p.free ? null : (resolvedCoupon?.code ?? null),
      couponNameSnapshot: p.free ? null : (resolvedCoupon?.name ?? null),
      discountTypeSnapshot: p.free
        ? null
        : (resolvedCoupon?.discountType ?? null),
      discountAmountPaise: p.childDiscount,
      grossAmountPaise: p.free ? 0 : p.childGross,
      // One payment, many orders: every child carries the buyer's attribution,
      // so each one's Purchase can be matched on its own.
      ...metaAttributionWriteData(params),
      ...utmAttributionWriteData(params),
    });

    // Zero-rupee cart: a full-value (e.g. 100%) coupon covers the whole cart, so
    // there is nothing to charge. Place every order directly and skip Razorpay.
    if (netTotalPaise === 0) {
      const { batchId, orderIds } = await this.prisma.$transaction(
        async (tx) => {
          const batch = await tx.orderCheckoutBatch.create({
            data: {
              ...owner,
              ...this.attributionCreateData(actor),
              currency,
              expectedAmountPaise: 0,
              status: 'PAID',
              paidAt: new Date(),
              couponId: resolvedCoupon?.couponId ?? null,
              couponCodeSnapshot: resolvedCoupon?.code ?? null,
              couponNameSnapshot: resolvedCoupon?.name ?? null,
              discountAmountPaise: totalDiscountPaise,
              grossAmountPaise: couponGrossTotalPaise,
            },
            select: { id: true },
          });
          const ids: string[] = [];
          for (const p of plan) {
            const order = await tx.order.create({
              data: {
                ...buildChildData(p),
                status: 'BRIEF_SUBMISSION_PENDING',
                paidAt: new Date(),
                checkoutBatchId: batch.id,
              },
              select: { id: true },
            });
            ids.push(order.id);
          }
          if (resolvedCoupon) {
            await this.coupons.recordRedemption(
              {
                couponId: resolvedCoupon.couponId,
                ...owner,
                checkoutBatchId: batch.id,
                discountAmountPaise: totalDiscountPaise,
              },
              tx,
            );
          }
          return { batchId: batch.id, orderIds: ids };
        },
      );
      for (const orderId of orderIds) {
        void this.notifyBrandOfAgencyPlacedOrder(orderId);
        await this.orderRealtime.emitOrderPayment({
          orderId,
          kind: 'captured',
          audience: 'brand_and_creator',
          meta: { zeroRupee: true },
        });
        void this.firePurchaseMetaEvent(orderId);
      }
      this.logger.log(
        `bulk zero-rupee batch=${batchId} orders=${orderIds.length} grossPaise=${couponGrossTotalPaise} free=${consumedFree.size} (no Razorpay)`,
      );
      return {
        batchId,
        razorpayOrderId: '',
        amountPaise: 0,
        currency,
        razorpayKeyId: this.razorpay.getPublicKeyId(),
        orderCount: orderIds.length,
        orderIds,
        skipped,
        grossAmountPaise: couponGrossTotalPaise,
        discountAmountPaise: totalDiscountPaise,
        ...(resolvedCoupon ? { couponCode: resolvedCoupon.code } : {}),
        free: true,
      };
    }

    const { batchId, orderIds } = await this.prisma.$transaction(async (tx) => {
      const batch = await tx.orderCheckoutBatch.create({
        data: {
          ...owner,
          ...this.attributionCreateData(actor),
          currency,
          expectedAmountPaise: netTotalPaise,
          status: 'PENDING_PAYMENT',
          couponId: resolvedCoupon?.couponId ?? null,
          couponCodeSnapshot: resolvedCoupon?.code ?? null,
          couponNameSnapshot: resolvedCoupon?.name ?? null,
          discountAmountPaise: totalDiscountPaise,
          grossAmountPaise: couponGrossTotalPaise,
        },
        select: { id: true },
      });

      const ids: string[] = [];
      for (const p of plan) {
        const order = await tx.order.create({
          data: {
            ...buildChildData(p),
            status: 'PENDING_PAYMENT',
            checkoutBatchId: batch.id,
          },
          select: { id: true },
        });
        ids.push(order.id);
      }

      return { batchId: batch.id, orderIds: ids };
    });

    // One Razorpay order for the whole cart, linked to the batch. Created after
    // the DB transaction (external call) — mirrors the single-order flow, where
    // an order exists briefly before its Razorpay order is attached.
    const rzpOrder = await this.razorpay.createOrder({
      amountPaise: netTotalPaise,
      currency,
      receipt: batchId,
      notes: {
        checkoutBatchId: batchId,
        brandProfileId: actor.brandId ?? actor.agencyId!,
        kind: 'bulk',
      },
    });
    await this.prisma.orderCheckoutBatch.update({
      where: { id: batchId },
      data: { razorpayOrderId: rzpOrder.id },
    });

    this.logger.log(
      `bulk checkout batch=${batchId} orders=${orderIds.length} skipped=${skipped.length} free=${consumedFree.size} grossPaise=${couponGrossTotalPaise} discountPaise=${totalDiscountPaise} netPaise=${netTotalPaise}`,
    );

    return {
      batchId,
      razorpayOrderId: rzpOrder.id,
      amountPaise: netTotalPaise,
      currency,
      razorpayKeyId: this.razorpay.getPublicKeyId(),
      orderCount: orderIds.length,
      orderIds,
      skipped,
      grossAmountPaise: couponGrossTotalPaise,
      discountAmountPaise: totalDiscountPaise,
      ...(resolvedCoupon ? { couponCode: resolvedCoupon.code } : {}),
    };
  }

  async resumeCheckout(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    orderId: string;
  }): Promise<CheckoutSessionResult> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        creatorPackageId: true,
        status: true,
        currency: true,
        expectedAmountPaise: true,
        creditsAppliedPaise: true,
        priceAmountSnapshot: true,
        addOnsTotalSnapshot: true,
        addOnsSnapshot: true,
        razorpayOrderId: true,
      },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    this.brandAccess.assertOwnsOrder(order, actor);
    if (order.status !== 'PENDING_PAYMENT') {
      throw new BadRequestException('Order is not awaiting payment');
    }
    if (!order.creatorPackageId) {
      throw new BadRequestException('Order cannot be paid');
    }
    if (order.expectedAmountPaise <= 0) {
      throw new BadRequestException('Invalid checkout amount');
    }

    // Razorpay only charges the portion not covered by reserved store credit.
    const razorpayChargePaise =
      order.expectedAmountPaise - order.creditsAppliedPaise;
    if (razorpayChargePaise <= 0) {
      throw new BadRequestException('Invalid checkout amount');
    }

    const packageAmountPaise = toPaise(order.priceAmountSnapshot);
    const addOnsAmountPaise =
      order.addOnsTotalSnapshot === null
        ? 0
        : toPaise(order.addOnsTotalSnapshot);
    const addOnsCount = extractAddOnIdsFromSnapshot(
      order.addOnsSnapshot,
    ).length;

    let razorpayOrderId = order.razorpayOrderId;
    if (!razorpayOrderId) {
      razorpayOrderId = await this.createRazorpayOrderForPlatformOrder({
        orderId: order.id,
        amountPaise: razorpayChargePaise,
        currency: order.currency,
        brandProfileId: actor.brandId ?? actor.agencyId!,
        creatorProfileId: order.creatorId,
        creatorPackageId: order.creatorPackageId,
      });
      await this.updateOrder({
        where: { id: order.id },
        data: { razorpayOrderId },
      });
    }

    return this.buildCheckoutSessionResult({
      orderId: order.id,
      razorpayOrderId,
      amountPaise: razorpayChargePaise,
      currency: order.currency,
      packageAmountPaise,
      addOnsAmountPaise,
      addOnsCount,
      creditsAppliedPaise: order.creditsAppliedPaise,
    });
  }

  /**
   * Start the "no order in 30 days" win-back drip off a paid order. Keyed by the
   * order id, so each paid order schedules its own 30-day check; the drip only
   * sends if the brand still has not ordered again by then, and a later order
   * starts a fresh one. Agency-placed orders carry the brand id, so the brand is
   * still the recipient. A null brand id (pure-agency order) is a no-op.
   */
  private scheduleBrandWinBack(
    brandId: string | null,
    orderId: string,
    paidAt: Date,
  ): void {
    if (!brandId) return;
    void this.events.emit('brand-no-recent-order', {
      entityId: brandId,
      occurrenceKey: orderId,
      occurredAt: paidAt,
    });
  }

  /**
   * Start the "no order in 30 days" win-back drip off a paid order the AGENCY
   * owns (a pure-agency purchase: `agencyId` set, `brandId` null). Same shape as
   * {@link scheduleBrandWinBack} but keyed to the agency. On an agency-on-behalf
   * order the brand owns it and `agencyId` is null, so this correctly no-ops —
   * the brand win-back fires instead. A null agency id is a no-op.
   */
  private scheduleAgencyWinBack(
    agencyId: string | null,
    orderId: string,
    paidAt: Date,
  ): void {
    if (!agencyId) return;
    void this.events.emit('agency-no-recent-order', {
      entityId: agencyId,
      occurrenceKey: orderId,
      occurredAt: paidAt,
    });
  }

  async markPaidFromWebhook(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    paidAt: Date;
    /** Payment amount in paise from Razorpay (optional but recommended) */
    amountPaise?: number;
  }): Promise<string | null> {
    const order = await this.prisma.order.findUnique({
      where: { razorpayOrderId: params.razorpayOrderId },
      select: {
        id: true,
        status: true,
        expectedAmountPaise: true,
        creditsAppliedPaise: true,
        brandId: true,
        agencyId: true,
        couponId: true,
        discountAmountPaise: true,
        razorpayPaymentId: true,
      },
    });
    if (!order) return null;

    // Razorpay redelivers a webhook until it gets a 2xx, and retries one that
    // timed out on our side, so the same `payment.captured` arrives more than
    // once as a matter of course. Recognising the payment id makes a replay a
    // no-op rather than "this order is not payable" — which, below, is a state
    // that gets the money sent back. Without this guard every redelivery of a
    // perfectly good capture would look exactly like a refund we owe.
    if (order.razorpayPaymentId === params.razorpayPaymentId) {
      this.logger.debug(
        `[payment] payment.captured replay ignored order=${order.id} ` +
          `payment=${params.razorpayPaymentId} status=${order.status}`,
      );
      return null;
    }

    if (order.status !== 'PENDING_PAYMENT') {
      return this.settleCaptureOnClosedOrder(order, params);
    }

    // Razorpay only charged the portion NOT covered by store credit. The credit
    // was already reserved (debited) at checkout, so verify the captured amount
    // against the remainder and do not touch the wallet here.
    const razorpayChargePaise =
      order.expectedAmountPaise - order.creditsAppliedPaise;
    if (
      razorpayChargePaise > 0 &&
      params.amountPaise != null &&
      razorpayChargePaise !== params.amountPaise
    ) {
      this.logger.warn(
        `payment.captured amount mismatch order=${order.id} expectedChargePaise=${razorpayChargePaise} gotPaise=${params.amountPaise} — not marking paid`,
      );
      return null;
    }

    await this.updateOrder({
      where: { id: order.id },
      data: {
        status: 'BRIEF_SUBMISSION_PENDING',
        paidAt: params.paidAt,
        razorpayPaymentId: params.razorpayPaymentId,
      },
    });

    // Win-back: schedule the 30-day "haven't ordered lately" drip off this
    // order — for the brand, or the agency on a pure-agency order.
    this.scheduleBrandWinBack(order.brandId, order.id, params.paidAt);
    this.scheduleAgencyWinBack(order.agencyId, order.id, params.paidAt);

    // Consume the coupon now that payment succeeded (one use per brand).
    if (order.couponId && (order.brandId || order.agencyId)) {
      await this.coupons.recordRedemption({
        couponId: order.couponId,
        brandId: order.brandId,
        agencyId: order.agencyId,
        orderId: order.id,
        discountAmountPaise: order.discountAmountPaise,
      });
    }

    void this.firePurchaseMetaEvent(order.id);

    this.logger.log(
      `[payment] captured order marked PAID order=${order.id} payment=${params.razorpayPaymentId} amountPaise=${params.amountPaise ?? 'n/a'}`,
    );
    return order.id;
  }

  /**
   * The shape {@link settleCaptureOnClosedOrder} and its helpers need: enough
   * of the order to decide between reviving it and sending the money back.
   */
  private static readonly LATE_CAPTURE_SELECT = {
    id: true,
    status: true,
    expectedAmountPaise: true,
    creditsAppliedPaise: true,
    brandId: true,
    agencyId: true,
    couponId: true,
    discountAmountPaise: true,
    razorpayPaymentId: true,
  } as const;

  /**
   * A `payment.captured` for an order that is no longer awaiting payment.
   *
   * Razorpay Orders created through the Orders API never expire — there is no
   * `expire_by` on a non-partial order — so the charge stays payable long
   * after the brand walked away. HOW long is a Dashboard setting: Payment
   * Capture's auto-capture timeout. At its 12-minute minimum a capture could
   * never outlive the reclaim sweep ({@link CheckoutExpiryService}, 30 min),
   * so this branch was unreachable and Razorpay auto-refunded late
   * authorisations itself. At the 3-day maximum it is an ordinary Tuesday:
   * Razorpay honours a bank's late authorisation for up to three days and
   * captures the money whatever we did with the order meanwhile.
   *
   * Two outcomes, in order of preference:
   *   - the order was closed by US, by the reclaim sweep, and the brand has
   *     not spent the credit that came back: take the money and give them the
   *     order they paid for ({@link reviveExpiredOrderOnLateCapture});
   *   - anything else — a superseded draft, a rejected order, a brand who has
   *     since spent the credit: we cannot deliver what was charged for, so the
   *     amount goes to their Credits balance
   *     ({@link creditUnfulfillableCaptureToWallet}), the same place a
   *     cancelled paid order's money goes, to spend or withdraw.
   *
   * Either way the capture is never silently dropped. Before this it was: the
   * webhook logged an error and raised a Sentry issue asking a human to sort
   * out, which is fine at one a quarter and not fine at the three-day window's
   * rate.
   */
  private async settleCaptureOnClosedOrder(
    order: Prisma.OrderGetPayload<{
      select: typeof OrdersService.LATE_CAPTURE_SELECT;
    }>,
    params: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      paidAt: Date;
      amountPaise?: number;
    },
  ): Promise<string | null> {
    if (String(order.status) === 'PAYMENT_EXPIRED') {
      const revived = await this.reviveExpiredOrderOnLateCapture(order, params);
      if (revived) return order.id;
    }

    await this.creditUnfulfillableCaptureToWallet(order, params);
    return null;
  }

  /**
   * Turn an expired checkout back into a live order, because the brand has now
   * actually paid for it.
   *
   * The sweep only ever closes orders the brand abandoned, and closing one
   * returns the store credit it had reserved. So reviving means re-reserving
   * that credit: Razorpay was only ever asked for the part credit did not
   * cover, and without the wallet side the brand would get the order for less
   * than it costs. If they have spent the credit in the meantime the
   * re-reservation throws, the whole revival rolls back, and the caller
   * credits the captured amount instead — which is the right answer, since
   * there is no longer enough money on the table to place the order.
   *
   * Returns false (rather than throwing) for every "cannot revive" case, so
   * the caller always has the wallet credit to fall back on.
   */
  private async reviveExpiredOrderOnLateCapture(
    order: Prisma.OrderGetPayload<{
      select: typeof OrdersService.LATE_CAPTURE_SELECT;
    }>,
    params: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      paidAt: Date;
      amountPaise?: number;
    },
  ): Promise<boolean> {
    // The same amount guard as the ordinary paid path. Reviving re-reserves
    // the credit at the figure the order was priced with, so a capture for a
    // different amount is not this order's charge and must not buy it.
    const razorpayChargePaise =
      order.expectedAmountPaise - order.creditsAppliedPaise;
    if (
      razorpayChargePaise > 0 &&
      params.amountPaise != null &&
      razorpayChargePaise !== params.amountPaise
    ) {
      this.logger.warn(
        `late capture amount mismatch order=${order.id} ` +
          `expectedChargePaise=${razorpayChargePaise} gotPaise=${params.amountPaise} — crediting instead of reviving`,
      );
      return false;
    }

    try {
      const revived = await this.prisma.$transaction(async (tx) => {
        // Conditional write, not read-then-write: the reclaim sweep, a
        // redelivered webhook and this call all race for the same row, and the
        // status is what decides who owns it.
        const { count } = await tx.order.updateMany({
          where: {
            id: order.id,
            status: 'PAYMENT_EXPIRED' as never,
            paidAt: null,
          },
          data: {
            status: 'BRIEF_SUBMISSION_PENDING' as never,
            paidAt: params.paidAt,
            razorpayPaymentId: params.razorpayPaymentId,
            // What `updateOrder`'s inbox enrichment would have added: an
            // expired checkout has no chat yet, and this order is about to
            // show up in both sides' inboxes.
            lastChatActivityAt: new Date(),
          },
        });
        if (count === 0) return false;

        // Throws BadRequestException if the brand has since spent it, which
        // rolls back the status flip above with it.
        if (order.creditsAppliedPaise > 0) {
          await this.wallet.reserveForCheckout(
            {
              brandId: order.brandId,
              agencyId: order.agencyId,
              orderId: order.id,
              amountPaise: order.creditsAppliedPaise,
            },
            tx,
          );
        }
        return true;
      });

      if (!revived) return false;
    } catch (err) {
      this.logger.warn(
        `late capture could not revive order=${order.id}: ` +
          `${(err as Error)?.message} — crediting instead`,
      );
      return false;
    }

    // From here the row is committed and the order is live, so everything the
    // ordinary paid path does after its own write applies here too.
    this.scheduleBrandWinBack(order.brandId, order.id, params.paidAt);
    this.scheduleAgencyWinBack(order.agencyId, order.id, params.paidAt);

    if (order.couponId && (order.brandId || order.agencyId)) {
      await this.coupons.recordRedemption({
        couponId: order.couponId,
        brandId: order.brandId,
        agencyId: order.agencyId,
        orderId: order.id,
        discountAmountPaise: order.discountAmountPaise,
      });
    }

    void this.firePurchaseMetaEvent(order.id);

    // Worth a Sentry breadcrumb even though it ended well: an order going live
    // days after checkout will read as a bug to whoever sees it next, and the
    // rate here is what says whether the auto-capture window is set sensibly.
    const message =
      `[payment] late capture revived an expired order order=${order.id} ` +
      `payment=${params.razorpayPaymentId} paise=${params.amountPaise ?? 'unknown'} ` +
      `creditsRereservedPaise=${order.creditsAppliedPaise}`;
    this.logger.warn(message);
    Sentry.captureMessage(message, {
      level: 'warning',
      tags: { area: 'payments', reason: 'capture_after_expiry_revived' },
      extra: {
        orderId: order.id,
        amountPaise: params.amountPaise ?? null,
        creditsAppliedPaise: order.creditsAppliedPaise,
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
      },
    });
    return true;
  }

  /**
   * Hand a capture we cannot fulfil back to the brand the way every refund on
   * this platform works: as store credit.
   *
   * Nothing here calls the Razorpay refund API, deliberately. Money that comes
   * back on this platform lands in the buyer's wallet ("Credits") — a
   * cancelled paid order does exactly this, through this same
   * `creditOrderCancellation` — and it leaves by a withdrawal request that an
   * admin checks and settles by hand. A gateway refund would route around
   * both, and around the ledger every other return is recorded in.
   *
   * The status transition is the lock. Only an order that was never paid moves
   * to CANCELLED_CREDITED, and only once, so a redelivered webhook cannot
   * credit the wallet twice and a revival racing this cannot do both.
   *
   * An order already carrying a DIFFERENT `razorpayPaymentId` has been paid
   * for by another payment, and crediting against it would hand the brand the
   * order AND its money: that keeps the old behaviour and asks for a human.
   * (Razorpay allows one successful payment per Order, so it should not arise.)
   */
  private async creditUnfulfillableCaptureToWallet(
    order: Prisma.OrderGetPayload<{
      select: typeof OrdersService.LATE_CAPTURE_SELECT;
    }>,
    params: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      paidAt: Date;
      amountPaise?: number;
    },
  ): Promise<void> {
    // What Razorpay actually took. The order's own figure is the fallback for
    // a webhook that omitted the amount: credit only ever covers the part
    // Razorpay charged, since store credit was returned when the sweep closed
    // the checkout.
    const capturedPaise =
      params.amountPaise ??
      order.expectedAmountPaise - order.creditsAppliedPaise;

    const context = {
      orderId: order.id,
      orderStatus: String(order.status),
      amountPaise: params.amountPaise ?? null,
      capturedPaise,
      razorpayOrderId: params.razorpayOrderId,
      razorpayPaymentId: params.razorpayPaymentId,
    };

    // Already credited by an earlier delivery of this webhook.
    if (String(order.status) === 'CANCELLED_CREDITED') {
      this.logger.warn(
        `[payment] late capture already credited order=${order.id} — ignoring replay`,
      );
      return;
    }

    const creditable =
      order.razorpayPaymentId == null &&
      capturedPaise > 0 &&
      (order.brandId != null || order.agencyId != null) &&
      LATE_CAPTURE_CREDITABLE_STATUSES.includes(String(order.status));

    if (!creditable) {
      const message =
        `payment.captured arrived for an order that is no longer payable ` +
        `order=${order.id} status=${order.status} ` +
        `paise=${params.amountPaise ?? 'unknown'} — refund required`;
      this.logger.error(message);
      Sentry.captureException(new Error(message), {
        tags: { area: 'payments', reason: 'capture_after_expiry' },
        extra: context,
      });
      return;
    }

    const reason =
      'Payment reached us after this checkout had closed, so the order could ' +
      'not be placed. The amount is in your Credits balance to spend or withdraw.';

    let credited = false;
    try {
      credited = await this.prisma.$transaction(async (tx) => {
        // Conditional write, not read-then-write: a revival and a redelivered
        // webhook race this for the same row, and the status is what decides
        // who owns the money.
        const { count } = await tx.order.updateMany({
          where: {
            id: order.id,
            status: { in: LATE_CAPTURE_CREDITABLE_STATUSES as never },
            razorpayPaymentId: null,
          },
          data: {
            status: 'CANCELLED_CREDITED' as never,
            // Recorded so the next delivery of this webhook is a recognised
            // replay, and so admin can tie the credit to a real payment.
            razorpayPaymentId: params.razorpayPaymentId,
            cancellationReason: reason,
            cancelledAt: new Date(),
          },
        });
        if (count === 0) return false;

        await this.wallet.creditOrderCancellation(
          {
            brandId: order.brandId,
            agencyId: order.agencyId,
            orderId: order.id,
            amountPaise: capturedPaise,
            reason,
          },
          tx,
        );
        return true;
      });
    } catch (err) {
      // We took money and could not give it back. The only case left that
      // needs a person.
      const message =
        `payment.captured arrived for an order that is no longer payable AND ` +
        `the store credit could not be issued order=${order.id} ` +
        `status=${order.status} payment=${params.razorpayPaymentId} ` +
        `paise=${capturedPaise} — credit by hand: ${(err as Error)?.message}`;
      this.logger.error(message);
      Sentry.captureException(new Error(message), {
        tags: {
          area: 'payments',
          reason: 'capture_after_expiry_credit_failed',
        },
        extra: { ...context, creditError: (err as Error)?.message ?? null },
      });
      return;
    }

    if (!credited) {
      this.logger.warn(
        `[payment] late capture credit skipped order=${order.id} — another writer settled it first`,
      );
      return;
    }

    // The brand's Credits balance just changed without them doing anything, so
    // say so on whatever they have open.
    await this.orderRealtime
      .emitOrderPayment({
        orderId: order.id,
        kind: 'refund_processed',
        audience: 'brand_only',
        meta: {
          razorpayPaymentId: params.razorpayPaymentId,
          creditedPaise: capturedPaise,
        },
      })
      .catch((err) =>
        this.logger.warn(
          `late capture realtime failed for ${order.id}: ${(err as Error)?.message}`,
        ),
      );

    const message =
      `[credits] late capture credited to wallet order=${order.id} ` +
      `status=${order.status} payment=${params.razorpayPaymentId} ` +
      `paise=${capturedPaise} brand=${order.brandId ?? order.agencyId}`;
    this.logger.warn(message);
    Sentry.captureMessage(message, {
      level: 'warning',
      tags: { area: 'payments', reason: 'capture_after_expiry_credited' },
      extra: context,
    });
  }

  /**
   * payment.captured for a bulk-checkout batch: mark every child order paid in
   * one transaction and flip the batch to PAID. Returns the paid order ids (for
   * per-order realtime fan-out) or null if the razorpayOrderId isn't a batch,
   * the batch is already settled, or the captured amount doesn't match the
   * batch total. The single-order path ({@link markPaidFromWebhook}) is tried
   * first by the webhook; this handles the case where that returns null.
   */
  async markBatchPaidFromWebhook(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    paidAt: Date;
    amountPaise?: number;
  }): Promise<string[] | null> {
    const batch = await this.prisma.orderCheckoutBatch.findUnique({
      where: { razorpayOrderId: params.razorpayOrderId },
      select: {
        id: true,
        status: true,
        expectedAmountPaise: true,
        brandId: true,
        agencyId: true,
        couponId: true,
        discountAmountPaise: true,
      },
    });
    if (!batch) return null;

    // idempotent: if already settled, do nothing
    if (batch.status !== 'PENDING_PAYMENT') return null;

    if (
      batch.expectedAmountPaise > 0 &&
      params.amountPaise != null &&
      batch.expectedAmountPaise !== params.amountPaise
    ) {
      this.logger.warn(
        `payment.captured amount mismatch batch=${batch.id} expectedPaise=${batch.expectedAmountPaise} gotPaise=${params.amountPaise} — not marking paid`,
      );
      return null;
    }

    const orders = await this.prisma.order.findMany({
      where: { checkoutBatchId: batch.id, status: 'PENDING_PAYMENT' },
      select: { id: true },
    });

    await this.prisma.$transaction(async (tx) => {
      for (const o of orders) {
        await this.updateOrder(
          {
            where: { id: o.id },
            data: {
              status: 'BRIEF_SUBMISSION_PENDING',
              paidAt: params.paidAt,
              // Copy the shared payment id onto each order so per-order records
              // (and the existing refund lookup) still resolve.
              razorpayPaymentId: params.razorpayPaymentId,
            },
          },
          tx,
        );
      }
      await tx.orderCheckoutBatch.update({
        where: { id: batch.id },
        data: {
          status: 'PAID',
          paidAt: params.paidAt,
          razorpayPaymentId: params.razorpayPaymentId,
        },
      });

      // Consume the cart-level coupon once for the whole batch (one use / brand).
      if (batch.couponId && (batch.brandId || batch.agencyId)) {
        await this.coupons.recordRedemption(
          {
            couponId: batch.couponId,
            brandId: batch.brandId,
            agencyId: batch.agencyId,
            checkoutBatchId: batch.id,
            discountAmountPaise: batch.discountAmountPaise,
          },
          tx,
        );
      }
    });

    for (const o of orders) {
      void this.firePurchaseMetaEvent(o.id);
      // Win-back: one 30-day check per order, carrying the batch's brand or
      // agency owner (exactly one is set).
      this.scheduleBrandWinBack(batch.brandId, o.id, params.paidAt);
      this.scheduleAgencyWinBack(batch.agencyId, o.id, params.paidAt);
    }

    this.logger.log(
      `[payment] captured bulk batch marked PAID batch=${batch.id} orders=${orders.length} payment=${params.razorpayPaymentId} amountPaise=${params.amountPaise ?? 'n/a'}`,
    );

    return orders.map((o) => o.id);
  }

  /**
   * payment.failed webhook: do not advance the order. Stays PENDING_PAYMENT so the brand can retry checkout.
   * If the order already left PENDING_PAYMENT (e.g. race with payment.captured), no update.
   */
  async onPaymentFailedFromWebhook(params: {
    razorpayOrderId: string;
    razorpayPaymentId?: string;
    errorDescription?: string;
    errorCode?: string;
    errorSource?: string;
    errorStep?: string;
  }): Promise<string | null> {
    const order = await this.prisma.order.findUnique({
      where: { razorpayOrderId: params.razorpayOrderId },
      select: {
        id: true,
        status: true,
        brandId: true,
        agencyId: true,
        creditsAppliedPaise: true,
      },
    });
    if (!order) return null;

    if (String(order.status) !== 'PENDING_PAYMENT') {
      this.logger.debug(
        `payment.failed ignored for order ${order.id} status=${String(order.status)}`,
      );
      return null;
    }

    // Partial-credit checkout that failed at the gateway: return the reserved
    // store credit to the brand. The Razorpay charge was only for the remainder
    // (net − credit), so once the credit is returned the order can no longer be
    // honoured for that reduced amount — it is closed (REJECTED) and the brand
    // re-checks out fresh (which reserves credit again). Ordinary cash orders
    // stay PENDING_PAYMENT so the brand can simply retry the same payment.
    if (order.creditsAppliedPaise > 0) {
      if (!order.brandId && !order.agencyId) {
        throw new BadRequestException(
          'Store credit release requires a brand or agency order',
        );
      }
      await this.prisma.$transaction(async (tx) => {
        await this.wallet.releaseCheckoutReservation(
          {
            brandId: order.brandId,
            agencyId: order.agencyId,
            orderId: order.id,
            amountPaise: order.creditsAppliedPaise,
          },
          tx,
        );
        await this.updateOrder(
          {
            where: { id: order.id },
            data: {
              status: 'REJECTED',
              creditsAppliedPaise: 0,
              cancelledAt: new Date(),
              cancellationReason: PAYMENT_FAILED_CREDIT_RETURNED_REASON,
            },
          },
          tx,
        );
      });
      this.logger.log(
        `[credits] payment.failed order=${order.id} → returned ${order.creditsAppliedPaise} paise credit to brand=${order.brandId} and closed the failed checkout`,
      );
      return order.id;
    }

    this.logger.log(
      `payment.failed order=${order.id} payment=${params.razorpayPaymentId ?? '?'} code=${params.errorCode ?? '?'} source=${params.errorSource ?? '?'} step=${params.errorStep ?? '?'} ${params.errorDescription ?? ''} — status remains PENDING_PAYMENT`,
    );
    return order.id;
  }

  /**
   * A brief asking for an on-location shoot (outdoor / a location the brand
   * picks) only makes sense if the order pays for the creator to get there.
   * Shoot location is chosen in the brief, long after checkout, so a brand that
   * skipped the travel add-on must buy it here before the brief can be
   * submitted — on EVERY path into an order (the order-linked brief form, a
   * saved brief pushed to orders, support acting on a brand's behalf), which is
   * why this lives next to the write and not in the form.
   *
   * Creators who don't offer travel at all are the exception: there is nothing
   * to buy, so the brief goes through and the brand is warned in the UI that
   * the creator may reject it.
   */
  private async assertTravelAddOnSatisfied(params: {
    creatorId: string;
    addOnsSnapshot: Prisma.JsonValue;
    shootLocationKind: string | null;
  }): Promise<void> {
    if (
      !params.shootLocationKind ||
      !TRAVEL_REQUIRING_SHOOT_LOCATIONS.has(params.shootLocationKind)
    ) {
      return;
    }
    const travel = await this.resolveTravelAddOn(params.creatorId);
    if (!travel) return; // creator doesn't travel — warned, not blocked
    if (OrdersService.orderHasAddOnNamed(params.addOnsSnapshot, travel.name)) {
      return;
    }
    throw new BadRequestException(
      'This brief asks for an on-location shoot. Add the travel add-on to this order before submitting the brief, or choose a shoot location that does not need the creator to travel.',
    );
  }

  async submitBrief(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    orderId: string;
    briefId: string;
  }): Promise<void> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        status: true,
        briefSubmittedAt: true,
        addOnsSnapshot: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);
    if (order.status !== 'BRIEF_SUBMISSION_PENDING') {
      throw new BadRequestException('Order is not awaiting brief submission');
    }
    if (order.briefSubmittedAt) return; // idempotent

    const now = new Date();

    const brief = await this.prisma.brief.findFirst({
      where: {
        id: params.briefId,
        OR: [
          ...(order.brandId ? [{ brandId: order.brandId }] : []),
          ...(order.agencyId ? [{ agencyId: order.agencyId }] : []),
        ],
      },
      select: {
        id: true,
        willShipPhysicalProductToCreator: true,
        isProduct: true,
        productImageKey: true,
        shootLocationKind: true,
      },
    });
    if (!brief) {
      throw new NotFoundException('Brief not found for this brand');
    }
    if (brief.isProduct && !brief.productImageKey?.trim()) {
      throw new BadRequestException(
        'Brief must include a product image before it can be submitted to an order for product campaigns',
      );
    }
    await this.assertTravelAddOnSatisfied({
      creatorId: order.creatorId,
      addOnsSnapshot: order.addOnsSnapshot,
      shootLocationKind: brief.shootLocationKind,
    });

    await this.updateOrder({
      where: { id: order.id },
      data: {
        status: 'BRIEF_SUBMITTED',
        briefId: params.briefId,
        briefSubmittedAt: now,
        requiresPhysicalProductShipment: brief.willShipPhysicalProductToCreator,
      },
    });

    await this.orderRealtime.emitOrderBriefSubmitted({
      orderId: order.id,
      briefSubmittedAt: now,
    });

    void this.events.emit('order-brief-submitted-for-creator', {
      entityId: order.id,
      occurredAt: now,
    });

    // Confirmation to whoever placed the order — the brand, or the agency that
    // submitted the brief on its behalf. Routed by the event's toBrand resolver.
    void this.events.emit('order-placed-for-brand', {
      entityId: order.id,
      occurredAt: now,
    });
  }

  /**
   * Check that this order will still accept the brief after an edit, without
   * writing anything.
   *
   * Called by BriefsService before it forks the brief, so a rejected edit
   * never leaves an orphan copy behind. The window is BRIEF_SUBMITTED and
   * nothing else: before that there is no brief to revise, and from
   * BRIEF_ACCEPTED on the creator has agreed to the brief as written and may
   * already be shooting to it.
   */
  async assertBriefRevisable(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    orderId: string;
    briefId: string;
    isProduct: boolean;
    productImageKey: string | null;
    shootLocationKind: string | null;
  }): Promise<void> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        status: true,
        briefId: true,
        addOnsSnapshot: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);

    if (String(order.status) !== 'BRIEF_SUBMITTED') {
      throw new BadRequestException(
        "The brief can only be edited while it is awaiting the creator's response.",
      );
    }
    // Guards against revising a brief the order has since moved off — two
    // tabs open on the same order, the first one saving last.
    if (order.briefId !== params.briefId) {
      throw new BadRequestException(
        'This brief is no longer the one on this order. Reload the order and try again.',
      );
    }
    if (params.isProduct && !params.productImageKey?.trim()) {
      throw new BadRequestException(
        'Brief must include a product image before it can be submitted to an order for product campaigns',
      );
    }
    await this.assertTravelAddOnSatisfied({
      creatorId: order.creatorId,
      addOnsSnapshot: order.addOnsSnapshot,
      shootLocationKind: params.shootLocationKind,
    });
  }

  /**
   * Point an order at the revised copy of its brief.
   *
   * The order stays in BRIEF_SUBMITTED — the creator has not acted, and this
   * is still the same decision in front of them. `briefSubmittedAt` is reset
   * so the unanswered-brief reminder counts from the version they are actually
   * being asked to read, and `briefRevisedAt` is what the "Brief updated"
   * badge shows on both sides.
   *
   * No notification fires: the creator has an unanswered brief either way, and
   * a second email for the same decision is noise. The realtime event refreshes
   * a page that is already open.
   *
   * `requiresPhysicalProductShipment` is re-snapshotted because it decides
   * whether the delivery clock starts at acceptance or at product receipt, and
   * the edit may have turned shipping on or off.
   */
  async resubmitBrief(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    orderId: string;
    briefId: string;
    requiresPhysicalProductShipment: boolean;
  }): Promise<void> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: { id: true, brandId: true, agencyId: true, status: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);
    if (String(order.status) !== 'BRIEF_SUBMITTED') {
      throw new BadRequestException(
        "The brief can only be edited while it is awaiting the creator's response.",
      );
    }

    const now = new Date();
    await this.updateOrder({
      where: { id: order.id },
      data: {
        briefId: params.briefId,
        briefSubmittedAt: now,
        briefRevisedAt: now,
        requiresPhysicalProductShipment: params.requiresPhysicalProductShipment,
      },
    });

    await this.orderRealtime.emitOrderBriefSubmitted({
      orderId: order.id,
      briefSubmittedAt: now,
    });
  }

  async acceptBrief(params: {
    creatorUserId: string;
    orderId: string;
  }): Promise<AcceptBriefResponseDto> {
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { userId: params.creatorUserId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator profile not found');

    return this.applyBriefAcceptance({
      orderId: params.orderId,
      actorUserId: params.creatorUserId,
      requireCreatorId: creator.id,
    });
  }

  /**
   * Admin accepts the brief on the creator's behalf (support action). Same state
   * machine as the creator's own acceptance; skips the creator-ownership check
   * and records the acting admin (briefAcceptedByUserId — resolve their role to
   * tell it was support).
   */
  async adminAcceptBriefOnBehalf(params: {
    orderId: string;
    adminUserId: string;
  }): Promise<AcceptBriefResponseDto> {
    return this.applyBriefAcceptance({
      orderId: params.orderId,
      actorUserId: params.adminUserId,
    });
  }

  /**
   * Shared brief-acceptance transition. `requireCreatorId` enforces ownership for
   * the creator's own action; the admin path omits it. Records who accepted
   * (briefAcceptedByUserId) — resolve that user's role to tell whether it was the
   * creator or support.
   */
  private async applyBriefAcceptance(params: {
    orderId: string;
    actorUserId: string;
    requireCreatorId?: string;
  }): Promise<AcceptBriefResponseDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        creatorId: true,
        status: true,
        briefSubmittedAt: true,
        briefAcceptedAt: true,
        deliveryDaysSnapshot: true,
        requiresPhysicalProductShipment: true,
        deliveryDueAt: true,
        deliveryGraceDeadlineAt: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (params.requireCreatorId && order.creatorId !== params.requireCreatorId)
      throw new ForbiddenException('Not your order');

    if (String(order.status) === 'BRIEF_ACCEPTED') {
      if (!order.briefAcceptedAt) {
        throw new BadRequestException('Brief acceptance timestamp missing');
      }
      return {
        orderId: order.id,
        status: 'BRIEF_ACCEPTED',
        briefAcceptedAt: order.briefAcceptedAt,
        requiresPhysicalProductShipment: order.requiresPhysicalProductShipment,
        deliveryDueAt: order.deliveryDueAt,
        deliveryGraceDeadlineAt: order.deliveryGraceDeadlineAt,
      };
    }

    if (String(order.status) !== 'BRIEF_SUBMITTED') {
      throw new BadRequestException('Order is not awaiting brief acceptance');
    }
    if (!order.briefSubmittedAt) {
      throw new BadRequestException('No submitted brief on this order');
    }

    const now = new Date();
    const deadlines = order.requiresPhysicalProductShipment
      ? null
      : computeDeliveryDeadlines(now, order.deliveryDaysSnapshot);

    const updated = await this.updateOrder({
      where: { id: order.id },
      data: {
        status: 'BRIEF_ACCEPTED',
        briefAcceptedAt: now,
        briefAcceptedByUserId: params.actorUserId,
        ...(deadlines
          ? {
              deliveryDueAt: deadlines.deliveryDueAt,
              deliveryGraceDeadlineAt: deadlines.deliveryGraceDeadlineAt,
            }
          : {}),
      },
      select: {
        id: true,
        status: true,
        briefAcceptedAt: true,
        requiresPhysicalProductShipment: true,
        deliveryDueAt: true,
        deliveryGraceDeadlineAt: true,
      },
    });

    await this.orderRealtime.emitOrderBriefAccepted({
      orderId: order.id,
      briefAcceptedAt: now,
      deliveryDueAt: deadlines?.deliveryDueAt ?? null,
      deliveryGraceDeadlineAt: deadlines?.deliveryGraceDeadlineAt ?? null,
    });

    void this.events.emit('order-brief-accepted-for-brand', {
      entityId: order.id,
    });

    return {
      orderId: updated.id,
      status: updated.status,
      briefAcceptedAt: updated.briefAcceptedAt!,
      requiresPhysicalProductShipment: updated.requiresPhysicalProductShipment,
      deliveryDueAt: updated.deliveryDueAt,
      deliveryGraceDeadlineAt: updated.deliveryGraceDeadlineAt,
    };
  }

  /**
   * Creator rejects the brand-submitted brief. Only allowed while the order is
   * awaiting acceptance (BRIEF_SUBMITTED). Moves the order to REJECTED (the
   * existing refund path — an admin issues the Razorpay refund afterwards),
   * records the reason, and emails both parties with the note.
   */
  async rejectBrief(params: {
    creatorUserId: string;
    orderId: string;
    note: string;
  }): Promise<void> {
    const note = params.note?.trim();
    if (!note) {
      throw new BadRequestException('A rejection note is required');
    }

    const creator = await this.prisma.creatorProfile.findUnique({
      where: { userId: params.creatorUserId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator profile not found');

    await this.applyBriefTermination({
      orderId: params.orderId,
      onBehalfOf: 'CREATOR',
      actorUserId: params.creatorUserId,
      bySupport: false,
      note,
      allowedStatuses: ['BRIEF_SUBMITTED'],
      notAllowedMessage: 'Order is not awaiting brief acceptance',
      requireCreatorId: creator.id,
    });
  }

  /**
   * Brand cancels the order before the creator accepts — allowed while the
   * brief has not been submitted yet (BRIEF_SUBMISSION_PENDING) or has been
   * submitted but not yet accepted (BRIEF_SUBMITTED). Moves the order to
   * REJECTED (refund handled by an admin afterwards), records the reason, and
   * emails both parties with the note.
   */
  /**
   * The brand ends the order before the creator has accepted the brief.
   *
   * The reason arrives as one of a fixed set of options plus an optional note,
   * and both are kept: the code in `cancellationReasonCode` for counting, the
   * sentence in `cancellationReason` for the creator's email, the admin view
   * and the store-credit description. Resolving the sentence here rather than
   * trusting one sent by the client is what stops the stored text drifting
   * from the option the brand actually picked.
   */
  async cancelOrderByBrand(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    orderId: string;
    reasonCode: OrderCancellationReason;
    note?: string | null;
  }): Promise<void> {
    const note = params.note?.trim() ?? '';
    if (cancellationReasonRequiresNote(params.reasonCode) && !note) {
      throw new BadRequestException('A cancellation note is required');
    }
    const reasonText = buildCancellationReasonText(params.reasonCode, note);

    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    await this.applyBriefTermination({
      orderId: params.orderId,
      onBehalfOf: 'BRAND',
      actorUserId: params.actorUserId,
      bySupport: false,
      note: reasonText,
      reasonCode: params.reasonCode,
      allowedStatuses: ['BRIEF_SUBMISSION_PENDING', 'BRIEF_SUBMITTED'],
      notAllowedMessage:
        'Order can only be cancelled before the creator accepts the brief',
      requireOwnerActor: actor,
    });
  }

  /**
   * Admin rejects the brief on the creator's behalf (support action). Same
   * guards as the creator's own rejection; records the acting admin and notifies
   * both parties that support ended the order.
   */
  async adminRejectBriefOnBehalf(params: {
    orderId: string;
    adminUserId: string;
    note: string;
  }): Promise<void> {
    const note = params.note?.trim();
    if (!note) {
      throw new BadRequestException('A rejection note is required');
    }

    await this.applyBriefTermination({
      orderId: params.orderId,
      onBehalfOf: 'CREATOR',
      actorUserId: params.adminUserId,
      bySupport: true,
      note,
      allowedStatuses: ['BRIEF_SUBMITTED'],
      notAllowedMessage: 'Order is not awaiting brief acceptance',
    });
  }

  /**
   * Admin cancels the order on the brand's behalf (support action). Same guards
   * as the brand's own cancellation; records the acting admin and notifies both
   * parties that support ended the order.
   */
  async adminCancelOrderOnBehalf(params: {
    orderId: string;
    adminUserId: string;
    note: string;
  }): Promise<void> {
    const note = params.note?.trim();
    if (!note) {
      throw new BadRequestException('A cancellation note is required');
    }

    await this.applyBriefTermination({
      orderId: params.orderId,
      onBehalfOf: 'BRAND',
      actorUserId: params.adminUserId,
      bySupport: true,
      note,
      allowedStatuses: ['BRIEF_SUBMISSION_PENDING', 'BRIEF_SUBMITTED'],
      notAllowedMessage:
        'Order can only be cancelled before the creator accepts the brief',
    });
  }

  /**
   * Admin force-cancel: end an open order at ANY stage, not just before the
   * creator accepts the brief.
   *
   * Settlement is the same one every other cancellation uses — the full net
   * amount goes to the brand's store credit and the order lands on
   * CANCELLED_CREDITED — so there is one way money comes back out of an order
   * however late it is killed, and `adminCancelOrderOnBehalf` stays the
   * narrower, pre-acceptance door.
   *
   * Refused once the creator has been paid out: crediting the brand in full
   * after money has left the platform is a loss, not a cancellation, and
   * quietly downgrading it to an uncredited REJECTED would hide that from the
   * admin doing it. Those orders are settled by hand.
   */
  async adminForceCancelOrder(params: {
    orderId: string;
    adminUserId: string;
    reason: string;
  }): Promise<void> {
    const reason = params.reason?.trim();
    if (!reason) {
      throw new BadRequestException('A cancellation reason is required');
    }

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: { id: true, status: true, creatorPaidAt: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.creatorPaidAt != null) {
      throw new BadRequestException(
        'The creator has already been paid for this order — cancel it manually and settle the payout separately',
      );
    }

    await this.applyBriefTermination({
      orderId: params.orderId,
      onBehalfOf: 'BRAND',
      actorUserId: params.adminUserId,
      bySupport: true,
      note: reason,
      allowedStatuses: [...ADMIN_FORCE_CANCELLABLE_STATUSES],
      notAllowedMessage: 'This order is already closed',
    });
  }

  /**
   * Shared brief-termination transition (creator reject / brand cancel, whether
   * self-serve or admin-on-behalf). Moves the order to REJECTED, records who did
   * it (cancelledByUserId) and which side it is attributed to
   * (cancelledOnBehalfOf), then notifies both parties — with the support wording
   * when an admin performed it (`bySupport`, known from the call path; resolve the
   * actor's role to tell after the fact). `requireCreatorId` / `requireOwnerActor`
   * enforce ownership for the self-serve paths; the admin paths omit them.
   */
  private async applyBriefTermination(params: {
    orderId: string;
    onBehalfOf: 'BRAND' | 'CREATOR';
    actorUserId: string;
    bySupport: boolean;
    note: string;
    /**
     * Only the brand's own cancel dialog has one. Every other caller — creator
     * rejections, admin actions on either side — leaves it null, which is the
     * honest answer: they did not pick from this list.
     */
    reasonCode?: OrderCancellationReason;
    allowedStatuses: string[];
    notAllowedMessage: string;
    requireCreatorId?: string;
    requireOwnerActor?: Awaited<
      ReturnType<BrandAccessService['resolveOrderActor']>
    >;
  }): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        status: true,
        paidAt: true,
        creatorPaidAt: true,
        expectedAmountPaise: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (params.requireCreatorId && order.creatorId !== params.requireCreatorId)
      throw new ForbiddenException('Not your order');
    if (params.requireOwnerActor) {
      this.brandAccess.assertOwnsOrder(order, params.requireOwnerActor);
    }
    if (!params.allowedStatuses.includes(String(order.status))) {
      throw new BadRequestException(params.notAllowedMessage);
    }

    // A paid order (net > 0) whose creator has not been paid out gets its full
    // net amount credited to the brand's store credit ("Credits"), and moves to
    // CANCELLED_CREDITED. Everything else (unpaid, or a ₹0 free order) keeps the
    // legacy REJECTED terminal state — there is no money to credit. The
    // self-serve paths are always pre-acceptance; admin force-cancel reaches
    // every open stage, and refuses up front once the creator has been paid, so
    // the creator-paid guard here is the backstop rather than the gate.
    const shouldCredit =
      order.paidAt != null &&
      order.creatorPaidAt == null &&
      order.expectedAmountPaise > 0;

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      if (shouldCredit) {
        if (!order.brandId && !order.agencyId) {
          throw new BadRequestException(
            'Store credit refunds require a brand or agency order',
          );
        }
        await this.wallet.creditOrderCancellation(
          {
            brandId: order.brandId,
            agencyId: order.agencyId,
            orderId: order.id,
            amountPaise: order.expectedAmountPaise,
            reason: params.note,
          },
          tx,
        );
      }
      await this.updateOrder(
        {
          where: { id: order.id },
          data: {
            status: shouldCredit ? 'CANCELLED_CREDITED' : 'REJECTED',
            cancellationReason: params.note,
            cancellationReasonCode: params.reasonCode ?? null,
            cancelledAt: now,
            cancelledByUserId: params.actorUserId,
            cancelledOnBehalfOf: params.onBehalfOf,
          },
        },
        tx,
      );
    });

    if (shouldCredit) {
      this.logger.log(
        `[credits] order=${order.id} cancelled → credited ${order.expectedAmountPaise} paise to brand=${order.brandId}`,
      );
    }

    await this.orderRealtime.emitOrderCancelled({
      orderId: order.id,
      cancelledBy: params.onBehalfOf,
      bySupport: params.bySupport,
      reason: params.note,
    });

    if (params.bySupport) {
      for (const key of [
        'order-cancelled-by-support-for-brand',
        'order-cancelled-by-support-for-creator',
      ] as const) {
        void this.events.emit(key, { entityId: order.id });
      }
    } else if (params.onBehalfOf === 'BRAND') {
      for (const key of [
        'order-cancelled-for-brand',
        'order-cancelled-for-creator',
      ] as const) {
        void this.events.emit(key, { entityId: order.id });
      }
    } else {
      for (const key of [
        'order-brief-rejected-for-brand',
        'order-brief-rejected-for-creator',
      ] as const) {
        void this.events.emit(key, { entityId: order.id });
      }
    }
  }

  async markProductShipped(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    orderId: string;
    courierName: string;
    trackingId?: string | null;
    dispatchDateYmd: string;
  }): Promise<void> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        status: true,
        requiresPhysicalProductShipment: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);
    if (!order.requiresPhysicalProductShipment) {
      throw new BadRequestException(
        'This order does not require physical shipment to the creator',
      );
    }
    if (String(order.status) === 'PRODUCT_SHIPPED') return;
    // The creator can confirm receipt straight from BRIEF_ACCEPTED when the
    // parcel arrives without ever being marked sent (see markProductReceived),
    // so a brand catching up on its paperwork lands here on an order that has
    // already moved past shipment. Say that, rather than naming a status the
    // brand cannot get back to.
    if (
      ['PRODUCT_RECEIVED', 'DELIVERED', 'REVISION_REQUESTED', 'REVISION_SUBMITTED'].includes(
        String(order.status),
      )
    ) {
      throw new BadRequestException(
        'The creator has already confirmed receiving the product',
      );
    }
    if (String(order.status) !== 'BRIEF_ACCEPTED') {
      throw new BadRequestException(
        'Order must be BRIEF_ACCEPTED before marking product shipped',
      );
    }

    const dispatchedAt = parseDispatchDateUtcYmd(params.dispatchDateYmd);
    const courierName = params.courierName.trim();
    const trackingTrimmed = params.trackingId?.trim();
    const trackingId =
      trackingTrimmed && trackingTrimmed.length > 0 ? trackingTrimmed : null;

    await this.updateOrder({
      where: { id: order.id },
      data: {
        status: 'PRODUCT_SHIPPED',
        courierName,
        trackingId,
        dispatchedAt,
      },
    });

    await this.orderRealtime.emitOrderProductShipped({
      orderId: order.id,
      courierName,
      trackingId,
      dispatchedAt,
    });

    void this.events.emit('order-product-shipped-for-creator', {
      entityId: order.id,
    });
  }

  async markProductReceived(params: {
    creatorUserId: string;
    orderId: string;
  }): Promise<MarkProductReceivedResponseDto> {
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { userId: params.creatorUserId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator profile not found');

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        creatorId: true,
        status: true,
        requiresPhysicalProductShipment: true,
        deliveryDaysSnapshot: true,
        productReceivedAt: true,
        deliveryDueAt: true,
        deliveryGraceDeadlineAt: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.creatorId !== creator.id)
      throw new ForbiddenException('Not your order');
    if (!order.requiresPhysicalProductShipment) {
      throw new BadRequestException(
        'This order does not use the physical shipment workflow',
      );
    }
    if (String(order.status) === 'PRODUCT_RECEIVED') {
      if (
        !order.productReceivedAt ||
        !order.deliveryDueAt ||
        !order.deliveryGraceDeadlineAt
      ) {
        throw new BadRequestException('Product receipt timestamps missing');
      }
      return {
        orderId: order.id,
        status: 'PRODUCT_RECEIVED',
        productReceivedAt: order.productReceivedAt,
        deliveryDueAt: order.deliveryDueAt,
        deliveryGraceDeadlineAt: order.deliveryGraceDeadlineAt,
      };
    }
    // PRODUCT_SHIPPED is the usual road in, but not the only one: a brand that
    // never got round to marking the parcel sent leaves the order sitting at
    // BRIEF_ACCEPTED while the product is already in the creator's hands. The
    // creator confirming receipt is the event that matters here — it is what
    // starts the delivery clock — and making it wait on the brand's paperwork
    // stalled an order nobody was actually blocked on. The shipment columns
    // (courierName, trackingId, dispatchedAt) stay null in that case, which is
    // exactly what happened: nothing was ever recorded as sent.
    if (!['PRODUCT_SHIPPED', 'BRIEF_ACCEPTED'].includes(String(order.status))) {
      throw new BadRequestException(
        'Order must be BRIEF_ACCEPTED or PRODUCT_SHIPPED before confirming receipt',
      );
    }

    const now = new Date();
    const deadlines = computeDeliveryDeadlines(now, order.deliveryDaysSnapshot);

    const updated = await this.updateOrder({
      where: { id: order.id },
      data: {
        status: 'PRODUCT_RECEIVED',
        productReceivedAt: now,
        deliveryDueAt: deadlines.deliveryDueAt,
        deliveryGraceDeadlineAt: deadlines.deliveryGraceDeadlineAt,
      },
      select: {
        id: true,
        status: true,
        productReceivedAt: true,
        deliveryDueAt: true,
        deliveryGraceDeadlineAt: true,
      },
    });

    await this.orderRealtime.emitOrderProductReceived({
      orderId: order.id,
      productReceivedAt: now,
      deliveryDueAt: deadlines.deliveryDueAt,
      deliveryGraceDeadlineAt: deadlines.deliveryGraceDeadlineAt,
    });

    void this.events.emit('order-product-received-for-brand', {
      entityId: order.id,
    });
    void this.events.emit('order-product-received-for-creator', {
      entityId: order.id,
    });

    return {
      orderId: updated.id,
      status: updated.status,
      productReceivedAt: updated.productReceivedAt!,
      deliveryDueAt: updated.deliveryDueAt!,
      deliveryGraceDeadlineAt: updated.deliveryGraceDeadlineAt!,
    };
  }

  /**
   * Support moves an order's stage by hand, within the shipping stretch.
   *
   * The stages here are the ones a real-world parcel gets wrong: a brand that
   * shipped without filling the courier form in, a creator who confirmed
   * receipt on the wrong order, a tracking number typed into the wrong row.
   * Until now every one of those ended in a database edit, because each
   * transition had exactly one door and it was the other party's.
   *
   * This does NOT bypass the transitions that mean something beyond the
   * status: delivery, acceptance, revisions, refunds, credits and payouts all
   * keep their own entry points. See `admin-order-stage.util.ts` for which
   * stages are settable here and why the rest are not.
   *
   * A stage change rewrites the stamps the stage is defined by, rather than
   * only the status column: rolling back to PRODUCT_SHIPPED clears the receipt
   * AND the delivery deadlines it started, because a clock counting from a
   * receipt the order no longer claims is worse than no clock at all. What it
   * never touches is history the order still owns — `briefAcceptedAt` stays,
   * and so does every delivery row, which is why an order past DELIVERED is
   * refused outright.
   *
   * `notify` sends the brand and creator exactly what the real transition
   * sends — the same event keys, so the same templates and the same WhatsApp
   * steps, with nothing new to author. Turned off, nothing at all goes out,
   * the in-app toast included: an admin fixing their own mis-click should not
   * have to explain two contradictory emails afterwards. A rollback is always
   * silent, because there is no "never mind" template and inventing one was
   * not part of this.
   */
  async adminSetOrderStage(params: {
    orderId: string;
    adminUserId: string;
    status: AdminSettableOrderStage;
    notify: boolean;
    courierName?: string | null;
    trackingId?: string | null;
    dispatchDateYmd?: string | null;
  }): Promise<AdminOrderStageResponseDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        status: true,
        requiresPhysicalProductShipment: true,
        briefAcceptedAt: true,
        deliveryDaysSnapshot: true,
        courierName: true,
        trackingId: true,
        dispatchedAt: true,
        productReceivedAt: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    if (!order.requiresPhysicalProductShipment) {
      throw new BadRequestException(
        'This order has no shipping stages — nothing is sent to the creator',
      );
    }

    const blocked = stageChangeBlockedReason(order.status);
    if (blocked) throw new BadRequestException(blocked);
    if (!order.briefAcceptedAt) {
      // Belt and braces: the status check above already excludes every stage
      // before acceptance, so this only fires on a row whose status and
      // timestamps disagree — which is exactly when a stage edit is most
      // likely to make things worse.
      throw new BadRequestException(
        'This order has no brief acceptance recorded',
      );
    }
    if (String(order.status) === String(params.status)) {
      throw new BadRequestException(`Order is already at ${params.status}`);
    }

    const now = new Date();
    const cleared: string[] = [];
    let data: Prisma.OrderUpdateInput;
    let deliveryDueAt: Date | null = null;
    let deliveryGraceDeadlineAt: Date | null = null;

    if (params.status === 'BRIEF_ACCEPTED') {
      // All the way back to "the brief is accepted, nothing has moved": the
      // shipment and the receipt both stop being true, and so does the
      // delivery window, which on a physical order only ever starts at
      // receipt.
      if (order.dispatchedAt || order.courierName || order.trackingId) {
        cleared.push('shipment details');
      }
      if (order.productReceivedAt) cleared.push('product receipt');
      cleared.push('delivery deadline');
      data = {
        status: 'BRIEF_ACCEPTED',
        courierName: null,
        trackingId: null,
        dispatchedAt: null,
        productReceivedAt: null,
        deliveryDueAt: null,
        deliveryGraceDeadlineAt: null,
      };
    } else if (params.status === 'PRODUCT_SHIPPED') {
      const courierName = params.courierName?.trim();
      if (!courierName) {
        // The creator's shipping mail prints the courier and the date; sending
        // it with blanks is worse than not sending it.
        throw new BadRequestException(
          'A courier name is required to mark an order shipped',
        );
      }
      if (!params.dispatchDateYmd) {
        throw new BadRequestException(
          'A dispatch date is required to mark an order shipped',
        );
      }
      const trackingTrimmed = params.trackingId?.trim();
      if (order.productReceivedAt) {
        cleared.push('product receipt', 'delivery deadline');
      }
      data = {
        status: 'PRODUCT_SHIPPED',
        courierName,
        trackingId: trackingTrimmed?.length ? trackingTrimmed : null,
        dispatchedAt: parseDispatchDateUtcYmd(params.dispatchDateYmd),
        // Coming back from PRODUCT_RECEIVED, the receipt and its clock go.
        // Coming forward from BRIEF_ACCEPTED, both are already null and this
        // writes what is there.
        productReceivedAt: null,
        deliveryDueAt: null,
        deliveryGraceDeadlineAt: null,
      };
    } else {
      // PRODUCT_RECEIVED. The delivery clock starts now, exactly as it does
      // when the creator confirms receipt themselves — support confirming on
      // their behalf must not hand them a deadline counted from anywhere else.
      const deadlines = computeDeliveryDeadlines(
        now,
        order.deliveryDaysSnapshot,
      );
      deliveryDueAt = deadlines.deliveryDueAt;
      deliveryGraceDeadlineAt = deadlines.deliveryGraceDeadlineAt;
      data = {
        status: 'PRODUCT_RECEIVED',
        productReceivedAt: now,
        deliveryDueAt,
        deliveryGraceDeadlineAt,
      };
    }

    // A rollback has no template of its own, so `notified` is false even when
    // the admin asked for notifications — the response, and the audit row,
    // say so rather than letting the page claim mail went out.
    const isRollback =
      params.status === 'BRIEF_ACCEPTED' ||
      (params.status === 'PRODUCT_SHIPPED' &&
        String(order.status) === 'PRODUCT_RECEIVED');
    const notified = params.notify && !isRollback;

    // The move and its audit row are one write. A stage set with no record of
    // who set it is the situation this table exists to end, so it must not be
    // possible to get one by having the second insert fail.
    await this.prisma.$transaction(async (tx) => {
      await this.updateOrder({ where: { id: order.id }, data }, tx);
      await tx.orderStageChange.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: params.status,
          changedByUserId: params.adminUserId,
          notified,
          cleared,
        },
      });
    });

    if (notified && params.status === 'PRODUCT_SHIPPED') {
      await this.orderRealtime.emitOrderProductShipped({
        orderId: order.id,
        courierName: data.courierName as string,
        trackingId: (data.trackingId as string | null) ?? null,
        dispatchedAt: data.dispatchedAt as Date,
      });
      void this.events.emit('order-product-shipped-for-creator', {
        entityId: order.id,
      });
    }

    if (notified && params.status === 'PRODUCT_RECEIVED') {
      await this.orderRealtime.emitOrderProductReceived({
        orderId: order.id,
        productReceivedAt: now,
        deliveryDueAt: deliveryDueAt!,
        deliveryGraceDeadlineAt: deliveryGraceDeadlineAt!,
      });
      void this.events.emit('order-product-received-for-brand', {
        entityId: order.id,
      });
      void this.events.emit('order-product-received-for-creator', {
        entityId: order.id,
      });
    }

    this.logger.log(
      `[admin] order=${order.id} stage ${order.status} → ${params.status} by admin=${params.adminUserId} notified=${notified}`,
    );

    return {
      orderId: order.id,
      previousStatus: order.status,
      status: params.status,
      notified,
      cleared,
      deliveryDueAt,
      deliveryGraceDeadlineAt,
    };
  }

  /**
   * Shared gate for every delivery-upload entry point: the caller must own the
   * order and the order must be in a state that accepts uploads. Returns the
   * revision the upload belongs to, which decides the S3 key prefix.
   */
  private async assertCreatorCanUploadDelivery(params: {
    orderId: string;
    creatorUserId: string;
  }): Promise<{ orderId: string; revisionNumber: number }> {
    const creator: any = await this.prisma.creatorProfile.findUnique({
      where: { userId: params.creatorUserId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator profile not found');

    const order: any = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        creatorId: true,
        status: true,
        acceptedAt: true,
        revisionCount: true,
        maxRevisionsSnapshot: true,
        requiresPhysicalProductShipment: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.creatorId !== creator.id)
      throw new ForbiddenException('Not your order');
    if (order.acceptedAt) {
      throw new BadRequestException('Order is already accepted');
    }

    if (
      !canCreatorUploadOrSubmitDelivery({
        status: order.status,
        requiresPhysicalProductShipment: order.requiresPhysicalProductShipment,
      })
    ) {
      if (
        order.requiresPhysicalProductShipment &&
        String(order.status) === 'BRIEF_ACCEPTED'
      ) {
        throw new BadRequestException(
          'Brand must mark the product as shipped before you can upload delivery',
        );
      }
      if (String(order.status) === 'PRODUCT_SHIPPED') {
        throw new BadRequestException(
          'Confirm product received before uploading delivery',
        );
      }
      throw new BadRequestException('Order is not ready for delivery uploads');
    }

    if (
      order.status === 'REVISION_REQUESTED' &&
      order.revisionCount > order.maxRevisionsSnapshot
    ) {
      throw new BadRequestException('Max revisions reached for this order');
    }

    const isRevisionFlow =
      String(order.status) === 'REVISION_REQUESTED' ||
      String(order.status) === 'REVISION_SUBMITTED';
    const revisionNumber = isRevisionFlow ? order.revisionCount : 0;

    await this.assertDeliveryNotProcessing(order.id, revisionNumber);

    return { orderId: order.id, revisionNumber };
  }

  /**
   * Lightweight guard for the per-part calls of a multipart upload, which fire
   * once per 10 MiB and so must not repeat the full status check above. The
   * security boundary is the order: the key names the order it belongs to, so
   * confirming the caller owns that order is enough to stop them signing parts
   * into anybody else's delivery.
   */
  private async assertOwnsDeliveryUploadKey(params: {
    orderId: string;
    creatorUserId: string;
    key: string;
  }): Promise<void> {
    const creator: any = await this.prisma.creatorProfile.findUnique({
      where: { userId: params.creatorUserId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator profile not found');

    const order: any = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: { id: true, creatorId: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.creatorId !== creator.id)
      throw new ForbiddenException('Not your order');

    if (!params.key.startsWith(`order-deliveries/${order.id}/`)) {
      throw new ForbiddenException('Invalid upload key');
    }
  }

  async presignDeliveryUploads(params: {
    orderId: string;
    creatorUserId: string;
    dto: PresignDeliveryUploadDto;
  }): Promise<PresignDeliveryUploadResponseDto> {
    const { orderId, revisionNumber } =
      await this.assertCreatorCanUploadDelivery({
        orderId: params.orderId,
        creatorUserId: params.creatorUserId,
      });

    const uploads = await Promise.all(
      params.dto.files.map(async (f) => {
        const key = this.storage.buildObjectKey({
          kind: 'order_delivery_asset',
          userId: params.creatorUserId,
          orderId,
          revisionNumber,
          contentType: f.contentType,
        });
        return this.storage.createPresignedPutUpload({
          key,
          contentType: f.contentType,
          contentLength: f.contentLength,
        });
      }),
    );

    return { uploads };
  }

  /**
   * Begin a multipart upload for a single large delivery asset. The browser
   * then uploads the file part by part, so a multi-hundred-megabyte video is
   * never bound by one presigned PUT and its expiry window.
   */
  async createDeliveryMultipartUpload(params: {
    orderId: string;
    creatorUserId: string;
    dto: CreateDeliveryMultipartUploadDto;
  }): Promise<CreateDeliveryMultipartUploadResponseDto> {
    const { orderId, revisionNumber } =
      await this.assertCreatorCanUploadDelivery({
        orderId: params.orderId,
        creatorUserId: params.creatorUserId,
      });

    const key = this.storage.buildObjectKey({
      kind: 'order_delivery_asset',
      userId: params.creatorUserId,
      orderId,
      revisionNumber,
      contentType: params.dto.contentType,
    });

    return this.storage.createMultipartUpload({
      key,
      contentType: params.dto.contentType,
    });
  }

  async signDeliveryMultipartPart(params: {
    orderId: string;
    creatorUserId: string;
    dto: SignDeliveryMultipartPartDto;
  }): Promise<SignDeliveryMultipartPartResponseDto> {
    await this.assertOwnsDeliveryUploadKey({
      orderId: params.orderId,
      creatorUserId: params.creatorUserId,
      key: params.dto.key,
    });

    const url = await this.storage.signUploadPart({
      key: params.dto.key,
      uploadId: params.dto.uploadId,
      partNumber: params.dto.partNumber,
    });
    return { url };
  }

  async completeDeliveryMultipartUpload(params: {
    orderId: string;
    creatorUserId: string;
    dto: CompleteDeliveryMultipartUploadDto;
  }): Promise<CompleteDeliveryMultipartUploadResponseDto> {
    await this.assertOwnsDeliveryUploadKey({
      orderId: params.orderId,
      creatorUserId: params.creatorUserId,
      key: params.dto.key,
    });

    const key = await this.storage.completeMultipartUpload({
      key: params.dto.key,
      uploadId: params.dto.uploadId,
      parts: params.dto.parts,
    });
    return { key, cdnUrl: this.storage.buildCdnUrl(key) };
  }

  async abortDeliveryMultipartUpload(params: {
    orderId: string;
    creatorUserId: string;
    dto: AbortDeliveryMultipartUploadDto;
  }): Promise<void> {
    await this.assertOwnsDeliveryUploadKey({
      orderId: params.orderId,
      creatorUserId: params.creatorUserId,
      key: params.dto.key,
    });

    await this.storage.abortMultipartUpload({
      key: params.dto.key,
      uploadId: params.dto.uploadId,
    });
  }

  async submitDelivery(params: {
    orderId: string;
    creatorUserId: string;
    dto: SubmitDeliveryDto;
  }): Promise<SubmitDeliveryResponseDto> {
    // Typed (not `any`) because the completeness gate below reads `creator.id`.
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { userId: params.creatorUserId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator profile not found');

    const order: any = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        creatorId: true,
        status: true,
        revisionCount: true,
        deliveredAt: true,
        acceptedAt: true,
        requiresPhysicalProductShipment: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.creatorId !== creator.id)
      throw new ForbiddenException('Not your order');

    if (order.acceptedAt) {
      throw new BadRequestException('Order is already accepted');
    }

    if (
      !canCreatorUploadOrSubmitDelivery({
        status: order.status,
        requiresPhysicalProductShipment: order.requiresPhysicalProductShipment,
      })
    ) {
      if (
        order.requiresPhysicalProductShipment &&
        String(order.status) === 'BRIEF_ACCEPTED'
      ) {
        throw new BadRequestException(
          'Brand must mark the product as shipped before you can submit delivery',
        );
      }
      if (String(order.status) === 'PRODUCT_SHIPPED') {
        throw new BadRequestException(
          'Confirm product received before submitting delivery',
        );
      }
      throw new BadRequestException(
        'Order is not ready for delivery submission',
      );
    }

    const expectedPrefix = `order-deliveries/${order.id}/`;
    for (const a of params.dto.assets ?? []) {
      if (!a.key?.startsWith(expectedPrefix)) {
        throw new BadRequestException('Invalid delivery asset key');
      }
    }

    const isRevisionFlow =
      String(order.status) === 'REVISION_REQUESTED' ||
      String(order.status) === 'REVISION_SUBMITTED';
    const revisionNumber = isRevisionFlow ? order.revisionCount : 0;

    await this.assertDeliveryNotProcessing(order.id, revisionNumber);

    const submitted = params.dto.assets ?? [];

    // ---- Duplicate-content prevention (when client supplies SHA-256) ----
    const submittedHashes = submitted
      .map((a) => a.sha256?.trim().toLowerCase())
      .filter((h): h is string => !!h);

    // Reject duplicates inside the same submission.
    const seenInBatch = new Set<string>();
    for (const h of submittedHashes) {
      if (seenInBatch.has(h)) {
        throw new BadRequestException(
          "You've added the same video twice in this upload. Each file must be different.",
        );
      }
      seenInBatch.add(h);
    }

    // Reject files already submitted in another revision of this order.
    if (submittedHashes.length > 0) {
      const priorDeliveries: any[] = await (
        this.prisma as any
      ).orderDelivery.findMany({
        where: { orderId: order.id, revisionNumber: { not: revisionNumber } },
        select: { assets: true },
      });
      const priorHashes = new Set<string>();
      for (const d of priorDeliveries) {
        for (const a of Array.isArray(d.assets) ? d.assets : []) {
          if (a && typeof a.sha256 === 'string') {
            priorHashes.add(a.sha256.toLowerCase());
          }
        }
      }
      const dup = submittedHashes.find((h) => priorHashes.has(h));
      if (dup) {
        throw new BadRequestException(
          "You've already submitted this exact video in an earlier revision of this order. Please upload the updated video with your changes.",
        );
      }
    }

    const assets = submitted.map((a) => ({
      key: a.key,
      kind: a.kind,
      url: this.storage.buildCdnUrl(a.key),
      sha256: a.sha256?.trim().toLowerCase() || null,
      previewKey: null as string | null,
      previewUrl: null as string | null,
    }));

    let deliveryId: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const saved = await (tx as any).orderDelivery.upsert({
        where: {
          orderId_revisionNumber: {
            orderId: order.id,
            revisionNumber,
          },
        },
        create: {
          orderId: order.id,
          creatorId: creator.id,
          revisionNumber,
          assets: assets as any,
          note: params.dto.note?.trim() || null,
          previewStatus: 'pending',
        },
        update: {
          assets: assets as any,
          note: params.dto.note?.trim() || null,
          previewStatus: 'pending',
          // A resubmit is new work on new files, so it gets a fresh retry
          // budget. Without this reset the row keeps the attempts spent on the
          // PREVIOUS video, and since WatermarkQueueService now parks an
          // over-budget claim as `dead` instead of running it, an inherited
          // exhausted counter would park this upload terminally the moment it
          // is picked up — no preview, and the order never reaches DELIVERED.
          previewAttempts: 0,
          previewUpdatedAt: new Date(),
        },
        select: { id: true },
      });
      deliveryId = saved.id;
    });

    // Kick off watermarking of the brand-facing preview copies. Order status
    // moves to DELIVERED / REVISION_SUBMITTED only after previews are ready.
    if (deliveryId) {
      await this.watermarkQueue.enqueue(deliveryId);
    }

    return {
      orderId: order.id,
      revisionNumber,
      status: String(order.status),
    };
  }

  /**
   * Block re-submit while the watermarked preview copies are still being
   * generated for this order+revision.
   *
   * The message is deliberately written for a creator, not an engineer: the
   * "preview" is something WE generate from the file she already sent (the
   * brand reviews a watermarked copy until they accept), so phrasing it as
   * "wait for previews to finish" reads as if the file she is holding was
   * rejected. It is about her PREVIOUS upload, and because this guard also runs
   * on the presign step it fires before the new file is even sent.
   */
  private async assertDeliveryNotProcessing(
    orderId: string,
    revisionNumber: number,
  ): Promise<void> {
    const delivery = await (this.prisma as any).orderDelivery.findUnique({
      where: {
        orderId_revisionNumber: { orderId, revisionNumber },
      },
      select: { previewStatus: true },
    });
    if (
      delivery?.previewStatus === 'pending' ||
      delivery?.previewStatus === 'processing'
    ) {
      throw new BadRequestException(
        "Your content is already submitted — we're finishing up. No need to " +
          'upload it again.',
      );
    }
  }

  async requestRevision(params: {
    orderId: string;
    actorUserId: string;
    brandProfileId?: string | null;
    note?: string | null;
  }): Promise<void> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    const order: any = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        status: true,
        revisionCount: true,
        maxRevisionsSnapshot: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);
    const allowed = new Set(['DELIVERED', 'REVISION_SUBMITTED']);
    if (!allowed.has(String(order.status))) {
      throw new BadRequestException(
        'Order is not eligible for revision request',
      );
    }
    if (order.revisionCount >= order.maxRevisionsSnapshot) {
      throw new BadRequestException('Max revisions reached for this order');
    }

    const newRevisionNumber = order.revisionCount + 1;
    const trimmedNote = params.note?.trim() || null;
    const requestedAt = new Date();
    // The creator's clock restarts here. Counted from this moment rather than
    // added to the old due date, which the brand's review time has usually
    // already carried into the past.
    const deadlines = computeRevisionDeadlines(requestedAt);

    await this.prisma.$transaction(async (tx) => {
      await this.updateOrder(
        {
          where: { id: order.id },
          data: {
            status: 'REVISION_REQUESTED' as any,
            revisionCount: newRevisionNumber,
            // The brand has acted; the wait is now on the creator, and a
            // creator cannot be held to a deadline the brand controls. The
            // resubmit sets a fresh one (see WatermarkService), anchored to
            // the due date below.
            autoAcceptAt: null,
            deliveryDueAt: deadlines.deliveryDueAt,
            deliveryGraceDeadlineAt: deadlines.deliveryGraceDeadlineAt,
          } as any,
        },
        tx,
      );
      await (tx as any).orderRevision.create({
        data: {
          orderId: order.id,
          revisionNumber: newRevisionNumber,
          note: trimmedNote,
          requestedByUserId: params.actorUserId,
        },
      });
    });

    void this.events.emit('order-revision-requested-for-creator', {
      entityId: order.id,
      // Revision 2 must not be swallowed as a duplicate of revision 1.
      occurrenceKey: String(newRevisionNumber),
    });
    void this.orderRealtime.emitOrderRevisionRequested({
      orderId: order.id,
      revisionNumber: newRevisionNumber,
      note: trimmedNote,
      revisionsRemaining: order.maxRevisionsSnapshot - newRevisionNumber,
    });
  }

  /**
   * The price (paise) a brand pays for one extra-revisions purchase on an order:
   * the creator's own "Revision" add-on price. Resolved via the catalog option
   * (slug 'extra_revision') → its name → the creator's `CreatorAddOn` of that
   * name. Returns null when the creator hasn't priced it (UI hides the CTA).
   */
  private async resolveRevisionAddOnUnitPaise(
    creatorId: string,
  ): Promise<number | null> {
    const option = await this.prisma.creatorAddOnOption.findUnique({
      where: { slug: EXTRA_REVISION_OPTION_SLUG },
      select: { name: true },
    });
    if (!option) return null;
    const row = await this.prisma.creatorAddOn.findFirst({
      where: { creatorId, name: option.name },
      select: { priceAmount: true },
    });
    if (!row) return null;
    const paise = toPaise(row.priceAmount);
    return paise > 0 ? paise : null;
  }

  /**
   * Start a Razorpay checkout for buying extra revisions on an order once its
   * revision cap is reached. Reuses/refreshes a pending purchase row (owns its
   * own Razorpay order + verifiable amount, like OrderCheckoutBatch) so a
   * dismissed modal doesn't orphan a charge. The cap is raised only on the
   * verified webhook capture (see markRevisionPurchasePaidFromWebhook).
   */
  async createRevisionCheckout(params: {
    orderId: string;
    actorUserId: string;
    brandProfileId?: string | null;
    /** Number of revision packs to buy in one payment (each = REVISIONS_PER_ADDON). */
    quantity?: number;
  }): Promise<CheckoutSessionResult> {
    const quantity = Math.max(1, Math.floor(params.quantity ?? 1));
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        status: true,
        currency: true,
        revisionCount: true,
        maxRevisionsSnapshot: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);

    // Same eligibility as requesting a revision, and only once the cap is hit.
    const allowed = new Set(['DELIVERED', 'REVISION_SUBMITTED']);
    if (!allowed.has(String(order.status))) {
      throw new BadRequestException(
        'Order is not eligible for extra revisions',
      );
    }
    if (order.revisionCount < order.maxRevisionsSnapshot) {
      throw new BadRequestException('This order still has revisions remaining');
    }

    const unitPaise = await this.resolveRevisionAddOnUnitPaise(order.creatorId);
    if (!unitPaise) {
      throw new BadRequestException(
        'Extra revisions are not available for this order',
      );
    }

    const revisionsAdded = quantity * REVISIONS_PER_ADDON;
    const expectedAmountPaise = quantity * unitPaise;

    // Reuse an existing unpaid purchase (and its Razorpay order) to avoid
    // orphaning charges when the brand reopens the modal. Refresh it if the
    // price or the chosen quantity changed since the row was created.
    let purchase = await this.prisma.orderRevisionPurchase.findFirst({
      where: { orderId: order.id, status: 'PENDING_PAYMENT' },
      orderBy: { createdAt: 'desc' },
    });
    if (
      purchase &&
      (purchase.unitAmountPaise !== unitPaise ||
        purchase.revisionsAdded !== revisionsAdded)
    ) {
      purchase = await this.prisma.orderRevisionPurchase.update({
        where: { id: purchase.id },
        data: {
          revisionsAdded,
          unitAmountPaise: unitPaise,
          expectedAmountPaise,
          razorpayOrderId: null,
        },
      });
    }
    if (!purchase) {
      purchase = await this.prisma.orderRevisionPurchase.create({
        data: {
          orderId: order.id,
          revisionsAdded,
          unitAmountPaise: unitPaise,
          expectedAmountPaise,
          currency: order.currency,
          createdByUserId: params.actorUserId,
        },
      });
    }

    let razorpayOrderId = purchase.razorpayOrderId;
    if (!razorpayOrderId) {
      const rzp = await this.razorpay.createOrder({
        amountPaise: purchase.expectedAmountPaise,
        currency: purchase.currency,
        receipt: purchase.id,
        notes: {
          kind: 'revision_topup',
          revisionPurchaseId: purchase.id,
          platformOrderId: order.id,
          brandProfileId: actor.brandId ?? actor.agencyId!,
          creatorProfileId: order.creatorId,
        },
      });
      razorpayOrderId = rzp.id;
      await this.prisma.orderRevisionPurchase.update({
        where: { id: purchase.id },
        data: { razorpayOrderId },
      });
    }

    return this.buildCheckoutSessionResult({
      orderId: order.id,
      razorpayOrderId,
      amountPaise: purchase.expectedAmountPaise,
      currency: purchase.currency,
      packageAmountPaise: purchase.expectedAmountPaise,
      addOnsAmountPaise: 0,
      addOnsCount: 0,
    });
  }

  /**
   * payment.captured for an extra-revisions purchase: verify the amount, mark
   * the purchase paid, and atomically raise the order's revision cap. Idempotent
   * (a replayed webhook is a no-op). Returns the affected order + grant, or null
   * if the razorpayOrderId isn't a revision purchase / already settled / amount
   * mismatch. Mirrors markBatchPaidFromWebhook.
   */
  async markRevisionPurchasePaidFromWebhook(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    paidAt: Date;
    amountPaise?: number;
  }): Promise<{ orderId: string; revisionsAdded: number } | null> {
    const purchase = await this.prisma.orderRevisionPurchase.findUnique({
      where: { razorpayOrderId: params.razorpayOrderId },
      select: {
        id: true,
        orderId: true,
        status: true,
        revisionsAdded: true,
        expectedAmountPaise: true,
      },
    });
    if (!purchase) return null;
    if (purchase.status !== 'PENDING_PAYMENT') return null; // idempotent

    if (
      purchase.expectedAmountPaise > 0 &&
      params.amountPaise != null &&
      purchase.expectedAmountPaise !== params.amountPaise
    ) {
      this.logger.warn(
        `payment.captured amount mismatch revisionPurchase=${purchase.id} expectedPaise=${purchase.expectedAmountPaise} gotPaise=${params.amountPaise} — not granting revisions`,
      );
      return null;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.orderRevisionPurchase.update({
        where: { id: purchase.id },
        data: {
          status: 'PAID',
          paidAt: params.paidAt,
          razorpayPaymentId: params.razorpayPaymentId,
        },
      });
      await tx.order.update({
        where: { id: purchase.orderId },
        data: { maxRevisionsSnapshot: { increment: purchase.revisionsAdded } },
      });
    });

    this.logger.log(
      `[payment] captured extra-revisions purchase PAID purchase=${purchase.id} order=${purchase.orderId} revisionsAdded=${purchase.revisionsAdded} payment=${params.razorpayPaymentId} amountPaise=${params.amountPaise ?? 'n/a'}`,
    );

    for (const key of [
      'order-extra-revisions-purchased-for-creator',
      'order-extra-revisions-purchased-for-brand',
    ] as const) {
      void this.events.emit(key, {
        entityId: purchase.orderId,
        occurrenceKey: purchase.id,
      });
    }
    void this.orderRealtime.emitOrderRevisionsPurchased({
      orderId: purchase.orderId,
      revisionsAdded: purchase.revisionsAdded,
    });

    return {
      orderId: purchase.orderId,
      revisionsAdded: purchase.revisionsAdded,
    };
  }

  /** payment.failed for an extra-revisions purchase: flip its row to FAILED. */
  async markRevisionPurchaseFailedFromWebhook(params: {
    razorpayOrderId: string;
  }): Promise<string | null> {
    const purchase = await this.prisma.orderRevisionPurchase.findUnique({
      where: { razorpayOrderId: params.razorpayOrderId },
      select: { id: true, orderId: true, status: true },
    });
    if (!purchase || purchase.status !== 'PENDING_PAYMENT') return null;
    await this.prisma.orderRevisionPurchase.update({
      where: { id: purchase.id },
      data: { status: 'FAILED' },
    });
    return purchase.orderId;
  }

  /**
   * The price (paise) a brand pays for one extra usage-rights block (30 days):
   * the creator's own "Usage Rights extra 30 days" add-on price. Resolved via the
   * catalog option (slug 'paid_ads_usage_30_days') → its name → the creator's
   * `CreatorAddOn` of that name. Returns null when unpriced (UI hides the CTA).
   */
  private async resolveUsageRightsAddOnUnitPaise(
    creatorId: string,
  ): Promise<number | null> {
    const option = await this.prisma.creatorAddOnOption.findUnique({
      where: { slug: EXTRA_USAGE_RIGHTS_OPTION_SLUG },
      select: { name: true },
    });
    if (!option) return null;
    const row = await this.prisma.creatorAddOn.findFirst({
      where: { creatorId, name: option.name },
      select: { priceAmount: true },
    });
    if (!row) return null;
    const paise = toPaise(row.priceAmount);
    return paise > 0 ? paise : null;
  }

  /**
   * Start a Razorpay checkout for buying extra usage-rights time (30-day blocks,
   * non-refundable) on a COMPLETED order. Reuses/refreshes a pending purchase row
   * (owns its own Razorpay order + verifiable amount) so a dismissed modal doesn't
   * orphan a charge. Usage days are added only on the verified webhook capture
   * (see markUsageRightsPurchasePaidFromWebhook).
   */
  async createUsageRightsCheckout(params: {
    orderId: string;
    actorUserId: string;
    brandProfileId?: string | null;
    /** Number of 30-day blocks to buy in one payment (each = USAGE_RIGHTS_DAYS_PER_ADDON). */
    quantity?: number;
  }): Promise<CheckoutSessionResult> {
    const quantity = Math.max(1, Math.floor(params.quantity ?? 1));
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        status: true,
        currency: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);

    // Only offered once the order has completed successfully.
    const allowed = new Set(['ACCEPTED', 'CREATOR_PAYMENT_DONE']);
    if (!allowed.has(String(order.status))) {
      throw new BadRequestException(
        'Usage-rights extensions are available only after the order is completed',
      );
    }

    const unitPaise = await this.resolveUsageRightsAddOnUnitPaise(
      order.creatorId,
    );
    if (!unitPaise) {
      throw new BadRequestException(
        'Usage-rights extensions are not available for this order',
      );
    }

    const daysAdded = quantity * USAGE_RIGHTS_DAYS_PER_ADDON;
    const expectedAmountPaise = quantity * unitPaise;

    // Reuse an existing unpaid purchase (and its Razorpay order) to avoid
    // orphaning charges when the brand reopens the modal. Refresh it if the
    // price or the chosen quantity changed since the row was created.
    let purchase = await this.prisma.orderUsageRightsPurchase.findFirst({
      where: { orderId: order.id, status: 'PENDING_PAYMENT' },
      orderBy: { createdAt: 'desc' },
    });
    if (
      purchase &&
      (purchase.unitAmountPaise !== unitPaise ||
        purchase.daysAdded !== daysAdded)
    ) {
      purchase = await this.prisma.orderUsageRightsPurchase.update({
        where: { id: purchase.id },
        data: {
          daysAdded,
          unitAmountPaise: unitPaise,
          expectedAmountPaise,
          razorpayOrderId: null,
        },
      });
    }
    if (!purchase) {
      purchase = await this.prisma.orderUsageRightsPurchase.create({
        data: {
          orderId: order.id,
          daysAdded,
          unitAmountPaise: unitPaise,
          expectedAmountPaise,
          currency: order.currency,
          createdByUserId: params.actorUserId,
        },
      });
    }

    let razorpayOrderId = purchase.razorpayOrderId;
    if (!razorpayOrderId) {
      const rzp = await this.razorpay.createOrder({
        amountPaise: purchase.expectedAmountPaise,
        currency: purchase.currency,
        receipt: purchase.id,
        notes: {
          kind: 'usage_rights_topup',
          usageRightsPurchaseId: purchase.id,
          platformOrderId: order.id,
          brandProfileId: actor.brandId ?? actor.agencyId!,
          creatorProfileId: order.creatorId,
        },
      });
      razorpayOrderId = rzp.id;
      await this.prisma.orderUsageRightsPurchase.update({
        where: { id: purchase.id },
        data: { razorpayOrderId },
      });
    }

    return this.buildCheckoutSessionResult({
      orderId: order.id,
      razorpayOrderId,
      amountPaise: purchase.expectedAmountPaise,
      currency: purchase.currency,
      packageAmountPaise: purchase.expectedAmountPaise,
      addOnsAmountPaise: 0,
      addOnsCount: 0,
    });
  }

  /**
   * payment.captured for a usage-rights purchase: verify the amount, mark the
   * purchase paid, and atomically extend the order's usage-rights days. Idempotent
   * (a replayed webhook is a no-op). Returns the affected order + grant, or null
   * if the razorpayOrderId isn't a usage-rights purchase / already settled /
   * amount mismatch. Mirrors markRevisionPurchasePaidFromWebhook.
   */
  async markUsageRightsPurchasePaidFromWebhook(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    paidAt: Date;
    amountPaise?: number;
  }): Promise<{ orderId: string; daysAdded: number } | null> {
    const purchase = await this.prisma.orderUsageRightsPurchase.findUnique({
      where: { razorpayOrderId: params.razorpayOrderId },
      select: {
        id: true,
        orderId: true,
        status: true,
        daysAdded: true,
        expectedAmountPaise: true,
      },
    });
    if (!purchase) return null;
    if (purchase.status !== 'PENDING_PAYMENT') return null; // idempotent

    if (
      purchase.expectedAmountPaise > 0 &&
      params.amountPaise != null &&
      purchase.expectedAmountPaise !== params.amountPaise
    ) {
      this.logger.warn(
        `payment.captured amount mismatch usageRightsPurchase=${purchase.id} expectedPaise=${purchase.expectedAmountPaise} gotPaise=${params.amountPaise} — not granting usage-rights days`,
      );
      return null;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.orderUsageRightsPurchase.update({
        where: { id: purchase.id },
        data: {
          status: 'PAID',
          paidAt: params.paidAt,
          razorpayPaymentId: params.razorpayPaymentId,
        },
      });
      await tx.order.update({
        where: { id: purchase.orderId },
        data: { usageRightsExtraDays: { increment: purchase.daysAdded } },
      });
    });

    this.logger.log(
      `[payment] captured usage-rights purchase PAID purchase=${purchase.id} order=${purchase.orderId} daysAdded=${purchase.daysAdded} payment=${params.razorpayPaymentId} amountPaise=${params.amountPaise ?? 'n/a'}`,
    );

    for (const key of [
      'order-extra-usage-rights-purchased-for-brand',
      'order-extra-usage-rights-purchased-for-creator',
    ] as const) {
      void this.events.emit(key, {
        entityId: purchase.orderId,
        occurrenceKey: purchase.id,
      });
    }
    void this.orderRealtime.emitOrderUsageRightsPurchased({
      orderId: purchase.orderId,
      daysAdded: purchase.daysAdded,
    });

    return { orderId: purchase.orderId, daysAdded: purchase.daysAdded };
  }

  /** payment.failed for a usage-rights purchase: flip its row to FAILED. */
  async markUsageRightsPurchaseFailedFromWebhook(params: {
    razorpayOrderId: string;
  }): Promise<string | null> {
    const purchase = await this.prisma.orderUsageRightsPurchase.findUnique({
      where: { razorpayOrderId: params.razorpayOrderId },
      select: { id: true, orderId: true, status: true },
    });
    if (!purchase || purchase.status !== 'PENDING_PAYMENT') return null;
    await this.prisma.orderUsageRightsPurchase.update({
      where: { id: purchase.id },
      data: { status: 'FAILED' },
    });
    return purchase.orderId;
  }

  /**
   * The creator's optional "Travel within City" add-on, resolved via the catalog
   * option (slug 'on_location_shoot') → its name → the creator's `CreatorAddOn`
   * of that name. Null when the creator doesn't offer travel at all — brands are
   * then warned instead of blocked, because there is nothing they could buy.
   */
  private async resolveTravelAddOn(creatorId: string): Promise<{
    addOnId: string;
    name: string;
    unitPaise: number;
  } | null> {
    const option = await this.prisma.creatorAddOnOption.findUnique({
      where: { slug: ON_LOCATION_SHOOT_OPTION_SLUG },
      select: { name: true },
    });
    if (!option) return null;
    const row = await this.prisma.creatorAddOn.findFirst({
      where: { creatorId, name: option.name },
      select: { id: true, name: true, priceAmount: true },
    });
    if (!row) return null;
    const unitPaise = toPaise(row.priceAmount);
    if (unitPaise <= 0) return null;
    return { addOnId: row.id, name: row.name, unitPaise };
  }

  /**
   * Travel add-on state for a page of orders — one catalog lookup and one
   * CreatorAddOn query for the whole page, not a pair per row. Keyed by order
   * id. `unitPaise` is null when that order's creator doesn't offer travel at
   * all, which the UI shows as a warning rather than a buy button.
   */
  private async resolveTravelAddOnStateForOrders(
    orders: Array<{
      id: string;
      creatorId: string;
      addOnsSnapshot: Prisma.JsonValue;
      status: OrderStatus;
      briefAcceptedAt: Date | null;
    }>,
  ): Promise<
    Map<
      string,
      { unitPaise: number | null; purchased: boolean; available: boolean }
    >
  > {
    const state = new Map<
      string,
      { unitPaise: number | null; purchased: boolean; available: boolean }
    >();
    if (orders.length === 0) return state;

    const option = await this.prisma.creatorAddOnOption.findUnique({
      where: { slug: ON_LOCATION_SHOOT_OPTION_SLUG },
      select: { name: true },
    });
    const rows = option
      ? await this.prisma.creatorAddOn.findMany({
          where: {
            name: option.name,
            creatorId: { in: [...new Set(orders.map((o) => o.creatorId))] },
          },
          select: { creatorId: true, priceAmount: true },
        })
      : [];
    const priceByCreator = new Map<string, number>();
    for (const row of rows) {
      const paise = toPaise(row.priceAmount);
      if (paise > 0) priceByCreator.set(row.creatorId, paise);
    }

    for (const order of orders) {
      const unitPaise = option
        ? (priceByCreator.get(order.creatorId) ?? null)
        : null;
      const purchased = option
        ? OrdersService.orderHasAddOnNamed(order.addOnsSnapshot, option.name)
        : false;
      state.set(order.id, {
        unitPaise,
        purchased,
        available:
          unitPaise != null &&
          !purchased &&
          OrdersService.travelAddOnPurchasable(order),
      });
    }
    return state;
  }

  /** Whether an order's add-on snapshot already carries an add-on of this name. */
  private static orderHasAddOnNamed(
    addOnsSnapshot: Prisma.JsonValue,
    name: string,
  ): boolean {
    if (!Array.isArray(addOnsSnapshot)) return false;
    return addOnsSnapshot.some(
      (entry) =>
        !!entry &&
        typeof entry === 'object' &&
        !Array.isArray(entry) &&
        String((entry as { name?: unknown }).name ?? '').trim() === name,
    );
  }

  /**
   * Travel can only be bought while the shoot terms are still open: from the
   * moment the order is paid until the creator accepts the brief (which includes
   * the re-edit window after a creator rejects a brief).
   */
  private static travelAddOnPurchasable(order: {
    status: OrderStatus;
    briefAcceptedAt: Date | null;
  }): boolean {
    if (order.briefAcceptedAt) return false;
    return (
      order.status === 'BRIEF_SUBMISSION_PENDING' ||
      order.status === 'BRIEF_SUBMITTED'
    );
  }

  /**
   * Start a Razorpay checkout for the creator's "Travel within City" add-on on an
   * already-paid order, so a brand that skipped it at checkout can still ask for
   * an on-location shoot in the brief. Reuses/refreshes a pending purchase row
   * (its own Razorpay order + verifiable amount) so a dismissed modal doesn't
   * orphan a charge. The add-on lands on the order only on the verified webhook
   * capture (see markTravelPurchasePaidFromWebhook). Non-refundable.
   */
  async createTravelAddOnCheckout(params: {
    orderId: string;
    actorUserId: string;
    brandProfileId?: string | null;
  }): Promise<CheckoutSessionResult> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        status: true,
        currency: true,
        briefAcceptedAt: true,
        addOnsSnapshot: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);

    if (!OrdersService.travelAddOnPurchasable(order)) {
      throw new BadRequestException(
        'Travel can only be added before the creator accepts the brief',
      );
    }

    const travel = await this.resolveTravelAddOn(order.creatorId);
    if (!travel) {
      throw new BadRequestException(
        'This creator does not offer travel to a shoot location',
      );
    }
    if (OrdersService.orderHasAddOnNamed(order.addOnsSnapshot, travel.name)) {
      throw new BadRequestException('Travel is already included in this order');
    }

    let purchase = await this.prisma.orderTravelPurchase.findFirst({
      where: { orderId: order.id, status: 'PENDING_PAYMENT' },
      orderBy: { createdAt: 'desc' },
    });
    if (purchase && purchase.unitAmountPaise !== travel.unitPaise) {
      // The creator re-priced travel since the row was created — re-quote it and
      // drop the stale Razorpay order so a fresh one is minted below.
      purchase = await this.prisma.orderTravelPurchase.update({
        where: { id: purchase.id },
        data: {
          creatorAddOnId: travel.addOnId,
          nameSnapshot: travel.name,
          unitAmountPaise: travel.unitPaise,
          expectedAmountPaise: travel.unitPaise,
          razorpayOrderId: null,
        },
      });
    }
    if (!purchase) {
      purchase = await this.prisma.orderTravelPurchase.create({
        data: {
          orderId: order.id,
          creatorAddOnId: travel.addOnId,
          nameSnapshot: travel.name,
          unitAmountPaise: travel.unitPaise,
          expectedAmountPaise: travel.unitPaise,
          currency: order.currency,
          createdByUserId: params.actorUserId,
        },
      });
    }

    let razorpayOrderId = purchase.razorpayOrderId;
    if (!razorpayOrderId) {
      const rzp = await this.razorpay.createOrder({
        amountPaise: purchase.expectedAmountPaise,
        currency: purchase.currency,
        receipt: purchase.id,
        notes: {
          kind: 'travel_add_on',
          travelPurchaseId: purchase.id,
          platformOrderId: order.id,
          brandProfileId: actor.brandId ?? actor.agencyId!,
          creatorProfileId: order.creatorId,
        },
      });
      razorpayOrderId = rzp.id;
      await this.prisma.orderTravelPurchase.update({
        where: { id: purchase.id },
        data: { razorpayOrderId },
      });
    }

    return this.buildCheckoutSessionResult({
      orderId: order.id,
      razorpayOrderId,
      amountPaise: purchase.expectedAmountPaise,
      currency: purchase.currency,
      packageAmountPaise: 0,
      addOnsAmountPaise: purchase.expectedAmountPaise,
      addOnsCount: 1,
    });
  }

  /**
   * payment.captured for a travel add-on purchase: verify the amount, mark the
   * purchase paid, and fold the add-on into the order itself — appended to
   * addOnsSnapshot and added to addOnsTotalSnapshot / expectedAmountPaise (and
   * grossAmountPaise on coupon orders, so the platform-fee base keeps matching).
   * From there it settles exactly like travel bought at checkout: every view
   * lists it, and the pricing ledger splits it 80/20. Idempotent (a replayed
   * webhook is a no-op). Mirrors markUsageRightsPurchasePaidFromWebhook.
   */
  async markTravelPurchasePaidFromWebhook(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    paidAt: Date;
    amountPaise?: number;
  }): Promise<{ orderId: string; amountPaise: number } | null> {
    const purchase = await this.prisma.orderTravelPurchase.findUnique({
      where: { razorpayOrderId: params.razorpayOrderId },
      select: {
        id: true,
        orderId: true,
        status: true,
        creatorAddOnId: true,
        nameSnapshot: true,
        unitAmountPaise: true,
        expectedAmountPaise: true,
      },
    });
    if (!purchase) return null;
    if (purchase.status !== 'PENDING_PAYMENT') return null; // idempotent

    if (
      purchase.expectedAmountPaise > 0 &&
      params.amountPaise != null &&
      purchase.expectedAmountPaise !== params.amountPaise
    ) {
      this.logger.warn(
        `payment.captured amount mismatch travelPurchase=${purchase.id} expectedPaise=${purchase.expectedAmountPaise} gotPaise=${params.amountPaise} — not adding the travel add-on`,
      );
      return null;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.orderTravelPurchase.update({
        where: { id: purchase.id },
        data: {
          status: 'PAID',
          paidAt: params.paidAt,
          razorpayPaymentId: params.razorpayPaymentId,
        },
      });

      const order = await tx.order.findUnique({
        where: { id: purchase.orderId },
        select: {
          addOnsSnapshot: true,
          addOnsTotalSnapshot: true,
          expectedAmountPaise: true,
          grossAmountPaise: true,
        },
      });
      if (!order) return;
      if (
        OrdersService.orderHasAddOnNamed(
          order.addOnsSnapshot,
          purchase.nameSnapshot,
        )
      ) {
        return; // already folded in (manual fix-up, or a duplicate purchase)
      }

      const priceDecimal = new Prisma.Decimal(purchase.unitAmountPaise).div(
        100,
      );
      const existing = Array.isArray(order.addOnsSnapshot)
        ? order.addOnsSnapshot
        : [];

      await tx.order.update({
        where: { id: purchase.orderId },
        data: {
          addOnsSnapshot: [
            ...existing,
            {
              id: purchase.creatorAddOnId ?? purchase.id,
              name: purchase.nameSnapshot,
              priceAmount: priceDecimal.toString(),
              description: null,
            },
          ] as Prisma.InputJsonValue,
          addOnsTotalSnapshot: (
            order.addOnsTotalSnapshot ?? new Prisma.Decimal(0)
          ).add(priceDecimal),
          expectedAmountPaise:
            order.expectedAmountPaise + purchase.expectedAmountPaise,
          // grossAmountPaise is 0 on non-coupon orders (the ledger falls back to
          // the net base); only a real gross is worth keeping in step.
          ...(order.grossAmountPaise > 0
            ? {
                grossAmountPaise:
                  order.grossAmountPaise + purchase.expectedAmountPaise,
              }
            : {}),
        },
      });
    });

    this.logger.log(
      `[payment] captured travel add-on PAID purchase=${purchase.id} order=${purchase.orderId} payment=${params.razorpayPaymentId} amountPaise=${params.amountPaise ?? 'n/a'}`,
    );

    void this.orderRealtime.emitOrderTravelAddOnPurchased({
      orderId: purchase.orderId,
      amountPaise: purchase.expectedAmountPaise,
    });

    return {
      orderId: purchase.orderId,
      amountPaise: purchase.expectedAmountPaise,
    };
  }

  /** payment.failed for a travel add-on purchase: flip its row to FAILED. */
  async markTravelPurchaseFailedFromWebhook(params: {
    razorpayOrderId: string;
  }): Promise<string | null> {
    const purchase = await this.prisma.orderTravelPurchase.findUnique({
      where: { razorpayOrderId: params.razorpayOrderId },
      select: { id: true, orderId: true, status: true },
    });
    if (!purchase || purchase.status !== 'PENDING_PAYMENT') return null;
    await this.prisma.orderTravelPurchase.update({
      where: { id: purchase.id },
      data: { status: 'FAILED' },
    });
    return purchase.orderId;
  }

  async listRevisionsForOrder(params: {
    orderId: string;
    viewerUserId: string;
  }): Promise<OrderRevisionsResponseDto> {
    const order: any = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        brand: { select: { userId: true } },
        agency: { select: { ownerUserId: true } },
        creator: { select: { userId: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const isAdminUser = await this.isAdminUser(params.viewerUserId);
    const brandActorUserId =
      order.agency?.ownerUserId ?? order.brand?.userId ?? null;
    const isBrand = brandActorUserId === params.viewerUserId;
    const isCreator = order.creator.userId === params.viewerUserId;
    if (!isBrand && !isCreator && !isAdminUser) {
      throw new ForbiddenException('Not your order');
    }

    const rows: any[] = await (this.prisma as any).orderRevision.findMany({
      where: { orderId: order.id },
      orderBy: { revisionNumber: 'asc' },
      select: {
        id: true,
        revisionNumber: true,
        note: true,
        createdAt: true,
      },
    });

    const items: OrderRevisionItemDto[] = rows.map((r) => ({
      id: r.id,
      revisionNumber: r.revisionNumber,
      note: r.note ?? null,
      requestedAt: r.createdAt,
    }));

    return { items };
  }

  private async isAdminUser(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        primaryRole: { select: { name: true } },
        userRoles: { select: { role: { select: { name: true } } } },
      },
    });
    if (!user) return false;
    if (user.primaryRole?.name === RoleName.ADMIN) return true;
    return user.userRoles.some((ur) => ur.role.name === RoleName.ADMIN);
  }

  private mapOrderListSummary(order: {
    id: string;
    status: OrderStatus;
    packageNameSnapshot: string;
    priceAmountSnapshot: Prisma.Decimal;
    expectedAmountPaise: number;
    currency: string;
    deliveryDaysSnapshot: number;
    paidAt: Date | null;
    briefId: string | null;
    briefSubmittedAt: Date | null;
    briefAcceptedAt: Date | null;
    requiresPhysicalProductShipment: boolean;
    productReceivedAt: Date | null;
    deliveryDueAt: Date | null;
    deliveryGraceDeadlineAt: Date | null;
    deliveredAt: Date | null;
    autoAcceptAt: Date | null;
    revisionCount: number;
    createdAt: Date;
    updatedAt: Date;
    // Optional: only the admin list selects these, and it is the only list
    // that dates a row by the stage the order is actually sitting on.
    dispatchedAt?: Date | null;
    acceptedAt?: Date | null;
    creatorPaidAt?: Date | null;
    refundedAt?: Date | null;
    cancellationReason?: string | null;
    cancelledAt?: Date | null;
    cancelledOnBehalfOf?: string | null;
    disputes?: Array<{
      openedAt: Date;
      resolvedAt: Date | null;
      openedBy: OrderDisputeOpenedBy;
    }>;
    revisions?: Array<{
      revisionNumber: number;
      note: string | null;
      createdAt: Date;
    }>;
  }): OrderListSummaryDto {
    const hasBrief = order.briefSubmittedAt != null;
    const latestDispute = order.disputes?.[0];
    // Mirrors attachRevisionSnapshots on the details path: the in-flight
    // revision is the one numbered revisionCount, and only while the order is
    // actually in a revision state. The list selects the highest-numbered row,
    // which is that one. Without it a list card cannot date a revision — the
    // revision clock runs from requestedAt, not from the order's own due date.
    const revisionActive =
      String(order.status) === 'REVISION_REQUESTED' ||
      String(order.status) === 'REVISION_SUBMITTED';
    const currentRevision =
      revisionActive && order.revisionCount > 0
        ? order.revisions?.find((r) => r.revisionNumber === order.revisionCount)
        : undefined;
    return {
      id: order.id,
      status: order.status,
      packageNameSnapshot: order.packageNameSnapshot,
      priceAmountSnapshot: order.priceAmountSnapshot.toString(),
      expectedAmountPaise: order.expectedAmountPaise,
      currency: order.currency,
      deliveryDaysSnapshot: order.deliveryDaysSnapshot,
      paidAt: order.paidAt,
      briefSubmittedAt: order.briefSubmittedAt,
      briefAcceptedAt: order.briefAcceptedAt,
      requiresPhysicalProductShipment: order.requiresPhysicalProductShipment,
      hasBrief,
      ...(hasBrief && order.briefId ? { briefId: order.briefId } : {}),
      productReceivedAt: order.productReceivedAt,
      deliveryDueAt: order.deliveryDueAt,
      deliveryGraceDeadlineAt: order.deliveryGraceDeadlineAt,
      deliveredAt: order.deliveredAt,
      dispatchedAt: order.dispatchedAt ?? null,
      acceptedAt: order.acceptedAt ?? null,
      creatorPaidAt: order.creatorPaidAt ?? null,
      autoAcceptAt: order.autoAcceptAt,
      revisionCount: order.revisionCount,
      ...(currentRevision
        ? {
            currentRevision: {
              revisionNumber: currentRevision.revisionNumber,
              note: currentRevision.note ?? null,
              requestedAt: currentRevision.createdAt,
            },
          }
        : {}),
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      // Travel add-on state is resolved in bulk on the brand list path (one
      // lookup for the page, see resolveTravelAddOnStateForOrders); every other
      // viewer keeps these defaults.
      travelAddOnUnitPaise: null,
      travelAddOnPurchased: false,
      travelAddOnAvailable: false,
      refundedAt: order.refundedAt ?? null,
      cancellationReason: order.cancellationReason ?? null,
      cancelledAt: order.cancelledAt ?? null,
      cancelledBy: order.cancelledOnBehalfOf ?? null,
      disputeOpenedAt: latestDispute?.openedAt ?? null,
      disputeResolvedAt: latestDispute?.resolvedAt ?? null,
      disputeOpenedBy: latestDispute?.openedBy ?? null,
    };
  }

  private async attachRevisionSnapshots(
    mappedOrder: OrderDetailsPublicDto,
    order: { id: string; status: OrderStatus; revisionCount: number },
  ): Promise<void> {
    const revisionActiveStatuses = new Set<OrderStatus>([
      'REVISION_REQUESTED',
      'REVISION_SUBMITTED',
    ]);
    if (!revisionActiveStatuses.has(order.status) || order.revisionCount <= 0) {
      return;
    }

    const revisionNumbers = [order.revisionCount];
    if (order.status === 'REVISION_REQUESTED' && order.revisionCount > 1) {
      revisionNumbers.push(order.revisionCount - 1);
    }

    const rows = await this.prisma.orderRevision.findMany({
      where: {
        orderId: order.id,
        revisionNumber: { in: revisionNumbers },
      },
      select: {
        revisionNumber: true,
        note: true,
        createdAt: true,
      },
    });

    const byNumber = new Map(rows.map((row) => [row.revisionNumber, row]));
    const current = byNumber.get(order.revisionCount);
    if (current) {
      mappedOrder.currentRevision = {
        revisionNumber: current.revisionNumber,
        note: current.note ?? null,
        requestedAt: current.createdAt,
      };
    }

    const previous = byNumber.get(order.revisionCount - 1);
    if (order.status === 'REVISION_REQUESTED' && previous) {
      mappedOrder.previousRevision = {
        revisionNumber: previous.revisionNumber,
        note: previous.note ?? null,
        requestedAt: previous.createdAt,
      };
    }
  }

  private mapOrderDetails(order: {
    id: string;
    status: OrderStatus;
    packageNameSnapshot: string;
    deliverablesSnapshot: Prisma.JsonValue;
    priceAmountSnapshot: Prisma.Decimal;
    currency: string;
    deliveryDaysSnapshot: number;
    maxRevisionsSnapshot: number;
    usageRightsExtraDays: number;
    addOnsSnapshot: Prisma.JsonValue;
    addOnsTotalSnapshot: Prisma.Decimal | null;
    expectedAmountPaise: number;
    paidAt: Date | null;
    briefId: string | null;
    briefSubmittedAt: Date | null;
    briefAcceptedAt: Date | null;
    briefRevisedAt?: Date | null;
    requiresPhysicalProductShipment: boolean;
    courierName: string | null;
    trackingId: string | null;
    dispatchedAt: Date | null;
    productReceivedAt: Date | null;
    deliveryDueAt: Date | null;
    deliveryGraceDeadlineAt: Date | null;
    deliveredAt: Date | null;
    autoAcceptAt: Date | null;
    acceptedAt: Date | null;
    acceptedBy: OrderAcceptedBy | null;
    creatorPaidAt: Date | null;
    revisionCount: number;
    refundedAt: Date | null;
    cancellationReason?: string | null;
    cancelledAt?: Date | null;
    cancelledOnBehalfOf?: string | null;
    couponCodeSnapshot?: string | null;
    couponNameSnapshot?: string | null;
    discountTypeSnapshot?: string | null;
    discountAmountPaise?: number;
    grossAmountPaise?: number;
    isFreeOrder?: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): OrderDetailsPublicDto {
    const addOnsRaw = Array.isArray(order.addOnsSnapshot)
      ? order.addOnsSnapshot
      : [];
    const addOnsSnapshot = addOnsRaw
      .map((v) =>
        v && typeof v === 'object' && !Array.isArray(v) ? (v as any) : null,
      )
      .filter(Boolean)
      .map((a: any) => ({
        id: String(a.id ?? ''),
        name: String(a.name ?? ''),
        priceAmount: String(a.priceAmount ?? '0'),
        description: (() => {
          if (a.description == null) return null;
          if (typeof a.description === 'string') return a.description;
          return String(a.description);
        })(),
      }))
      .filter((a) => a.id && a.name);

    const hasBrief = order.briefSubmittedAt != null;

    return {
      id: order.id,
      status: order.status,
      packageNameSnapshot: order.packageNameSnapshot,
      priceAmountSnapshot: order.priceAmountSnapshot.toString(),
      currency: order.currency,
      deliveryDaysSnapshot: order.deliveryDaysSnapshot,
      paidAt: order.paidAt,
      briefSubmittedAt: order.briefSubmittedAt,
      briefAcceptedAt: order.briefAcceptedAt,
      briefRevisedAt: order.briefRevisedAt ?? null,
      requiresPhysicalProductShipment: order.requiresPhysicalProductShipment,
      courierName: order.courierName ?? null,
      trackingId: order.trackingId ?? null,
      dispatchedAt: order.dispatchedAt ?? null,
      productReceivedAt: order.productReceivedAt ?? null,
      hasBrief,
      ...(hasBrief && order.briefId ? { briefId: order.briefId } : {}),
      deliveryDueAt: order.deliveryDueAt,
      deliveryGraceDeadlineAt: order.deliveryGraceDeadlineAt,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      deliverablesSnapshot: mapDeliverablesSnapshot(order.deliverablesSnapshot),
      maxRevisionsSnapshot: order.maxRevisionsSnapshot,
      addOnsSnapshot,
      addOnsTotalSnapshot: order.addOnsTotalSnapshot
        ? order.addOnsTotalSnapshot.toString()
        : null,
      expectedAmountPaise: order.expectedAmountPaise,
      deliveredAt: order.deliveredAt,
      autoAcceptAt: order.autoAcceptAt,
      acceptedAt: order.acceptedAt,
      acceptedBy: order.acceptedBy,
      creatorPaidAt: order.creatorPaidAt,
      revisionCount: order.revisionCount,
      refundedAt: order.refundedAt,
      cancellationReason: order.cancellationReason ?? null,
      cancelledAt: order.cancelledAt ?? null,
      cancelledBy: order.cancelledOnBehalfOf ?? null,
      // Extra-revisions purchase info. Unit price is resolved only on the brand
      // details path (below); other viewers keep the null default.
      revisionsPerPurchase: REVISIONS_PER_ADDON,
      revisionAddOnUnitPaise: null,
      revisionAddOnAvailable: false,
      // Usage-rights extension info. Unit price/availability resolved only on the
      // brand details path (below); other viewers keep the null default.
      usageRightsPerPurchase: USAGE_RIGHTS_DAYS_PER_ADDON,
      usageRightsBaseDays: BASE_USAGE_RIGHTS_DAYS,
      usageRightsExtraDays: order.usageRightsExtraDays,
      usageRightsAddOnUnitPaise: null,
      usageRightsAddOnAvailable: false,
      // Totals for supplemental purchases. Filled only on the brand details
      // path (below); other viewers keep the zero defaults.
      extraRevisionsPaidPaise: 0,
      extraRevisionsAdded: 0,
      extraUsageRightsPaidPaise: 0,
      // Travel add-on state for the brief form's on-location gate. Resolved only
      // on the brand details path (below); other viewers keep the defaults.
      travelAddOnUnitPaise: null,
      travelAddOnPurchased: false,
      travelAddOnAvailable: false,
      isFreeOrder: !!order.isFreeOrder,
      coupon: order.couponCodeSnapshot
        ? {
            code: order.couponCodeSnapshot,
            name: order.couponNameSnapshot ?? order.couponCodeSnapshot,
            discountType: order.discountTypeSnapshot ?? null,
            discountAmountPaise: order.discountAmountPaise ?? 0,
            grossAmountPaise: order.grossAmountPaise ?? 0,
          }
        : null,
    };
  }

  private mapOrderDetailsAdmin(
    order: {
      razorpayOrderId: string | null;
      razorpayPaymentId: string | null;
      razorpayRefundId: string | null;
      couponCodeSnapshot?: string | null;
      couponNameSnapshot?: string | null;
      discountTypeSnapshot?: string | null;
      discountAmountPaise?: number;
      grossAmountPaise?: number;
      isFreeOrder?: boolean;
    } & Parameters<OrdersService['mapOrderDetails']>[0],
  ): OrderDetailsAdminDto {
    return {
      ...this.mapOrderDetails(order),
      razorpayOrderId: order.razorpayOrderId,
      razorpayPaymentId: order.razorpayPaymentId,
      razorpayRefundId: order.razorpayRefundId,
      isFreeOrder: !!order.isFreeOrder,
      coupon: order.couponCodeSnapshot
        ? {
            code: order.couponCodeSnapshot,
            name: order.couponNameSnapshot ?? order.couponCodeSnapshot,
            discountType: order.discountTypeSnapshot ?? null,
            discountAmountPaise: order.discountAmountPaise ?? 0,
            grossAmountPaise: order.grossAmountPaise ?? 0,
          }
        : null,
    };
  }

  /**
   * Load the latest dispute for an order (if any) so detail views can surface
   * who raised it, the reason, and — once resolved — the admin's resolution
   * note. While a dispute is OPEN this is the active dispute (with a withdrawal
   * offered to the opener); after resolution it carries the resolution note so
   * a "Dispute resolved" banner can persist across every later order stage.
   */
  private async loadLatestDispute(orderId: string): Promise<{
    status: OrderDisputeStatus;
    openedBy: OrderDisputeOpenedBy;
    reason: string;
    openedAt: Date;
    resolutionNotes: string | null;
    resolvedAt: Date | null;
  } | null> {
    const dispute = await this.prisma.orderDispute.findFirst({
      where: { orderId },
      orderBy: { openedAt: 'desc' },
      select: {
        status: true,
        openedBy: true,
        reason: true,
        openedAt: true,
        resolutionNotes: true,
        resolvedAt: true,
      },
    });
    return dispute ?? null;
  }

  async getOrderDetailsForBrand(params: {
    orderId: string;
    actorUserId: string;
    brandProfileId?: string | null;
  }): Promise<BrandOrderDetailsResponseDto> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    const order: any = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        status: true,
        packageNameSnapshot: true,
        deliverablesSnapshot: true,
        priceAmountSnapshot: true,
        currency: true,
        deliveryDaysSnapshot: true,
        maxRevisionsSnapshot: true,
        addOnsSnapshot: true,
        addOnsTotalSnapshot: true,
        expectedAmountPaise: true,
        usageRightsExtraDays: true,
        paidAt: true,
        briefId: true,
        briefSubmittedAt: true,
        briefAcceptedAt: true,
        briefRevisedAt: true,
        requiresPhysicalProductShipment: true,
        courierName: true,
        trackingId: true,
        dispatchedAt: true,
        productReceivedAt: true,
        deliveryDueAt: true,
        deliveryGraceDeadlineAt: true,
        deliveredAt: true,
        autoAcceptAt: true,
        acceptedAt: true,
        acceptedBy: true,
        creatorPaidAt: true,
        revisionCount: true,
        refundedAt: true,
        couponCodeSnapshot: true,
        couponNameSnapshot: true,
        discountTypeSnapshot: true,
        discountAmountPaise: true,
        grossAmountPaise: true,
        isFreeOrder: true,
        cancellationReason: true,
        cancelledAt: true,
        cancelledByUserId: true,
        cancelledOnBehalfOf: true,
        createdAt: true,
        updatedAt: true,
        creator: {
          select: {
            id: true,
            displayName: true,
            introVideoUrl: true,
            profileImageUrl: true,
            city: true,
            shippingAddress: true,
            user: {
              select: {
                phone: true,
                phoneVerified: true,
                phoneOtpLastStatus: true,
                phoneOtpLastPhone: true,
              },
            },
            profileLanguages: {
              select: {
                option: {
                  select: {
                    label: true,
                  },
                },
              },
            },
            facetSelections: {
              select: {
                rank: true,
                option: {
                  select: {
                    label: true,
                    dimension: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);
    const { creator, brandId, ...orderFields } = order;
    const mappedOrder = this.mapOrderDetails(orderFields);
    const creatorLanguages = Array.isArray(creator.profileLanguages)
      ? creator.profileLanguages
          .map((row: any) => String(row?.option?.label ?? '').trim())
          .filter(Boolean)
      : [];
    const primaryNiche = Array.isArray(creator.facetSelections)
      ? (creator.facetSelections.find(
          (row: any) =>
            row?.rank === 0 && row?.option?.dimension === 'CONTENT_CATEGORY',
        )?.option?.label ?? null)
      : null;

    // Surface the price to buy +N revisions so the brand's CTA can show it.
    const revisionUnitPaise = await this.resolveRevisionAddOnUnitPaise(
      creator.id,
    );
    mappedOrder.revisionAddOnUnitPaise = revisionUnitPaise;
    mappedOrder.revisionAddOnAvailable = revisionUnitPaise != null;

    // Surface the usage-rights extension price; only offered once the order is
    // completed (ACCEPTED / CREATOR_PAYMENT_DONE) and the creator has priced it.
    const usageRightsUnitPaise = await this.resolveUsageRightsAddOnUnitPaise(
      creator.id,
    );
    const orderCompleted =
      order.status === 'ACCEPTED' || order.status === 'CREATOR_PAYMENT_DONE';
    mappedOrder.usageRightsAddOnUnitPaise = usageRightsUnitPaise;
    mappedOrder.usageRightsAddOnAvailable =
      orderCompleted && usageRightsUnitPaise != null;

    // Totals paid for supplemental purchases (mid-order extra revisions and
    // post-order usage-rights extensions), so the brand's payment summary can
    // reflect everything charged beyond the original checkout.
    const [revisionPurchaseAgg, usageRightsPurchaseAgg] = await Promise.all([
      this.prisma.orderRevisionPurchase.aggregate({
        where: { orderId: order.id, status: 'PAID' },
        _sum: { expectedAmountPaise: true, revisionsAdded: true },
      }),
      this.prisma.orderUsageRightsPurchase.aggregate({
        where: { orderId: order.id, status: 'PAID' },
        _sum: { expectedAmountPaise: true },
      }),
    ]);
    mappedOrder.extraRevisionsPaidPaise =
      revisionPurchaseAgg._sum.expectedAmountPaise ?? 0;
    // Count of revisions granted (each pack = REVISIONS_PER_ADDON), matching the
    // admin ledger and the buy CTA ("Buy N revisions") — not the number of rows.
    mappedOrder.extraRevisionsAdded =
      revisionPurchaseAgg._sum.revisionsAdded ?? 0;
    mappedOrder.extraUsageRightsPaidPaise =
      usageRightsPurchaseAgg._sum.expectedAmountPaise ?? 0;

    // Travel add-on: the brief form needs to know whether an on-location shoot
    // is already covered, can still be bought, or is simply not on offer from
    // this creator (warn instead of block — see assertTravelAddOnSatisfied).
    const travelState = await this.resolveTravelAddOnStateForOrders([
      {
        id: order.id,
        creatorId: creator.id,
        addOnsSnapshot: order.addOnsSnapshot,
        status: order.status,
        briefAcceptedAt: order.briefAcceptedAt,
      },
    ]);
    const travel = travelState.get(order.id);
    mappedOrder.travelAddOnUnitPaise = travel?.unitPaise ?? null;
    mappedOrder.travelAddOnPurchased = travel?.purchased ?? false;
    mappedOrder.travelAddOnAvailable = travel?.available ?? false;

    await this.attachRevisionSnapshots(mappedOrder, order);

    // Surface the latest dispute whether it's still OPEN (active banner +
    // withdrawal) or resolved (persistent "Dispute resolved" note across the
    // restored order stage).
    const dispute = await this.loadLatestDispute(order.id);
    if (dispute) mappedOrder.dispute = dispute;

    return {
      order: mappedOrder,
      creator: {
        id: creator.id,
        // Creator identity is hidden from the brand in the order flow.
        displayName: BRAND_HIDDEN_CREATOR_NAME,
        introVideoUrl: creator.introVideoUrl ?? null,
        profileImageUrl: creator.profileImageUrl ?? null,
        city: creator.city ?? null,
        languages: creatorLanguages,
        primaryNiche:
          typeof primaryNiche === 'string' && primaryNiche.trim()
            ? primaryNiche.trim()
            : null,
        // Address + phone for courier; display name stays anonymized.
        shippingAddress: creator.shippingAddress ?? null,
        phone:
          creator.user?.phone?.trim() ||
          creator.user?.phoneOtpLastPhone?.trim() ||
          null,
        phoneVerified:
          Boolean(creator.user?.phoneVerified) &&
          creator.user?.phoneOtpLastStatus === 'approved',
      },
    };
  }

  async getOrderDetailsForCreator(params: {
    orderId: string;
    creatorUserId: string;
  }): Promise<CreatorOrderDetailsResponseDto> {
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { userId: params.creatorUserId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator profile not found');

    const order: any = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        creatorId: true,
        status: true,
        packageNameSnapshot: true,
        deliverablesSnapshot: true,
        priceAmountSnapshot: true,
        currency: true,
        deliveryDaysSnapshot: true,
        maxRevisionsSnapshot: true,
        addOnsSnapshot: true,
        addOnsTotalSnapshot: true,
        expectedAmountPaise: true,
        usageRightsExtraDays: true,
        paidAt: true,
        briefId: true,
        briefSubmittedAt: true,
        briefAcceptedAt: true,
        briefRevisedAt: true,
        requiresPhysicalProductShipment: true,
        courierName: true,
        trackingId: true,
        dispatchedAt: true,
        productReceivedAt: true,
        deliveryDueAt: true,
        deliveryGraceDeadlineAt: true,
        deliveredAt: true,
        autoAcceptAt: true,
        acceptedAt: true,
        acceptedBy: true,
        creatorPaidAt: true,
        revisionCount: true,
        refundedAt: true,
        cancellationReason: true,
        cancelledAt: true,
        cancelledByUserId: true,
        cancelledOnBehalfOf: true,
        createdAt: true,
        updatedAt: true,
        brand: {
          select: orderBrandSnapshotSelect,
        },
        agency: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
          },
        },
        // Attribution for the "Managed by" tag: set when a
        // partner-linked agency placed this on the brand's behalf.
        // Distinct from `agency` above, which means the agency is
        // the buyer.
        placedByAgency: {
          select: { id: true, name: true },
        },
        briefRef: {
          select: { brandName: true },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.creatorId !== creator.id)
      throw new ForbiddenException('Not your order');

    const { brand, agency, creatorId, briefRef, ...orderFields } = order;
    const mappedOrder = this.mapOrderDetails(orderFields);

    await this.attachRevisionSnapshots(mappedOrder, order);

    // Surface the latest dispute whether it's still OPEN (active banner +
    // withdrawal) or resolved (persistent "Dispute resolved" note across the
    // restored order stage).
    const dispute = await this.loadLatestDispute(order.id);
    if (dispute) mappedOrder.dispute = dispute;

    // `order` is loosely typed here, so narrow the one field we read rather
    // than reaching into an `any`.
    const placedByAgency = (
      order as { placedByAgency?: { name: string } | null }
    ).placedByAgency;
    const buyerSnapshot = agency
      ? toAgencyOrderSnapshotDto({
          agency,
          clientBrandName: briefRef?.brandName ?? null,
        })
      : toOrderBrandSnapshotDto(brand, {
          placedByAgencyName: placedByAgency?.name ?? null,
        });

    return {
      order: mappedOrder,
      brand: buyerSnapshot,
    };
  }

  async listDeliveriesForBrand(params: {
    orderId: string;
    actorUserId: string;
    brandProfileId?: string | null;
  }): Promise<OrderDeliveriesResponseDto> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: { id: true, brandId: true, agencyId: true, acceptedAt: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);
    const [rows, revisions]: [any[], any[]] = await Promise.all([
      (this.prisma as any).orderDelivery.findMany({
        where: { orderId: order.id },
        orderBy: [{ revisionNumber: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          orderId: true,
          creatorId: true,
          revisionNumber: true,
          assets: true,
          note: true,
          createdAt: true,
          previewStatus: true,
          previewAttempts: true,
          previewUpdatedAt: true,
        },
      }),
      (this.prisma as any).orderRevision.findMany({
        where: { orderId: order.id },
        select: { revisionNumber: true, note: true },
      }),
    ]);

    const brandNoteByRevision = new Map<number, string | null>(
      revisions.map((revision) => [
        revision.revisionNumber as number,
        (revision.note as string | null) ?? null,
      ]),
    );

    // Brands only get the original files once they have accepted the order.
    // Until then they see the watermarked preview copies.
    const accepted = !!order.acceptedAt;

    // On-read recovery: a preview is only ever owed before acceptance. If a rare
    // Redis failure left one pending/failed/stuck, re-drive it now that the brand
    // is looking — the DB is already awake for this read, so it costs no extra
    // compute wake and the preview is ready by the client's next poll. Each call
    // is a fire-and-forget no-op unless that row is genuinely owed and in budget.
    if (!accepted) {
      for (const r of rows) {
        this.watermarkQueue.redriveOnReadIfOwed(r);
      }
    }

    const items: OrderDeliveryItemDto[] = rows.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      creatorId: r.creatorId,
      revisionsUsed: r.revisionNumber,
      assets: mapBrandDeliveryAssets(r.assets, {
        accepted,
        previewStatus: r.previewStatus,
      }),
      note: r.note ?? null,
      brandRevisionNote:
        r.revisionNumber > 0
          ? (brandNoteByRevision.get(r.revisionNumber) ?? null)
          : null,
      createdAt: r.createdAt,
    }));

    return { items };
  }

  /**
   * Admin: list every delivery submitted for an order (initial + revisions),
   * with the ORIGINAL asset URLs (admins have full access — no watermark
   * gating, no brand-ownership check). Sorted oldest→newest so the caller can
   * treat the last item as the latest/accepted delivery.
   */
  async listDeliveriesForAdmin(params: {
    orderId: string;
  }): Promise<OrderDeliveriesResponseDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: { id: true },
    });
    if (!order) throw new NotFoundException('Order not found');

    const rows = await this.prisma.orderDelivery.findMany({
      where: { orderId: order.id },
      orderBy: [{ revisionNumber: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        orderId: true,
        creatorId: true,
        revisionNumber: true,
        assets: true,
        note: true,
        createdAt: true,
        previewStatus: true,
        previewAttempts: true,
        previewError: true,
        previewUpdatedAt: true,
      },
    });

    // Admins get the preview pipeline's state alongside the files, because
    // this is the ONE view where the two can disagree: the raw assets are
    // listed unconditionally (no watermark gating), so a delivery whose
    // preview died still renders a playable video here while the order sits
    // short of DELIVERED and the brand sees nothing at all. Without these
    // columns the page shows a delivered-looking video on an undelivered
    // order, and the only way to tell the two apart is a hand-written query.
    const items: OrderDeliveryItemDto[] = rows.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      creatorId: r.creatorId,
      revisionsUsed: r.revisionNumber,
      assets: mapDeliveryAssets(r.assets),
      note: r.note ?? null,
      createdAt: r.createdAt,
      previewStatus: r.previewStatus ?? undefined,
      previewAttempts: r.previewAttempts ?? undefined,
      previewError: r.previewError ?? null,
      previewUpdatedAt: r.previewUpdatedAt ?? null,
    }));

    return { items };
  }

  /**
   * Admin: re-arm a delivery whose brand-facing preview is parked `dead`.
   *
   * Scoped to the order in the URL, so an admin cannot reach another order's
   * delivery by guessing an id.
   */
  async adminRetryDeliveryPreview(params: {
    orderId: string;
    deliveryId: string;
  }): Promise<{ retried: boolean }> {
    const delivery = await this.prisma.orderDelivery.findFirst({
      where: { id: params.deliveryId, orderId: params.orderId },
      select: { id: true, previewStatus: true },
    });
    if (!delivery) throw new NotFoundException('Delivery not found');

    const retried = await this.watermarkQueue.retryPreview(delivery.id);
    if (!retried) {
      throw new BadRequestException(
        `Delivery preview is "${delivery.previewStatus}" — only a failed or ` +
          'dead preview can be retried',
      );
    }
    return { retried };
  }

  async listDeliveriesForCreator(params: {
    creatorUserId: string;
    page?: number;
    limit?: number;
  }): Promise<CreatorDeliveriesResponseDto> {
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { userId: params.creatorUserId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator profile not found');

    const page = params.page ?? 1;
    const limit = Math.min(params.limit ?? 20, 50);
    const skip = (page - 1) * limit;
    const where = { creatorId: creator.id };

    const [total, rows] = await this.prisma.$transaction([
      (this.prisma as any).orderDelivery.count({ where }),
      (this.prisma as any).orderDelivery.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          orderId: true,
          revisionNumber: true,
          assets: true,
          note: true,
          createdAt: true,
          previewStatus: true,
          previewAttempts: true,
          previewUpdatedAt: true,
          order: {
            select: {
              id: true,
              status: true,
              acceptedAt: true,
              brand: {
                select: {
                  brandName: true,
                  logoUrl: true,
                },
              },
              agency: {
                select: {
                  name: true,
                  logoUrl: true,
                },
              },
              briefRef: {
                select: { brandName: true },
              },
            },
          },
        },
      }),
    ]);

    // On-read recovery, mirroring the brand path (listDeliveriesForBrand). The
    // creator is blocked from re-submitting while her delivery sits in
    // `pending`/`processing` (see assertDeliveryNotProcessing), so if a Redis
    // failure stranded the watermark job she is the person most hurt by it and
    // the one most likely to be looking. Re-drive it now that she is on the
    // page rather than making her wait for the hourly backstop. Fire-and-forget
    // no-op unless the row is genuinely owed and within its attempt budget.
    const previewRows = rows as Array<{
      id: string;
      previewStatus: string | null;
      previewAttempts: number;
      previewUpdatedAt: Date | null;
      order: { acceptedAt: Date | null } | null;
    }>;
    for (const row of previewRows) {
      if (!row.order?.acceptedAt) {
        this.watermarkQueue.redriveOnReadIfOwed(row);
      }
    }

    const items: CreatorDeliveryItemDto[] = rows.map((r: any) => {
      const agencyName = r.order.agency?.name?.trim() || null;
      const clientBrandName = r.order.briefRef?.brandName?.trim() || null;
      const brandName =
        clientBrandName || r.order.brand?.brandName?.trim() || agencyName || '';
      const brandLogoUrl =
        r.order.agency?.logoUrl ?? r.order.brand?.logoUrl ?? null;

      return {
        id: r.id,
        orderId: r.orderId,
        revisionNumber: r.revisionNumber,
        assets: mapDeliveryAssets(r.assets),
        note: r.note ?? null,
        createdAt: r.createdAt,
        previewStatus: String(r.previewStatus),
        order: {
          id: r.order.id,
          status: String(r.order.status),
          brandName,
          brandLogoUrl,
        },
      };
    });

    return { items, total, page, limit };
  }

  /**
   * Resolve a joined acting user (selected via orderActionActorSelect) to the
   * admin-facing { name, role } shape. ADMIN wins across primary + extra roles,
   * so a support action reads as ADMIN and the party acting themselves reads as
   * CREATOR/BRAND. Admin views only.
   */
  private mapOrderActionActor(
    user:
      | {
          name: string | null;
          email: string;
          primaryRole: { name: string } | null;
          userRoles: Array<{ role: { name: string } }>;
        }
      | null
      | undefined,
  ): OrderActionActorDto | null {
    if (!user) return null;
    const isAdmin =
      user.primaryRole?.name === RoleName.ADMIN ||
      user.userRoles.some((ur) => ur.role.name === RoleName.ADMIN);
    const role = isAdmin
      ? 'ADMIN'
      : (user.primaryRole?.name ?? user.userRoles[0]?.role.name ?? 'UNKNOWN');
    return { name: user.name ?? user.email, role };
  }

  async getOrderDetailsForAdmin(params: {
    orderId: string;
  }): Promise<AdminOrderDetailsResponseDto> {
    const order: any = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        status: true,
        packageNameSnapshot: true,
        deliverablesSnapshot: true,
        priceAmountSnapshot: true,
        currency: true,
        deliveryDaysSnapshot: true,
        maxRevisionsSnapshot: true,
        addOnsSnapshot: true,
        addOnsTotalSnapshot: true,
        expectedAmountPaise: true,
        usageRightsExtraDays: true,
        paidAt: true,
        briefId: true,
        briefSubmittedAt: true,
        briefAcceptedAt: true,
        briefRevisedAt: true,
        requiresPhysicalProductShipment: true,
        courierName: true,
        trackingId: true,
        dispatchedAt: true,
        productReceivedAt: true,
        deliveryDueAt: true,
        deliveryGraceDeadlineAt: true,
        deliveredAt: true,
        autoAcceptAt: true,
        acceptedAt: true,
        acceptedBy: true,
        creatorPaidAt: true,
        revisionCount: true,
        razorpayOrderId: true,
        razorpayPaymentId: true,
        razorpayRefundId: true,
        refundedAt: true,
        couponCodeSnapshot: true,
        couponNameSnapshot: true,
        discountTypeSnapshot: true,
        discountAmountPaise: true,
        grossAmountPaise: true,
        isFreeOrder: true,
        creditsAppliedPaise: true,
        cancellationReason: true,
        cancelledAt: true,
        cancelledByUserId: true,
        cancelledOnBehalfOf: true,
        briefAcceptedByUserId: true,
        cancelledByUser: { select: orderActionActorSelect },
        briefAcceptedByUser: { select: orderActionActorSelect },
        // Hand-made stage moves, newest first. Capped rather than unbounded:
        // this is a panel on a page, and an order with more than a handful of
        // them is a conversation to have, not a list to scroll.
        stageChanges: {
          select: {
            id: true,
            fromStatus: true,
            toStatus: true,
            notified: true,
            cleared: true,
            createdAt: true,
            changedBy: { select: orderActionActorSelect },
          },
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
        createdAt: true,
        updatedAt: true,
        revisionPurchases: {
          where: { status: 'PAID' },
          select: {
            revisionsAdded: true,
            unitAmountPaise: true,
            expectedAmountPaise: true,
            paidAt: true,
          },
          orderBy: { paidAt: 'asc' },
        },
        usageRightsPurchases: {
          where: { status: 'PAID' },
          select: {
            daysAdded: true,
            unitAmountPaise: true,
            expectedAmountPaise: true,
            paidAt: true,
          },
          orderBy: { paidAt: 'asc' },
        },
        creator: {
          select: {
            id: true,
            displayName: true,
            introVideoUrl: true,
            profileImageUrl: true,
            city: true,
          },
        },
        brand: {
          select: adminOrderBrandSnapshotSelect,
        },
        // brandId and agencyId are mutually exclusive (see the XOR invariant on
        // the Order model), so an agency-placed order has no brand at all.
        // Selecting both is what lets the response describe either buyer.
        agency: {
          select: { id: true, name: true, logoUrl: true },
        },
        briefRef: {
          select: { brandName: true },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const {
      creator,
      brand,
      agency,
      briefRef,
      revisionPurchases,
      usageRightsPurchases,
      stageChanges,
      ...orderFields
    } = order;
    const mappedOrder = this.mapOrderDetailsAdmin(orderFields);
    mappedOrder.cancelledByActor = this.mapOrderActionActor(
      order.cancelledByUser,
    );
    mappedOrder.briefAcceptedByActor = this.mapOrderActionActor(
      order.briefAcceptedByUser,
    );
    mappedOrder.stageHistory = (
      (stageChanges ?? []) as Array<{
        id: string;
        fromStatus: string;
        toStatus: string;
        notified: boolean;
        cleared: string[];
        createdAt: Date;
        changedBy: unknown;
      }>
    ).map((change) => ({
      id: change.id,
      fromStatus: change.fromStatus,
      toStatus: change.toStatus,
      notified: change.notified,
      cleared: change.cleared ?? [],
      createdAt: change.createdAt,
      actor: this.mapOrderActionActor(change.changedBy as never),
    }));

    // Full pricing ledger: what the brand paid vs what to pay the creator and
    // refund the brand (for extra revisions bought but not used).
    const paidPurchases = (revisionPurchases ?? []) as Array<{
      revisionsAdded: number;
      unitAmountPaise: number;
      expectedAmountPaise: number;
      paidAt: Date | null;
    }>;
    mappedOrder.pricingLedger = computeOrderPricingLedger({
      // An unpaid order settles nothing: expectedAmountPaise is the quote, not
      // money collected. Without this the ledger reported the full quote as
      // owed back on any REJECTED draft.
      paidAt: order.paidAt,
      creditsAppliedPaise: order.creditsAppliedPaise,
      expectedAmountPaise: order.expectedAmountPaise,
      maxRevisionsSnapshot: order.maxRevisionsSnapshot,
      revisionCount: order.revisionCount,
      paidPurchases: paidPurchases.map((p) => ({
        revisionsAdded: p.revisionsAdded,
        expectedAmountPaise: p.expectedAmountPaise,
        paidAt: p.paidAt,
      })),
      fullRefundToBrand:
        order.status === 'REJECTED' ||
        order.status === 'REFUNDED' ||
        order.status === 'CANCELLED_CREDITED',
      // "No platform fee" coupon: creator is paid in full, platform fee is 0.
      waivePlatformFee: order.discountTypeSnapshot === 'PLATFORM_FEE_WAIVER',
      // Charge the platform fee on the pre-coupon (gross) base when a coupon
      // was applied; grossAmountPaise is 0 for old/non-coupon orders → the
      // util falls back to the net base.
      grossBasePlusAddOnsPaise: order.grossAmountPaise,
    });
    mappedOrder.revisionPurchases = paidPurchases.map((p) => ({
      revisionsAdded: p.revisionsAdded,
      unitAmountPaise: p.unitAmountPaise,
      expectedAmountPaise: p.expectedAmountPaise,
      paidAt: p.paidAt,
    }));

    // Usage-rights extensions are non-refundable: every block is kept, so the
    // whole spend is earned — 80% to creator, 20% platform fee.
    const paidUsageRights = (usageRightsPurchases ?? []) as Array<{
      daysAdded: number;
      unitAmountPaise: number;
      expectedAmountPaise: number;
      paidAt: Date | null;
    }>;
    mappedOrder.usageRightsPurchases = paidUsageRights.map((p) => ({
      daysAdded: p.daysAdded,
      unitAmountPaise: p.unitAmountPaise,
      expectedAmountPaise: p.expectedAmountPaise,
      paidAt: p.paidAt,
    }));
    const usageRightsBrandPaid = paidUsageRights.reduce(
      (sum, p) => sum + Math.max(0, p.expectedAmountPaise),
      0,
    );
    const usageRightsPlatformFee = Math.round(
      usageRightsBrandPaid * PLATFORM_FEE_RATE,
    );
    mappedOrder.usageRightsSettlement = {
      brandPaidPaise: usageRightsBrandPaid,
      platformFeePaise: usageRightsPlatformFee,
      payToCreatorPaise: usageRightsBrandPaid - usageRightsPlatformFee,
      daysPurchased: paidUsageRights.reduce(
        (sum, p) => sum + Math.max(0, p.daysAdded),
        0,
      ),
    };

    // The brand and creator detail paths both attach this; the admin one did
    // not, so the admin order page had no revision number, no date and no
    // brand feedback to show — its Order Journey simply skipped the revision.
    await this.attachRevisionSnapshots(mappedOrder, order);

    // Surface the latest dispute so admins can see which party raised it, the
    // reason, and (once resolved) the resolution note.
    const dispute = await this.loadLatestDispute(order.id);
    if (dispute) mappedOrder.dispute = dispute;

    // Reward credit granted to the brand when this order completed, so an admin
    // can see it on the order itself and not only in the brand's ledger.
    mappedOrder.completionCredit =
      await this.wallet.getCompletionCreditForOrder(order.id);

    return {
      order: mappedOrder,
      creator: {
        id: creator.id,
        displayName: creator.displayName,
        introVideoUrl: creator.introVideoUrl ?? null,
        profileImageUrl: creator.profileImageUrl ?? null,
        city: creator.city ?? null,
      },
      brand: brand
        ? toAdminOrderBrandSnapshotDto(brand)
        : agency
          ? toAgencyOrderSnapshotDto({
              agency,
              clientBrandName: briefRef?.brandName,
            })
          : { id: '', brandName: null, logoUrl: null },
    };
  }

  async listOrdersForBrand(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    page?: number;
    limit?: number;
    status?: OrderStatus;
  }): Promise<BrandOrdersListResponseDto> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });
    const owner = this.ownerCreateData(actor);

    const page = params.page ?? 1;
    const limit = Math.min(params.limit ?? 20, 50);
    const skip = (page - 1) * limit;
    const where: Prisma.OrderWhereInput = {
      ...owner,
      ...(params.status ? { status: params.status } : {}),
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          status: true,
          packageNameSnapshot: true,
          priceAmountSnapshot: true,
          expectedAmountPaise: true,
          currency: true,
          deliveryDaysSnapshot: true,
          paidAt: true,
          briefId: true,
          briefSubmittedAt: true,
          briefAcceptedAt: true,
          requiresPhysicalProductShipment: true,
          productReceivedAt: true,
          deliveryDueAt: true,
          deliveryGraceDeadlineAt: true,
          deliveredAt: true,
          autoAcceptAt: true,
          revisionCount: true,
          createdAt: true,
          updatedAt: true,
          // Only for the travel add-on state below; not part of the summary.
          creatorId: true,
          addOnsSnapshot: true,
          refundedAt: true,
          cancellationReason: true,
          cancelledAt: true,
          cancelledByUserId: true,
          cancelledOnBehalfOf: true,
          disputes: {
            orderBy: { openedAt: 'desc' },
            take: 1,
            select: { openedAt: true, resolvedAt: true, openedBy: true },
          },
          // Highest-numbered revision == the in-flight one (revisionCount).
          // One batched relation load for the page, not a query per row.
          revisions: {
            orderBy: { revisionNumber: 'desc' },
            take: 1,
            select: { revisionNumber: true, note: true, createdAt: true },
          },
          creator: {
            select: {
              id: true,
              displayName: true,
              introVideoUrl: true,
              profileImageUrl: true,
              city: true,
            },
          },
          // So the brand can see which of its agencies placed each order.
          placedByAgency: { select: { name: true } },
        },
      }),
    ]);

    // One lookup for the page: the submit-brief dialog has to tell, per order,
    // whether an on-location brief can go to it or needs travel bought first.
    const travelState = await this.resolveTravelAddOnStateForOrders(rows);

    const items: BrandOrderListItemDto[] = rows.map((r) => {
      const {
        creator,
        placedByAgency,
        creatorId,
        addOnsSnapshot,
        ...orderFields
      } = r;
      const summary = this.mapOrderListSummary(orderFields);
      const travel = travelState.get(r.id);
      if (travel) {
        summary.travelAddOnUnitPaise = travel.unitPaise;
        summary.travelAddOnPurchased = travel.purchased;
        summary.travelAddOnAvailable = travel.available;
      }
      return {
        order: summary,
        creator: {
          id: creator.id,
          // Creator identity is hidden from the brand in the order flow.
          displayName: BRAND_HIDDEN_CREATOR_NAME,
          introVideoUrl: creator.introVideoUrl ?? null,
          profileImageUrl: creator.profileImageUrl ?? null,
          city: creator.city ?? null,
        },
        // Null for the brand's own orders, which is most of them.
        placedByAgencyName: placedByAgency?.name ?? null,
      };
    });

    return { items, total, page, limit };
  }

  async listOrdersForCreator(params: {
    creatorUserId: string;
    page?: number;
    limit?: number;
  }): Promise<CreatorOrdersListResponseDto> {
    const creator = await this.prisma.creatorProfile.findUnique({
      where: { userId: params.creatorUserId },
      select: { id: true },
    });
    if (!creator) throw new NotFoundException('Creator profile not found');

    const page = params.page ?? 1;
    const limit = Math.min(params.limit ?? 20, 50);
    const skip = (page - 1) * limit;
    const where: Prisma.OrderWhereInput = {
      creatorId: creator.id,
      status: { not: OrderStatus.PENDING_PAYMENT },
      // Creators should not see an order until the brand has submitted a brief.
      briefSubmittedAt: { not: null },
    };

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          status: true,
          packageNameSnapshot: true,
          priceAmountSnapshot: true,
          expectedAmountPaise: true,
          currency: true,
          deliveryDaysSnapshot: true,
          paidAt: true,
          briefId: true,
          briefSubmittedAt: true,
          briefAcceptedAt: true,
          requiresPhysicalProductShipment: true,
          productReceivedAt: true,
          deliveryDueAt: true,
          deliveryGraceDeadlineAt: true,
          deliveredAt: true,
          autoAcceptAt: true,
          revisionCount: true,
          createdAt: true,
          updatedAt: true,
          refundedAt: true,
          cancellationReason: true,
          cancelledAt: true,
          cancelledByUserId: true,
          cancelledOnBehalfOf: true,
          disputes: {
            orderBy: { openedAt: 'desc' },
            take: 1,
            select: { openedAt: true, resolvedAt: true, openedBy: true },
          },
          // Highest-numbered revision == the in-flight one (revisionCount).
          // One batched relation load for the page, not a query per row.
          revisions: {
            orderBy: { revisionNumber: 'desc' },
            take: 1,
            select: { revisionNumber: true, note: true, createdAt: true },
          },
          brand: {
            select: orderBrandSnapshotSelect,
          },
          agency: {
            select: {
              id: true,
              name: true,
              logoUrl: true,
            },
          },
          // Attribution for the "Managed by" tag: set when a
          // partner-linked agency placed this on the brand's behalf.
          // Distinct from `agency` above, which means the agency is
          // the buyer.
          placedByAgency: {
            select: { id: true, name: true },
          },
          briefRef: {
            select: { brandName: true },
          },
        },
      }),
    ]);

    const items: CreatorOrderListItemDto[] = rows.map((r) => {
      const { brand, agency, briefRef, placedByAgency, ...orderFields } = r;
      const buyerSnapshot = agency
        ? toAgencyOrderSnapshotDto({
            agency,
            clientBrandName: briefRef?.brandName ?? null,
          })
        : toOrderBrandSnapshotDto(brand, {
            placedByAgencyName: placedByAgency?.name ?? null,
          });
      return {
        order: this.mapOrderListSummary(orderFields),
        brand: buyerSnapshot,
      };
    });

    return { items, total, page, limit };
  }

  /**
   * UTM attribution report for the admin tracking page.
   *
   * Groups every order placed in the window by its (utmSource, utmMedium,
   * utmCampaign) triple and reports order count + summed net value per cohort,
   * alongside the window's denominators (total orders, attributed orders and
   * their value) so the attributed share is legible.
   *
   * "In the window" and "attributed" both key off the same facts the checkout
   * writes: createdAt for the window, a non-null utmSource for attribution —
   * the same column the notification links and the landing-page capture fill.
   */
  async getAttributionSummaryForAdmin(params: {
    /** Window size in days (orders placed in the last N days). Omit for all time. */
    windowDays?: number;
  }): Promise<AdminAttributionSummaryDto> {
    const windowDays =
      params.windowDays && params.windowDays > 0 ? params.windowDays : null;

    // createdAt is when the order row was written at checkout — the moment the
    // UTM was captured — so it is the right axis for "orders placed in the
    // last N days".
    const createdAtWhere: Prisma.OrderWhereInput = windowDays
      ? {
          createdAt: {
            gte: new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000),
          },
        }
      : {};

    // An attributed order is one that carries a source. Medium/campaign can be
    // blank (a brand may arrive with only utm_source set), so source is the
    // single gate that decides whether an order counts as tracked.
    const attributedWhere: Prisma.OrderWhereInput = {
      ...createdAtWhere,
      utmSource: { not: null },
    };

    // Resolved outside the $transaction tuple deliberately: inlined there,
    // TypeScript falls back to Prisma's broad groupBy shape and types `_count`
    // as `true | {...}`. Resolving the generic here keeps it precise — the same
    // trick listOrdersForAdmin uses for its status counts.
    const groupedQuery = this.prisma.order.groupBy({
      by: ['utmSource', 'utmMedium', 'utmCampaign'],
      where: attributedWhere,
      _count: { _all: true },
      _sum: { expectedAmountPaise: true },
      orderBy: { _count: { utmSource: 'desc' } },
    });

    const [totalOrders, attributedAgg, grouped] =
      await this.prisma.$transaction([
        this.prisma.order.count({ where: createdAtWhere }),
        this.prisma.order.aggregate({
          where: attributedWhere,
          _count: { _all: true },
          _sum: { expectedAmountPaise: true },
        }),
        groupedQuery,
      ]);

    const rows = grouped
      .map((g) => ({
        // Null tags surface as the empty string so an order tagged with only a
        // source still groups into one bucket rather than being dropped.
        source: g.utmSource ?? '',
        medium: g.utmMedium ?? '',
        campaign: g.utmCampaign ?? '',
        orders: g._count._all,
        valuePaise: g._sum.expectedAmountPaise ?? 0,
      }))
      // Prisma groupBy has no stable order across a multi-key grouping, so sort
      // here: busiest cohort first, value as the tie-breaker.
      .sort((a, b) => b.orders - a.orders || b.valuePaise - a.valuePaise);

    return {
      windowDays,
      totalOrders,
      attributedOrders: attributedAgg._count._all,
      attributedValuePaise: attributedAgg._sum.expectedAmountPaise ?? 0,
      rows,
    };
  }

  async listOrdersForAdmin(params: {
    page?: number;
    limit?: number;
    brandId?: string;
    agencyId?: string;
    statuses?: OrderStatus[];
    dueToday?: boolean;
    inGracePeriod?: boolean;
    overdue?: boolean;
    awaitingProductShipment?: boolean;
    /** Narrows a cancellation stage to how the order was ended. */
    cancelledBy?: 'BRAND' | 'CREATOR' | 'DISPUTE';
    /** Free-text over creator/brand/agency names and the order id. */
    search?: string;
  }): Promise<AdminOrdersListResponseDto> {
    const page = params.page ?? 1;
    const limit = Math.min(params.limit ?? 20, 50);
    const skip = (page - 1) * limit;
    const now = new Date();
    const dueTodayWhereClause = dueTodayWhere(now);
    const graceWhere = inGracePeriodWhere(now);
    const overdueWhere = isOverdueWhere(now);
    const awaitingShipmentWhere = awaitingProductShipmentWhere();

    // Base scope: the whole table, a single brand, or a single agency.
    let baseWhere: Prisma.OrderWhereInput | undefined;
    if (params.agencyId) baseWhere = { agencyId: params.agencyId };
    else if (params.brandId) baseWhere = { brandId: params.brandId };

    // Search belongs to the BASE scope, not to the active tab's clause, so it
    // reaches the status counts as well as the rows. That is what makes it a
    // search across every stage: type a brand name on any tab and each badge
    // reports that brand's orders sitting in that stage, so an admin who does
    // not know which stage an order reached can see it from wherever they are.
    const searchWhere = buildAdminOrdersSearchWhere(params.search);
    if (searchWhere) baseWhere = { ...baseWhere, ...searchWhere };

    // Due Today / Grace Period / Overdue are date-window filters, not
    // lifecycle statuses, so they take precedence over statuses. Other tabs
    // still narrow by status group.
    let listWhere: Prisma.OrderWhereInput | undefined = baseWhere;
    if (params.awaitingProductShipment) {
      listWhere = { ...baseWhere, ...awaitingShipmentWhere };
    } else if (params.overdue) {
      // Ahead of inGracePeriod: the two windows cannot overlap, but asking for
      // both should answer the narrower question rather than silently pick one.
      listWhere = { ...baseWhere, ...overdueWhere };
    } else if (params.dueToday) {
      // Between overdue and grace in precedence, matching how late an order
      // is: the three windows are disjoint, so the order here only decides
      // which question gets answered when a caller asks more than one.
      listWhere = { ...baseWhere, ...dueTodayWhereClause };
    } else if (params.inGracePeriod) {
      listWhere = { ...baseWhere, ...graceWhere };
    } else if (params.statuses && params.statuses.length > 0) {
      listWhere = { ...baseWhere, status: { in: params.statuses } };
    }

    // How the order ended narrows whatever the tab already chose rather than
    // replacing it, so it stays a sub-filter of a cancellation stage and can
    // never widen the list on its own.
    if (params.cancelledBy === 'DISPUTE') {
      listWhere = { ...listWhere, ...DISPUTE_TERMINATION_WHERE };
    } else if (params.cancelledBy) {
      listWhere = { ...listWhere, cancelledOnBehalfOf: params.cancelledBy };
    }

    // Per-status counts over the base scope (NOT the active tab and NOT the
    // page), so every badge is the full order total for that status.
    //
    // Built outside the $transaction tuple deliberately: inlined alongside the
    // findMany below — whose nested select is large enough to exhaust inference
    // — TypeScript falls back to Prisma's broad groupBy shape and types `_count`
    // as `true | {...} | undefined`. Resolving the generic here keeps it precise.
    const statusCountsQuery = this.prisma.order.groupBy({
      by: ['status'],
      where: baseWhere,
      orderBy: { status: 'asc' },
      _count: { _all: true },
    });

    const dueTodayCountWhere: Prisma.OrderWhereInput = {
      ...baseWhere,
      ...dueTodayWhereClause,
    };

    const gracePeriodCountWhere: Prisma.OrderWhereInput = {
      ...baseWhere,
      ...graceWhere,
    };

    // Counted over the base scope like the status badges, so the tab total
    // stays right whichever tab is open.
    const overdueCountWhere: Prisma.OrderWhereInput = {
      ...baseWhere,
      ...overdueWhere,
    };

    const awaitingProductShipmentCountWhere: Prisma.OrderWhereInput = {
      ...baseWhere,
      ...awaitingShipmentWhere,
    };

    // Badges for the Cancelled (Credited) sub-tabs. Scoped to that one status
    // on purpose: the sub-tabs live under it, so counting every cancellation
    // status here would report totals the rows beneath them never match.
    const cancelledByBrandCountWhere: Prisma.OrderWhereInput = {
      ...baseWhere,
      status: 'CANCELLED_CREDITED',
      cancelledOnBehalfOf: 'BRAND',
    };

    const cancelledByCreatorCountWhere: Prisma.OrderWhereInput = {
      ...baseWhere,
      status: 'CANCELLED_CREDITED',
      cancelledOnBehalfOf: 'CREATOR',
    };

    const cancelledViaDisputeCountWhere: Prisma.OrderWhereInput = {
      ...baseWhere,
      status: 'CANCELLED_CREDITED',
      ...DISPUTE_TERMINATION_WHERE,
    };

    const [
      total,
      rows,
      grouped,
      dueTodayCount,
      gracePeriodCount,
      overdueCount,
      awaitingProductShipmentCount,
      cancelledByBrandCount,
      cancelledByCreatorCount,
      cancelledViaDisputeCount,
    ] = await this.prisma.$transaction([
      this.prisma.order.count({ where: listWhere }),
      this.prisma.order.findMany({
        where: listWhere,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          status: true,
          packageNameSnapshot: true,
          priceAmountSnapshot: true,
          expectedAmountPaise: true,
          currency: true,
          deliveryDaysSnapshot: true,
          paidAt: true,
          briefId: true,
          briefSubmittedAt: true,
          briefAcceptedAt: true,
          requiresPhysicalProductShipment: true,
          productReceivedAt: true,
          deliveryDueAt: true,
          deliveryGraceDeadlineAt: true,
          deliveredAt: true,
          dispatchedAt: true,
          acceptedAt: true,
          creatorPaidAt: true,
          autoAcceptAt: true,
          revisionCount: true,
          createdAt: true,
          updatedAt: true,
          refundedAt: true,
          cancellationReason: true,
          cancelledAt: true,
          cancelledByUserId: true,
          cancelledOnBehalfOf: true,
          cancelledByUser: { select: orderActionActorSelect },
          briefAcceptedByUser: { select: orderActionActorSelect },
          disputes: {
            orderBy: { openedAt: 'desc' },
            take: 1,
            select: { openedAt: true, resolvedAt: true, openedBy: true },
          },
          // Highest-numbered revision == the in-flight one (revisionCount).
          // One batched relation load for the page, not a query per row.
          revisions: {
            orderBy: { revisionNumber: 'desc' },
            take: 1,
            select: { revisionNumber: true, note: true, createdAt: true },
          },
          creator: {
            select: {
              id: true,
              displayName: true,
              introVideoUrl: true,
              profileImageUrl: true,
              city: true,
            },
          },
          brand: {
            select: adminOrderBrandSnapshotSelect,
          },
          agency: {
            select: { id: true, name: true, logoUrl: true },
          },
          briefRef: {
            select: { brandName: true },
          },
        },
      }),
      statusCountsQuery,
      this.prisma.order.count({ where: dueTodayCountWhere }),
      this.prisma.order.count({ where: gracePeriodCountWhere }),
      this.prisma.order.count({ where: overdueCountWhere }),
      this.prisma.order.count({
        where: awaitingProductShipmentCountWhere,
      }),
      this.prisma.order.count({ where: cancelledByBrandCountWhere }),
      this.prisma.order.count({ where: cancelledByCreatorCountWhere }),
      this.prisma.order.count({ where: cancelledViaDisputeCountWhere }),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const g of grouped) {
      statusCounts[g.status] = g._count._all;
    }

    const items: AdminOrderListItemDto[] = rows.map((r) => {
      const {
        creator,
        brand,
        agency,
        briefRef,
        cancelledByUser,
        briefAcceptedByUser,
        ...rest
      } = r;
      return {
        order: this.mapOrderListSummary(rest),
        creator: {
          id: creator.id,
          displayName: creator.displayName,
          introVideoUrl: creator.introVideoUrl ?? null,
          profileImageUrl: creator.profileImageUrl ?? null,
          city: creator.city ?? null,
        },
        brand: brand
          ? toAdminOrderBrandSnapshotDto(brand)
          : agency
            ? toAgencyOrderSnapshotDto({
                agency,
                clientBrandName: briefRef?.brandName,
              })
            : { id: '', brandName: null, logoUrl: null },
        cancelledByActor: this.mapOrderActionActor(cancelledByUser),
        briefAcceptedByActor: this.mapOrderActionActor(briefAcceptedByUser),
      };
    });

    return {
      items,
      total,
      page,
      limit,
      statusCounts,
      dueTodayCount,
      gracePeriodCount,
      overdueCount,
      awaitingProductShipmentCount,
      cancelledByBrandCount,
      cancelledByCreatorCount,
      cancelledViaDisputeCount,
    };
  }

  async getOrderBrief(params: {
    orderId: string;
    viewerUserId: string;
  }): Promise<OrderBriefResponseDto> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        briefId: true,
        briefSubmittedAt: true,
        briefAcceptedAt: true,
        briefRevisedAt: true,
        deliveryDaysSnapshot: true,
        requiresPhysicalProductShipment: true,
        deliveryDueAt: true,
        deliveryGraceDeadlineAt: true,
        briefRef: {
          select: {
            id: true,
            brandName: true,
            brandPronunciationAudioKey: true,
            brandPronunciationAudioUrl: true,
            industry: true,
            brandLogoKey: true,
            brandLogoUrl: true,
            productName: true,
            productDescription: true,
            productPageUrl: true,
            productImageKey: true,
            productImageUrl: true,
            isProduct: true,
            willShipPhysicalProductToCreator: true,
            wantsPhysicalProductReturned: true,
            shootLocationKind: true,
            shootLocationAddress: true,
            durationBucket: true,
            contentType: true,
            toneStyle: true,
            keyNoteToInclude: true,
            ctaNote: true,
            referenceLinks: true,
            script: true,
            finalNotes: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        brand: {
          select: {
            userId: true,
          },
        },
        agency: {
          select: {
            ownerUserId: true,
          },
        },
        creator: { select: { userId: true } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const brandActorUserId =
      order.agency?.ownerUserId ?? order.brand?.userId ?? null;
    const isParticipant =
      brandActorUserId === params.viewerUserId ||
      order.creator.userId === params.viewerUserId;
    const isAdmin = await this.isAdminUser(params.viewerUserId);
    if (!isParticipant && !isAdmin) {
      throw new ForbiddenException('Not allowed to view this brief');
    }

    const brief: Record<string, unknown> | null = order.briefRef
      ? {
          id: order.briefRef.id,
          brandName: order.briefRef.brandName ?? null,
          brandPronunciationAudio: order.briefRef.brandPronunciationAudioKey
            ? {
                key: order.briefRef.brandPronunciationAudioKey,
                url: order.briefRef.brandPronunciationAudioUrl ?? null,
              }
            : null,
          industry: order.briefRef.industry ?? null,
          brandLogo: order.briefRef.brandLogoKey
            ? {
                key: order.briefRef.brandLogoKey,
                url: order.briefRef.brandLogoUrl ?? null,
              }
            : null,
          productName: order.briefRef.productName ?? null,
          productDescription: order.briefRef.productDescription ?? null,
          productPageUrl: order.briefRef.productPageUrl ?? null,
          productImage: order.briefRef.productImageKey
            ? {
                key: order.briefRef.productImageKey,
                url: order.briefRef.productImageUrl ?? null,
              }
            : null,
          isProduct: order.briefRef.isProduct,
          willShipPhysicalProductToCreator:
            order.briefRef.willShipPhysicalProductToCreator,
          wantsPhysicalProductReturned:
            order.briefRef.wantsPhysicalProductReturned,
          shootLocationKind: order.briefRef.shootLocationKind ?? null,
          shootLocationAddress: order.briefRef.shootLocationAddress ?? null,
          durationBucket: order.briefRef.durationBucket ?? null,
          contentType: order.briefRef.contentType,
          toneStyle: order.briefRef.toneStyle,
          keyNoteToInclude: order.briefRef.keyNoteToInclude ?? null,
          ctaNote: order.briefRef.ctaNote ?? null,
          referenceLinks: Array.isArray(order.briefRef.referenceLinks)
            ? order.briefRef.referenceLinks
            : [],
          script:
            order.briefRef.script !== null &&
            order.briefRef.script !== undefined &&
            typeof order.briefRef.script === 'object'
              ? order.briefRef.script
              : null,
          finalNotes: order.briefRef.finalNotes ?? null,
          createdAt: order.briefRef.createdAt,
          updatedAt: order.briefRef.updatedAt,
        }
      : null;

    return {
      orderId: order.id,
      briefSubmittedAt: order.briefSubmittedAt,
      briefRevisedAt: order.briefRevisedAt ?? null,
      briefAcceptedAt: order.briefAcceptedAt,
      deliveryDaysSnapshot: order.deliveryDaysSnapshot,
      requiresPhysicalProductShipment: order.requiresPhysicalProductShipment,
      deliveryDueAt: order.deliveryDueAt,
      deliveryGraceDeadlineAt: order.deliveryGraceDeadlineAt,
      brief,
    };
  }

  /**
   * Grant the brand its reward credit for a completed order, when the feature is
   * switched on and the order qualifies. Amount and on/off switch come from the
   * environment, so support can change or stop the reward without a deploy.
   *
   * Idempotent: one reward per order, checked here and enforced by a partial
   * unique index on the ledger. Existing orders are never backfilled — only
   * orders accepted while the feature is on earn anything.
   */
  private async awardOrderCompletionCredit(
    order: {
      id: string;
      brandId: string | null;
      agencyId: string | null;
      expectedAmountPaise: number;
      isFreeOrder: boolean;
    },
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const amountPaise = resolveOrderCompletionCreditPaise(
      {
        enabled: this.config.get<string>('ORDER_COMPLETION_CREDIT_ENABLED'),
        amountPaise: this.config.get<string | number>(
          'ORDER_COMPLETION_CREDIT_PAISE',
        ),
      },
      order,
    );
    if (amountPaise <= 0) return;
    if (await this.wallet.hasCompletionCredit(order.id, tx)) return;

    await this.wallet.creditOrderCompletion(
      {
        brandId: order.brandId,
        agencyId: order.agencyId,
        orderId: order.id,
        amountPaise,
        reason: 'Reward for completing an order',
      },
      tx,
    );
    this.logger.log(
      `[credits] order=${order.id} completed → ${amountPaise} paise reward credit (non-refundable)`,
    );
  }

  async acceptDelivery(params: {
    actorUserId: string;
    brandProfileId?: string | null;
    orderId: string;
  }): Promise<void> {
    const actor = await this.resolveBrandActor({
      actorUserId: params.actorUserId,
      brandProfileId: params.brandProfileId,
    });

    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: ACCEPTANCE_SELECT,
    });
    if (!order) throw new NotFoundException('Order not found');
    this.brandAccess.assertOwnsOrder(order, actor);
    if (order.acceptedAt) return;

    if (order.status !== 'DELIVERED' && order.status !== 'REVISION_SUBMITTED') {
      throw new BadRequestException('Order is not awaiting acceptance');
    }

    const accepted = await this.claimAcceptance(order, 'BRAND');
    // Lost the race — the auto-accept sweep, or a second click, got there
    // first. The order is accepted either way, so this is success, not an
    // error; what must not happen is a second round of credit and mail.
    if (!accepted) return;

    this.announceAcceptance(order.id, 'BRAND');
  }

  /**
   * Accept an order whose auto-accept deadline has passed, on nobody's behalf.
   *
   * Returns whether THIS call is the one that accepted it. Every guard is in
   * the conditional write rather than in a prior read, because `@Cron` fires in
   * the API process and the worker process (both load AppModule) and in every
   * API replica: the sweep genuinely runs several times concurrently. A
   * read-then-write would let two of them both see DELIVERED and both award the
   * completion credit.
   */
  async autoAcceptDueOrder(orderId: string): Promise<boolean> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: ACCEPTANCE_SELECT,
    });
    if (!order) return false;

    const accepted = await this.claimAcceptance(order, 'AUTO');
    if (!accepted) return false;

    this.logger.log(
      `[auto-accept] order=${order.id} accepted automatically (deadline ${order.autoAcceptAt?.toISOString() ?? 'unknown'})`,
    );
    this.announceAcceptance(order.id, 'AUTO');
    return true;
  }

  /**
   * Move an order to ACCEPTED, exactly once, and grant the completion credit
   * with it.
   *
   * The status change and its reward move together in one transaction, so the
   * order can never end up ACCEPTED with the reward silently lost (nor the
   * reward granted for an acceptance that rolled back). The write is a
   * conditional `updateMany` rather than an `update` by id: the WHERE carries
   * the preconditions, so concurrent callers serialise on the row and exactly
   * one sees `count === 1`.
   */
  private async claimAcceptance(
    order: AcceptanceCandidate,
    acceptedBy: 'BRAND' | 'AUTO',
  ): Promise<boolean> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.order.updateMany({
        where: {
          id: order.id,
          acceptedAt: null,
          status: { in: ['DELIVERED', 'REVISION_SUBMITTED'] },
          // Belt to restoreOrderFromDispute's braces. An order can only be
          // accepted against content that exists, whatever its status column
          // says — so a row that reached DELIVERED without a delivery (a
          // dispute unwound onto a NULL preDisputeStatus, a bad backfill, a
          // hand-edited row) can never be closed in the brand's name.
          deliveredAt: { not: null },
          // An order that auto-accepts must still have a clock running. The
          // sweep selects on this too, but re-checking it inside the claim is
          // what makes a revision requested mid-sweep win the race.
          ...(acceptedBy === 'AUTO' ? { autoAcceptAt: { lte: now } } : {}),
        },
        data: {
          status: 'ACCEPTED',
          acceptedAt: now,
          acceptedBy,
          // The clock has done its job; leaving it set would keep the order in
          // the sweep's result set forever.
          autoAcceptAt: null,
          // `updateMany` cannot go through `updateOrder`, so the inbox bump it
          // would have applied is spelled out here: orders with no chat yet
          // sort by their own activity.
          ...(order.lastChatMessageId ? {} : { lastChatActivityAt: now }),
        },
      });
      if (claim.count !== 1) return false;

      await this.awardOrderCompletionCredit(order, tx);
      return true;
    });
  }

  /** The after-effects of an acceptance; the brand's notice depends on how. */
  private announceAcceptance(
    orderId: string,
    acceptedBy: 'BRAND' | 'AUTO',
  ): void {
    // One legacy call mailed both sides; as events they are separate so an
    // admin can turn either off.
    void this.events.emit('order-content-accepted-for-creator', {
      entityId: orderId,
    });
    // The brand hears a different thing depending on how the order closed: an
    // auto-approval is its own message — "you did not review in time, so we
    // approved it for you and completed the order" — distinct from the brand
    // having accepted it themselves. One notice either way, never both.
    void this.events.emit(
      acceptedBy === 'AUTO'
        ? 'order-auto-accepted-for-brand'
        : 'order-completed-for-brand',
      { entityId: orderId },
    );

    // Publish the approved final into the creator's portfolio as a Brand Collab.
    // Fire-and-forget and non-fatal, like the mail above: the copy is idempotent
    // and the backfill/reconcile re-drives anything that fails here, so it must
    // never block acceptance.
    void this.orderPortfolioSync
      .syncAcceptedOrder(orderId)
      .catch(() => undefined);
  }

  async openDispute(params: {
    orderId: string;
    openedBy: 'BRAND' | 'CREATOR';
    openerUserId: string;
    brandProfileId?: string | null;
    reason: string;
  }): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        status: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const noDisputeStatuses = new Set([
      'PENDING_PAYMENT',
      'CREATOR_PAYMENT_DONE',
      'REFUNDED',
      'REJECTED',
      'CANCELLED_CREDITED',
    ]);
    if (noDisputeStatuses.has(String(order.status))) {
      throw new BadRequestException(
        'Order cannot be disputed in its current state',
      );
    }

    if (params.openedBy === 'BRAND') {
      const actor = await this.resolveBrandActor({
        actorUserId: params.openerUserId,
        brandProfileId: params.brandProfileId,
      });
      this.brandAccess.assertOwnsOrder(order, actor);
    } else {
      const creator = await this.prisma.creatorProfile.findUnique({
        where: { userId: params.openerUserId },
        select: { id: true },
      });
      if (!creator) throw new NotFoundException('Creator profile not found');
      if (order.creatorId !== creator.id)
        throw new ForbiddenException('Not your order');
    }

    // One open dispute at a time
    const existing = await this.prisma.orderDispute.findFirst({
      where: { orderId: order.id, status: 'OPEN' },
      select: { id: true },
    });
    if (existing) return;

    let disputeId = '';
    await this.prisma.$transaction(async (tx) => {
      // The id discriminates this dispute from any earlier one on the same
      // order, so a second dispute is not treated as a duplicate notification.
      const dispute = await tx.orderDispute.create({
        data: {
          orderId: order.id,
          openedBy: params.openedBy,
          reason: params.reason,
          status: 'OPEN',
        },
        select: { id: true },
      });
      disputeId = dispute.id;
      await this.updateOrder(
        {
          where: { id: order.id },
          // Remember where the order was so the dispute can be unwound to the
          // exact prior state on resolution / withdrawal.
          data: {
            status: 'DISPUTED',
            preDisputeStatus: order.status,
            // A dispute is the one case where the brand HAS engaged. Nothing
            // may close the order under them while it is open; the clock is
            // restored if the dispute resolves back into the delivery flow.
            autoAcceptAt: null,
          },
        },
        tx,
      );
    });

    // Notify both parties that a dispute has been opened.
    for (const key of [
      'order-dispute-opened-for-brand',
      'order-dispute-opened-for-creator',
    ] as const) {
      void this.events.emit(key, {
        entityId: order.id,
        occurrenceKey: disputeId,
      });
    }
    void this.orderRealtime
      .emitOrderDisputeOpened({
        orderId: order.id,
        openedBy: params.openedBy,
        reason: params.reason,
      })
      .catch((err) =>
        this.logger.warn(
          `dispute_opened realtime failed for ${order.id}: ${(err as Error)?.message}`,
        ),
      );
  }

  /**
   * Opener withdraws their own open dispute. The order returns to the state it
   * was in before the dispute was raised.
   */
  async withdrawDispute(params: {
    orderId: string;
    openedBy: 'BRAND' | 'CREATOR';
    openerUserId: string;
    brandProfileId?: string | null;
  }): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        brandId: true,
        agencyId: true,
        creatorId: true,
        status: true,
        preDisputeStatus: true,
        deliveredAt: true,
        requiresPhysicalProductShipment: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    if (params.openedBy === 'BRAND') {
      const actor = await this.resolveBrandActor({
        actorUserId: params.openerUserId,
        brandProfileId: params.brandProfileId,
      });
      this.brandAccess.assertOwnsOrder(order, actor);
    } else {
      const creator = await this.prisma.creatorProfile.findUnique({
        where: { userId: params.openerUserId },
        select: { id: true },
      });
      if (!creator) throw new NotFoundException('Creator profile not found');
      if (order.creatorId !== creator.id)
        throw new ForbiddenException('Not your order');
    }

    const existing = await this.prisma.orderDispute.findFirst({
      where: { orderId: order.id, status: 'OPEN' },
      select: { id: true, openedBy: true },
    });
    if (!existing) {
      throw new BadRequestException('No open dispute to withdraw');
    }
    // Only the party that raised the dispute may withdraw it.
    if (String(existing.openedBy) !== params.openedBy) {
      throw new ForbiddenException(
        'Only the party who opened the dispute can withdraw it',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.orderDispute.update({
        where: { id: existing.id },
        data: {
          status: 'RESOLVED_CLOSED',
          resolvedAt: new Date(),
          resolutionNotes: 'Withdrawn by opener',
        },
      });
      await this.restoreOrderFromDispute(
        tx,
        {
          id: order.id,
          deliveredAt: order.deliveredAt,
          requiresPhysicalProductShipment:
            order.requiresPhysicalProductShipment,
        },
        order.preDisputeStatus,
      );
    });

    const restoredStatus =
      order.preDisputeStatus ?? disputeRestoreFallbackStatus(order);
    void this.orderRealtime
      .emitOrderDisputeResolved({
        orderId: order.id,
        outcome: 'WITHDRAWN',
        restoredStatus,
      })
      .catch((err) =>
        this.logger.warn(
          `dispute_resolved realtime failed for ${order.id}: ${(err as Error)?.message}`,
        ),
      );
  }

  /**
   * Admin: close an open dispute without a refund (e.g. resolved amicably or in
   * the creator's favour). The dispute is recorded as RESOLVED_CLOSED and the
   * order returns to its pre-dispute status so it can continue.
   */
  async adminCloseDispute(params: {
    orderId: string;
    adminUserId: string;
    resolutionNotes?: string;
  }): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        status: true,
        preDisputeStatus: true,
        deliveredAt: true,
        requiresPhysicalProductShipment: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    if (String(order.status) !== 'DISPUTED') {
      throw new BadRequestException('Order is not currently disputed');
    }

    // Read before the update, which closes it: the id discriminates this
    // resolution from any earlier dispute on the same order.
    const openDispute = await this.prisma.orderDispute.findFirst({
      where: { orderId: order.id, status: 'OPEN' },
      select: { id: true },
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.orderDispute.updateMany({
        where: { orderId: order.id, status: 'OPEN' },
        data: {
          status: 'RESOLVED_CLOSED',
          resolvedAt: new Date(),
          resolvedByUserId: params.adminUserId,
          resolutionNotes: params.resolutionNotes ?? null,
        },
      });
      await this.restoreOrderFromDispute(
        tx,
        {
          id: order.id,
          deliveredAt: order.deliveredAt,
          requiresPhysicalProductShipment:
            order.requiresPhysicalProductShipment,
        },
        order.preDisputeStatus,
      );
    });

    // Notify both parties that the dispute was resolved and the order continues.
    for (const key of [
      'order-dispute-resolved-for-brand',
      'order-dispute-resolved-for-creator',
    ] as const) {
      void this.events.emit(key, {
        entityId: order.id,
        occurrenceKey: openDispute?.id ?? order.id,
      });
    }
    const restoredStatus =
      order.preDisputeStatus ?? disputeRestoreFallbackStatus(order);
    void this.orderRealtime
      .emitOrderDisputeResolved({
        orderId: order.id,
        outcome: 'CONTINUED',
        restoredStatus,
        resolutionNotes: params.resolutionNotes,
      })
      .catch((err) =>
        this.logger.warn(
          `dispute_resolved realtime failed for ${order.id}: ${(err as Error)?.message}`,
        ),
      );
  }

  /**
   * Move an order out of DISPUTED and back to the status it held before the
   * dispute was raised, clearing the remembered status.
   *
   * `preDisputeStatus` is NULL for any dispute opened before the column
   * existed, and the fallback has to pick something. DELIVERED is the only
   * sensible guess — but it is a guess, so it is only allowed for an order
   * that really was delivered. Without that check, closing one of those
   * disputes promoted an order with nothing submitted to DELIVERED, armed the
   * auto-accept clock, and the sweep then accepted work nobody had made:
   * the brand paid, the creator was queued for payout and the delivery was
   * published to their portfolio, with no human involved.
   */
  private async restoreOrderFromDispute(
    tx: Prisma.TransactionClient,
    order: {
      id: string;
      deliveredAt: Date | null;
      requiresPhysicalProductShipment: boolean;
    },
    preDisputeStatus: OrderStatus | null,
  ): Promise<void> {
    const orderId = order.id;
    const restored: OrderStatus =
      preDisputeStatus ?? disputeRestoreFallbackStatus(order);
    // A restored order is awaiting the brand again, so the review clock starts
    // again — from NOW, not from the original delivery. Recomputing from the
    // delivery would hand back a deadline that expired during the dispute, and
    // the next sweep would accept the order the moment the dispute closed.
    //
    // `deliveredAt` is part of the condition and not merely of the status:
    // a status restored from a NULL fallback, or an order whose delivery was
    // somehow rolled back, must never get a clock running against content that
    // does not exist.
    const awaitingBrand =
      (restored === 'DELIVERED' || restored === 'REVISION_SUBMITTED') &&
      order.deliveredAt != null;
    await this.updateOrder(
      {
        where: { id: orderId },
        data: {
          status: restored,
          preDisputeStatus: null,
          autoAcceptAt: awaitingBrand
            ? computeAutoAcceptAt({
                // A full window measured from now: `deliveredAt` is the clock
                // start here, not the real delivery, which is the whole point.
                deliveryDueAt: null,
                deliveredAt: new Date(),
                days: resolveAutoAcceptDays(
                  this.config.get<string>('ORDER_AUTO_ACCEPT_DAYS'),
                ),
              })
            : null,
        },
      },
      tx,
    );
  }

  /**
   * Admin: after paying the creator manually from the company bank account.
   */
  async adminMarkCreatorPaymentDone(params: {
    orderId: string;
    adminUserId: string;
  }): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: { id: true, status: true, creatorPaidAt: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'ACCEPTED') {
      throw new BadRequestException(
        'Order must be ACCEPTED before marking creator paid',
      );
    }
    if (order.creatorPaidAt) return;

    await this.updateOrder({
      where: { id: order.id },
      data: {
        status: 'CREATOR_PAYMENT_DONE',
        creatorPaidAt: new Date(),
      },
    });
  }

  /**
   * Admin: mark order rejected (refund path). Typically after reviewing a dispute.
   */
  async adminRejectOrder(params: {
    orderId: string;
    adminUserId: string;
    resolutionNotes?: string;
  }): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: {
        id: true,
        status: true,
        brandId: true,
        agencyId: true,
        paidAt: true,
        creatorPaidAt: true,
        expectedAmountPaise: true,
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    if (String(order.status) !== 'DISPUTED') {
      throw new BadRequestException(
        'Order must be DISPUTED before admin can mark it rejected (refund path)',
      );
    }

    // A dispute resolved in the brand's favour credits the full net amount to
    // the brand's store credit ("Credits"), exactly like a normal cancellation.
    // Guard: only when the order was paid and the creator has NOT already been
    // paid out — otherwise auto-crediting the full amount would be a platform
    // loss, so fall back to the legacy manual REJECTED path and warn.
    const shouldCredit =
      order.paidAt != null &&
      order.creatorPaidAt == null &&
      order.expectedAmountPaise > 0;
    const nextStatus = shouldCredit ? 'CANCELLED_CREDITED' : 'REJECTED';

    if (!shouldCredit && order.creatorPaidAt != null) {
      this.logger.warn(
        `[credits] dispute-reject order=${order.id}: creator already paid — not auto-crediting; left on manual REJECTED path`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.orderDispute.updateMany({
        where: { orderId: order.id, status: 'OPEN' },
        data: {
          status: 'RESOLVED_REFUNDED',
          resolvedAt: new Date(),
          resolvedByUserId: params.adminUserId,
          resolutionNotes: params.resolutionNotes ?? null,
        },
      });
      if (shouldCredit) {
        if (!order.brandId && !order.agencyId) {
          throw new BadRequestException(
            'Store credit refunds require a brand or agency order',
          );
        }
        await this.wallet.creditOrderCancellation(
          {
            brandId: order.brandId,
            agencyId: order.agencyId,
            orderId: order.id,
            amountPaise: order.expectedAmountPaise,
            reason:
              params.resolutionNotes ?? 'Dispute resolved in brand favour',
          },
          tx,
        );
      }
      await this.updateOrder(
        {
          where: { id: order.id },
          data: {
            status: nextStatus as any,
            // Mirror the resolution onto the order itself. It was previously
            // recorded only on the OrderDispute row, leaving the order with
            // NULL cancellation fields — so the admin panel showed "no reason
            // note was provided" for a decision an admin had explained, and
            // the timeline fell back to updatedAt, which drifts on every later
            // write. Applies to the CANCELLED_CREDITED branch too: money moved
            // with nobody's name against it.
            cancelledAt: new Date(),
            cancelledByUserId: params.adminUserId,
            cancellationReason:
              params.resolutionNotes ?? 'Dispute resolved in brand favour',
          },
        },
        tx,
      );
    });

    for (const key of [
      'order-rejected-for-brand',
      'order-rejected-for-creator',
    ] as const) {
      void this.events.emit(key, { entityId: order.id });
    }

    // Acceptance is reversed: pull the Brand Collab tile (if the order had been
    // accepted before the dispute) so refunded work is not showcased publicly.
    void this.orderPortfolioSync
      .removeForOrder(order.id)
      .catch(() => undefined);

    void this.orderRealtime
      .emitOrderDisputeResolved({
        orderId: order.id,
        outcome: 'REJECTED',
        restoredStatus: nextStatus,
        resolutionNotes: params.resolutionNotes,
      })
      .catch((err) =>
        this.logger.warn(
          `dispute_resolved realtime failed for ${order.id}: ${(err as Error)?.message}`,
        ),
      );
  }

  /**
   * Admin: mark a REJECTED order REFUNDED and email the brand.
   *
   * This no longer calls the Razorpay refund API or waits on a
   * `refund.processed`/`refund.failed` webhook — refunds are issued manually
   * outside the platform (Razorpay dashboard, bank transfer, etc.) and this
   * just records that it happened and notifies the brand immediately.
   */
  async adminTriggerRefund(params: { orderId: string }): Promise<{
    orderId: string;
    refundedAt: Date;
  }> {
    const order = await this.prisma.order.findUnique({
      where: { id: params.orderId },
      select: { id: true, status: true, razorpayPaymentId: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (String(order.status) !== 'REJECTED') {
      throw new BadRequestException('Order must be REJECTED before refund');
    }
    if (!order.razorpayPaymentId) {
      throw new BadRequestException('No Razorpay payment id on order');
    }

    const refundedAt = new Date();

    await this.updateOrder({
      where: { id: order.id },
      data: { status: 'REFUNDED' as any, refundedAt },
    });

    await this.orderRealtime.emitOrderPayment({
      orderId: order.id,
      kind: 'refund_processed',
      audience: 'brand_and_creator',
    });

    // Defensive: the tile is normally already gone from the REJECTED step, but
    // removeForOrder is idempotent, so cover the refund transition too.
    void this.orderPortfolioSync
      .removeForOrder(order.id)
      .catch(() => undefined);

    void this.events.emit('order-refunded-for-brand', {
      entityId: order.id,
      occurredAt: refundedAt,
    });

    this.logger.log(
      `Order ${order.id} marked REFUNDED by admin (manual refund, no Razorpay call)`,
    );

    return { orderId: order.id, refundedAt };
  }

  // ─── Old Razorpay-driven refund flow (disabled — kept for reference) ────
  // The previous adminTriggerRefund called the Razorpay refund API directly
  // and, for non-instant refunds, left the order REJECTED until the
  // `refund.processed` webhook (markRefundCompletedFromWebhook) finalized it
  // — with `refund.failed` (markRefundFailedFromWebhook) clearing the
  // recorded refund id so an admin could retry. See the note above
  // razorpayRefundErrorMessage for what else needs restoring if this comes
  // back.
  //
  // async adminTriggerRefund(params: { orderId: string }): Promise<{
  //   refundId: string;
  //   refundStatus: string;
  // }> {
  //   const order = await this.prisma.order.findUnique({
  //     where: { id: params.orderId },
  //     select: {
  //       id: true,
  //       status: true,
  //       razorpayPaymentId: true,
  //       razorpayRefundId: true,
  //       expectedAmountPaise: true,
  //     },
  //   });
  //   if (!order) throw new NotFoundException('Order not found');
  //   if (String(order.status) !== 'REJECTED') {
  //     throw new BadRequestException('Order must be REJECTED before refund');
  //   }
  //   if (!order.razorpayPaymentId) {
  //     throw new BadRequestException('No Razorpay payment id on order');
  //   }
  //   if (order.razorpayRefundId) {
  //     throw new ConflictException('Refund already recorded for this order');
  //   }
  //
  //   // Refund the exact captured amount (in paise). We send it explicitly rather
  //   // than relying on an implicit full refund. Only send it when it is a valid
  //   // positive amount — a 0 would itself be rejected by Razorpay; in that case
  //   // fall back to an amount-less full refund.
  //   const refundAmountPaise =
  //     order.expectedAmountPaise > 0 ? order.expectedAmountPaise : undefined;
  //   const keyMode = this.razorpay.getKeyMode();
  //
  //   let refund: { id: string; status: string };
  //   try {
  //     refund = await this.razorpay.refundPayment({
  //       paymentId: order.razorpayPaymentId,
  //       amountPaise: refundAmountPaise,
  //       notes: { orderId: order.id },
  //     });
  //   } catch (err: unknown) {
  //     if (err instanceof ServiceUnavailableException) {
  //       this.logger.error(
  //         `Razorpay refund unavailable for order ${order.id} (payment ${order.razorpayPaymentId}): ${err.message}`,
  //       );
  //       throw err;
  //     }
  //     const message = razorpayRefundErrorMessage(err);
  //     this.logger.warn(
  //       `Razorpay refund rejected for order ${order.id} (payment ${order.razorpayPaymentId}, amountPaise=${refundAmountPaise ?? 'full'}, keyMode=${keyMode}): ${message} | razorpayError=${razorpayErrorDetail(err)}`,
  //     );
  //     throw new BadRequestException(message);
  //   }
  //
  //   // Razorpay refunds are asynchronous. `payments.refund` normally returns
  //   // status `pending` — the refund has been *accepted*, but the money has not
  //   // moved yet — and Razorpay later fires the `refund.processed` webhook once
  //   // it actually completes. That webhook (markRefundCompletedFromWebhook) is
  //   // the single source of truth that flips the order to REFUNDED and emails
  //   // the brand. So here we finalize synchronously ONLY when Razorpay already
  //   // reports the refund as `processed` (instant refunds); otherwise we just
  //   // record the refund id, leave the order REJECTED, and let the webhook
  //   // finish the job.
  //   if (refund.status === 'failed') {
  //     this.logger.warn(
  //       `Razorpay refund ${refund.id} failed immediately for order ${order.id} (payment ${order.razorpayPaymentId})`,
  //     );
  //     throw new BadRequestException('Razorpay could not process the refund');
  //   }
  //
  //   if (refund.status === 'processed') {
  //     const refundedAt = new Date();
  //
  //     await this.updateOrder({
  //       where: { id: order.id },
  //       data: {
  //         status: 'REFUNDED' as any,
  //         razorpayRefundId: refund.id,
  //         refundedAt,
  //       },
  //     });
  //
  //     await this.orderRealtime.emitOrderPayment({
  //       orderId: order.id,
  //       kind: 'refund_processed',
  //       audience: 'brand_and_creator',
  //       meta: { razorpayRefundId: refund.id, refundStatus: refund.status },
  //     });
  //
  //     // Instant refund is already complete — notify the brand now. If the
  //     // refund.processed webhook also arrives it is a no-op, because the order
  //     // is already REFUNDED (markRefundCompletedFromWebhook returns early).
  //     this.orderMail.notifyOrderRefunded(order.id, refundedAt);
  //
  //     this.logger.log(
  //       `Razorpay refund ${refund.id} processed instantly for order ${order.id}`,
  //     );
  //
  //     return { refundId: refund.id, refundStatus: refund.status };
  //   }
  //
  //   // Pending (or any other non-terminal status): record the refund id so a
  //   // re-trigger is blocked by the ConflictException guard above, but keep the
  //   // order REJECTED. The refund.processed webhook flips it to REFUNDED and
  //   // emails the brand once the refund truly completes — no premature "refund
  //   // processed" email is sent here.
  //   await this.updateOrder({
  //     where: { id: order.id },
  //     data: { razorpayRefundId: refund.id },
  //   });
  //
  //   this.logger.log(
  //     `Razorpay refund ${refund.id} initiated (status=${refund.status}) for order ${order.id}; awaiting refund.processed webhook`,
  //   );
  //
  //   return { refundId: refund.id, refundStatus: refund.status };
  // }
  //
  // async findOrderIdByRazorpayPaymentId(
  //   razorpayPaymentId: string,
  // ): Promise<string | null> {
  //   const row = await this.prisma.order.findFirst({
  //     where: { razorpayPaymentId },
  //     select: { id: true },
  //   });
  //   return row?.id ?? null;
  // }
  //
  // /**
  //  * Webhook: refund.processed — reconcile if admin/dashboard initiated refund elsewhere.
  //  */
  // async markRefundCompletedFromWebhook(params: {
  //   razorpayPaymentId: string;
  //   razorpayRefundId: string;
  // }): Promise<string | null> {
  //   const order = await this.prisma.order.findFirst({
  //     where: { razorpayPaymentId: params.razorpayPaymentId },
  //     select: { id: true, status: true, razorpayRefundId: true },
  //   });
  //   if (!order) return null;
  //
  //   // Some TS servers can lag behind prisma client generation; compare via string
  //   // to avoid enum type narrowing issues in editor diagnostics.
  //   if (String(order.status) === 'REFUNDED') return null;
  //   if (String(order.status) !== 'REJECTED') return null;
  //
  //   const refundedAt = new Date();
  //
  //   await this.updateOrder({
  //     where: { id: order.id },
  //     data: {
  //       status: 'REFUNDED' as any,
  //       razorpayRefundId: params.razorpayRefundId,
  //       refundedAt,
  //     },
  //   });
  //
  //   this.orderMail.notifyOrderRefunded(order.id, refundedAt);
  //
  //   return order.id;
  // }
  //
  // /**
  //  * Webhook: refund.failed — a refund we initiated (recorded on the order but
  //  * left in REJECTED state, awaiting completion) did not go through. Clear the
  //  * recorded refund id so an admin can re-trigger the refund; the order stays
  //  * REJECTED. No-op if the order was already refunded, or the failed refund id
  //  * does not match the one we recorded (a different/later refund must win).
  //  */
  // async markRefundFailedFromWebhook(params: {
  //   razorpayPaymentId: string;
  //   razorpayRefundId: string;
  // }): Promise<string | null> {
  //   const order = await this.prisma.order.findFirst({
  //     where: { razorpayPaymentId: params.razorpayPaymentId },
  //     select: { id: true, status: true, razorpayRefundId: true },
  //   });
  //   if (!order) return null;
  //   if (String(order.status) === 'REFUNDED') return null;
  //   if (order.razorpayRefundId !== params.razorpayRefundId) return null;
  //
  //   await this.updateOrder({
  //     where: { id: order.id },
  //     data: { razorpayRefundId: null },
  //   });
  //
  //   this.logger.warn(
  //     `Razorpay refund ${params.razorpayRefundId} failed for order ${order.id}; cleared recorded refund id so it can be retried`,
  //   );
  //
  //   return order.id;
  // }

  private async updateOrder<A extends Prisma.OrderUpdateArgs>(
    args: A,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    const enriched = await withOrderInboxActivityOnUpdate(client, args);
    return client.order.update(enriched);
  }
}
