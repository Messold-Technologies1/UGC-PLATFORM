import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ImageResponse } from "next/og";
import sharp from "sharp";

/**
 * The creator's shareable collab card: a 1080×1350 PNG they post to Instagram
 * or send on WhatsApp, carrying their name, photo and public profile link.
 *
 * Rendered server-side with Satori (`next/og`) rather than drawn in the
 * browser so the output is a real file every platform accepts, with no canvas
 * tainting from the creator's image host and no layout drift between devices.
 *
 * Satori is not a browser: only flexbox lays out, every element with more than
 * one child needs an explicit `display: flex`, and fonts have to be handed over
 * as buffers. That is why this file is plain inline styles instead of the
 * Tailwind the rest of the app uses — the theme values below are copied from
 * the `--color-*` tokens in app/globals.css and must be kept in step with them.
 */

const INK = "#181313";
const BLUSH_50 = "#fff7f9";
const BLUSH_100 = "#ffeff4";
const BLUSH_200 = "#f9d2df";
/**
 * A lighter lime than the `--color-lime` token. Full-strength lime over a
 * whole band at this size is loud enough to pull the eye off the creator; the
 * tint keeps the brand colour without competing with the photo.
 */
const LIME_SOFT = "#ddff8f";
const DEEP_PINK = "#B3123F";
const PINK = "#ff5da2";

/**
 * The headline reads as a credential, not a pitch.
 *
 * The card is only ever generated for an APPROVED creator, and the rest of it
 * already does the selling — an OPEN FOR COLLABS pill, the orders-delivered
 * and rating chips, a BOOK ME ON footer. What it lacked was a reason for the
 * creator to want to post it. Getting onto GoCollab is something they passed,
 * so the headline says that, and the card becomes theirs to be proud of
 * rather than an advert they are asked to hand out.
 */
const HEADLINE_TOP = "Officially a";
const HEADLINE_BOTTOM = "GoCollab Creator.";

export const COLLAB_CARD_WIDTH = 1080;
export const COLLAB_CARD_HEIGHT = 1350;

/** The photo frame's inner size, in the card's own pixels. */
const PHOTO_WIDTH = 470;
const PHOTO_HEIGHT = 500;
/** Outer corner radius of the card itself. */
const CARD_RADIUS = 68;

export type CollabCardData = {
  /** The creator's name as it should appear on the card. */
  name: string;
  /** Host + path, no protocol — e.g. `gocollab.io/aanya-7k2`. */
  profileUrl: string;
  /** Absolute URL of the creator's photo. Falls back to initials when absent. */
  photoUrl?: string | null;
  /** Completed orders. Omitted from the card when 0 — nobody brags about zero. */
  completedOrders?: number | null;
  /** Average rating out of 5. Omitted when there are no reviews yet. */
  rating?: number | null;
  reviewCount?: number | null;
  /** City, used as a chip when the creator has no orders or reviews yet. */
  city?: string | null;
  /** Languages they create in — the other new-creator fallback chip. */
  languages?: string[];
  /** Content niche, e.g. "Beauty". */
  niche?: string | null;
};

/**
 * Where the font and logo files sit, relative to the project root.
 *
 * Resolved against `process.cwd()` rather than `import.meta.url`, which points
 * at the compiled chunk in `.next/server/chunks` and so finds nothing once the
 * app is built. Nothing imports these files as modules either, so tracing
 * cannot infer them: `outputFileTracingIncludes` in next.config.ts copies them
 * into the standalone release at this same path, and must be kept in step
 * with it.
 *
 * `cwd` is the release root in production (pm2 runs server.js there) and the
 * project root under `next dev` and `next start`, so one path covers all three.
 */
const ASSET_DIR = "features/creators/lib/collab-card";

async function loadAsset(name: string): Promise<Buffer> {
  return readFile(join(process.cwd(), ASSET_DIR, name));
}

/**
 * Fetch the creator's photo and hand Satori something it can certainly decode.
 *
 * Two reasons this is not a straight pass-through. The app accepts WebP
 * uploads, which Satori's rasterizer does not reliably read; and a stored
 * object's declared content type cannot be trusted — the repo's own
 * hero_creator_work.png is a JPEG with a .png name, and feeding Satori
 * `data:image/png` wrapping JPEG bytes makes it draw nothing at all, silently.
 *
 * So sharp re-encodes whatever arrives as a JPEG at exactly the size the card
 * draws it, which also keeps the render fast. `rotate()` with no argument
 * applies the EXIF orientation phone cameras set, so portraits are not
 * sideways.
 */
async function loadPhoto(
  url: string | null | undefined,
): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const source = Buffer.from(await res.arrayBuffer());
    if (source.byteLength === 0) return null;

    const jpeg = await sharp(source)
      .rotate()
      .resize(PHOTO_WIDTH, PHOTO_HEIGHT, {
        fit: "cover",
        // Crop towards the busiest part of the frame rather than the middle,
        // which on a portrait is usually the face.
        position: sharp.strategy.attention,
      })
      .jpeg({ quality: 86 })
      .toBuffer();

    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    // A broken or unreachable photo must not take the whole card down — the
    // initials fallback is a perfectly good card.
    return null;
  }
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/**
 * A bordered chip with the hard offset shadow the marketing pages use.
 *
 * The star is drawn, not typed: Satoshi carries no ★, and Satori has no
 * system fonts to fall back to — a missing glyph renders as tofu rather than
 * failing loudly, so anything outside the bundled subset has to be a shape.
 */
function Chip({
  children,
  star,
}: {
  children: React.ReactNode;
  star?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        backgroundColor: "#ffffff",
        border: `3px solid ${INK}`,
        borderRadius: 999,
        boxShadow: `4px 4px 0 ${INK}`,
        padding: "12px 22px",
        fontSize: 26,
        fontWeight: 700,
        color: INK,
      }}
    >
      {star ? (
        <svg width="30" height="30" viewBox="0 0 24 24" fill={DEEP_PINK}>
          <path d="M12 2.2l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.3 6.1 20.4l1.2-6.6L2.5 9.2l6.6-.9z" />
        </svg>
      ) : null}
      {children}
    </div>
  );
}

export async function renderCollabCard(data: CollabCardData) {
  const [satoshi400, satoshi700, satoshi900, wordmark, photo] =
    await Promise.all([
      loadAsset("fonts/Satoshi-400.ttf"),
      loadAsset("fonts/Satoshi-700.ttf"),
      loadAsset("fonts/Satoshi-900.ttf"),
      loadAsset("brand-logo-wordmark.png"),
      loadPhoto(data.photoUrl),
    ]);

  const wordmarkSrc = `data:image/png;base64,${wordmark.toString("base64")}`;

  /*
   * Niche leads, always: it is the one thing every profile has and the first
   * thing a brand reads. It used to sit under the name in the nameplate, which
   * printed it twice on a new creator's card.
   */
  const chips: { key: string; label: string; star?: boolean }[] = [];
  if (data.niche) chips.push({ key: "niche", label: data.niche });
  if (data.completedOrders && data.completedOrders > 0) {
    chips.push({
      key: "orders",
      label: `${data.completedOrders} order${data.completedOrders === 1 ? "" : "s"} delivered`,
    });
  }
  if (data.rating && data.reviewCount) {
    chips.push({
      key: "rating",
      label: `${data.rating.toFixed(1)} · ${data.reviewCount} reviews`,
      star: true,
    });
  }

  /*
   * A creator who just joined has neither orders nor reviews, and they are
   * exactly who needs this card most. Rather than print "0 orders" or leave a
   * hole in the row, fall back to the rest of what every profile has from
   * signup: languages and city. Three chips either way, so the card is the
   * same shape on day one as it is after fifty orders.
   */
  if (chips.length < 2) {
    const languages = (data.languages ?? []).filter(Boolean).slice(0, 2);
    if (languages.length > 0) {
      chips.push({ key: "languages", label: languages.join(" · ") });
    }
    if (data.city) chips.push({ key: "city", label: data.city });
  }

  return new ImageResponse(
    <div
      style={{
        width: COLLAB_CARD_WIDTH,
        height: COLLAB_CARD_HEIGHT,
        display: "flex",
        backgroundColor: "#ffffff",
        fontFamily: "Satoshi",
      }}
    >
      {/*
       * The rounded card itself. The white root behind it fills the corners:
       * leaving them transparent would be flattened to black when Instagram
       * re-encodes the upload.
       */}
      <div
        style={{
          width: COLLAB_CARD_WIDTH,
          height: COLLAB_CARD_HEIGHT,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          backgroundColor: BLUSH_50,
          borderRadius: CARD_RADIUS,
          overflow: "hidden",
          position: "relative",
        }}
      >
        {/* Corner washes stand in for the grain texture the site uses — Satori
            has no background-image filters, so the depth has to come from
            flat shapes. */}
        <div
          style={{
            position: "absolute",
            top: -180,
            left: -180,
            width: 520,
            height: 520,
            borderRadius: 999,
            backgroundColor: BLUSH_100,
          }}
        />
        <div
          style={{
            position: "absolute",
            bottom: 170,
            right: -200,
            width: 460,
            height: 460,
            borderRadius: 999,
            backgroundColor: BLUSH_100,
          }}
        />

        {/* Header */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            marginTop: 58,
          }}
        >
          <img src={wordmarkSrc} width={300} height={67} alt="GoCollab" />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              marginTop: 26,
              backgroundColor: LIME_SOFT,
              border: `3px solid ${INK}`,
              borderRadius: 999,
              boxShadow: `5px 5px 0 ${INK}`,
              padding: "10px 28px",
              fontSize: 26,
              fontWeight: 900,
              letterSpacing: 4,
              color: INK,
            }}
          >
            OPEN FOR COLLABS
          </div>
        </div>

        {/* Headline */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            marginTop: 30,
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 74,
              fontWeight: 900,
              letterSpacing: -2,
              color: INK,
              lineHeight: 1.05,
            }}
          >
            {HEADLINE_TOP}
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 74,
              fontWeight: 900,
              letterSpacing: -2,
              color: DEEP_PINK,
              lineHeight: 1.05,
            }}
          >
            {HEADLINE_BOTTOM}
          </div>
        </div>

        {/* Photo + nameplate */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            marginTop: 36,
          }}
        >
          {/*
           * The photo sits at a slight angle, with a pink card tilted further
           * behind it — the stacked-sticker look the marketing pages use.
           *
           * Two rotated layers rather than one frame with an offset shadow:
           * Satori rotates a box-shadow with its box, so a hard offset shadow
           * on a tilted frame collapses into a sliver down one edge.
           */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: PHOTO_WIDTH + 32,
              height: PHOTO_HEIGHT + 28,
              position: "relative",
            }}
          >
            <div
              style={{
                display: "flex",
                position: "absolute",
                top: 26,
                left: 30,
                width: PHOTO_WIDTH,
                height: PHOTO_HEIGHT,
                borderRadius: 28,
                backgroundColor: PINK,
                transform: "rotate(-3deg)",
              }}
            />
            <div
              style={{
                display: "flex",
                position: "absolute",
                top: 4,
                left: 8,
                width: PHOTO_WIDTH,
                height: PHOTO_HEIGHT,
                border: `6px solid ${INK}`,
                borderRadius: 28,
                backgroundColor: BLUSH_200,
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                transform: "rotate(-3deg)",
              }}
            >
              {photo ? (
                <img
                  src={photo}
                  alt=""
                  style={{
                    width: PHOTO_WIDTH,
                    height: PHOTO_HEIGHT,
                    // Without this the frame is a flex container and the photo is
                    // a shrinkable item — it collapses to nothing.
                    flexShrink: 0,
                    objectFit: "cover",
                  }}
                />
              ) : (
                <div
                  style={{
                    display: "flex",
                    fontSize: 170,
                    fontWeight: 900,
                    color: INK,
                  }}
                >
                  {initialsOf(data.name)}
                </div>
              )}
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              marginTop: -46,
              backgroundColor: "#ffffff",
              border: `5px solid ${INK}`,
              borderRadius: 22,
              boxShadow: `8px 8px 0 ${INK}`,
              padding: "18px 46px",
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: 54,
                fontWeight: 900,
                letterSpacing: -1,
                color: INK,
              }}
            >
              {data.name}
            </div>
          </div>
        </div>

        {/* Proof */}
        {chips.length > 0 ? (
          <div
            style={{
              display: "flex",
              marginTop: 28,
              gap: 16,
            }}
          >
            {chips.map((chip) => (
              <Chip key={chip.key} star={chip.star}>
                {chip.label}
              </Chip>
            ))}
          </div>
        ) : null}

        {/* Footer band with the link */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            position: "absolute",
            bottom: 0,
            left: 0,
            width: COLLAB_CARD_WIDTH,
            height: 182,
            backgroundColor: LIME_SOFT,
            borderTop: `6px solid ${INK}`,
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 25,
              fontWeight: 700,
              letterSpacing: 6,
              color: INK,
              opacity: 0.75,
            }}
          >
            BOOK ME ON
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 46,
              fontWeight: 900,
              letterSpacing: -1,
              color: INK,
              marginTop: 6,
            }}
          >
            {data.profileUrl}
          </div>
        </div>
      </div>
    </div>,
    {
      width: COLLAB_CARD_WIDTH,
      height: COLLAB_CARD_HEIGHT,
      fonts: [
        { name: "Satoshi", data: satoshi400, weight: 400, style: "normal" },
        { name: "Satoshi", data: satoshi700, weight: 700, style: "normal" },
        { name: "Satoshi", data: satoshi900, weight: 900, style: "normal" },
      ],
    },
  );
}
