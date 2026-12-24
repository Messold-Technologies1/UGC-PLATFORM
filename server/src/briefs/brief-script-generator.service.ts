import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BriefContentType,
  BriefDurationBucket,
  BriefShootLocationKind,
  BriefToneStyle,
} from '@prisma/client';
import { OpenRouterClient, OpenRouterError } from '../ai/openrouter.client';
import type { GenerateBriefScriptDto } from './dto/generate-brief-script.dto';

/**
 * Cheap and fast by default, and the same model the bio generator uses. A
 * script is a short piece of plain copy from a filled-in brief — the brand
 * edits whatever comes back — so there is nothing here that pays for a
 * frontier model. Override with OPENROUTER_SCRIPT_MODEL.
 */
const DEFAULT_MODEL = 'google/gemini-2.5-flash-lite';

/** How many takes the brand gets to choose between. */
const SCRIPT_COUNT = 3;

/**
 * How long to wait for three scripts, overriding the shared
 * OPENROUTER_TIMEOUT_MS.
 *
 * That setting is one number for every AI feature, and it is sized for the
 * short ones: a 300-token bio answers in a couple of seconds. Three scripts
 * are an order of magnitude more output and take correspondingly longer, so
 * on the shared budget they can time out on every single attempt while bios
 * keep working and hide it. Tune with OPENROUTER_SCRIPT_TIMEOUT_MS.
 */
const DEFAULT_SCRIPT_TIMEOUT_MS = 60_000;

/** Matches the form's own cap on the script field, so a pick always saves. */
const SCRIPT_HARD_MAX = 10_000;

/**
 * Length guidance per duration bucket, at roughly 2.5 spoken words a second
 * with a little headroom. Given as words because models hold a word budget far
 * better than a stopwatch.
 */
const DURATION_GUIDE: Record<BriefDurationBucket, string> = {
  SEC_0_15: 'about 15 seconds — 30 to 40 words of spoken lines',
  SEC_15_30: '15 to 30 seconds — 50 to 70 words of spoken lines',
  SEC_30_45: '30 to 45 seconds — 80 to 110 words of spoken lines',
  SEC_45_60: '45 to 60 seconds — 110 to 150 words of spoken lines',
  SEC_60_100: '60 to 100 seconds — 160 to 240 words of spoken lines',
  // The field is optional and defaults to NOT_SURE, so most briefs arrive
  // here. A concrete target beats asking the model to pick a length.
  NOT_SURE: 'about 30 seconds — 50 to 70 words of spoken lines',
};

const CONTENT_TYPE_LABEL: Record<BriefContentType, string> = {
  TALKING_VIDEO: 'talking to camera',
  PRODUCT_DEMO: 'product demo',
  TESTIMONIAL: 'testimonial / review',
  AESTHETIC_REEL: 'aesthetic reel',
  UGC_AD: 'UGC ad',
  CREATOR_DECIDES: "creator's choice",
};

const TONE_LABEL: Record<BriefToneStyle, string> = {
  FUNNY: 'funny',
  EMOTIONAL: 'emotional',
  PREMIUM: 'premium',
  CASUAL: 'casual',
  TRENDY: 'trendy',
  CREATOR_DECIDES: "creator's choice",
};

const SHOOT_LOCATION_LABEL: Record<BriefShootLocationKind, string> = {
  CREATOR_OWN_SETUP: 'the creator’s own home setup',
  OUTDOOR_PUBLIC_LOCATION: 'an outdoor or public location',
  BRAND_SELECTED_LOCATION: 'a location the brand picked',
  CREATOR_DECIDES: 'wherever the creator chooses',
};

const SYSTEM_PROMPT = `You write short video scripts for creators on a UGC (user-generated content) marketplace. A brand has filled in a brief and wants scripts a real creator can film from.

Write like the creator talking to their phone camera, not like an ad agency. Plain spoken language, contractions, the rhythm of someone actually speaking. A person watching should not feel they are being sold to until the last line.

Return exactly ${SCRIPT_COUNT} scripts. They must be genuinely DIFFERENT takes on the brief — a different hook, a different angle, a different reason to care — not one script reworded three times. If two of them could be swapped line for line, you have failed.

Format EVERY script exactly like this, with these three labels and nothing else:

HOOK: <one line that stops the scroll>
BODY: <the middle, as spoken lines; use new lines for separate beats>
CTA: <the closing line>

Rules:
- Honour the requested length. Count only the spoken words.
- Use ONLY what the brief gives you. Never invent a price, a discount, a statistic, a clinical claim, an ingredient, an award or a testimonial.
- Never promise a result the brief does not state.
- Write the spoken words, not camera directions. No shot lists, no "[cut to]", no timestamps, no scene numbers.
- No emojis, no hashtags, no @handles, no URLs.
- Do not name a competitor.
- The brand's do's and don'ts override every other instruction here.

Return ONLY a JSON array of exactly ${SCRIPT_COUNT} strings, each one a whole script. No markdown fence, no commentary, no keys.`;

/**
 * Turns a half-filled brief into three script options via OpenRouter.
 *
 * Nothing is persisted: the brand presses Generate mid-form, picks one, and it
 * saves with the brief as ordinary script text. So this reads the form's live
 * state and hands back strings — it has no idea whether the brief is ever
 * saved, which is what keeps it usable from the create page and the edit page
 * alike.
 */
@Injectable()
export class BriefScriptGeneratorService {
  private readonly logger = new Logger(BriefScriptGeneratorService.name);

  constructor(
    private readonly openRouter: OpenRouterClient,
    private readonly config: ConfigService,
  ) {}

  async generateScripts(input: GenerateBriefScriptDto): Promise<string[]> {
    if (!this.openRouter.isConfigured()) {
      throw this.unavailable(
        'AI script generation is not available right now.',
        'not_configured',
      );
    }

    const name = input.productName?.trim() ?? '';
    const description = input.productDescription?.trim() ?? '';
    if (!name && !description) {
      // The form requires both, but Generate is pressed mid-form. Without
      // either there is nothing to write about and the model would invent a
      // product, which is the one failure the brand cannot spot at a glance.
      throw new BadRequestException(
        'Add a name or description first so the script has something to work from.',
      );
    }

    const model = this.config.get<string>(
      'OPENROUTER_SCRIPT_MODEL',
      DEFAULT_MODEL,
    );

    let raw: string;
    try {
      raw = await this.openRouter.chatComplete({
        model,
        system: SYSTEM_PROMPT,
        user: this.buildUserPrompt(input),
        // Three takes have to differ from each other, so this runs warmer than
        // the bio generator.
        temperature: 0.95,
        timeoutMs: Number(
          this.config.get(
            'OPENROUTER_SCRIPT_TIMEOUT_MS',
            DEFAULT_SCRIPT_TIMEOUT_MS,
          ),
        ),
        // Generous rather than tight. Three scripts at the longest duration
        // are ~720 words, and JSON escaping and the model's own preamble ride
        // on top; hitting the ceiling truncates the reply mid-array, which
        // costs a whole generation to save a fraction of a cent on a model
        // this cheap.
        maxTokens: 4_000,
      });
    } catch (err) {
      if (err instanceof OpenRouterError) {
        this.logger.warn(
          `script generation failed: ${err.message} (reason=${err.reason}, model=${model})`,
        );
        throw this.unavailable(
          'The AI provider could not be reached. Please try again.',
          err.reason,
        );
      }
      throw err;
    }

    const scripts = this.parse(raw);
    if (scripts.length === 0) {
      // Length only, no content: prompts and completions here carry the
      // brand's brief, which this server keeps out of its logs.
      this.logger.warn(
        `script generation: could not read the model's reply (${raw.length} chars, model=${model})`,
      );
      throw this.unavailable(
        'The AI wrote something unusable. Please try again.',
        'unreadable_reply',
      );
    }
    return scripts;
  }

  /**
   * A 503 that says what went wrong as well as what to do about it.
   *
   * The brand reads `message`; `reason` is a fixed, low-cardinality code for
   * whoever is looking into it — a dead key, an exhausted account and a model
   * writing nonsense are three different problems behind one friendly
   * sentence, and the access log records only the status. It carries no brief
   * content and nothing secret, just the classification.
   */
  private unavailable(message: string, reason: string) {
    return new ServiceUnavailableException({
      statusCode: 503,
      error: 'Service Unavailable',
      message,
      reason,
    });
  }

  private buildUserPrompt(input: GenerateBriefScriptDto): string {
    const isProduct = input.isProduct ?? true;
    const noun = isProduct ? 'Product' : 'Service';
    const lines: string[] = [];

    const push = (label: string, value?: string | null) => {
      const trimmed = value?.trim();
      if (trimmed) lines.push(`${label}: ${trimmed}`);
    };

    push('Brand', input.brandName);
    push('Industry', input.industry);
    push(`${noun} name`, input.productName);
    push(`${noun} description`, input.productDescription);

    const contentTypes = this.labels(input.contentType, CONTENT_TYPE_LABEL);
    if (contentTypes.length) push('Video format', contentTypes.join(', '));

    const tones = this.labels(input.toneStyle, TONE_LABEL);
    if (tones.length) push('Tone', tones.join(', '));

    push('Length', DURATION_GUIDE[input.durationBucket ?? 'NOT_SURE']);

    if (input.shootLocationKind) {
      push('Filmed at', SHOOT_LOCATION_LABEL[input.shootLocationKind]);
    }

    push('Must cover', input.keyNoteToInclude);
    push('Close with', input.ctaNote);
    push("Do's and don'ts (these override everything)", input.finalNotes);

    // Only present when the brief is written against an order, so the script
    // can sound like the creator who will actually film it.
    push('Creator’s niche', input.creatorNiche);
    const language = this.cleanList(input.creatorLanguages)[0];
    if (language) {
      push(
        'Language',
        `write the spoken lines in ${language}, the way a creator actually speaks it`,
      );
    }

    lines.push('');
    lines.push(
      `Write the ${SCRIPT_COUNT} scripts now. Return only the JSON array.`,
    );
    return lines.join('\n');
  }

  /**
   * Pull the scripts out of whatever the model returned.
   *
   * Asked for a bare JSON array, models still wrap it in a ```json fence often
   * enough that failing on it would be a self-inflicted outage. So: strip a
   * fence, parse, and if that still fails take the outermost [...] in the
   * text. Anything that is not a non-empty string is dropped rather than shown.
   */
  private parse(raw: string): string[] {
    const unfenced = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();

    const candidates = [unfenced];
    const firstBracket = unfenced.indexOf('[');
    const lastBracket = unfenced.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      candidates.push(unfenced.slice(firstBracket, lastBracket + 1));
    }

    for (const candidate of candidates) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(candidate);
      } catch {
        continue;
      }
      if (!Array.isArray(parsed)) continue;

      const scripts = parsed
        .map((entry) => (typeof entry === 'string' ? this.sanitize(entry) : ''))
        .filter((entry) => entry.length > 0)
        .slice(0, SCRIPT_COUNT);

      if (scripts.length > 0) return scripts;
    }

    return this.parseAsPlainText(unfenced);
  }

  /**
   * Last resort: read the scripts straight out of prose.
   *
   * A JSON array is what the prompt asks for, but a small model will
   * sometimes just write the three scripts out — and a reply that is exactly
   * what was wanted, in the wrong wrapper, should not read to the brand as
   * "the AI is down". The prompt fixes the shape of each script, so its HOOK:
   * line is a reliable place to cut.
   *
   * Also covers a reply truncated mid-JSON by the token ceiling, where the
   * scripts before the cut are perfectly usable.
   */
  private parseAsPlainText(raw: string): string[] {
    const withoutJsonPunctuation = raw
      .replace(/^\s*\[/, '')
      .replace(/\]\s*$/, '');

    // Split before each HOOK:, keeping it, and drop whatever preamble came
    // before the first one.
    const chunks = withoutJsonPunctuation
      .split(/\n(?=\s*HOOK\s*:)/i)
      .map((chunk) => this.sanitize(this.unquote(chunk)))
      .filter((chunk) => /HOOK\s*:/i.test(chunk));

    return chunks.slice(0, SCRIPT_COUNT);
  }

  /** Strips the quoting and trailing comma a half-parsed JSON string leaves. */
  private unquote(chunk: string): string {
    return chunk
      .trim()
      .replace(/,\s*$/, '')
      .replace(/^"/, '')
      .replace(/"$/, '')
      .replace(/\\n/g, '\n')
      .replace(/\\"/g, '"');
  }

  /**
   * The rules the prompt states, enforced over what came back: no links,
   * handles, hashtags or emojis, and never longer than the field can hold.
   */
  private sanitize(text: string): string {
    const out = text
      .trim()
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\bwww\.\S+/gi, '')
      .replace(/(^|\s)[@#][\w.]+/g, '$1')
      // Variation selectors on their own pass: inside the class below they
      // combine with the range before them and it stops meaning what it reads as.
      .replace(/\u{FE0F}/gu, '')
      .replace(
        /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu,
        '',
      )
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return out.length > SCRIPT_HARD_MAX
      ? out.slice(0, SCRIPT_HARD_MAX).trim()
      : out;
  }

  private labels<T extends string>(
    values: T[] | undefined,
    lookup: Record<T, string>,
  ): string[] {
    if (!Array.isArray(values)) return [];
    const picked = values.filter((v) => v !== 'CREATOR_DECIDES');
    // All "creator decides" is a real answer — say so rather than sending
    // nothing, which reads to the model as a field the brand skipped.
    const source = picked.length > 0 ? picked : values;
    return this.cleanList(source.map((value) => lookup[value]));
  }

  private cleanList(values?: Array<string | undefined>): string[] {
    // Absent is the normal case for the optional fields, not an error.
    if (!Array.isArray(values)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const value of values) {
      const trimmed = typeof value === 'string' ? value.trim() : '';
      if (trimmed && !seen.has(trimmed.toLowerCase())) {
        seen.add(trimmed.toLowerCase());
        out.push(trimmed);
      }
    }
    return out;
  }
}
