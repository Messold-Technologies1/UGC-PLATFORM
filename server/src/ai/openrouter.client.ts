import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Sentry from '@sentry/nestjs';

const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_TIMEOUT_MS = 20_000;

export class OpenRouterError extends Error {
  /**
   * Low-cardinality classification of what went wrong: `timeout`, `network`,
   * `http_401`, `empty_completion`, `not_configured`. Already computed for the
   * Sentry span; carried on the error too so a caller can report the cause
   * without parsing the message, and so an operator can tell a dead key from a
   * dead network without server-log access.
   */
  readonly reason: string;

  constructor(message: string, reason = 'unknown') {
    super(message);
    this.name = 'OpenRouterError';
    this.reason = reason;
  }
}

export interface ChatCompletionParams {
  /** Model id, e.g. `google/gemini-2.5-flash-lite`. */
  model: string;
  system: string;
  user: string;
  temperature?: number;
  /** Upper bound on generated tokens (keeps short outputs short + cheap). */
  maxTokens?: number;
  /**
   * How long to wait, overriding OPENROUTER_TIMEOUT_MS for this call.
   *
   * The configured value is one number for every AI feature, and they are not
   * alike: a 300-token bio answers in a couple of seconds, a multi-part
   * generation takes far longer. A budget that suits the short ones times the
   * long ones out every single time, and the short ones never reveal it.
   */
  timeoutMs?: number;
}

interface OpenRouterChatResponse {
  id?: string;
  /** The model that actually served the request, which can differ from the
   *  one asked for when OpenRouter falls back. */
  model?: string;
  choices?: Array<{
    message?: { content?: string | null };
    finish_reason?: string | null;
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

/**
 * Thin client for the OpenRouter chat-completions API (OpenAI-compatible).
 *
 * Follows the outbound-HTTP pattern used elsewhere on the server (native
 * `fetch` + an abort timeout + start/finish logging + an `isConfigured()`
 * guard). When no API key is configured the caller should short-circuit;
 * {@link chatComplete} throws rather than calling the network.
 */
@Injectable()
export class OpenRouterClient {
  private readonly logger = new Logger(OpenRouterClient.name);

  constructor(private readonly config: ConfigService) {}

  /**
   * The key, with surrounding whitespace removed.
   *
   * Trimmed because these are pasted into a dashboard by hand: a trailing
   * newline or a stray space rides along into the `Authorization` header and
   * OpenRouter answers `401 {"error":{"message":"User not found."}}`, which
   * reads like an outage rather than a typo. Quotes are left alone — a key
   * wrapped in them is wrong in a way worth seeing.
   */
  private apiKey(): string {
    return this.config.get<string>('OPENROUTER_API_KEY')?.trim() ?? '';
  }

  isConfigured(): boolean {
    return this.apiKey().length > 0;
  }

  private baseUrl(): string {
    return (
      this.config.get<string>('OPENROUTER_BASE_URL') ?? DEFAULT_BASE_URL
    ).replace(/\/+$/, '');
  }

  private timeoutMs(): number {
    return Number(this.config.get('OPENROUTER_TIMEOUT_MS', DEFAULT_TIMEOUT_MS));
  }

  private rankingHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    const appUrl = this.config.get<string>('OPENROUTER_APP_URL');
    const appName = this.config.get<string>('OPENROUTER_APP_NAME');
    if (appUrl) headers['HTTP-Referer'] = appUrl;
    if (appName) headers['X-Title'] = appName;
    return headers;
  }

  /**
   * The same call, streamed: yields assistant text as it is written.
   *
   * Same parameters, same errors, same `gen_ai.chat` span — the span is
   * started inactive and ended in a `finally`, because a generator outlives
   * the callback form used by {@link chatComplete}.
   *
   * Token usage is not recorded: OpenRouter reports it in a final frame that
   * only arrives when asked for, and a count is not worth a second code path
   * through the stream reader.
   */
  async *chatStream(params: ChatCompletionParams): AsyncGenerator<string> {
    const apiKey = this.apiKey();
    if (!apiKey) {
      throw new OpenRouterError(
        'OpenRouter is not configured',
        'not_configured',
      );
    }

    const recordContent = process.env.SENTRY_AI_RECORD_CONTENT === 'true';
    const span = Sentry.startInactiveSpan({
      op: 'gen_ai.chat',
      name: `chat ${params.model} (stream)`,
      attributes: {
        'gen_ai.operation.name': 'chat',
        'gen_ai.provider.name': 'openrouter',
        'gen_ai.request.model': params.model,
        'gen_ai.request.temperature': params.temperature ?? 0.8,
        'gen_ai.request.max_tokens': params.maxTokens ?? 400,
        'gen_ai.request.stream': true,
        ...(recordContent
          ? { 'gen_ai.system_instructions': params.system }
          : {}),
      },
    });

    const url = `${this.baseUrl()}/chat/completions`;
    const timeoutMs = params.timeoutMs ?? this.timeoutMs();
    const startedAt = Date.now();
    this.logger.log(
      `openrouter stream: request start model=${params.model} (timeout=${timeoutMs}ms)`,
    );

    try {
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
            ...this.rankingHeaders(),
          },
          body: JSON.stringify({
            model: params.model,
            messages: [
              { role: 'system', content: params.system },
              { role: 'user', content: params.user },
            ],
            temperature: params.temperature ?? 0.8,
            max_tokens: params.maxTokens ?? 400,
            stream: true,
          }),
          // Caps the WHOLE stream, not the wait for its first byte. Generous
          // values matter more here than on a buffered call: a long
          // generation that is arriving fine would otherwise be cut off
          // partway with everything already shown to the user.
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const kind =
          (err as Error)?.name === 'TimeoutError' ? 'timeout' : 'network';
        const reason =
          kind === 'timeout'
            ? `timed out after ${timeoutMs}ms`
            : (err as Error)?.message;
        this.logger.warn(`openrouter stream: request failed — ${reason}`);
        span.setAttribute('error.type', kind);
        throw new OpenRouterError(`OpenRouter request failed: ${reason}`, kind);
      }

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const credentialProblem = res.status === 401 || res.status === 403;
        const detail = `openrouter stream: response ${res.status} — ${body.slice(0, 300)}`;
        if (credentialProblem) {
          this.logger.error(
            `${detail} — OPENROUTER_API_KEY was rejected; retrying will not help until it is replaced.`,
          );
        } else {
          this.logger.warn(detail);
        }
        span.setAttribute('error.type', `http_${res.status}`);
        throw new OpenRouterError(
          `OpenRouter responded ${res.status}`,
          `http_${res.status}`,
        );
      }

      if (!res.body) {
        span.setAttribute('error.type', 'empty_completion');
        throw new OpenRouterError(
          'OpenRouter returned no stream to read',
          'empty_completion',
        );
      }

      let produced = 0;
      for await (const delta of this.readSseDeltas(res.body)) {
        produced += delta.length;
        yield delta;
      }

      const elapsed = Date.now() - startedAt;
      this.logger.log(
        `openrouter stream: finished in ${elapsed}ms (${produced} chars)`,
      );
      if (produced === 0) {
        span.setAttribute('error.type', 'empty_completion');
        throw new OpenRouterError(
          'OpenRouter returned an empty completion',
          'empty_completion',
        );
      }
    } finally {
      span.end();
    }
  }

  /**
   * Content deltas out of an OpenRouter SSE body.
   *
   * Frames are `data:` lines, and a chunk off the socket can split one in
   * half, so lines are only read once their newline has arrived. Comment
   * frames (`: OPENROUTER PROCESSING`) are keepalives and are skipped; a
   * frame that will not parse is a partial write, not an error.
   */
  private async *readSseDeltas(
    body: ReadableStream<Uint8Array>,
  ): AsyncGenerator<string> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newline: number;
        while ((newline = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line || line.startsWith(':')) continue;
          if (!line.startsWith('data:')) continue;

          const data = line.slice('data:'.length).trim();
          if (data === '[DONE]') return;

          let frame: {
            choices?: Array<{ delta?: { content?: string | null } }>;
          };
          try {
            frame = JSON.parse(data) as typeof frame;
          } catch {
            continue;
          }
          const delta = frame.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) yield delta;
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }

  /**
   * Run a single system+user chat completion and return the assistant text.
   * Throws {@link OpenRouterError} on missing config, timeout, non-2xx, or an
   * empty completion.
   *
   * Wrapped in a `gen_ai.chat` span so the call shows up in Sentry's AI
   * monitoring with its model, latency and token usage. Sentry auto-traces the
   * OpenAI, Anthropic, Vercel AI and LangChain SDKs, but this client talks to
   * OpenRouter over plain `fetch`, so the span is built by hand against the
   * same `gen_ai.*` conventions.
   */
  async chatComplete(params: ChatCompletionParams): Promise<string> {
    const apiKey = this.apiKey();
    if (!apiKey) {
      throw new OpenRouterError(
        'OpenRouter is not configured',
        'not_configured',
      );
    }

    // Prompts and completions here carry creator bios and brand briefs —
    // personal data this server deliberately keeps out of Sentry (see
    // `sendDefaultPii: false` in instrument.ts). Opt in per environment when
    // debugging a prompt; leave it off in production.
    const recordContent = process.env.SENTRY_AI_RECORD_CONTENT === 'true';

    return Sentry.startSpan(
      {
        op: 'gen_ai.chat',
        name: `chat ${params.model}`,
        // Set before the call so head-based sampling can read them.
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.provider.name': 'openrouter',
          'gen_ai.request.model': params.model,
          'gen_ai.request.temperature': params.temperature ?? 0.8,
          'gen_ai.request.max_tokens': params.maxTokens ?? 400,
          ...(recordContent
            ? {
                'gen_ai.system_instructions': params.system,
                'gen_ai.input.messages': JSON.stringify([
                  {
                    role: 'user',
                    parts: [{ type: 'text', content: params.user }],
                  },
                ]),
              }
            : {}),
        },
      },
      async (span) => {
        const url = `${this.baseUrl()}/chat/completions`;
        const timeoutMs = params.timeoutMs ?? this.timeoutMs();
        const startedAt = Date.now();
        this.logger.log(
          `openrouter chat: request start model=${params.model} (timeout=${timeoutMs}ms)`,
        );

        let res: Response;
        try {
          res = await fetch(url, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
              ...this.rankingHeaders(),
            },
            body: JSON.stringify({
              model: params.model,
              messages: [
                { role: 'system', content: params.system },
                { role: 'user', content: params.user },
              ],
              temperature: params.temperature ?? 0.8,
              max_tokens: params.maxTokens ?? 400,
            }),
            signal: AbortSignal.timeout(timeoutMs),
          });
        } catch (err) {
          const elapsed = Date.now() - startedAt;
          const reason =
            (err as Error)?.name === 'TimeoutError'
              ? `timed out after ${timeoutMs}ms`
              : (err as Error)?.message;
          this.logger.warn(
            `openrouter chat: request failed in ${elapsed}ms — ${reason}`,
          );
          // Low-cardinality code, so these group in Sentry instead of
          // splitting on the message text.
          const kind =
            (err as Error)?.name === 'TimeoutError' ? 'timeout' : 'network';
          span.setAttribute('error.type', kind);
          throw new OpenRouterError(
            `OpenRouter request failed: ${reason}`,
            kind,
          );
        }

        const elapsed = Date.now() - startedAt;
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          // 401/403 is our credential, not their outage, and it will not clear on
          // a retry. Callers turn every failure into the same "try again" 503, so
          // say plainly in the logs that the key is the thing to look at.
          const credentialProblem = res.status === 401 || res.status === 403;
          const detail = `openrouter chat: response ${res.status} in ${elapsed}ms — ${body.slice(0, 300)}`;
          if (credentialProblem) {
            this.logger.error(
              `${detail} — OPENROUTER_API_KEY was rejected (missing, revoked, or not this account's key); retrying will not help until it is replaced.`,
            );
          } else {
            this.logger.warn(detail);
          }
          span.setAttribute('error.type', `http_${res.status}`);
          throw new OpenRouterError(
            `OpenRouter responded ${res.status}`,
            `http_${res.status}`,
          );
        }

        const json = (await res
          .json()
          .catch(() => null)) as OpenRouterChatResponse | null;

        // Only set what the provider actually returned: an attribute present
        // but undefined reads as a real reported value of nothing.
        if (json?.model) span.setAttribute('gen_ai.response.model', json.model);
        if (json?.id) span.setAttribute('gen_ai.response.id', json.id);
        const usage = json?.usage;
        if (typeof usage?.prompt_tokens === 'number') {
          span.setAttribute('gen_ai.usage.input_tokens', usage.prompt_tokens);
        }
        if (typeof usage?.completion_tokens === 'number') {
          span.setAttribute(
            'gen_ai.usage.output_tokens',
            usage.completion_tokens,
          );
        }
        const finishReason = json?.choices?.[0]?.finish_reason;
        if (finishReason) {
          span.setAttribute(
            'gen_ai.response.finish_reasons',
            JSON.stringify([finishReason]),
          );
        }

        const content = json?.choices?.[0]?.message?.content?.trim();
        this.logger.log(
          `openrouter chat: response 200 in ${elapsed}ms (${content?.length ?? 0} chars)`,
        );
        if (!content) {
          span.setAttribute('error.type', 'empty_completion');
          throw new OpenRouterError(
            'OpenRouter returned an empty completion',
            'empty_completion',
          );
        }
        if (recordContent) {
          span.setAttribute(
            'gen_ai.output.messages',
            JSON.stringify([
              { role: 'assistant', parts: [{ type: 'text', content }] },
            ]),
          );
        }
        return content;
      },
    );
  }
}
