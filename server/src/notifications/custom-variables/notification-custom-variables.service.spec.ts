import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { NotificationCustomVariablesService } from './notification-custom-variables.service';

/**
 * The service owns the rules a custom variable must satisfy (a safe name, a
 * non-empty value, no reserved words) and keeps a cache the renderer reads. A
 * bad name here becomes a `{{token}}` that renders nothing at send time, so the
 * validation is the point.
 */
describe('NotificationCustomVariablesService', () => {
  function makePrisma(rows: Array<{ name: string; value: string }> = []) {
    return {
      notificationCustomVariable: {
        findMany: jest.fn().mockResolvedValue(rows),
        findUnique: jest.fn().mockResolvedValue({ id: 'cv-1' }),
        create: jest
          .fn()
          .mockImplementation(
            ({ data }: { data: Record<string, unknown> }) => ({
              id: 'cv-1',
              ...data,
              updatedAt: new Date(),
            }),
          ),
        update: jest.fn().mockResolvedValue({ id: 'cv-1' }),
        delete: jest.fn().mockResolvedValue({ id: 'cv-1' }),
      },
    };
  }

  function make(rows?: Array<{ name: string; value: string }>) {
    const prisma = makePrisma(rows);
    const service = new NotificationCustomVariablesService(prisma as never);
    return { service, prisma };
  }

  describe('snapshot / refresh', () => {
    it('is empty before a refresh', () => {
      const { service } = make([{ name: 'support_email', value: 'x' }]);
      expect(service.snapshot()).toEqual({});
    });

    it('exposes the rows as a name → value map after refresh', async () => {
      const { service } = make([
        { name: 'support_email', value: 'help@gocollab.io' },
        { name: 'promo_code', value: 'WELCOME10' },
      ]);
      await service.refresh();
      expect(service.snapshot()).toEqual({
        support_email: 'help@gocollab.io',
        promo_code: 'WELCOME10',
      });
    });
  });

  describe('create validation', () => {
    it('rejects a name that is not a safe identifier', async () => {
      const { service } = make();
      await expect(
        service.create({ name: 'not-valid', value: 'x' }, 'user-1'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a reserved name', async () => {
      const { service } = make();
      await expect(
        service.create({ name: 'platformName', value: 'x' }, 'user-1'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects an empty value', async () => {
      const { service } = make();
      await expect(
        service.create({ name: 'ok_name', value: '   ' }, 'user-1'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('creates a valid variable and refreshes the cache', async () => {
      const { service, prisma } = make();
      await service.create(
        { name: 'support_email', value: 'help@gocollab.io' },
        'user-1',
      );
      const createArg = (
        prisma.notificationCustomVariable.create.mock.calls as Array<
          [{ data: Record<string, unknown> }]
        >
      )[0][0];
      expect(createArg.data).toMatchObject({
        name: 'support_email',
        value: 'help@gocollab.io',
        updatedByUserId: 'user-1',
      });
      // Refreshed after the write.
      expect(prisma.notificationCustomVariable.findMany).toHaveBeenCalled();
    });

    it('maps a unique-constraint violation to a conflict', async () => {
      const { service, prisma } = make();
      prisma.notificationCustomVariable.create.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('dup', {
          code: 'P2002',
          clientVersion: '6',
        }),
      );
      await expect(
        service.create({ name: 'support_email', value: 'x' }, 'user-1'),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('update / remove', () => {
    it('updates only the value and description, never the name', async () => {
      const { service, prisma } = make();
      await service.update('cv-1', { value: 'new@gocollab.io' }, 'user-1');
      const arg = (
        prisma.notificationCustomVariable.update.mock.calls as Array<
          [{ data: Record<string, unknown> }]
        >
      )[0][0];
      expect(arg.data.value).toBe('new@gocollab.io');
      expect(arg.data).not.toHaveProperty('name');
    });

    it('deletes and refreshes', async () => {
      const { service, prisma } = make();
      await service.remove('cv-1');
      expect(prisma.notificationCustomVariable.delete).toHaveBeenCalledWith({
        where: { id: 'cv-1' },
      });
      expect(prisma.notificationCustomVariable.findMany).toHaveBeenCalled();
    });
  });
});
