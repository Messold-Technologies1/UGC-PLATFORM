/** Which link fills a dynamic WhatsApp URL button. */
export type WhatsAppButtonSource = 'action' | 'creator';

export type WhatsAppButtonConfig = {
  /** 0-based button position in the approved Meta template. */
  index: number;
  source: WhatsAppButtonSource;
};

/**
 * Parse the event's `whatsappButtons` JSON (admin-owned, validated on write but
 * re-checked here) into a safe config. Anything malformed is dropped rather than
 * risking a bad send payload — a parameter at the wrong index is a hard reject.
 */
export function parseWhatsAppButtons(value: unknown): WhatsAppButtonConfig[] {
  if (!Array.isArray(value)) return [];
  const out: WhatsAppButtonConfig[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const index = (entry as { index?: unknown }).index;
    const source = (entry as { source?: unknown }).source;
    if (
      typeof index === 'number' &&
      Number.isInteger(index) &&
      index >= 0 &&
      (source === 'action' || source === 'creator')
    ) {
      out.push({ index, source });
    }
  }
  return out;
}
