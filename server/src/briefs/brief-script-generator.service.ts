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
 * Still a cheap, fast model, a tier up from the bio generator's flash-lite.
 *
 * Writing three distinct, non-generic scripts is a harder ask than a
 * two-sentence bio, and flash-lite showed it: the output read as filler and
 * it was the model that kept wrapping its reply in shapes the parser had to
 * be taught. Nowhere near frontier pricing, and the brand edits whatever
 * comes back. Override with OPENROUTER_SCRIPT_MODEL.
 */
const DEFAULT_MODEL = 'google/gemini-2.5-flash';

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

/**
 * A `HOOK:` label, however the model dressed it up.
 *
 * Bare in prose, quoted as a JSON key (`"HOOK":`), or bolded by a model that
 * decided to be helpful (`**HOOK:**`). Matching only the bare form is what
 * made a perfectly good reply read as unusable.
 */
const HOOK_LABEL = /HOOK["'*\s]*:/i;

/**
 * What the model writes between one script and the next.
 *
 * Plain text with a separator rather than a JSON array, because it streams:
 * a reader can tell where one script ends while the next is still arriving,
 * so the brand watches three cards fill in instead of a growing blob of
 * JSON punctuation. It is also markedly easier for a small model to get
 * right — every parse failure in production so far has been a model wrapping
 * its reply in a JSON shape nobody asked for.
 */
const SCRIPT_SEPARATOR = '---';

/**
 * A line that is nothing but dashes: the boundary between two scripts.
 *
 * Multiline and global so it works for both splitting and testing, and
 * tolerant of a model that writes four dashes instead of three.
 */
const SEPARATOR_LINE = /^[ \t]*-{3,}[ \t]*$/m;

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

VOICE
Write like the creator talking to their own phone camera, not like an ad agency. Contractions. Short sentences, varied in length — a three-word sentence straight after a long one is what makes writing sound spoken. Talk to one person as "you". Nobody should feel sold to until the last line.

EVERY SCRIPT HAS TO EARN THE NEXT SECOND
- Open on something that stops the scroll: a question the viewer would actually answer, a number that sounds wrong, a confession, a myth broken, or a before and after. NEVER open by naming the brand or announcing what the video is about.
- Every line should raise the question the next line answers. If a line could be deleted without anyone noticing, delete it.
- Be concrete. Figures, counts, timeframes and specifics from the brief persuade; adjectives do not. Where the brief gives a price, a number or a duration, say it out loud — an exact figure is the most persuasive thing you have, and repeating it once lands it.
- Say the obvious objection before the viewer does, in their words. ("And no, that is not a joining fee.")
- A short list of what they will NOT get beats the same claim made positively. ("No hidden charges. No haggling. No bloated packages.")
- Close by calling back to the hook, then the call to action. The last line should rhyme with the first in meaning, not in sound.

THE ${SCRIPT_COUNT} SCRIPTS MUST DIFFER IN ANGLE, NOT IN WORDING
Write one of each, in this order:
1. The problem — the cost, hassle or frustration the brief implies, then the turn.
2. The personal take — the creator's own experience, doubt, or the moment they were surprised.
3. The walk-through — how it actually works, concretely, step by step.
If two of them could be swapped line for line, you have failed.

NEVER WRITE
"Are you tired of", "Look no further", "Say goodbye to", "introducing", "game changer", "revolutionary", "next level", "in today's world", "we have got you covered", "the perfect solution", "unlock", "elevate", "dive in", "must have", "trust me". If a line could open an advert for any product in any category, rewrite it.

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

Write the ${SCRIPT_COUNT} scripts one after another as plain text, separated by a line containing only ${SCRIPT_SEPARATOR} and nothing else. No JSON, no numbering, no markdown, no commentary before the first script or after the last.`;

/** What the SSE endpoint sends, one per `data:` frame. */
export type ScriptStreamEvent =
  | { type: 'delta'; index: number; delta: string }
  | { type: 'done'; scripts: string[] };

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
    this.assertCanGenerate(input);
    const model = this.model();

    let raw: string;
    try {
      raw = await this.openRouter.chatComplete({
        model,
        system: SYSTEM_PROMPT,
        user: this.buildUserPrompt(input),
        // Three takes have to differ from each other, so this runs warmer than
        // the bio generator.
        temperature: 0.95,
        timeoutMs: this.timeout(),
        // Generous rather than tight. Three scripts at the longest duration
        // are ~720 words and the model's own preamble rides on top; hitting
        // the ceiling truncates the reply, which costs a whole generation to
        // save a fraction of a cent on a model this cheap.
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
      // Shape, never content: prompts and completions here carry the brand's
      // brief, which this server keeps out of its logs. Structure alone is
      // what tells you which container the model used, and that is the thing
      // that has actually gone wrong both times.
      this.logger.warn(
        `script generation: could not read the model's reply ` +
          `(${raw.length} chars, model=${model}, shape=${this.describeShape(raw)})`,
      );
      throw this.unavailable(
        'The AI wrote something unusable. Please try again.',
        'unreadable_reply',
      );
    }
    return scripts;
  }

  /**
   * Three scripts, streamed as the model writes them.
   *
   * Validation runs HERE rather than inside the generator, which does not
   * execute until the first `next()`. The controller needs a plain error it
   * can turn into a 400 or 503 BEFORE it commits to an event stream: once
   * SSE headers are out, a status code is no longer available and a failure
   * can only be reported as an event.
   */
  streamScripts(
    input: GenerateBriefScriptDto,
  ): AsyncGenerator<ScriptStreamEvent> {
    this.assertCanGenerate(input);
    return this.runStream(input, this.model());
  }

  private async *runStream(
    input: GenerateBriefScriptDto,
    model: string,
  ): AsyncGenerator<ScriptStreamEvent> {
    let full = '';
    // How much of each script the client already has, so only the new tail
    // goes over the wire.
    const sent: string[] = [];

    /**
     * Emits whatever is newly complete.
     *
     * Only text up to the last newline is considered settled: a separator
     * arriving as `--` then `-` would otherwise be shown as script text and
     * then have to be taken back.
     */
    const flush = function* (
      text: string,
      includeTail: boolean,
    ): Generator<ScriptStreamEvent> {
      const lastNewline = text.lastIndexOf('\n');
      const settled = includeTail
        ? text
        : lastNewline === -1
          ? ''
          : text.slice(0, lastNewline);
      if (!settled) return;

      const parts = settled.split(SEPARATOR_LINE).slice(0, SCRIPT_COUNT);
      for (let index = 0; index < parts.length; index += 1) {
        const part = parts[index].replace(/^\n+/, '');
        const already = sent[index] ?? '';
        if (part.length > already.length) {
          yield { type: 'delta', index, delta: part.slice(already.length) };
          sent[index] = part;
        }
      }
    };

    try {
      for await (const delta of this.openRouter.chatStream({
        model,
        system: SYSTEM_PROMPT,
        user: this.buildUserPrompt(input),
        temperature: 0.95,
        timeoutMs: this.timeout(),
        maxTokens: 4_000,
      })) {
        full += delta;
        yield* flush(full, false);
      }
      yield* flush(full, true);
    } catch (err) {
      if (err instanceof OpenRouterError) {
        this.logger.warn(
          `script stream failed: ${err.message} (reason=${err.reason}, model=${model})`,
        );
        throw this.unavailable(
          'The AI provider could not be reached. Please try again.',
          err.reason,
        );
      }
      throw err;
    }

    // The deltas are the model's raw text; these are the parsed, sanitised,
    // length-capped scripts. The client replaces what it showed with these,
    // so what it saves is exactly what the non-streaming endpoint would give.
    const scripts = this.parse(full);
    if (scripts.length === 0) {
      this.logger.warn(
        `script stream: could not read the model's reply ` +
          `(${full.length} chars, model=${model}, shape=${this.describeShape(full)})`,
      );
      throw this.unavailable(
        'The AI wrote something unusable. Please try again.',
        'unreadable_reply',
      );
    }
    yield { type: 'done', scripts };
  }

  /** Shared by both entry points, so they cannot drift on what they refuse. */
  private assertCanGenerate(input: GenerateBriefScriptDto): void {
    if (!this.openRouter.isConfigured()) {
      throw this.unavailable(
        'AI script generation is not available right now.',
        'not_configured',
      );
    }
    const name = input.productName?.trim() ?? '';
    const description = input.productDescription?.trim() ?? '';
    if (!name && !description) {
      throw new BadRequestException(
        'Add a name or description first so the script has something to work from.',
      );
    }
  }

  private model(): string {
    return this.config.get<string>('OPENROUTER_SCRIPT_MODEL', DEFAULT_MODEL);
  }

  private timeout(): number {
    return Number(
      this.config.get(
        'OPENROUTER_SCRIPT_TIMEOUT_MS',
        DEFAULT_SCRIPT_TIMEOUT_MS,
      ),
    );
  }

  /**
   * A one-line, content-free description of what came back.
   *
   * Says which container the model used — a bare array, an object wrapper,
   * entries that are objects rather than strings — without putting a word of
   * the brief or the script in the log. That is exactly what was missing
   * while this endpoint was failing in production.
   */
  private describeShape(raw: string): string {
    const trimmed = raw
      .trim()
      .replace(/^```(?:json)?/i, '')
      .trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return `not-json, starts-with=${JSON.stringify(trimmed.slice(0, 12))}, has-hook-label=${HOOK_LABEL.test(trimmed)}`;
    }
    if (Array.isArray(parsed)) {
      return `array(${parsed.length}) of ${[
        ...new Set(parsed.map((entry) => typeof entry)),
      ].join('|')}`;
    }
    if (parsed && typeof parsed === 'object') {
      return `object{${Object.keys(parsed).slice(0, 5).join(',')}}`;
    }
    return typeof parsed;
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
      `Write the ${SCRIPT_COUNT} scripts now, separated by ${SCRIPT_SEPARATOR}.`,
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

    // The asked-for format now, so it is tried first.
    const separated = this.parseAsSeparated(unfenced);
    if (separated.length > 0) return separated;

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
      const scripts = this.asList(parsed)
        .map((entry) => this.asScriptText(entry))
        .filter((entry) => entry.length > 0)
        .slice(0, SCRIPT_COUNT);

      if (scripts.length > 0) return scripts;
    }

    return this.parseAsPlainText(unfenced);
  }

  /**
   * Scripts split on their separator line.
   *
   * The format the prompt asks for, and the one streaming relies on. A line
   * of nothing but dashes is the boundary; anything else is script text.
   */
  private parseAsSeparated(raw: string): string[] {
    if (!SEPARATOR_LINE.test(raw)) return [];
    return raw
      .split(SEPARATOR_LINE)
      .map((chunk) => this.sanitize(chunk))
      .filter((chunk) => chunk.length > 0)
      .slice(0, SCRIPT_COUNT);
  }

  /**
   * The array of scripts, out of whatever container it arrived in.
   *
   * A bare array is what the prompt asks for; a model that wraps it in
   * `{ "scripts": [...] }` has still done the work, so the wrapper is opened
   * rather than treated as a failure.
   */
  private asList(parsed: unknown): unknown[] {
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      const nested = Object.values(parsed).find((value) =>
        Array.isArray(value),
      );
      if (Array.isArray(nested)) return nested;
    }
    return [];
  }

  /**
   * One array entry as script text.
   *
   * The prompt asks for strings, but it also dictates a HOOK/BODY/CTA shape,
   * and a model told both things will sometimes return the shape as fields —
   * `{ "HOOK": "...", "BODY": "...", "CTA": "..." }`. That is the script,
   * correctly written, in a container we did not ask for, so it is rebuilt
   * into the labelled text the brand expects rather than discarded.
   */
  private asScriptText(entry: unknown): string {
    if (typeof entry === 'string') return this.sanitize(entry);
    if (!entry || typeof entry !== 'object') return '';

    const record = entry as Record<string, unknown>;
    const lines: string[] = [];
    for (const [label, keys] of [
      ['HOOK', ['hook', 'opening']],
      ['BODY', ['body', 'script', 'middle', 'lines']],
      ['CTA', ['cta', 'call_to_action', 'calltoaction', 'closing']],
    ] as const) {
      const value = this.pick(record, keys);
      if (value) lines.push(`${label}: ${value}`);
    }
    if (lines.length > 0) return this.sanitize(lines.join('\n'));

    // An object shape we do not recognise, but whose text is still the
    // script. Better a readable run of its lines than nothing at all.
    return this.sanitize(
      Object.values(record)
        .map((value) => this.flatten(value))
        .filter(Boolean)
        .join('\n'),
    );
  }

  /** First of `keys` present on the record, whatever case the model used. */
  private pick(
    record: Record<string, unknown>,
    keys: readonly string[],
  ): string {
    for (const [key, value] of Object.entries(record)) {
      const normalised = key.toLowerCase().replace(/[\s_-]/g, '');
      if (keys.includes(normalised)) {
        const text = this.flatten(value);
        if (text) return text;
      }
    }
    return '';
  }

  /** A field's text, whether the model wrote one line or a list of them. */
  private flatten(value: unknown): string {
    if (typeof value === 'string') return value.trim();
    if (Array.isArray(value)) {
      return value
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean)
        .join('\n');
    }
    return '';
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
      .split(/\n(?=[\s"'*,{[-]*HOOK["'*\s]*:)/i)
      .map((chunk) => this.sanitize(this.unquote(chunk)))
      .filter((chunk) => HOOK_LABEL.test(chunk));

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
