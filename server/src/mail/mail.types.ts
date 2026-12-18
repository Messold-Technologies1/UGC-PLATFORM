export enum EmailTemplateKey {
  CREATOR_PROFILE_APPROVED = 'creator-profile-approved',
  CREATOR_PROFILE_REJECTED = 'creator-profile-rejected',
  CREATOR_PROFILE_COMPLETION_REMINDER = 'creator-profile-completion-reminder',
  CREATOR_PROFILE_UNDER_REVIEW = 'creator-profile-under-review',
  CREATOR_NO_FIRST_ORDER = 'creator-no-first-order',
  CREATOR_HIGH_PRICE_NO_FIRST_ORDER = 'creator-high-price-no-first-order',
  CREATOR_NO_PROFILE_EVENTS = 'creator-no-profile-events',
  CREATOR_PROFILE_RESUBMIT_REMINDER = 'creator-profile-resubmit-reminder',
  SOCIAL_CONNECTION_EXPIRED = 'social-connection-expired',
  ORDER_PLACED_FOR_BRAND = 'order-placed-for-brand',
  ORDER_BRIEF_SUBMITTED_FOR_CREATOR = 'order-brief-submitted-for-creator',
  ORDER_BRIEF_ACCEPTED_FOR_BRAND = 'order-brief-accepted-for-brand',
  ORDER_PRODUCT_SHIPPED_FOR_CREATOR = 'order-product-shipped-for-creator',
  ORDER_PRODUCT_RECEIVED_FOR_BRAND = 'order-product-received-for-brand',
  ORDER_PRODUCT_RECEIVED_FOR_CREATOR = 'order-product-received-for-creator',
  ORDER_REVISION_REQUESTED_FOR_CREATOR = 'order-revision-requested-for-creator',
  ORDER_EXTRA_REVISIONS_PURCHASED_FOR_CREATOR = 'order-extra-revisions-purchased-for-creator',
  ORDER_EXTRA_REVISIONS_PURCHASED_FOR_BRAND = 'order-extra-revisions-purchased-for-brand',
  ORDER_EXTRA_USAGE_RIGHTS_PURCHASED_FOR_BRAND = 'order-extra-usage-rights-purchased-for-brand',
  ORDER_EXTRA_USAGE_RIGHTS_PURCHASED_FOR_CREATOR = 'order-extra-usage-rights-purchased-for-creator',
  ORDER_DELIVERY_REMINDER_2D_FOR_CREATOR = 'order-delivery-reminder-2d-for-creator',
  ORDER_DELIVERY_REMINDER_1D_FOR_CREATOR = 'order-delivery-reminder-1d-for-creator',
  ORDER_DELIVERY_DUE_TODAY_FOR_CREATOR = 'order-delivery-due-today-for-creator',
  ORDER_DELIVERY_OVERDUE_GRACE_FOR_CREATOR = 'order-delivery-overdue-grace-for-creator',
  ORDER_OVERDUE_AFTER_GRACE_FOR_CREATOR = 'order-overdue-after-grace-for-creator',
  ORDER_BRIEF_NO_RESPONSE_FOR_CREATOR = 'order-brief-no-response-for-creator',
  ORDER_CONTENT_DELIVERED_FOR_BRAND = 'order-content-delivered-for-brand',
  ORDER_AUTO_ACCEPT_REMINDER_FOR_BRAND = 'order-auto-accept-reminder-for-brand',
  ORDER_AUTO_ACCEPTED_FOR_BRAND = 'order-auto-accepted-for-brand',
  ORDER_CONTENT_ACCEPTED_FOR_CREATOR = 'order-content-accepted-for-creator',
  ORDER_COMPLETED_FOR_BRAND = 'order-completed-for-brand',
  ORDER_REJECTED_FOR_BRAND = 'order-rejected-for-brand',
  ORDER_REJECTED_FOR_CREATOR = 'order-rejected-for-creator',
  ORDER_BRIEF_REJECTED_FOR_BRAND = 'order-brief-rejected-for-brand',
  ORDER_BRIEF_REJECTED_FOR_CREATOR = 'order-brief-rejected-for-creator',
  ORDER_CANCELLED_FOR_BRAND = 'order-cancelled-for-brand',
  ORDER_CANCELLED_FOR_CREATOR = 'order-cancelled-for-creator',
  ORDER_CANCELLED_BY_SUPPORT_FOR_BRAND = 'order-cancelled-by-support-for-brand',
  ORDER_CANCELLED_BY_SUPPORT_FOR_CREATOR = 'order-cancelled-by-support-for-creator',
  ORDER_REFUNDED_FOR_BRAND = 'order-refunded-for-brand',
  ORDER_DISPUTE_OPENED_FOR_BRAND = 'order-dispute-opened-for-brand',
  ORDER_DISPUTE_OPENED_FOR_CREATOR = 'order-dispute-opened-for-creator',
  ORDER_DISPUTE_RESOLVED_FOR_BRAND = 'order-dispute-resolved-for-brand',
  ORDER_DISPUTE_RESOLVED_FOR_CREATOR = 'order-dispute-resolved-for-creator',
  BRAND_WELCOME = 'brand-welcome',
  BRAND_WISHLIST_NO_ORDER = 'brand-wishlist-no-order',
  BRAND_NEVER_ORDERED = 'brand-never-ordered',
  BRAND_NO_RECENT_ORDER = 'brand-no-recent-order',
  AGENCY_WELCOME = 'agency-welcome',
  AGENCY_WISHLIST_NO_ORDER = 'agency-wishlist-no-order',
  AGENCY_NEVER_ORDERED = 'agency-never-ordered',
  AGENCY_NO_RECENT_ORDER = 'agency-no-recent-order',
  AGENCY_INACTIVE_180D = 'agency-inactive-180d',
  AGENCY_LINK_REQUESTED = 'agency-link-requested',
  AGENCY_LINK_ACCEPTED = 'agency-link-accepted',
  AGENCY_LINK_REJECTED = 'agency-link-rejected',
  AGENCY_LINK_ENDED = 'agency-link-ended',
  ORDER_PLACED_BY_AGENCY_FOR_BRAND = 'order-placed-by-agency-for-brand',
  ORDER_CHAT_MESSAGE_FOR_CREATOR = 'order-chat-message-for-creator',
  ORDER_CHAT_MESSAGE_FOR_BRAND = 'order-chat-message-for-brand',
  ORDER_CHAT_MESSAGE_FOR_ADMIN = 'order-chat-message-for-admin',
  // Announcements. No product code emits these; an admin broadcast run does.
  // They carry placeholder copy so the event has a template from day one —
  // the catalog's rule is that every event must, or it renders nothing.
  BROADCAST_CREATORS_OPEN_TO = 'broadcast-creators-open-to',
  BROADCAST_CREATORS_LISTED = 'broadcast-creators-listed',
  BROADCAST_BRANDS = 'broadcast-brands',
  BROADCAST_AGENCIES = 'broadcast-agencies',
  BROADCAST_ORDERS_AWAITING_PAYMENT = 'broadcast-orders-awaiting-payment',
  PASSWORD_RESET = 'password-reset',
}

export type EmailTemplateContext = Record<
  string,
  string | number | boolean | null | undefined
>;

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
};

export type MailNotificationGate =
  | { profileType: 'creator'; profileId: string }
  | { profileType: 'brand'; profileId: string }
  | { profileType: 'agency'; profileId: string };

export type SendMailParams = {
  to: string;
  templateKey: EmailTemplateKey;
  context: EmailTemplateContext;
  /** Required for profile/order mail; omitted for transactional mail (e.g. password reset). */
  notificationGate?: MailNotificationGate;
};
