import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Handlebars from 'handlebars';
import type { TemplateDelegate } from 'handlebars';
import {
  EmailTemplateKey,
  type EmailTemplateContext,
  type RenderedEmail,
} from './mail.types';
import { resolveMailTemplatesDir } from './templates-dir';

/**
 * Every template key the renderer tries to compile at boot.
 *
 * Derived from the enum rather than hand-listed: a hand-maintained copy silently
 * drifts, which is how ORDER_EXTRA_REVISIONS_PURCHASED_FOR_BRAND and
 * SOCIAL_CONNECTION_EXPIRED once sent nothing despite having files on disk.
 *
 * A key with no files on disk is no longer a boot failure: an event's template
 * can be authored entirely in the admin UI (a DB row the notification renderer
 * uses in preference to any disk file), so a bundled file is optional. A key
 * with no DB row and no disk file simply has nothing to render yet — the send
 * path records that as a `no_template` skip, visible in the delivery log,
 * rather than a silent non-send or a crash.
 */
const ALL_TEMPLATE_KEYS: EmailTemplateKey[] = Object.values(EmailTemplateKey);

type CompiledSet = {
  subject: TemplateDelegate;
  htmlBody: TemplateDelegate;
  text: TemplateDelegate;
};

@Injectable()
export class TemplateRendererService implements OnModuleInit {
  private readonly logger = new Logger(TemplateRendererService.name);
  private templatesDir!: string;
  private shellTemplate!: TemplateDelegate;
  private readonly compiled = new Map<EmailTemplateKey, CompiledSet>();

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    this.templatesDir = resolveMailTemplatesDir();
    this.logger.log(`mail templates loaded from ${this.templatesDir}`);

    // `concat` lets a partial hash argument carry an interpolated string —
    // Handlebars has no string interpolation inside hash values, so a CTA label
    // that includes {{platformName}} has to be built as a subexpression:
    //   {{> actionButton url=actionUrl label=(concat "Get listed on " platformName)}}
    Handlebars.registerHelper('concat', (...args: unknown[]) =>
      args
        .slice(0, -1)
        .map((part) =>
          typeof part === 'string' || typeof part === 'number'
            ? String(part)
            : '',
        )
        .join(''),
    );

    const partialsDir = join(this.templatesDir, '_partials');
    Handlebars.registerPartial(
      'actionButton',
      readFileSync(join(partialsDir, 'action-button.html.hbs'), 'utf8'),
    );

    const shellPath = join(partialsDir, 'email-shell.html.hbs');
    this.shellTemplate = Handlebars.compile(readFileSync(shellPath, 'utf8'), {
      noEscape: false,
    });

    const missing: EmailTemplateKey[] = [];
    for (const key of ALL_TEMPLATE_KEYS) {
      const set = this.loadTemplateSet(key);
      if (set) this.compiled.set(key, set);
      else missing.push(key);
    }
    if (missing.length > 0) {
      // Not an error: these are admin-managed (their template is authored in the
      // UI) or simply not wired yet. A send for one with no DB row skips as
      // `no_template`, which is where it becomes visible.
      this.logger.log(
        `no bundled template for ${missing.length} key(s): ${missing.join(', ')}`,
      );
    }
  }

  /** Whether a bundled template compiled for this key (a file exists on disk). */
  has(key: EmailTemplateKey): boolean {
    return this.compiled.has(key);
  }

  render(
    templateKey: EmailTemplateKey,
    context: EmailTemplateContext,
  ): RenderedEmail {
    const set = this.compiled.get(templateKey);
    if (!set) {
      throw new Error(`Unknown email template: ${templateKey}`);
    }

    const ctx = this.withDefaults(context);
    const bodyHtml = set.htmlBody(ctx).trim();
    const html = this.shellTemplate({ ...ctx, body: bodyHtml });

    return {
      subject: set.subject(ctx).trim(),
      html,
      text: set.text(ctx).trim(),
    };
  }

  /**
   * Wrap an already-rendered body in the shared email shell.
   *
   * Public so the DB-backed renderer can reuse the same chrome: admin-authored
   * templates supply only the body, and branding stays in one place.
   */
  wrapInShell(bodyHtml: string, context: EmailTemplateContext): string {
    return this.shellTemplate({
      ...this.withDefaults(context),
      body: bodyHtml,
    });
  }

  /** Platform-wide defaults (platformName, logoUrl, frontendUrl) merged under a context. */
  applyDefaults(context: EmailTemplateContext): EmailTemplateContext {
    return this.withDefaults(context);
  }

  private withDefaults(context: EmailTemplateContext): EmailTemplateContext {
    const frontendUrl = this.config
      .get<string>('FRONTEND_URL', 'http://localhost:3000')
      .replace(/\/$/, '');

    return {
      platformName: 'Go Collab',
      logoUrl: this.config.get<string>('EMAIL_TEMPLATE_LOGO')?.trim(),
      frontendUrl,
      ...context,
    };
  }

  private loadTemplateSet(key: EmailTemplateKey): CompiledSet | null {
    const base = join(this.templatesDir, key);
    // A key either has its full set on disk or none: the subject and body are
    // required, so their absence means the template is admin-managed (or not
    // wired yet), and the key is skipped rather than half-loaded.
    if (!existsSync(`${base}.subject.hbs`) || !existsSync(`${base}.html.hbs`)) {
      return null;
    }
    return {
      subject: this.compileFile(`${base}.subject.hbs`),
      htmlBody: this.compileFile(`${base}.html.hbs`),
      text: existsSync(`${base}.text.hbs`)
        ? this.compileFile(`${base}.text.hbs`)
        : Handlebars.compile(''),
    };
  }

  private compileFile(path: string): TemplateDelegate {
    return Handlebars.compile(readFileSync(path, 'utf8'));
  }
}
