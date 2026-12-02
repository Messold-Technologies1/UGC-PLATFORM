import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CUSTOM_VAR_NAME_PATTERN,
  RESERVED_VAR_NAMES,
} from '../rendering/template-vars.constants';

export type CustomVariableRow = {
  id: string;
  name: string;
  value: string;
  description: string | null;
  updatedAt: Date;
};

const MAX_NAME = 64;
const MAX_VALUE = 2000;
const MAX_DESCRIPTION = 300;
/**
 * How often a long-lived worker reloads the set, so a variable added on the API
 * process reaches the worker without a restart. Admin writes refresh their own
 * process immediately; this only bounds cross-process staleness.
 */
const REFRESH_INTERVAL_MS = 30_000;

const rowSelect = {
  id: true,
  name: true,
  value: true,
  description: true,
  updatedAt: true,
} as const;

/**
 * Admin-defined custom template variables, with an in-memory cache the renderer
 * and validator can read synchronously.
 *
 * The cache is the point: a send resolves its context without an extra query
 * per message, and the validator checks names without one either. It is loaded
 * at boot, refreshed on a timer, and refreshed immediately after any admin
 * write so the editor reflects a change at once.
 */
@Injectable()
export class NotificationCustomVariablesService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationCustomVariablesService.name);
  private cache: Record<string, string> = {};
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    // Best-effort: a cold database at boot must not take the process down. The
    // timer below (and the next admin write) will fill the cache once it is up.
    await this.refresh().catch((err) =>
      this.logger.warn(`initial custom-variable load failed: ${message(err)}`),
    );
    this.timer = setInterval(() => {
      void this.refresh().catch((err) =>
        this.logger.warn(`custom-variable refresh failed: ${message(err)}`),
      );
    }, REFRESH_INTERVAL_MS);
    // Never keep the event loop alive just for this.
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Synchronous name → value snapshot for the renderer and the validator. */
  snapshot(): Record<string, string> {
    return this.cache;
  }

  /** Reload the cache from the database. */
  async refresh(): Promise<void> {
    const rows = await this.prisma.notificationCustomVariable.findMany({
      select: { name: true, value: true },
    });
    const next: Record<string, string> = {};
    for (const r of rows) next[r.name] = r.value;
    this.cache = next;
  }

  async list(): Promise<CustomVariableRow[]> {
    return this.prisma.notificationCustomVariable.findMany({
      orderBy: { name: 'asc' },
      select: rowSelect,
    });
  }

  async create(
    input: { name: string; value: string; description?: string | null },
    userId: string,
  ): Promise<CustomVariableRow> {
    const name = this.normalizeName(input.name);
    const value = this.normalizeValue(input.value);
    const description = this.normalizeDescription(input.description);

    try {
      const row = await this.prisma.notificationCustomVariable.create({
        data: { name, value, description, updatedByUserId: userId },
        select: rowSelect,
      });
      await this.refresh();
      return row;
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException(
          `A custom variable named "${name}" already exists.`,
        );
      }
      throw err;
    }
  }

  async update(
    id: string,
    input: { value?: string; description?: string | null },
    userId: string,
  ): Promise<CustomVariableRow> {
    await this.getOrThrow(id);

    // The name is deliberately immutable: it is the {{token}} already pasted
    // into templates, and renaming it would silently blank every use. To
    // rename, delete and recreate.
    const data: Prisma.NotificationCustomVariableUpdateInput = {
      updatedByUserId: userId,
    };
    if (input.value !== undefined)
      data.value = this.normalizeValue(input.value);
    if (input.description !== undefined) {
      data.description = this.normalizeDescription(input.description);
    }

    const row = await this.prisma.notificationCustomVariable.update({
      where: { id },
      data,
      select: rowSelect,
    });
    await this.refresh();
    return row;
  }

  async remove(id: string): Promise<void> {
    await this.getOrThrow(id);
    await this.prisma.notificationCustomVariable.delete({ where: { id } });
    await this.refresh();
  }

  private async getOrThrow(id: string): Promise<void> {
    const row = await this.prisma.notificationCustomVariable.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Custom variable not found');
  }

  private normalizeName(raw: string): string {
    const name = (raw ?? '').trim();
    if (!CUSTOM_VAR_NAME_PATTERN.test(name)) {
      throw new BadRequestException(
        'Variable name must start with a letter and use only letters, numbers and underscores.',
      );
    }
    if (name.length > MAX_NAME) {
      throw new BadRequestException(
        `Variable name must be ${MAX_NAME} characters or fewer.`,
      );
    }
    if (RESERVED_VAR_NAMES.has(name)) {
      throw new BadRequestException(
        `"${name}" is a reserved name — choose another.`,
      );
    }
    return name;
  }

  private normalizeValue(raw: string): string {
    const value = raw ?? '';
    if (value.trim().length === 0) {
      throw new BadRequestException('Variable value cannot be empty.');
    }
    if (value.length > MAX_VALUE) {
      throw new BadRequestException(
        `Variable value must be ${MAX_VALUE} characters or fewer.`,
      );
    }
    return value;
  }

  private normalizeDescription(raw?: string | null): string | null {
    const d = raw?.trim();
    if (!d) return null;
    if (d.length > MAX_DESCRIPTION) {
      throw new BadRequestException(
        `Description must be ${MAX_DESCRIPTION} characters or fewer.`,
      );
    }
    return d;
  }
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
