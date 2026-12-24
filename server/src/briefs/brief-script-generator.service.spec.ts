import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { OpenRouterError } from '../ai/openrouter.client';
import type {
  ChatCompletionParams,
  OpenRouterClient,
} from '../ai/openrouter.client';
import { BriefScriptGeneratorService } from './brief-script-generator.service';
import type { ScriptStreamEvent } from './brief-script-generator.service';
import type { GenerateBriefScriptDto } from './dto/generate-brief-script.dto';

/** The minimum a brief needs before the service will write anything. */
const BRIEF: GenerateBriefScriptDto = {
  productName: 'Vitamin C Face Serum',
  productDescription: 'Brightens skin and fades dark spots.',
};

function build(reply: string | Error, config: Record<string, string> = {}) {
  // Recorded by hand rather than read back off jest's `mock.calls`, which is
  // loosely typed enough that every assertion on it reads as `any`.
  const calls: ChatCompletionParams[] = [];
  const chatComplete = jest.fn((params: ChatCompletionParams) => {
    calls.push(params);
    return reply instanceof Error
      ? Promise.reject(reply)
      : Promise.resolve(reply);
  });
  // Streams the same reply in small pieces, so a test sees the chunking the
  // real model produces rather than one tidy delivery.
  const chatStream = jest.fn((params: ChatCompletionParams) => {
    calls.push(params);

    return (async function* () {
      if (reply instanceof Error) throw reply;
      for (let at = 0; at < reply.length; at += 7) {
        // Yield to the event loop between chunks, as a real socket would, so
        // the service sees deltas arriving separately rather than all at once.
        await Promise.resolve();
        yield reply.slice(at, at + 7);
      }
    })();
  });
  const openRouter = {
    isConfigured: () => true,
    chatComplete,
    chatStream,
  } as unknown as OpenRouterClient;
  const configService = {
    get: (key: string, fallback?: string) => config[key] ?? fallback,
  } as unknown as ConfigService;

  return {
    service: new BriefScriptGeneratorService(openRouter, configService),
    chatComplete,
    chatStream,
    calls,
  };
}

/** The prompt the service actually sent, for asserting on its content. */
function promptOf(calls: ChatCompletionParams[]): string {
  return calls[0].user;
}

describe('BriefScriptGeneratorService', () => {
  const threeScripts = JSON.stringify([
    'HOOK: One\nBODY: ...\nCTA: Buy',
    'HOOK: Two\nBODY: ...\nCTA: Buy',
    'HOOK: Three\nBODY: ...\nCTA: Buy',
  ]);

  it('returns the three scripts the model wrote', async () => {
    const { service } = build(threeScripts);
    await expect(service.generateScripts(BRIEF)).resolves.toHaveLength(3);
  });

  it('refuses when AI is not configured, rather than calling the network', async () => {
    const chatComplete = jest.fn();
    const service = new BriefScriptGeneratorService(
      {
        isConfigured: () => false,
        chatComplete,
      } as unknown as OpenRouterClient,
      { get: (_k: string, f?: string) => f } as unknown as ConfigService,
    );

    await expect(service.generateScripts(BRIEF)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(chatComplete).not.toHaveBeenCalled();
  });

  it('refuses a brief with nothing to write about', async () => {
    // Generate is pressed mid-form, before the form's own validation. With no
    // name and no description the model would invent a product, which is the
    // one failure a brand cannot spot at a glance.
    const { service, chatComplete } = build(threeScripts);

    await expect(
      service.generateScripts({ brandName: 'GlowUp', toneStyle: ['FUNNY'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(chatComplete).not.toHaveBeenCalled();
  });

  it('writes from a description alone, with no name yet', async () => {
    const { service } = build(threeScripts);
    await expect(
      service.generateScripts({ productDescription: 'A serum.' }),
    ).resolves.toHaveLength(3);
  });

  it('turns an upstream failure into a retryable 503', async () => {
    const { service } = build(new OpenRouterError('OpenRouter responded 429'));
    await expect(service.generateScripts(BRIEF)).rejects.toThrow(
      /provider could not be reached/i,
    );
  });

  describe('the reason code on a 503', () => {
    // The access log records only the status, so without these an exhausted
    // account, a dead key and a model writing nonsense are one indistinguishable
    // failure to whoever has to fix it.
    const reasonOf = async (service: BriefScriptGeneratorService) => {
      try {
        await service.generateScripts(BRIEF);
      } catch (err) {
        return (
          (err as ServiceUnavailableException).getResponse() as {
            reason?: string;
          }
        ).reason;
      }
      return 'did not throw';
    };

    it('passes the upstream HTTP status through', async () => {
      const { service } = build(new OpenRouterError('resp 402', 'http_402'));
      await expect(reasonOf(service)).resolves.toBe('http_402');
    });

    it('names a timeout as a timeout', async () => {
      const { service } = build(new OpenRouterError('timed out', 'timeout'));
      await expect(reasonOf(service)).resolves.toBe('timeout');
    });

    it("marks an unreadable reply as the model's fault, not the network's", async () => {
      const { service } = build('I cannot help with that.');
      await expect(reasonOf(service)).resolves.toBe('unreadable_reply');
    });

    it('marks a missing key as configuration', async () => {
      const service = new BriefScriptGeneratorService(
        {
          isConfigured: () => false,
          chatComplete: jest.fn(),
        } as unknown as OpenRouterClient,
        { get: (_k: string, f?: string) => f } as unknown as ConfigService,
      );
      await expect(reasonOf(service)).resolves.toBe('not_configured');
    });
  });

  it('says plainly which of the two failures happened', async () => {
    // Both are 503s a brand is told to retry, but "the provider is down" and
    // "the model wrote nonsense" need different people to look at them, and
    // one identical message for both hides that.
    const unreadable = build('I cannot help with that.');
    await expect(unreadable.service.generateScripts(BRIEF)).rejects.toThrow(
      /wrote something unusable/i,
    );
  });

  describe('parsing what the model returned', () => {
    it('unwraps a markdown fence', async () => {
      // Asked for a bare array, models fence it often enough that failing on
      // it would be a self-inflicted outage.
      const { service } = build('```json\n' + threeScripts + '\n```');
      await expect(service.generateScripts(BRIEF)).resolves.toHaveLength(3);
    });

    it('finds the array inside surrounding commentary', async () => {
      const { service } = build(
        `Sure! Here are three scripts:\n${threeScripts}\nHope these help.`,
      );
      await expect(service.generateScripts(BRIEF)).resolves.toHaveLength(3);
    });

    it('drops entries that are not usable strings', async () => {
      const { service } = build(
        JSON.stringify(['HOOK: One', '', null, 42, 'HOOK: Two']),
      );
      await expect(service.generateScripts(BRIEF)).resolves.toEqual([
        'HOOK: One',
        'HOOK: Two',
      ]);
    });

    it('never hands back more than three', async () => {
      const { service } = build(
        JSON.stringify(['a', 'b', 'c', 'd', 'e'].map((s) => `HOOK: ${s}`)),
      );
      await expect(service.generateScripts(BRIEF)).resolves.toHaveLength(3);
    });

    it('fails loudly when nothing usable came back', async () => {
      // Better a "try again" than one blank card in a chooser of three.
      const { service } = build('I cannot help with that.');
      await expect(service.generateScripts(BRIEF)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });
  });

  describe('when the model returns the right scripts in the wrong container', () => {
    // What actually broke this in production. The prompt dictates a
    // HOOK/BODY/CTA shape AND asks for an array of strings, and a small model
    // told both things merges them into an array of keyed objects. Those are
    // finished, correct scripts — rejecting them read to the brand as "the AI
    // wrote something unusable".
    it('rebuilds entries that are hook/body/cta objects', async () => {
      const { service } = build(
        JSON.stringify([
          { HOOK: 'One', BODY: 'First body.', CTA: 'Buy' },
          { HOOK: 'Two', BODY: 'Second body.', CTA: 'Buy' },
          { HOOK: 'Three', BODY: 'Third body.', CTA: 'Buy' },
        ]),
      );
      const scripts = await service.generateScripts(BRIEF);

      expect(scripts).toHaveLength(3);
      expect(scripts[0]).toBe('HOOK: One\nBODY: First body.\nCTA: Buy');
    });

    it('does not care how the model cased or spaced its keys', async () => {
      const { service } = build(
        JSON.stringify([
          { hook: 'One', body: 'B.', call_to_action: 'Buy' },
          { Hook: 'Two', Body: 'B.', 'Call To Action': 'Buy' },
        ]),
      );
      const scripts = await service.generateScripts(BRIEF);

      expect(scripts[0]).toContain('CTA: Buy');
      expect(scripts[1]).toContain('HOOK: Two');
    });

    it('joins a body the model wrote as a list of lines', async () => {
      const { service } = build(
        JSON.stringify([
          { hook: 'One', body: ['Line one.', 'Line two.'], cta: 'Buy' },
        ]),
      );
      const [script] = await service.generateScripts(BRIEF);

      expect(script).toContain('BODY: Line one.\nLine two.');
    });

    it('opens a wrapper object the prompt never asked for', async () => {
      const { service } = build(
        JSON.stringify({ scripts: ['HOOK: One', 'HOOK: Two'] }),
      );
      await expect(service.generateScripts(BRIEF)).resolves.toHaveLength(2);
    });

    it('still reads an object shape it does not recognise', async () => {
      // Better a readable run of its text than a 503 over a key name.
      const { service } = build(
        JSON.stringify([{ opening_line: 'One', middle_part: 'Two' }]),
      );
      const [script] = await service.generateScripts(BRIEF);

      expect(script).toContain('One');
      expect(script).toContain('Two');
    });

    it('reads a quoted HOOK label out of unparseable JSON', async () => {
      // The prose fallback used to miss this: `"HOOK":` has a quote between
      // the word and the colon.
      const { service } = build(
        '[\n  {"HOOK": "One", "BODY": "First."},\n  {"HOOK": "Two", "BO',
      );
      const scripts = await service.generateScripts(BRIEF);

      expect(scripts.length).toBeGreaterThanOrEqual(1);
      expect(scripts[0]).toContain('One');
    });
  });

  describe('when the model ignores the JSON instruction', () => {
    // A small model sometimes just writes the scripts out. That reply is
    // exactly what was wanted in the wrong wrapper, and it should not reach
    // the brand as "the AI is down".
    const prose = [
      'Here are three scripts for you:',
      '',
      'HOOK: One\nBODY: First body.\nCTA: Buy',
      '',
      'HOOK: Two\nBODY: Second body.\nCTA: Buy',
      '',
      'HOOK: Three\nBODY: Third body.\nCTA: Buy',
    ].join('\n');

    it('reads the scripts straight out of prose', async () => {
      const { service } = build(prose);
      const scripts = await service.generateScripts(BRIEF);

      expect(scripts).toHaveLength(3);
      expect(scripts[0]).toContain('HOOK: One');
      expect(scripts[2]).toContain('HOOK: Three');
    });

    it('drops the preamble before the first script', async () => {
      const { service } = build(prose);
      const [first] = await service.generateScripts(BRIEF);
      expect(first).not.toContain('Here are three scripts');
    });

    it('salvages a reply the token ceiling cut off mid-JSON', async () => {
      // finish_reason "length" leaves unparseable JSON whose first entries
      // are perfectly good scripts.
      const truncated =
        '[\n  "HOOK: One\\nBODY: First.\\nCTA: Buy",\n  "HOOK: Two\\nBODY: Sec';
      const { service } = build(truncated);
      const scripts = await service.generateScripts(BRIEF);

      expect(scripts.length).toBeGreaterThanOrEqual(1);
      expect(scripts[0]).toContain('HOOK: One');
      // The escapes a half-parsed JSON string leaves behind are cleaned up.
      expect(scripts[0]).not.toContain('\\n');
      expect(scripts[0]).toContain('\nBODY: First.');
    });

    it('still refuses a reply with no scripts in it at all', async () => {
      const { service } = build('Sorry, I am unable to help with that.');
      await expect(service.generateScripts(BRIEF)).rejects.toThrow(
        /wrote something unusable/i,
      );
    });
  });

  describe('sanitising', () => {
    it('strips links, handles and hashtags the prompt already banned', async () => {
      const { service } = build(
        JSON.stringify([
          'HOOK: Try it at https://example.com now @glowup #skincare',
        ]),
      );
      const [script] = await service.generateScripts(BRIEF);

      expect(script).not.toMatch(/https?:\/\//);
      expect(script).not.toContain('@glowup');
      expect(script).not.toContain('#skincare');
    });

    it('clamps a script to what the brief field can hold', async () => {
      // The form caps the script at 10,000 characters, so anything longer
      // would generate fine and then refuse to save.
      const { service } = build(JSON.stringify(['x'.repeat(12_000)]));
      const [script] = await service.generateScripts(BRIEF);
      expect(script.length).toBeLessThanOrEqual(10_000);
    });
  });

  describe('the prompt it builds', () => {
    it('gives a concrete length even when the brand did not pick one', async () => {
      // durationBucket is optional and defaults to NOT_SURE, so most briefs
      // arrive without it; "creator decides" is no use as a word budget.
      const { service, calls } = build(threeScripts);
      await service.generateScripts(BRIEF);

      expect(promptOf(calls)).toMatch(/Length: about 30 seconds/);
    });

    it('passes the chosen length through', async () => {
      const { service, calls } = build(threeScripts);
      await service.generateScripts({ ...BRIEF, durationBucket: 'SEC_0_15' });

      expect(promptOf(calls)).toMatch(/Length: about 15 seconds/);
    });

    it('names the real choices and drops "creator decides" beside them', async () => {
      const { service, calls } = build(threeScripts);
      await service.generateScripts({
        ...BRIEF,
        toneStyle: ['FUNNY', 'CREATOR_DECIDES'],
      });

      expect(promptOf(calls)).toContain('Tone: funny');
    });

    it('keeps "creator decides" when it is the only answer', async () => {
      // An empty line reads to the model as a field the brand skipped, which
      // is a different thing from the brand leaving it open on purpose.
      const { service, calls } = build(threeScripts);
      await service.generateScripts({
        ...BRIEF,
        toneStyle: ['CREATOR_DECIDES'],
      });

      expect(promptOf(calls)).toContain("Tone: creator's choice");
    });

    it('calls it a service when the brief is not for a product', async () => {
      const { service, calls } = build(threeScripts);
      await service.generateScripts({ ...BRIEF, isProduct: false });

      const prompt = promptOf(calls);
      expect(prompt).toContain('Service name:');
      expect(prompt).not.toContain('Product name:');
    });

    it("writes in the creator's first language when one is known", async () => {
      const { service, calls } = build(threeScripts);
      await service.generateScripts({
        ...BRIEF,
        creatorLanguages: ['Hindi', 'English'],
      });

      expect(promptOf(calls)).toMatch(/Language: write .* in Hindi/);
    });

    it('says nothing about a creator on a library brief', async () => {
      // No order yet, so there is no creator to sound like.
      const { service, calls } = build(threeScripts);
      await service.generateScripts(BRIEF);

      const prompt = promptOf(calls);
      expect(prompt).not.toContain('Language:');
      expect(prompt).not.toContain('niche');
    });

    it("marks the brand's do's and don'ts as overriding", async () => {
      const { service, calls } = build(threeScripts);
      await service.generateScripts({
        ...BRIEF,
        finalNotes: 'Avoid medical claims.',
      });

      expect(promptOf(calls)).toContain(
        "Do's and don'ts (these override everything): Avoid medical claims.",
      );
    });
  });

  describe('the system prompt', () => {
    // The complaint that prompted this was "it generates very basic scripts".
    // Craft instructions are the whole difference between a usable script and
    // filler, and they are the easiest thing to lose in a later edit of a
    // long template literal — so the load-bearing ones are pinned.
    const systemOf = async () => {
      const { service, calls } = build(threeScripts);
      await service.generateScripts(BRIEF);
      return calls[0].system;
    };

    it('assigns the three scripts different angles, not different wording', async () => {
      // Without this the model writes one idea three ways, which is what
      // makes a chooser of three pointless.
      const system = await systemOf();
      expect(system).toMatch(/DIFFER IN ANGLE/i);
      expect(system).toMatch(/The problem/i);
      expect(system).toMatch(/The personal take/i);
      expect(system).toMatch(/The walk-through/i);
    });

    it('bans the openers that make a script read as filler', async () => {
      const system = await systemOf();
      for (const phrase of [
        'Are you tired of',
        'Look no further',
        'game changer',
        'elevate',
      ]) {
        expect(system).toContain(phrase);
      }
    });

    it('asks for the specifics in the brief rather than adjectives', async () => {
      const system = await systemOf();
      expect(system).toMatch(/adjectives do not/i);
    });

    it('still forbids inventing facts, whatever else it asks for', async () => {
      // The craft instructions push for concrete numbers; that must never be
      // read as licence to make one up.
      const system = await systemOf();
      expect(system).toMatch(/Never invent a price/i);
      expect(system).toMatch(/do's and don'ts override/i);
    });
  });

  describe('the timeout it asks for', () => {
    // The shared OPENROUTER_TIMEOUT_MS is sized for a 300-token bio. Three
    // scripts are an order of magnitude more output, so on that budget they
    // can time out on every attempt while bios keep working and hide it.
    it('asks for far longer than the shared default', async () => {
      const { service, calls } = build(threeScripts);
      await service.generateScripts(BRIEF);
      expect(calls[0].timeoutMs).toBe(60_000);
    });

    it('takes an override from the environment', async () => {
      const { service, calls } = build(threeScripts, {
        OPENROUTER_SCRIPT_TIMEOUT_MS: '90000',
      });
      await service.generateScripts(BRIEF);
      expect(calls[0].timeoutMs).toBe(90_000);
    });
  });

  it('uses the default model, and the override when one is set', async () => {
    // flash-lite produced filler and kept wrapping its reply in shapes the
    // parser had to be taught, so the default is a tier up — still nowhere
    // near frontier pricing.
    const plain = build(threeScripts);
    await plain.service.generateScripts(BRIEF);
    expect(plain.calls[0].model).toBe('google/gemini-2.5-flash');

    const overridden = build(threeScripts, {
      OPENROUTER_SCRIPT_MODEL: 'openai/gpt-4o-mini',
    });
    await overridden.service.generateScripts(BRIEF);
    expect(overridden.calls[0].model).toBe('openai/gpt-4o-mini');
  });

  describe('streaming', () => {
    const separated = [
      'HOOK: One\nBODY: First body.\nCTA: Buy',
      '---',
      'HOOK: Two\nBODY: Second body.\nCTA: Buy',
      '---',
      'HOOK: Three\nBODY: Third body.\nCTA: Buy',
      '',
    ].join('\n');

    const drain = async (service: BriefScriptGeneratorService) => {
      const events: ScriptStreamEvent[] = [];
      for await (const event of service.streamScripts(BRIEF)) {
        events.push(event);
      }
      return events;
    };

    it('ends with the parsed scripts, whatever the deltas carried', async () => {
      // The client keeps these: the deltas are the model's raw text, these
      // are sanitised and length-capped, so a streamed pick saves exactly
      // what the non-streaming endpoint would have given.
      const { service } = build(separated);
      const events = await drain(service);
      const last = events.at(-1);

      expect(last).toEqual({
        type: 'done',
        scripts: [
          'HOOK: One\nBODY: First body.\nCTA: Buy',
          'HOOK: Two\nBODY: Second body.\nCTA: Buy',
          'HOOK: Three\nBODY: Third body.\nCTA: Buy',
        ],
      });
    });

    it('routes deltas to the script they belong to', async () => {
      const { service } = build(separated);
      const events = await drain(service);
      const deltas = events.filter((e) => e.type === 'delta');

      expect(new Set(deltas.map((d) => d.index))).toEqual(new Set([0, 1, 2]));
    });

    it('reassembles to the same text the client will be given', async () => {
      // Deltas are a tail-append protocol; if they did not concatenate back
      // to the script, the card would show something nobody wrote.
      const { service } = build(separated);
      const events = await drain(service);

      const joined: string[] = [];
      for (const event of events) {
        if (event.type !== 'delta') continue;
        joined[event.index] = (joined[event.index] ?? '') + event.delta;
      }

      expect(joined[0].trim()).toBe('HOOK: One\nBODY: First body.\nCTA: Buy');
      expect(joined[2].trim()).toBe('HOOK: Three\nBODY: Third body.\nCTA: Buy');
    });

    it('never shows a half-arrived separator as script text', async () => {
      // The separator crosses delta boundaries at this chunk size; a reader
      // that did not hold back the unfinished line would emit a stray '--'
      // and then have to retract it.
      const { service } = build(separated);
      const events = await drain(service);

      for (const event of events) {
        if (event.type === 'delta') expect(event.delta).not.toMatch(/-{2,}/);
      }
    });

    it('refuses before opening a stream when there is nothing to write about', () => {
      // Must throw from streamScripts itself, not from the generator: the
      // controller needs a real status code before it commits to SSE.
      const { service, chatStream } = build(separated);

      expect(() => service.streamScripts({ brandName: 'GlowUp' })).toThrow(
        BadRequestException,
      );
      expect(chatStream).not.toHaveBeenCalled();
    });

    it('reports an upstream failure with its reason', async () => {
      const { service } = build(new OpenRouterError('resp 402', 'http_402'));
      try {
        await drain(service);
        throw new Error('expected a failure');
      } catch (err) {
        expect(
          (
            (err as ServiceUnavailableException).getResponse() as {
              reason?: string;
            }
          ).reason,
        ).toBe('http_402');
      }
    });
  });
});
