export const ENDPOINTS = {
  AUTH: {
    LOGIN: "/api/auth/login",
    REGISTER: "/api/auth/register",
    REGISTER_ADMIN: "/api/auth/register-admin",
    ONBOARDING_ROLE: "/api/auth/onboarding/role",
    GOOGLE: "/api/auth/google",
    GOOGLE_CALLBACK: "/api/auth/google/callback",
    PHONE_SEND_OTP: "/api/auth/phone/send-otp",
    PHONE_VERIFY_OTP: "/api/auth/phone/verify-otp",
    SIGNUP_PHONE_SEND_OTP: "/api/auth/signup/phone/send-otp",
    REFRESH: "/api/auth/refresh",
    FORGOT_PASSWORD: "/api/auth/forgot-password",
    RESET_PASSWORD: "/api/auth/reset-password",
    CHANGE_PASSWORD: "/api/auth/password",
    ME: "/api/auth/me",
    LOGOUT: "/api/auth/logout",
    WS_TOKEN: "/api/auth/ws-token",
  },
  FX: {
    RATES: "/api/fx/rates",
  },
  CREATORS: {
    LIST: "/api/creators",
    FIRST_ORDER_FREE_ELIGIBLE: "/api/creators/first-order-free-eligible",
    PROFILE: "/api/creators/profile",
    PROFILE_ME: "/api/creators/profile/me",
    PROFILE_COMPLETENESS: "/api/creators/profile/me/completeness",
    PROFILE_PAYOUT_DETAILS: "/api/creators/profile/me/payout-details",
    PROFILE_UNAVAILABILITY: "/api/creators/profile/me/unavailability",
    PROFILE_IMAGE_PRESIGN:
      "/api/creators/profile/uploads/presign-profile-image",
    PROFILE_INTRO_VIDEO_PRESIGN:
      "/api/creators/profile/uploads/presign-intro-video",
    GENERATE_BIO: "/api/creators/profile/generate-bio",
    RESOLVE_FACET_OTHER: "/api/creators/facets/resolve-other",
    FACET_OPTIONS: "/api/creators/facet-options",
    ADD_ON_OPTIONS: "/api/creators/add-on-options",
    SUGGESTIONS_CATEGORIES: "/api/creators/suggestions/categories",
    SUGGESTIONS_PERSONA_TAGS: "/api/creators/suggestions/persona-tags",
    SUGGESTIONS_RESTRICTIONS: "/api/creators/suggestions/restrictions",
    RATING_REVIEWS: (id: string) =>
      `/api/creators/${encodeURIComponent(id)}/rating-reviews`,
    PUBLIC_PROFILE: (slug: string) =>
      `/api/creators/public/${encodeURIComponent(slug)}`,
    DEMO_INTRO_VIDEOS: "/api/creators/demo-intro-videos",
  },
  BRANDS: {
    PROFILE: "/api/brands/profile",
    PROFILE_ME: "/api/brands/profile/me",
    PROFILE_LOGO_PRESIGN: "/api/brands/profile/uploads/presign",
    PROFILE_PRONUNCIATION_PRESIGN:
      "/api/brands/profile/uploads/presign-pronunciation",
    PROFILE_BRAND_CATEGORY_OPTIONS:
      "/api/brands/profile/brand-category-options",
    // Agencies this brand has connected, or been asked by.
    AGENCY_LINKS: "/api/brands/profile/agency-links",
    AGENCY_LINK_CANCEL: (id: string) =>
      `/api/brands/profile/agency-links/${encodeURIComponent(id)}/cancel`,
    AGENCY_LINK_REVOKE: (id: string) =>
      `/api/brands/profile/agency-links/${encodeURIComponent(id)}/revoke`,
  },
  AGENCY: {
    PROFILE: "/api/agency/profile",
    PROFILE_ME: "/api/agency/profile/me",
    PROFILE_LOGO_PRESIGN: "/api/agency/profile/uploads/presign",
    // Partner links. A brand names the agency by its sign-in email.
    BRAND_LINKS: "/api/agency/brand-links",
    BRAND_LINK_ACCEPT: (id: string) =>
      `/api/agency/brand-links/${encodeURIComponent(id)}/accept`,
    BRAND_LINK_REJECT: (id: string) =>
      `/api/agency/brand-links/${encodeURIComponent(id)}/reject`,
    BRAND_LINK_LEAVE: (id: string) =>
      `/api/agency/brand-links/${encodeURIComponent(id)}`,
    BRAND_LINK_SPEND_REPORT: (brandId: string) =>
      `/api/agency/brand-links/${encodeURIComponent(brandId)}/spend-report`,
  },
  NOTIFICATION_PREFERENCES: {
    ME: "/api/notification-preferences/me",
  },
  PUSH: {
    VAPID_PUBLIC_KEY: "/api/push/vapid-public-key",
    SUBSCRIPTIONS: "/api/push/subscriptions",
  },
  BRIEFS: {
    LIST: "/api/briefs",
    FIELD_OPTIONS: "/api/briefs/field-options",
    PRODUCT_IMAGE_PRESIGN: "/api/briefs/uploads/presign-product-image",
    GENERATE_SCRIPT: "/api/briefs/generate-script",
    GENERATE_SCRIPT_STREAM: "/api/briefs/generate-script/stream",
    DETAIL: (id: string) => `/api/briefs/${encodeURIComponent(id)}`,
    ATTACH_TO_ORDER: (id: string) =>
      `/api/briefs/${encodeURIComponent(id)}/attach-to-order`,
    ATTACH_TO_ORDERS: (id: string) =>
      `/api/briefs/${encodeURIComponent(id)}/attach-to-orders`,
    REVISE_FOR_ORDER: (id: string) =>
      `/api/briefs/${encodeURIComponent(id)}/revise-for-order`,
  },
  ORDERS: {
    BRAND_LIST: "/api/orders/brand",
    BRAND_DETAIL: (id: string) => `/api/orders/brand/${encodeURIComponent(id)}`,
    BRAND_DELIVERIES: (id: string) =>
      `/api/orders/brand/${encodeURIComponent(id)}/deliveries`,
    CREATOR_LIST: "/api/orders/creator",
    CREATOR_DELIVERIES: "/api/orders/creator/deliveries",
    CREATOR_DETAIL: (id: string) =>
      `/api/orders/creator/${encodeURIComponent(id)}`,
    CHECKOUT: "/api/orders/checkout",
    CHECKOUT_BULK: "/api/orders/checkout-bulk",
    RESUME_CHECKOUT: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/resume-checkout`,
    GET_BRIEF: (id: string) => `/api/orders/${encodeURIComponent(id)}/brief`,
    SUBMIT_BRIEF: (id: string) => `/api/orders/${encodeURIComponent(id)}/brief`,
    ACCEPT_BRIEF: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/brief/accept`,
    REJECT_BRIEF: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/brief/reject`,
    CANCEL: (id: string) => `/api/orders/${encodeURIComponent(id)}/cancel`,
    CANCELLATION_REASONS: `/api/orders/cancellation-reasons`,
    PRODUCT_SHIPMENT: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/product-shipment`,
    PRODUCT_RECEIVED: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/product-received`,
    CHAT_MESSAGES: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/chat/messages`,
    CHAT_MESSAGES_VOICE_PRESIGN: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/chat/messages/presign-voice`,
    CHAT_MESSAGES_VOICE: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/chat/messages/voice`,
    CHAT_READ: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/chat/read`,
    CHAT_STATE: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/chat/state`,
    DELIVERY_UPLOADS_PRESIGN: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/deliveries/presign`,
    DELIVERY_UPLOADS_MULTIPART_CREATE: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/deliveries/uploads/multipart/create`,
    DELIVERY_UPLOADS_MULTIPART_SIGN_PART: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/deliveries/uploads/multipart/sign-part`,
    DELIVERY_UPLOADS_MULTIPART_COMPLETE: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/deliveries/uploads/multipart/complete`,
    DELIVERY_UPLOADS_MULTIPART_ABORT: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/deliveries/uploads/multipart/abort`,
    SUBMIT_DELIVERY: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/deliveries`,
    BRAND_DISPUTE: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/disputes/brand`,
    CREATOR_DISPUTE: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/disputes/creator`,
    BRAND_DISPUTE_WITHDRAW: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/disputes/brand/withdraw`,
    CREATOR_DISPUTE_WITHDRAW: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/disputes/creator/withdraw`,
    ACCEPT: (id: string) => `/api/orders/${encodeURIComponent(id)}/accept`,
    REQUEST_REVISION: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/revisions/request`,
    REVISION_CHECKOUT: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/revisions/checkout`,
    USAGE_RIGHTS_CHECKOUT: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/usage-rights/checkout`,
    TRAVEL_ADD_ON_CHECKOUT: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/travel-add-on/checkout`,
    REVISIONS: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/revisions`,
    RATING_REVIEW: (id: string) =>
      `/api/orders/${encodeURIComponent(id)}/rating-review`,
  },
  WISHLISTS: {
    LIST: "/api/wishlists",
    CREATE: "/api/wishlists",
    DETAIL: (id: string) => `/api/wishlists/${encodeURIComponent(id)}`,
    UPDATE: (id: string) => `/api/wishlists/${encodeURIComponent(id)}`,
    DELETE: (id: string) => `/api/wishlists/${encodeURIComponent(id)}`,
    ADD_CREATOR: (id: string) =>
      `/api/wishlists/${encodeURIComponent(id)}/creators`,
    REMOVE_CREATOR: (wishlistId: string, creatorId: string) =>
      `/api/wishlists/${encodeURIComponent(wishlistId)}/creators/${encodeURIComponent(creatorId)}`,
    TOGGLE_SHARE: (id: string) =>
      `/api/wishlists/${encodeURIComponent(id)}/share`,
    SHARE: (id: string) => `/api/wishlists/${encodeURIComponent(id)}/share`,
    UNSHARE: (id: string) => `/api/wishlists/${encodeURIComponent(id)}/share`,
    PUBLIC: (shareToken: string) =>
      `/api/wishlists/public/${encodeURIComponent(shareToken)}`,
    IMPORT_SHARED: (shareToken: string) =>
      `/api/wishlists/public/${encodeURIComponent(shareToken)}/import`,
  },
  CREATOR_EVENTS: {
    MINE: "/api/creator-events/me",
    QUOTA: "/api/creator-events/me/quota",
    CREATE: "/api/creator-events",
    UPDATE: (id: string) => `/api/creator-events/${encodeURIComponent(id)}`,
    DELETE: (id: string) => `/api/creator-events/${encodeURIComponent(id)}`,
    FEED: "/api/creator-events/feed",
    ADMIN_LIST: "/api/admin/creator-events",
    ADMIN_HIDE: (id: string) =>
      `/api/admin/creator-events/${encodeURIComponent(id)}/hide`,
    ADMIN_UNHIDE: (id: string) =>
      `/api/admin/creator-events/${encodeURIComponent(id)}/unhide`,
  },
  CHATS: {
    CREATOR: "/api/chats/creator",
    BRAND: "/api/chats/brand",
    MESSAGES: (orderId: string) =>
      `/api/chats/${encodeURIComponent(orderId)}/messages`,
  },
  SOCIAL: {
    CONNECTIONS: "/api/social/connections",
    INSTAGRAM_CONNECT_URL: "/api/social/instagram/connect-url",
    INSTAGRAM_MEDIA: "/api/social/instagram/media",
    INSTAGRAM_MEDIA_STATUS: "/api/social/instagram/media/status",
    INSTAGRAM_MEDIA_REFRESH: "/api/social/instagram/media/refresh",
    INSTAGRAM_MEDIA_LOAD_MORE: "/api/social/instagram/media/load-more",
    INSTAGRAM_MEDIA_FOR_CREATOR: (creatorProfileId: string) =>
      `/api/social/creators/${encodeURIComponent(creatorProfileId)}/instagram/media`,
    INSTAGRAM_MEDIA_STATUS_FOR_CREATOR: (creatorProfileId: string) =>
      `/api/social/creators/${encodeURIComponent(creatorProfileId)}/instagram/media/status`,
    INSTAGRAM_MEDIA_REFRESH_FOR_CREATOR: (creatorProfileId: string) =>
      `/api/social/creators/${encodeURIComponent(creatorProfileId)}/instagram/media/refresh`,
    INSTAGRAM_MEDIA_LOAD_MORE_FOR_CREATOR: (creatorProfileId: string) =>
      `/api/social/creators/${encodeURIComponent(creatorProfileId)}/instagram/media/load-more`,
    INSTAGRAM_REFRESH: "/api/social/instagram/refresh",
    INSTAGRAM_REFRESH_CREATOR: (creatorProfileId: string) =>
      `/api/social/creators/${encodeURIComponent(creatorProfileId)}/instagram/refresh`,
    DISCONNECT: (platform: string) =>
      `/api/social/${encodeURIComponent(platform.toLowerCase())}`,
    ADMIN_INSTAGRAM_HEALTH: "/api/social/admin/instagram/health",
    ADMIN_INSTAGRAM_CONNECTIONS: "/api/social/admin/instagram/connections",
    ADMIN_INSTAGRAM_CONNECTION_FOR_CREATOR: (creatorProfileId: string) =>
      `/api/social/admin/instagram/connections/${encodeURIComponent(creatorProfileId)}`,
    ADMIN_INSTAGRAM_REFRESH_TOKENS:
      "/api/social/admin/instagram/refresh-tokens",
  },
  CREATOR_VOICE: {
    ME: "/api/creator-voice/me",
    ME_LANGUAGE: "/api/creator-voice/me/language",
    UPLOADS_PRESIGN: "/api/creator-voice/uploads/presign",
  },
  CREATOR_PORTFOLIO: {
    UPLOADS_PRESIGN: "/api/creator-portfolio/uploads/presign",
    UPLOADS_MULTIPART_CREATE: "/api/creator-portfolio/uploads/multipart/create",
    UPLOADS_MULTIPART_SIGN_PART:
      "/api/creator-portfolio/uploads/multipart/sign-part",
    UPLOADS_MULTIPART_COMPLETE:
      "/api/creator-portfolio/uploads/multipart/complete",
    UPLOADS_MULTIPART_ABORT: "/api/creator-portfolio/uploads/multipart/abort",
    VIDEOS: "/api/creator-portfolio/videos",
    VIDEOS_IMPORT_INSTAGRAM: "/api/creator-portfolio/videos/import-instagram",
    VIDEOS_ME: "/api/creator-portfolio/videos/me",
    VIDEOS_ADMIN: "/api/creator-portfolio/videos/admin",
    VIDEOS_REORDER: "/api/creator-portfolio/videos/reorder",
    SECTIONS: "/api/creator-portfolio/sections",
    SECTIONS_ME: "/api/creator-portfolio/sections/me",
    SECTION_DETAIL: (id: string) =>
      `/api/creator-portfolio/sections/${encodeURIComponent(id)}`,
    SECTIONS_REORDER: "/api/creator-portfolio/sections/reorder",
    SECTION_VIDEOS: (id: string) =>
      `/api/creator-portfolio/sections/${encodeURIComponent(id)}/videos`,
    SECTION_VIDEO_DETAIL: (sectionId: string, videoId: string) =>
      `/api/creator-portfolio/sections/${encodeURIComponent(sectionId)}/videos/${encodeURIComponent(videoId)}`,
    PUBLIC_SECTIONS: (creatorId: string) =>
      `/api/creator-portfolio/creators/${encodeURIComponent(creatorId)}/sections`,
  },
  LEGAL_PAGES: {
    BY_SLUG: (slug: string) => `/api/legal-pages/${encodeURIComponent(slug)}`,
  },
  ADMIN: {
    CREATOR_SEARCH: {
      ANALYTICS: "/api/admin/creator-search/analytics",
      ACTORS: "/api/admin/creator-search/actors",
    },
    CREATORS: {
      LIST: "/api/admin/creators",
      SEGMENT_COUNTS: "/api/admin/creators/segment-counts",
      FILTER_OPTIONS: "/api/admin/creators/filter-options",
      BUILDING_PROFILE_ANALYTICS:
        "/api/admin/creators/building-profile-analytics",
      ATTRIBUTION_SUMMARY: "/api/admin/creators/attribution-summary",
      PENDING_APPROVALS: "/api/admin/creators/pending-approvals",
      REJECTED_APPROVALS: "/api/admin/creators/rejected-approvals",
      EXPORT_LISTED: "/api/admin/creators/export-listed",
      APPROVE: (id: string) =>
        `/api/admin/creators/${encodeURIComponent(id)}/approve`,
      REJECT: (id: string) =>
        `/api/admin/creators/${encodeURIComponent(id)}/reject`,
      SEND_FOR_REVIEW: (id: string) =>
        `/api/admin/creators/${encodeURIComponent(id)}/send-for-review`,
      BROWSE_ORDER: "/api/admin/creators/browse-order",
      BROWSE_ORDER_RESHUFFLE: "/api/admin/creators/browse-order/reshuffle",
      FIRST_ORDER_FREE: (id: string) =>
        `/api/admin/creators/${encodeURIComponent(id)}/first-order-free`,
      FIRST_ORDER_FREE_LIST: "/api/admin/creators/first-order-free",
      PAYOUT_DETAILS: (id: string) =>
        `/api/admin/creators/${encodeURIComponent(id)}/payout-details`,
      PUBLIC_NAME: (id: string) =>
        `/api/admin/creators/${encodeURIComponent(id)}/public-name`,
      BAN_STATUS: (id: string) =>
        `/api/admin/creators/${encodeURIComponent(id)}/ban-status`,
      BAN: (id: string) => `/api/admin/creators/${encodeURIComponent(id)}/ban`,
      UNBAN: (id: string) =>
        `/api/admin/creators/${encodeURIComponent(id)}/unban`,
    },
    BRANDS: {
      LIST: "/api/admin/brands",
      ATTRIBUTION_SUMMARY: "/api/admin/brands/attribution-summary",
      DETAIL: (brandProfileId: string) =>
        `/api/admin/brands/${encodeURIComponent(brandProfileId)}`,
      WISHLISTS: (brandProfileId: string) =>
        `/api/admin/brands/${encodeURIComponent(brandProfileId)}/wishlists`,
      DEACTIVATE: (userId: string) =>
        `/api/admin/brands/user/${encodeURIComponent(userId)}/deactivate`,
      ACTIVATE: (userId: string) =>
        `/api/admin/brands/user/${encodeURIComponent(userId)}/activate`,
    },
    AGENCIES: {
      LIST: "/api/admin/agencies",
      DETAIL: (agencyId: string) =>
        `/api/admin/agencies/${encodeURIComponent(agencyId)}`,
      WISHLISTS: (agencyId: string) =>
        `/api/admin/agencies/${encodeURIComponent(agencyId)}/wishlists`,
    },
    AGENCY_BRAND_LINKS: {
      LIST: "/api/admin/agency-brand-links",
      FORCE_UNLINK: (id: string) =>
        `/api/admin/agency-brand-links/${encodeURIComponent(id)}/force-unlink`,
    },
    ORDERS: {
      LIST: "/api/admin/orders",
      ATTRIBUTION_SUMMARY: "/api/admin/orders/attribution-summary",
      DETAIL: (id: string) => `/api/admin/orders/${encodeURIComponent(id)}`,
      DELIVERIES: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/deliveries`,
      RETRY_DELIVERY_PREVIEW: (id: string, deliveryId: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/deliveries/${encodeURIComponent(
          deliveryId,
        )}/retry-preview`,
      CHAT_MESSAGES: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/chat/messages`,
      CHAT_STATE: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/chat/state`,
      MARK_CREATOR_PAID: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/mark-creator-paid`,
      REJECT: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/reject`,
      BRIEF_ACCEPT: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/brief/accept`,
      BRIEF_REJECT: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/brief/reject`,
      CANCEL: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/cancel`,
      FORCE_CANCEL: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/force-cancel`,
      SET_STAGE: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/stage`,
      REFUND: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/refund`,
      CLOSE_DISPUTE: (id: string) =>
        `/api/admin/orders/${encodeURIComponent(id)}/close-dispute`,
    },
    LEGAL_PAGES: {
      LIST: "/api/admin/legal-pages",
      CREATE: "/api/admin/legal-pages",
      BY_SLUG: (slug: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}`,
      PREVIEW: (slug: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}/preview`,
      DRAFT: (slug: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}/draft`,
      IMPORT: (slug: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}/import`,
      SUBMIT_REVIEW: (slug: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}/submit-review`,
      PUBLISH: (slug: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}/publish`,
      REJECT_DRAFT: (slug: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}/reject-draft`,
      VERSIONS: (slug: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}/versions`,
      VERSION: (slug: string, versionId: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}/versions/${encodeURIComponent(versionId)}`,
      RESTORE_VERSION: (slug: string, versionId: string) =>
        `/api/admin/legal-pages/${encodeURIComponent(slug)}/versions/${encodeURIComponent(versionId)}/restore`,
    },
    DEMO_INTRO_VIDEOS: {
      LIST: "/api/admin/demo-intro-videos",
      CREATE: "/api/admin/demo-intro-videos",
      UPLOADS_PRESIGN: "/api/admin/demo-intro-videos/uploads/presign",
      BY_ID: (id: string) =>
        `/api/admin/demo-intro-videos/${encodeURIComponent(id)}`,
    },
    NOTIFICATIONS: {
      EVENTS: "/api/admin/notifications/events",
      EVENT: (key: string) =>
        `/api/admin/notifications/events/${encodeURIComponent(key)}`,
      EVENT_SCHEDULE: (key: string) =>
        `/api/admin/notifications/events/${encodeURIComponent(key)}/schedule`,
      EVENT_BACKFILL: (key: string) =>
        `/api/admin/notifications/events/${encodeURIComponent(key)}/backfill`,
      EVENT_SWEEP: (key: string) =>
        `/api/admin/notifications/events/${encodeURIComponent(key)}/sweep`,
      PUSH_TEMPLATES: "/api/admin/notifications/push",
      PUSH_TEMPLATE: (id: string) =>
        `/api/admin/notifications/push/${encodeURIComponent(id)}`,
      TEMPLATES: "/api/admin/notifications/templates",
      TEMPLATE: (id: string) =>
        `/api/admin/notifications/templates/${encodeURIComponent(id)}`,
      TEMPLATE_BODY_DOC: (id: string) =>
        `/api/admin/notifications/templates/${encodeURIComponent(id)}/body-doc`,
      TEMPLATE_PREVIEW: (id: string) =>
        `/api/admin/notifications/templates/${encodeURIComponent(id)}/preview`,
      TEMPLATE_DERIVE_TEXT: "/api/admin/notifications/templates/derive-text",
      TEMPLATE_PREVIEW_DRAFT: "/api/admin/notifications/templates/preview",
      TEMPLATE_VERSIONS: (id: string) =>
        `/api/admin/notifications/templates/${encodeURIComponent(id)}/versions`,
      TEMPLATE_REVERT: (id: string, version: number) =>
        `/api/admin/notifications/templates/${encodeURIComponent(id)}/revert/${version}`,
      BROADCASTS: "/api/admin/notifications/broadcasts",
      BROADCAST_AUDIENCES: "/api/admin/notifications/broadcasts/audiences",
      LOGS: "/api/admin/notifications/logs",
      ORDER_LOGS: (orderId: string) =>
        `/api/admin/notifications/orders/${encodeURIComponent(orderId)}/logs`,
      CLICK_SUMMARY: "/api/admin/notifications/click-summary",
      CLICK_RECIPIENTS: "/api/admin/notifications/click-recipients",
      ORDER_CLICKS: "/api/admin/notifications/order-clicks",
      CUSTOM_VARIABLES: "/api/admin/notifications/custom-variables",
      CUSTOM_VARIABLE: (id: string) =>
        `/api/admin/notifications/custom-variables/${encodeURIComponent(id)}`,
      TEMPLATE_CATEGORIES: "/api/admin/notifications/template-categories",
    },
    COUPONS: {
      LIST: "/api/admin/coupons",
      CREATE: "/api/admin/coupons",
      DETAIL: (id: string) => `/api/admin/coupons/${encodeURIComponent(id)}`,
      UPDATE: (id: string) => `/api/admin/coupons/${encodeURIComponent(id)}`,
      DELETE: (id: string) => `/api/admin/coupons/${encodeURIComponent(id)}`,
    },
    WALLET: {
      WITHDRAWALS: "/api/admin/wallet/withdrawals",
      BRAND_CREDITS: "/api/admin/wallet/brands",
      COMPLETE_WITHDRAWAL: (id: string) =>
        `/api/admin/wallet/withdrawals/${encodeURIComponent(id)}/complete`,
      REJECT_WITHDRAWAL: (id: string) =>
        `/api/admin/wallet/withdrawals/${encodeURIComponent(id)}/reject`,
      BRAND_LEDGER: (brandId: string) =>
        `/api/admin/wallet/brands/${encodeURIComponent(brandId)}`,
      BRAND_ADJUST: (brandId: string) =>
        `/api/admin/wallet/brands/${encodeURIComponent(brandId)}/adjust`,
      AGENCY_LEDGER: (agencyId: string) =>
        `/api/admin/wallet/agencies/${encodeURIComponent(agencyId)}`,
      AGENCY_ADJUST: (agencyId: string) =>
        `/api/admin/wallet/agencies/${encodeURIComponent(agencyId)}/adjust`,
    },
  },
  COUPONS: {
    AVAILABLE: "/api/coupons/available",
  },
  WALLET: {
    BALANCE: "/api/wallet",
    TRANSACTIONS: "/api/wallet/transactions",
    WITHDRAWALS: "/api/wallet/withdrawals",
    CANCEL_WITHDRAWAL: (id: string) =>
      `/api/wallet/withdrawals/${encodeURIComponent(id)}/cancel`,
  },
  CONTACT_US: "/api/contact-us",
} as const;

export function portfolioRetryMirrorPath(id: string): string {
  return `/api/creator-portfolio/videos/${encodeURIComponent(id)}/retry-mirror`;
}

export function creatorPortfolioVideoPath(id: string): string {
  return `/api/creator-portfolio/videos/${encodeURIComponent(id)}`;
}

export function creatorPortfolioPublicVideosPath(creatorId: string): string {
  return `/api/creator-portfolio/creators/${encodeURIComponent(creatorId)}/videos`;
}

export function creatorsByIdPath(id: string): string {
  return `/api/creators/${encodeURIComponent(id)}`;
}

export function creatorEngagementPath(id: string): string {
  return `/api/creators/${encodeURIComponent(id)}/engagement`;
}

export function creatorsByPublicSlugPath(slug: string): string {
  return `/api/creators/public/${encodeURIComponent(slug)}`;
}

export function suggestedCreatorsPath(id: string): string {
  return `/api/creators/${encodeURIComponent(id)}/suggested`;
}
