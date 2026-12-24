import type { NotificationTemplateCategory } from '@prisma/client';
import { NOTIFICATION_EVENT_KEYS } from './event-catalog';

/**
 * The part of the product an event belongs to.
 *
 * The catalog is one flat list of ~50 keys, which is the right shape for code
 * — every event is just a moment — but the wrong shape for someone looking at
 * the admin screens, where the question is almost always about one area:
 * "are the order mails going out", "is anything reaching agencies". This is
 * that grouping, and nothing else depends on it: it never gates a send.
 *
 * Derived from the key rather than declared per event on purpose. The keys are
 * already prefixed by area by convention (and have to be — the WhatsApp
 * template name is the key with underscores), so a separate per-event field
 * would be the same information written twice, with the chance to disagree.
 * `event-categories.spec.ts` asserts every catalog key lands somewhere real,
 * so a new event with an off-convention key fails in CI rather than quietly
 * dropping out of the filter.
 */
export const NOTIFICATION_EVENT_CATEGORIES = [
  'ORDER',
  'CREATOR',
  'BRAND',
  'AGENCY',
  'BROADCAST',
  'OTHER',
] as const;

export type NotificationEventCategory =
  (typeof NOTIFICATION_EVENT_CATEGORIES)[number];

/**
 * First match wins, so order matters: `broadcast-creators-listed` is a
 * broadcast, not a creator event, and `order-chat-message-for-creator` is an
 * order event. Both are named for who they reach, which is the recipient's
 * job to record — this says which part of the product they come from.
 */
const PREFIXES: ReadonlyArray<readonly [string, NotificationEventCategory]> = [
  ['broadcast-', 'BROADCAST'],
  ['order-', 'ORDER'],
  ['agency-', 'AGENCY'],
  ['brand-', 'BRAND'],
  ['creator-', 'CREATOR'],
];

/** Keys that predate the convention. Kept short by design. */
const EXPLICIT: Readonly<Record<string, NotificationEventCategory>> = {
  // A creator's Instagram token lapsing — a creator event, named for the
  // connection rather than the person.
  'social-connection-expired': 'CREATOR',
};

/**
 * The area an event key belongs to.
 *
 * Answers for any key, not only catalog ones, because the admin events table
 * also holds rows for events that have been removed from code and are shown
 * as deprecated. An unrecognised key is `OTHER` rather than an error: the
 * filter losing a row is better than the log refusing to load.
 */
export function eventCategory(key: string): NotificationEventCategory {
  const explicit = EXPLICIT[key];
  if (explicit) return explicit;

  for (const [prefix, category] of PREFIXES) {
    if (key.startsWith(prefix)) return category;
  }

  return 'OTHER';
}

/** Catalog keys in one area. Used by the spec; handy for scripts. */
export function eventKeysInCategory(
  category: NotificationEventCategory,
): string[] {
  return NOTIFICATION_EVENT_KEYS.filter(
    (key) => eventCategory(key) === category,
  );
}

/**
 * A standalone template's audience, as the same area the events use.
 *
 * `NotificationTemplateCategory` is the admin's own pick on a template that
 * is not wired to an event yet — it drives the variable palette. It names the
 * same four audiences, so it maps straight across; written out rather than
 * cast so that adding a member to either enum stops compiling here.
 */
const TEMPLATE_CATEGORY_AREA: Record<
  NotificationTemplateCategory,
  NotificationEventCategory
> = {
  CREATOR: 'CREATOR',
  BRAND: 'BRAND',
  AGENCY: 'AGENCY',
  ORDER: 'ORDER',
};

/**
 * The area a template belongs to.
 *
 * Three sources, strongest first, because no single one covers the list:
 *
 * - The event it is wired to. The strongest signal there is — this is the
 *   mail that event actually sends — and it is what makes a template named
 *   something else still sort with its event.
 * - The category an admin picked. Only standalone templates have one, and it
 *   is a deliberate choice, so it beats guessing from the name.
 * - The name. The bundled templates are named after their event key by
 *   convention, so this catches the ones whose link has not been made yet;
 *   without it most of the list would read as "other" on a fresh database.
 */
export function templateArea(template: {
  name: string;
  category?: NotificationTemplateCategory | null;
  events?: Array<{ key: string }>;
}): NotificationEventCategory {
  const linked = template.events?.[0]?.key;
  if (linked) return eventCategory(linked);
  if (template.category) return TEMPLATE_CATEGORY_AREA[template.category];
  return eventCategory(template.name);
}
