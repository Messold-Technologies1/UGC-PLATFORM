import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { createBrandAccessMock } from '../brand-access/brand-access.test-util';
import {
  ORDER_CANCELLATION_REASONS,
  ORDER_CANCELLATION_REASON_LABELS,
  buildCancellationReasonText,
} from './order-cancellation-reasons';

/**
 * The reason a brand gives when cancelling before the creator accepts.
 *
 * It used to be a free-text box, which meant the reason could be anything and
 * could be counted as nothing. It is now a fixed option plus an optional note,
 * and both halves are kept for different readers: the code for whoever asks
 * "how often does this happen", the sentence for the creator's email, the
 * admin view of the order, and the description on the brand's store credit.
 */
describe('OrdersService brand cancellation reason', () => {
  function makeService(order: Record<string, unknown>) {
    const orderUpdate = jest.fn().mockResolvedValue({ id: 'order-1' });
    const prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(order),
        update: orderUpdate,
      },
      creatorProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'creator-1' }),
      },
      $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const orderRealtime = {
      emitOrderCancelled: jest.fn().mockResolvedValue(undefined),
    };
    const wallet = {
      creditOrderCancellation: jest
        .fn()
        .mockResolvedValue({ balanceAfterPaise: 0 }),
    };
    const service = new OrdersService(
      prisma as never,
      {} as never,
      orderRealtime as never,
      {} as never,
      createBrandAccessMock() as never,
      {} as never,
      {} as never,
      {} as never,
      wallet as never,
      { emit: jest.fn().mockResolvedValue(undefined) } as never,
      { get: () => undefined } as never,
      { enabledFor: () => false, sendEvent: jest.fn() } as never,
    );
    return { service, orderUpdate, orderRealtime, wallet };
  }

  const awaitingAcceptance = {
    id: 'order-1',
    brandId: 'brand-1',
    agencyId: null,
    creatorId: 'creator-1',
    status: 'BRIEF_SUBMITTED',
    paidAt: null,
    creatorPaidAt: null,
    expectedAmountPaise: 0,
  };

  const cancel = { actorUserId: 'user-1', orderId: 'order-1' };

  it('stores the option alongside the sentence, not instead of it', async () => {
    // Two columns because they answer different questions. Dropping the
    // sentence would leave the creator's email reading CAMPAIGN_POSTPONED;
    // dropping the code would leave the reason uncountable, which is what it
    // was before.
    const { service, orderUpdate } = makeService(awaitingAcceptance);

    await service.cancelOrderByBrand({
      ...cancel,
      reasonCode: 'CAMPAIGN_POSTPONED',
    });

    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          cancellationReasonCode: 'CAMPAIGN_POSTPONED',
          cancellationReason: 'Campaign postponed',
        }),
      }),
    );
  });

  it('appends the note to the option when the brand added one', async () => {
    const { service, orderUpdate } = makeService(awaitingAcceptance);

    await service.cancelOrderByBrand({
      ...cancel,
      reasonCode: 'CAMPAIGN_POSTPONED',
      note: 'Shoot moved to next quarter.',
    });

    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          cancellationReason:
            'Campaign postponed — Shoot moved to next quarter.',
        }),
      }),
    );
  });

  it('sends the creator the sentence, never the enum value', async () => {
    const { service, orderRealtime } = makeService(awaitingAcceptance);

    await service.cancelOrderByBrand({
      ...cancel,
      reasonCode: 'CREATOR_NOT_THE_RIGHT_FIT',
    });

    expect(orderRealtime.emitOrderCancelled).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: "Creator isn't the right fit for this brief",
      }),
    );
  });

  it('takes an option with no note, which is the point of the dropdown', async () => {
    // Keeping the note mandatory would have left us collecting the same
    // throwaway sentences the free-text box collected.
    const { service, orderUpdate } = makeService(awaitingAcceptance);

    await expect(
      service.cancelOrderByBrand({ ...cancel, reasonCode: 'WRONG_ADD_ONS' }),
    ).resolves.toBeUndefined();

    expect(orderUpdate).toHaveBeenCalled();
  });

  it('refuses OTHER with no note, because it says nothing on its own', async () => {
    const { service, orderUpdate } = makeService(awaitingAcceptance);

    await expect(
      service.cancelOrderByBrand({ ...cancel, reasonCode: 'OTHER' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(orderUpdate).not.toHaveBeenCalled();
  });

  it('stores OTHER as the brand’s own words, with no "Other" prefix', async () => {
    const { service, orderUpdate } = makeService(awaitingAcceptance);

    await service.cancelOrderByBrand({
      ...cancel,
      reasonCode: 'OTHER',
      note: 'Legal asked us to pause all paid content.',
    });

    expect(orderUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          cancellationReason: 'Legal asked us to pause all paid content.',
          cancellationReasonCode: 'OTHER',
        }),
      }),
    );
  });

  it('still refuses to cancel once the creator has accepted', async () => {
    // The reason dropdown does not widen when a brand may cancel.
    const { service } = makeService({
      ...awaitingAcceptance,
      status: 'BRIEF_ACCEPTED',
    });

    await expect(
      service.cancelOrderByBrand({
        ...cancel,
        reasonCode: 'PLACED_BY_MISTAKE',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('describes the brand’s store credit with the same sentence', async () => {
    // The refund line in the brand's Credits page reads this. "OTHER" there
    // would be unreadable.
    const { service, wallet } = makeService({
      ...awaitingAcceptance,
      paidAt: new Date(),
      expectedAmountPaise: 150000,
    });

    await service.cancelOrderByBrand({
      ...cancel,
      reasonCode: 'PLACED_BY_MISTAKE',
    });

    expect(wallet.creditOrderCancellation).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'Placed this order by mistake' }),
      expect.anything(),
    );
  });

  describe('the option list itself', () => {
    it('is the six options agreed, in order', () => {
      // Pinned deliberately. The list is a product decision, so changing it
      // should be a visible edit here and not a side effect of a refactor.
      expect(
        ORDER_CANCELLATION_REASONS.map(
          (code) => ORDER_CANCELLATION_REASON_LABELS[code],
        ),
      ).toEqual([
        'Placed this order by mistake',
        'Campaign postponed',
        'Creator is taking too long to accept',
        "Creator isn't the right fit for this brief",
        'Chose the wrong add-ons',
        'Other',
      ]);
    });

    it('gives every option a sentence that stands on its own', () => {
      for (const code of ORDER_CANCELLATION_REASONS) {
        const text = buildCancellationReasonText(code, 'extra context');
        expect(text).not.toContain('_');
        expect(text.length).toBeGreaterThan(3);
      }
    });
  });
});
