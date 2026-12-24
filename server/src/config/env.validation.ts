import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(4000),
  DATABASE_URL: Joi.string().min(10).required(),
  DIRECT_URL: Joi.string().min(10).required(),
  SWAGGER_ENABLED: Joi.string().valid('true', 'false').optional(),
  CORS_ORIGIN: Joi.string().optional().default('*'),

  // Auth: JWT
  JWT_ACCESS_SECRET: Joi.string().min(16).required(),
  JWT_REFRESH_SECRET: Joi.string().min(16).required(),
  JWT_ACCESS_EXPIRY: Joi.string().optional().default('15m'),
  JWT_REFRESH_EXPIRY: Joi.string().optional().default('7d'),
  /** Parent domain for auth cookies, e.g. `.gocollab.io` (enables WebSocket on API subdomain) */
  COOKIE_DOMAIN: Joi.string()
    .pattern(
      /^\.?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i,
    )
    .optional(),

  // Auth: Google OAuth
  GOOGLE_CLIENT_ID: Joi.string().min(1).required(),
  GOOGLE_CLIENT_SECRET: Joi.string().min(1).required(),
  GOOGLE_CALLBACK_URL: Joi.string().uri().required(),
  FRONTEND_URL: Joi.string().uri().required(),

  // Social connections: Instagram API with Instagram Login (data-source link for
  // creator audience metrics). All optional so the app boots without them; the
  // connect flow is only enabled once they are configured.
  INSTAGRAM_CLIENT_ID: Joi.string().min(1).optional(),
  INSTAGRAM_CLIENT_SECRET: Joi.string().min(1).optional(),
  INSTAGRAM_CALLBACK_URL: Joi.string().uri().optional(),
  /**
   * Optional shared parent domain for the OAuth CSRF cookie (e.g. ".gocollab.io")
   * so it rides from the app origin to the api origin when they are different
   * subdomains. Leave unset for same-origin/local dev.
   */
  IG_OAUTH_STATE_COOKIE_DOMAIN: Joi.string().optional(),
  /**
   * 32-byte key (hex or base64) used to AES-256-GCM encrypt stored OAuth tokens
   * and to sign the OAuth `state`. Required once Instagram connect is enabled.
   */
  SOCIAL_TOKEN_ENC_KEY: Joi.string().min(32).optional(),
  /** Instagram Graph API version, e.g. v21.0. */
  INSTAGRAM_GRAPH_VERSION: Joi.string().optional().default('v21.0'),

  // ---- Instagram reel import ----
  /// mirror = copy the reel into our S3 (default). link = keep IG URLs only.
  PORTFOLIO_IG_IMPORT_MODE: Joi.string()
    .valid('mirror', 'link')
    .optional()
    .default('mirror'),
  IG_MEDIA_SYNC_ENABLED: Joi.string().optional(),
  /// BullMQ worker concurrency for reel-cache syncs.
  IG_MEDIA_CONCURRENCY: Joi.number().integer().min(1).optional().default(3),
  /// Hard app-wide ceiling on Graph requests per second.
  IG_MEDIA_RATE_MAX: Joi.number().integer().min(1).optional().default(5),
  /// Page-walk budget per sync (25 media per page).
  IG_MEDIA_MAX_PAGES: Joi.number().integer().min(1).optional().default(12),
  IG_MEDIA_CACHE_TTL_DAYS: Joi.number().integer().min(1).optional().default(7),
  IG_MEDIA_REFRESH_MIN_INTERVAL_MIN: Joi.number()
    .integer()
    .min(0)
    .optional()
    .default(60),
  /// Parallel S3 mirrors. Each streams a whole reel, so keep this small.
  IG_MIRROR_CONCURRENCY: Joi.number().integer().min(1).optional().default(2),
  /// Per-reel download budget. A 100 MB reel on a slow link needs headroom.
  IG_MIRROR_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1000)
    .optional()
    .default(120_000),
  /** Creator onboarding: approval_first (default) or profile_first */
  CREATOR_ONBOARDING_MODE: Joi.string()
    .valid('approval_first', 'profile_first')
    .optional()
    .default('approval_first'),

  // ---- Order-completion reward credit ----
  /**
   * Grant the brand a fixed reward credit when an order is accepted. Off by
   * default so it is switched on deliberately; flipping it to 'false' stops new
   * grants immediately (credits already granted stay in the brands' wallets).
   */
  ORDER_COMPLETION_CREDIT_ENABLED: Joi.string()
    .valid('true', 'false')
    .optional()
    .default('false'),
  /** Reward amount in paise. 5000 = ₹50. 0 disables the grant as surely as the flag. */
  ORDER_COMPLETION_CREDIT_PAISE: Joi.number()
    .integer()
    .min(0)
    .optional()
    .default(5000),

  // ---- Agency <-> brand partner links ----
  /**
   * Let agencies manage brands that have accepted a partner link: the switcher,
   * the link endpoints, and an agency's ability to act inside a brand's
   * workspace. Off by default, so it is switched on deliberately.
   *
   * Switching it off is a kill switch, not a rollback: links already accepted
   * stop granting access, but nothing is lost, because an order an agency
   * placed is an ordinary brand-owned order and stays valid either way.
   */
  AGENCY_BRAND_PARTNER_LINKS_ENABLED: Joi.string()
    .valid('true', 'false')
    .optional()
    .default('false'),

  // ---- Signup welcome credit ----
  /**
   * Grant a newly registered buyer non-withdrawable credit. One pair of settings
   * covers BOTH brand and agency registration — there is deliberately no
   * agency-specific variable, so switching this off switches it off for both.
   * Configured entirely separately from the order-completion reward: either
   * reward can be switched on, off or re-priced without touching the other.
   */
  SIGNUP_WELCOME_CREDIT_ENABLED: Joi.string()
    .valid('true', 'false')
    .optional()
    .default('false'),
  /** Welcome amount in paise. 10000 = ₹100. 0 disables the grant as surely as the flag. */
  SIGNUP_WELCOME_CREDIT_PAISE: Joi.number()
    .integer()
    .min(0)
    .optional()
    .default(10000),

  // Storage: S3 + CDN
  AWS_REGION: Joi.string().min(1).required(),
  AWS_S3_ACCESS_KEY_ID: Joi.string().min(1).required(),
  AWS_S3_SECRET_ACCESS_KEY: Joi.string().min(1).required(),
  S3_BUCKET_NAME: Joi.string().min(1).required(),
  S3_UPLOAD_URL_TTL_SECONDS: Joi.number()
    .integer()
    .min(60)
    .max(3600)
    .default(900),
  CDN_BASE_URL: Joi.string().uri().required(),

  // Delivery watermarking (preview-before-accept).
  // REDIS_URL enables the BullMQ-backed async pipeline. When unset, watermarking
  // runs inline (best-effort) after delivery submission so the feature still
  // works in local/dev environments without Redis.
  REDIS_URL: Joi.string()
    .uri({ scheme: ['redis', 'rediss'] })
    .optional(),
  // When false, this process enqueues BullMQ jobs but does not start Workers.
  // Use on multi-replica API fleets so only one replica (or a dedicated worker
  // service) owns the blocking consumers — duplicate/zombie BZPOPMIN sockets
  // otherwise steal jobs into `active` with no live handler.
  BULLMQ_WORKER_ENABLED: Joi.string().valid('true', 'false').optional(),
  WATERMARK_ENABLED: Joi.string().valid('true', 'false').optional(),
  // Card-preview generation (faststart + downscaled hover clips). Shares
  // REDIS_URL / BULLMQ_WORKER_ENABLED with the watermark pipeline; runs inline
  // when Redis is absent. Set 'false' to disable generation entirely.
  PREVIEW_VIDEO_ENABLED: Joi.string().valid('true', 'false').optional(),
  WATERMARK_TEXT: Joi.string().min(1).max(40).optional().default('gocollab'),

  // Razorpay Payments
  RAZORPAY_KEY_ID: Joi.string().min(1).required(),
  RAZORPAY_KEY_SECRET: Joi.string().min(1).required(),
  RAZORPAY_WEBHOOK_SECRET: Joi.string().min(1).required(),
  RAZORPAY_REQUEST_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1_000)
    .max(120_000)
    .default(15_000),

  // Phone OTP over WhatsApp. Uses the WHATSAPP_* credentials below; these only
  // name the approved authentication template and the key used to hash codes.
  // Unset in non-production => dev bypass (fixed code 000000); in production an
  // unconfigured WhatsApp means phone verification returns 503.
  WHATSAPP_OTP_TEMPLATE_NAME: Joi.string()
    .optional()
    .default('otp_verification'),
  WHATSAPP_OTP_TEMPLATE_LANGUAGE: Joi.string().optional(),
  // Meta's expected button sub_type for the authentication template's copy-code
  // button. Overridable so a component rejection is an env change, not a deploy.
  WHATSAPP_OTP_BUTTON_SUBTYPE: Joi.string().optional().default('url'),
  // Master switch for phone verification, default on. 'false' accepts and
  // stores numbers WITHOUT any code — registration and profile edits proceed
  // unverified, and `User.phoneVerified` stays false for them. Must be set in
  // step with the client's NEXT_PUBLIC_PHONE_OTP_ENABLED, which hides the OTP
  // UI; the server is the one that actually enforces it.
  PHONE_OTP_ENABLED: Joi.string().valid('true', 'false').optional(),
  // Key for the HMAC that hashes stored OTP codes. Falls back to
  // JWT_ACCESS_SECRET; set it separately to rotate one without the other.
  PHONE_OTP_SECRET: Joi.string().min(16).optional(),

  // Fallback OTP tiers. Each resend to a number steps one rung down the ladder:
  // WhatsApp -> Twilio SMS (carrying our own code) -> Twilio Verify (Twilio
  // issues and checks its own). A tier without credentials is skipped, so
  // Twilio is entirely optional and WhatsApp-only remains a valid setup.
  TWILIO_ACCOUNT_SID: Joi.string().optional(),
  TWILIO_AUTH_TOKEN: Joi.string().optional(),
  // One of these two enables the SMS tier. Prefer the Messaging Service: it
  // owns sender selection and scales to more than one sender.
  TWILIO_MESSAGING_SERVICE_SID: Joi.string().optional(),
  TWILIO_FROM_NUMBER: Joi.string().optional(),
  // Enables the Twilio Verify tier.
  TWILIO_VERIFY_SERVICE_SID: Joi.string().optional(),
  // Body for the SMS tier; `{{code}}` is substituted. Optional — a sensible
  // default is used when unset.
  PHONE_OTP_SMS_TEMPLATE: Joi.string().optional(),
  // Skip a tier without removing its credentials. With PHONE_OTP_SMS_ENABLED
  // set to 'false', resends go straight from WhatsApp to Verify.
  PHONE_OTP_SMS_ENABLED: Joi.string().valid('true', 'false').optional(),
  PHONE_OTP_VERIFY_ENABLED: Joi.string().valid('true', 'false').optional(),

  // Email (SES) — optional until outbound mail is enabled
  AWS_SES_ACCESS_KEY_ID: Joi.string().min(1).optional(),
  AWS_SES_SECRET_ACCESS_KEY: Joi.string().min(1).optional(),
  SES_FROM_EMAIL: Joi.string().email().optional(),
  MAIL_ENABLED: Joi.string().valid('true', 'false').optional(),
  // Unset means shadow mode, which is the safe default — so this is optional
  // rather than required. Validated so a typo ("TRUE", "1") fails at boot
  // instead of silently sending nothing.
  NOTIFICATIONS_SENDING_ENABLED: Joi.string().valid('true', 'false').optional(),
  NOTIFICATIONS_BULK_PER_MINUTE: Joi.number().min(1).optional(),
  EMAIL_TEMPLATE_LOGO: Joi.string().uri().optional(),
  MAIL_SEND_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1_000)
    .max(120_000)
    .default(10_000),
  /** Dev only: skip SNS signature verification on POST /api/webhooks/ses */
  SES_SNS_SKIP_SIGNATURE_VERIFY: Joi.string().valid('true', 'false').optional(),

  // Browser push (Web Push / VAPID) — optional until the keys are generated,
  // so a deploy that predates them still boots and simply records the PUSH
  // channel as skipped. Generate with `npx web-push generate-vapid-keys`; see
  // docs/BROWSER_PUSH_PLAN.md §3.3.
  //
  // The lengths are exact, not minimums: a VAPID keypair is an ECDSA P-256
  // key, so the public half is always 87 base64url characters and the private
  // half 43. Checking them here turns a truncated paste into a boot failure
  // that names the variable, rather than an encryption error on the first send
  // hours later.
  VAPID_PUBLIC_KEY: Joi.string().length(87).optional(),
  VAPID_PRIVATE_KEY: Joi.string().length(43).optional(),
  /** Contact a push service can reach about this sender's traffic. */
  VAPID_SUBJECT: Joi.string()
    .pattern(/^(mailto:|https:\/\/)/)
    .optional(),

  // WhatsApp (Meta Cloud API) — optional until outbound WhatsApp is enabled.
  // With these unset the WhatsApp service no-ops (like mail without SES).
  WHATSAPP_ENABLED: Joi.string().valid('true', 'false').optional(),
  WHATSAPP_PHONE_NUMBER_ID: Joi.string().min(1).optional(),
  WHATSAPP_ACCESS_TOKEN: Joi.string().min(1).optional(),
  WHATSAPP_BUSINESS_ACCOUNT_ID: Joi.string().min(1).optional(),
  WHATSAPP_API_VERSION: Joi.string().optional().default('v21.0'),
  WHATSAPP_DEFAULT_LANGUAGE: Joi.string().optional().default('en'),
  WHATSAPP_SEND_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1_000)
    .max(120_000)
    .default(10_000),
  /**
   * Token echoed back during the Meta webhook verification handshake
   * (GET /api/webhooks/whatsapp?hub.verify_token=...). Must match the
   * "Verify token" entered in WhatsApp Manager > Configuration > Webhooks.
   * When unset the GET handshake is rejected (so set it before subscribing).
   */
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: Joi.string().min(1).optional(),
  /**
   * Meta App Secret, used to verify the X-Hub-Signature-256 header on incoming
   * webhook POSTs. When set, deliveries with a missing/invalid signature are
   * rejected; when unset, signature checking is skipped (dev only).
   */
  WHATSAPP_APP_SECRET: Joi.string().min(1).optional(),

  // Meta (Facebook) Conversions API — server-side event tracking.
  // All optional: when the token or dataset id is unset the CAPI service
  // short-circuits and sends nothing (server-side kill switch).
  META_CAPI_ACCESS_TOKEN: Joi.string().optional(),
  META_CAPI_DATASET_ID: Joi.string().optional(),
  /** Graph API version, e.g. "v21.0". */
  META_CAPI_API_VERSION: Joi.string()
    .pattern(/^v\d+\.\d+$/)
    .optional()
    .default('v21.0'),
  /** Set while testing to route server events to Events Manager > Test Events. */
  META_CAPI_TEST_EVENT_CODE: Joi.string().optional(),

  /**
   * How many days a brand has to review delivered content before the order
   * accepts itself (see `resolveAutoAcceptDays` in
   * `orders/delivery-deadline.util.ts`). Optional; 5 when unset.
   *
   * Fractional values are allowed so the flow can be exercised on test without
   * waiting five days — `0.01` is about 15 minutes. Capped at 90 so a stray
   * value cannot park an order past the point anyone would look for it.
   */
  ORDER_AUTO_ACCEPT_DAYS: Joi.number().positive().max(90).optional(),

  // AI (OpenRouter) — optional. When OPENROUTER_API_KEY is unset, AI features
  // short-circuit (e.g. bio generation responds 503 Service Unavailable) so the
  // app still boots and runs without an AI provider configured.
  OPENROUTER_API_KEY: Joi.string().min(1).optional(),
  OPENROUTER_BASE_URL: Joi.string()
    .uri()
    .optional()
    .default('https://openrouter.ai/api/v1'),
  /** Model id used for short bio generation. */
  OPENROUTER_BIO_MODEL: Joi.string()
    .optional()
    .default('google/gemini-2.5-flash-lite'),
  /**
   * Model id used for brief script generation. Its own variable so a script
   * model can be swapped without disturbing bios; both default to the same
   * cheap, fast model.
   */
  OPENROUTER_SCRIPT_MODEL: Joi.string()
    .optional()
    .default('google/gemini-2.5-flash-lite'),
  OPENROUTER_TIMEOUT_MS: Joi.number()
    .integer()
    .min(1_000)
    .max(60_000)
    .default(20_000),
  /**
   * Timeout for brief script generation, which asks for three scripts at once
   * and so runs far longer than a bio. Separate from the shared value above,
   * which is sized for the short calls: on that budget scripts can time out
   * every time while bios keep working and hide it.
   */
  OPENROUTER_SCRIPT_TIMEOUT_MS: Joi.number()
    .integer()
    .min(5_000)
    .max(120_000)
    .default(60_000),
  /** Sent as OpenRouter ranking headers (HTTP-Referer / X-Title). Optional. */
  OPENROUTER_APP_URL: Joi.string().uri().optional(),
  OPENROUTER_APP_NAME: Joi.string().optional().default('GoCollab'),
});
