import { OrderCancellationReason } from '@prisma/client';

/**
 * The options the brand picks from when cancelling an order before the creator
 * accepts, and the sentence each one is stored and sent as.
 *
 * The label is not decoration. `cancellationReason` is read by the creator in
 * their cancellation email, by admins on the order, and as the description on
 * the brand's store-credit refund — so the option has to be a sentence that
 * stands on its own in all three, which is why the code is resolved to text
 * here rather than rendered per surface.
 *
 * Kept in the server so the stored text cannot drift from what the brand was
 * shown; the client reads the same list over the API instead of keeping its
 * own copy.
 */
export const ORDER_CANCELLATION_REASON_LABELS: Record<
  OrderCancellationReason,
  string
> = {
  PLACED_BY_MISTAKE: 'Placed this order by mistake',
  CAMPAIGN_POSTPONED: 'Campaign postponed',
  CREATOR_SLOW_TO_ACCEPT: 'Creator is taking too long to accept',
  CREATOR_NOT_THE_RIGHT_FIT: "Creator isn't the right fit for this brief",
  WRONG_ADD_ONS: 'Chose the wrong add-ons',
  OTHER: 'Other',
};

/** Dropdown order. Explicit, because object key order is not a contract. */
export const ORDER_CANCELLATION_REASONS: OrderCancellationReason[] = [
  OrderCancellationReason.PLACED_BY_MISTAKE,
  OrderCancellationReason.CAMPAIGN_POSTPONED,
  OrderCancellationReason.CREATOR_SLOW_TO_ACCEPT,
  OrderCancellationReason.CREATOR_NOT_THE_RIGHT_FIT,
  OrderCancellationReason.WRONG_ADD_ONS,
  OrderCancellationReason.OTHER,
];

/**
 * Whether picking this option still requires the brand to type something.
 *
 * Only "Other" does. The whole point of the dropdown is that the common cases
 * cost one click; demanding a sentence as well would leave us collecting the
 * same empty "n/a" notes the free-text box collected before.
 */
export function cancellationReasonRequiresNote(
  code: OrderCancellationReason,
): boolean {
  return code === OrderCancellationReason.OTHER;
}

/**
 * The sentence stored in `cancellationReason` and sent to the creator.
 *
 * "Other" resolves to the brand's own words alone — the literal word "Other"
 * tells a creator nothing, and it is the one option that always carries a
 * note. Every other option is its label, with the note appended when the
 * brand chose to add one.
 */
export function buildCancellationReasonText(
  code: OrderCancellationReason,
  note: string | null | undefined,
): string {
  const trimmed = note?.trim() ?? '';
  if (code === OrderCancellationReason.OTHER) return trimmed;
  const label = ORDER_CANCELLATION_REASON_LABELS[code];
  return trimmed ? `${label} — ${trimmed}` : label;
}
