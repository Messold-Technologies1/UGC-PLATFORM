import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { ImageResponse } from "next/og";
import sharp from "sharp";

/**
 * The creator's shareable collab card: a 1080×1350 PNG they post to Instagram
 * or send on WhatsApp, carrying their photo, name and public profile link.
 *
 * The design follows the public profile templates the link actually leads to —
 * a white sheet with generous radius, a soft stat row, pastel detail — set on
 * a full-bleed lime ground so it stops a feed, and signed off with the black
 * booking pill those templates use. Someone who taps the link should land
 * somewhere that looks like the card they tapped.
 *
 * Rendered server-side with Satori (`next/og`) rather than drawn in the
 * browser so the output is a real file every platform accepts, with no canvas
 * tainting from the creator's image host and no layout drift between devices.
 *
 * Satori is not a browser: only flexbox lays out, every element with more than
 * one child needs an explicit `display: flex`, and fonts have to be handed
 * over as buffers. That is why this file is plain inline styles instead of the
 * Tailwind the rest of the app uses — the values below are copied from the
 * `--color-*` tokens in app/globals.css and must be kept in step with them.
 */

const INK = "#181313";
const INK_SOFT = "#6f6a71";
const HAIRLINE = "#eceaec";
const BLUSH_100 = "#ffeff4";
const BLUSH_200 = "#f9d2df";
const LIME = "#c6ff3d";
const PINK = "#ff5da2";
const DEEP_PINK = "#B3123F";
const SKY = "#62d6ff";
const GRAPE = "#8b5cf6";

/**
 * The dot colours the public profile templates cycle through on their
 * category chips, in that order.
 */
const CATEGORY_DOTS = [PINK, SKY, GRAPE];

export const COLLAB_CARD_WIDTH = 1080;
export const COLLAB_CARD_HEIGHT = 1350;

const GUTTER = 60;
/** The white sheet floating on the lime ground. */
const PANEL_WIDTH = COLLAB_CARD_WIDTH - GUTTER * 2;
const PANEL_PADDING = 32;
const PHOTO_WIDTH = PANEL_WIDTH - PANEL_PADDING * 2;
const PHOTO_HEIGHT = 560;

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
  /** City. Shown in the subtitle, and as a chip for brand-new creators. */
  city?: string | null;
  /** Languages they create in — the other new-creator fallback chip. */
  languages?: string[];
  /** Content niche, e.g. "Beauty". Leads the category chips. */
  niche?: string | null;
  /** The creator's content categories, shown as the templates' dot chips. */
  categories?: string[];
};

/**
 * Read with `fs`, not `fetch`: a `file:` URL is not something undici will
 * fetch. The `new URL(..., import.meta.url)` form is still what tells the
 * bundler to trace these files into the standalone output.
 */
async function loadAsset(path: string): Promise<Buffer> {
  return readFile(fileURLToPath(new URL(path, import.meta.url)));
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
        // which on a photo of a person is usually the face.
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

/** The dot chip the public templates use for categories: ● Beauty. */
function CategoryChip({ label, dot }: { label: string; dot: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        backgroundColor: "#f7f6f7",
        borderRadius: 999,
        padding: "12px 26px",
        fontSize: 27,
        fontWeight: 700,
        color: INK,
      }}
    >
      <div
        style={{
          display: "flex",
          width: 18,
          height: 18,
          borderRadius: 999,
          backgroundColor: dot,
        }}
      />
      {label}
    </div>
  );
}

/** One cell of the stat row along the bottom of the sheet. */
function Stat({
  value,
  label,
  star,
}: {
  value: string;
  label: string;
  star?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        flex: 1,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          fontSize: 44,
          fontWeight: 900,
          letterSpacing: -1,
          color: INK,
        }}
      >
        {/*
         * Drawn, not typed. Satoshi carries no star glyph and Satori has no
         * system fonts to fall back to, so anything outside the bundled latin
         * subset renders as tofu rather than failing loudly.
         */}
        {star ? (
          <svg width="36" height="36" viewBox="0 0 24 24" fill={INK}>
            <path d="M12 2.2l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.3 6.1 20.4l1.2-6.6L2.5 9.2l6.6-.9z" />
          </svg>
        ) : null}
        {value}
      </div>
      <div
        style={{
          display: "flex",
          marginTop: 6,
          fontSize: 24,
          fontWeight: 500,
          color: INK_SOFT,
        }}
      >
        {label}
      </div>
    </div>
  );
}

export async function renderCollabCard(data: CollabCardData) {
  const [satoshi400, satoshi700, satoshi900, wordmark, photo] =
    await Promise.all([
      loadAsset("./fonts/Satoshi-400.ttf"),
      loadAsset("./fonts/Satoshi-700.ttf"),
      loadAsset("./fonts/Satoshi-900.ttf"),
      loadAsset("./brand-logo-wordmark.png"),
      loadPhoto(data.photoUrl),
    ]);

  const wordmarkSrc = `data:image/png;base64,${wordmark.toString("base64")}`;

  /*
   * One stat row, always three cells, whoever the creator is.
   *
   * Track record leads when there is one, and profile facts fill the rest —
   * so a creator who joined yesterday, with no orders and no reviews, still
   * gets a card that looks designed rather than one with holes in it. They
   * are the ones who need this card most.
   */
  const languages = (data.languages ?? []).filter(Boolean).slice(0, 2);
  const candidates: {
    key: string;
    value: string;
    label: string;
    star?: boolean;
  }[] = [];
  if (data.completedOrders && data.completedOrders > 0) {
    candidates.push({
      key: "orders",
      value: String(data.completedOrders),
      label:
        data.completedOrders === 1 ? "Order delivered" : "Orders delivered",
    });
  }
  if (data.rating && data.reviewCount) {
    candidates.push({
      key: "rating",
      value: data.rating.toFixed(1),
      label: `${data.reviewCount} review${data.reviewCount === 1 ? "" : "s"}`,
      star: true,
    });
  }
  if (data.city) {
    candidates.push({ key: "city", value: data.city, label: "Based in" });
  }
  if (languages.length > 0) {
    candidates.push({
      key: "languages",
      value: languages.join(" · "),
      label: "Creates in",
    });
  }
  const stats = candidates.slice(0, 3);

  /*
   * Categories, as the public templates show them. The niche leads because it
   * is the one every profile has; the dots cycle the brand's accent colours so
   * the sheet carries more of the palette than lime alone.
   */
  const categories = Array.from(
    new Set(
      [data.niche, ...(data.categories ?? [])].filter(Boolean) as string[],
    ),
  ).slice(0, 3);

  return new ImageResponse(
    <div
      style={{
        width: COLLAB_CARD_WIDTH,
        height: COLLAB_CARD_HEIGHT,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        backgroundColor: LIME,
        fontFamily: "Satoshi",
        position: "relative",
      }}
    >
      {/* Header, on the lime: wordmark left, availability right. */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: PANEL_WIDTH,
          marginTop: 66,
        }}
      >
        <img src={wordmarkSrc} width={232} height={51} alt="GoCollab" />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            fontSize: 24,
            fontWeight: 900,
            letterSpacing: 2.5,
            color: INK,
          }}
        >
          <div
            style={{
              display: "flex",
              width: 13,
              height: 13,
              borderRadius: 999,
              backgroundColor: INK,
            }}
          />
          OPEN FOR COLLABS
        </div>
      </div>

      {/* The sheet — the public profile templates' white card, condensed. */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: PANEL_WIDTH,
          marginTop: 34,
          padding: PANEL_PADDING,
          backgroundColor: "#ffffff",
          borderRadius: 48,
          boxShadow: "0 14px 0 rgba(24, 19, 19, 0.14)",
        }}
      >
        <div
          style={{
            display: "flex",
            width: PHOTO_WIDTH,
            height: PHOTO_HEIGHT,
            borderRadius: 32,
            overflow: "hidden",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: BLUSH_100,
          }}
        >
          {photo ? (
            <img
              src={photo}
              alt=""
              style={{
                width: PHOTO_WIDTH,
                height: PHOTO_HEIGHT,
                // Without this the frame is a flex container and the photo
                // is a shrinkable item — it collapses to nothing.
                flexShrink: 0,
                objectFit: "cover",
              }}
            />
          ) : (
            <div
              style={{
                display: "flex",
                fontSize: 200,
                fontWeight: 900,
                color: BLUSH_200,
              }}
            >
              {initialsOf(data.name)}
            </div>
          )}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            marginTop: 28,
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 60,
              fontWeight: 900,
              letterSpacing: -1.8,
              color: INK,
            }}
          >
            {data.name}
          </div>
          {/* The verified tick the public templates put beside the name. */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 44,
              height: 44,
              borderRadius: 999,
              backgroundColor: LIME,
            }}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
              <path
                d="M4.5 12.5l5 5 10-11"
                stroke={INK}
                strokeWidth="3.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            marginTop: 4,
            fontSize: 30,
            fontWeight: 500,
            color: INK_SOFT,
          }}
        >
          UGC creator on GoCollab
        </div>

        {categories.length > 0 ? (
          <div style={{ display: "flex", gap: 14, marginTop: 24 }}>
            {categories.map((label, i) => (
              <CategoryChip
                key={label}
                label={label}
                dot={CATEGORY_DOTS[i % CATEGORY_DOTS.length]}
              />
            ))}
          </div>
        ) : null}

        {stats.length > 0 ? (
          <div
            style={{
              display: "flex",
              marginTop: 28,
              paddingTop: 28,
              borderTop: `2px solid ${HAIRLINE}`,
            }}
          >
            {stats.map((stat) => (
              <Stat
                key={stat.key}
                value={stat.value}
                label={stat.label}
                star={stat.star}
              />
            ))}
          </div>
        ) : null}
      </div>

      {/* The booking pill, lifted from the templates' "Book now" button. */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 24,
          width: PANEL_WIDTH,
          marginTop: 30,
          padding: "18px 18px 18px 36px",
          // The deep pink the marketing pages use for the primary action,
          // rather than another slab of black.
          backgroundColor: DEEP_PINK,
          borderRadius: 999,
          // Deep pink straight onto lime vibrates; the hard ink shadow the
          // marketing CTAs carry separates the two.
          boxShadow: `0 9px 0 ${INK}`,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 21,
              fontWeight: 700,
              letterSpacing: 3,
              color: LIME,
            }}
          >
            COLLAB WITH ME
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 2,
              fontSize: 36,
              fontWeight: 900,
              letterSpacing: -0.8,
              color: "#ffffff",
            }}
          >
            {data.profileUrl}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 74,
            height: 74,
            borderRadius: 999,
            backgroundColor: LIME,
          }}
        >
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
            <path
              d="M5 12h13M12 5l7 7-7 7"
              stroke={INK}
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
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
