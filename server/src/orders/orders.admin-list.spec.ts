import { OrdersService } from './orders.service';

/**
 * listOrdersForAdmin must derive the status-tab counts from an aggregate over
 * the whole dataset (groupBy), never from the paginated page — otherwise a tab
 * badge undercounts once there are more orders than one page holds.
 */
describe('OrdersService.listOrdersForAdmin', () => {
  function makeService() {
    const count = jest.fn().mockResolvedValue(15);
    const findMany = jest.fn().mockResolvedValue([]); // empty page → no mapping
    const groupBy = jest.fn().mockResolvedValue([
      { status: 'CREATOR_PAYMENT_DONE', _count: { _all: 12 } },
      { status: 'ACCEPTED', _count: { _all: 3 } },
      { status: 'DELIVERED', _count: { _all: 7 } },
    ]);
    const prisma = {
      $transaction: jest.fn(async (ops: Promise<unknown>[]) =>
        Promise.all(ops),
      ),
      order: { count, findMany, groupBy },
    };
    const service = new OrdersService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never, // wallet
      { emit: jest.fn().mockResolvedValue(undefined) } as never, // notification events
      { get: () => undefined } as never, // config
      { enabledFor: () => false, sendEvent: jest.fn() } as never, // meta capi: off, so the Purchase event stays out of these tests
    );
    return { service, count, findMany, groupBy };
  }

  it('returns per-status counts from the aggregate, independent of the page', async () => {
    const { service, groupBy } = makeService();

    const res = await service.listOrdersForAdmin({ page: 1, limit: 2 });

    expect(res.statusCounts).toEqual({
      CREATOR_PAYMENT_DONE: 12,
      ACCEPTED: 3,
      DELIVERED: 7,
    });
    expect(res.gracePeriodCount).toBe(15);
    // The badge count is a groupBy over the base scope, not the page.
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['status'],
        _count: { _all: true },
      }),
    );
  });

  it('applies the status filter to the list + total but not to the counts', async () => {
    const { service, count, findMany, groupBy } = makeService();

    await service.listOrdersForAdmin({
      statuses: ['ACCEPTED', 'CREATOR_PAYMENT_DONE'] as never,
      page: 1,
      limit: 20,
    });

    // List and its total are filtered by the active tab's statuses.
    const listWhere = { status: { in: ['ACCEPTED', 'CREATOR_PAYMENT_DONE'] } };
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ where: listWhere }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: listWhere }),
    );
    // The badge aggregate ignores the status filter (where is the base scope).
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: undefined }),
    );
  });

  it('filters the list by the grace-period window when inGracePeriod is set', async () => {
    const { service, count, findMany } = makeService();

    await service.listOrdersForAdmin({
      inGracePeriod: true,
      page: 1,
      limit: 20,
    });

    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: expect.objectContaining({
            in: expect.arrayContaining(['REVISION_REQUESTED']),
          }),
          // Cut at the deadline instants: the promised deadline has passed,
          // the grace one has not.
          deliveryDueAt: expect.objectContaining({ lte: expect.any(Date) }),
          deliveryGraceDeadlineAt: expect.objectContaining({
            gt: expect.any(Date),
          }),
        }),
      }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: expect.objectContaining({
            in: expect.arrayContaining(['REVISION_REQUESTED']),
          }),
          // Cut at the deadline instants: the promised deadline has passed,
          // the grace one has not.
          deliveryDueAt: expect.objectContaining({ lte: expect.any(Date) }),
          deliveryGraceDeadlineAt: expect.objectContaining({
            gt: expect.any(Date),
          }),
        }),
      }),
    );
  });

  it('applies the search to the counts as well as the rows', async () => {
    const { service, count, findMany, groupBy } = makeService();

    await service.listOrdersForAdmin({ search: 'acme', page: 1, limit: 20 });

    // Search sits in the BASE scope, so the badges count the matches in each
    // stage — that is what lets an admin search from any tab and see which
    // stage the order they are after is sitting in.
    const searchOr = [
      { creator: { displayName: { contains: 'acme', mode: 'insensitive' } } },
      { brand: { brandName: { contains: 'acme', mode: 'insensitive' } } },
      { agency: { name: { contains: 'acme', mode: 'insensitive' } } },
      { placedByAgency: { name: { contains: 'acme', mode: 'insensitive' } } },
      { briefRef: { brandName: { contains: 'acme', mode: 'insensitive' } } },
    ];
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: searchOr } }),
    );
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: searchOr } }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: searchOr } }),
    );
  });

  it('keeps the search alongside the active tab filter, not instead of it', async () => {
    const { service, findMany } = makeService();

    await service.listOrdersForAdmin({
      search: 'acme',
      statuses: ['ACCEPTED'] as never,
    });

    // Both clauses survive: the tab narrows the stage, the search narrows the
    // party. Spreading one over the other would silently drop a filter.
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: ['ACCEPTED'] },
          OR: expect.arrayContaining([
            { brand: { brandName: { contains: 'acme', mode: 'insensitive' } } },
          ]),
        }),
      }),
    );
  });

  it('keeps the search when the grace-period window is active', async () => {
    const { service, findMany } = makeService();

    await service.listOrdersForAdmin({ search: 'acme', inGracePeriod: true });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: expect.objectContaining({
            in: expect.arrayContaining(['REVISION_REQUESTED']),
          }),
          OR: expect.arrayContaining([
            { brand: { brandName: { contains: 'acme', mode: 'insensitive' } } },
          ]),
        }),
      }),
    );
  });

  it('filters the list past the grace deadline when overdue is set', async () => {
    const { service, count, findMany } = makeService();

    await service.listOrdersForAdmin({ overdue: true, page: 1, limit: 20 });

    const expectedWhere = expect.objectContaining({
      status: expect.objectContaining({
        in: expect.arrayContaining(['REVISION_REQUESTED']),
      }),
      deliveryGraceDeadlineAt: expect.objectContaining({
        lte: expect.any(Date),
      }),
    });
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
  });

  it('bounds overdue by the grace deadline alone, not the due date', async () => {
    const { service, findMany } = makeService();

    await service.listOrdersForAdmin({ overdue: true });

    const where = findMany.mock.calls[0][0].where;
    expect(where).not.toHaveProperty('deliveryDueAt');
    expect(where).not.toHaveProperty('deliveredAt');
  });

  it('prefers overdue over inGracePeriod when both are asked for', async () => {
    const { service, findMany } = makeService();

    await service.listOrdersForAdmin({ overdue: true, inGracePeriod: true });

    expect(findMany.mock.calls[0][0].where.deliveryGraceDeadlineAt).toEqual({
      lte: expect.any(Date),
    });
  });

  it("filters the list to today's due date when dueToday is set", async () => {
    const { service, count, findMany } = makeService();

    await service.listOrdersForAdmin({ dueToday: true, page: 1, limit: 20 });

    const expectedWhere = expect.objectContaining({
      status: expect.objectContaining({
        in: expect.arrayContaining(['REVISION_REQUESTED']),
      }),
      // From now to the end of the IST day: no grace clause, because an
      // order still due today cannot also be past a grace deadline two days
      // later.
      deliveryDueAt: expect.objectContaining({
        gt: expect.any(Date),
        lt: expect.any(Date),
      }),
    });
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
    expect(findMany.mock.calls[0][0].where).not.toHaveProperty(
      'deliveryGraceDeadlineAt',
    );
  });

  it('ends the Due Today window at the end of the IST day', async () => {
    // The window runs from now to midnight IST, so it shrinks as the day
    // goes on: an order whose deadline has passed has left the tab.
    const { service, findMany } = makeService();

    await service.listOrdersForAdmin({ dueToday: true });

    const { gt, lt } = findMany.mock.calls[0][0].where.deliveryDueAt as {
      gt: Date;
      lt: Date;
    };
    expect(lt.getTime()).toBeGreaterThan(gt.getTime());
    expect(lt.getTime() - gt.getTime()).toBeLessThanOrEqual(86_400_000);
    // Midnight IST, which is 18:30 the previous day in UTC.
    expect([lt.getUTCHours(), lt.getUTCMinutes(), lt.getUTCSeconds()]).toEqual([
      18, 30, 0,
    ]);
  });

  it('answers the narrower question when dueToday and inGracePeriod collide', async () => {
    // They cannot both match one order, but a caller asking for both should
    // get the later stage rather than whichever branch happens to come first.
    const { service, findMany } = makeService();

    await service.listOrdersForAdmin({ dueToday: true, inGracePeriod: true });

    expect(findMany.mock.calls[0][0].where).toHaveProperty('deliveryDueAt.gt');
  });

  it("filters to briefs awaiting the brand's shipment when asked", async () => {
    const { service, count, findMany } = makeService();

    await service.listOrdersForAdmin({ awaitingProductShipment: true });

    const expectedWhere = expect.objectContaining({
      status: 'BRIEF_ACCEPTED',
      requiresPhysicalProductShipment: true,
    });
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
  });

  it('prefers awaiting-shipment over the other windows when several are set', async () => {
    const { service, findMany } = makeService();

    await service.listOrdersForAdmin({
      awaitingProductShipment: true,
      overdue: true,
      inGracePeriod: true,
    });

    const where = findMany.mock.calls[0][0].where;
    expect(where.requiresPhysicalProductShipment).toBe(true);
    expect(where).not.toHaveProperty('deliveryGraceDeadlineAt');
  });

  it('narrows the search to the brand scope rather than replacing it', async () => {
    const { service, groupBy } = makeService();

    await service.listOrdersForAdmin({ brandId: 'brand-1', search: 'acme' });

    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          brandId: 'brand-1',
          OR: expect.any(Array),
        }),
      }),
    );
  });

  it('leaves the where untouched when no search is given', async () => {
    const { service, groupBy } = makeService();

    await service.listOrdersForAdmin({ search: '   ' });

    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: undefined }),
    );
  });

  it('scopes counts to a single agency when agencyId is given', async () => {
    const { service, groupBy } = makeService();

    await service.listOrdersForAdmin({ agencyId: 'agency-1' });

    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { agencyId: 'agency-1' } }),
    );
  });

  it('narrows a cancellation stage by the side it is attributed to', async () => {
    const { service, count, findMany } = makeService();

    await service.listOrdersForAdmin({
      statuses: ['CANCELLED_CREDITED'] as never,
      cancelledBy: 'CREATOR',
      page: 1,
      limit: 20,
    });

    // cancelledBy narrows the tab's own clause rather than replacing it, so
    // the status filter has to survive alongside it.
    const listWhere = {
      status: { in: ['CANCELLED_CREDITED'] },
      cancelledOnBehalfOf: 'CREATOR',
    };
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ where: listWhere }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: listWhere }),
    );
  });

  it('counts each cancelling side within CANCELLED_CREDITED only', async () => {
    const { service, count } = makeService();

    await service.listOrdersForAdmin({ page: 1, limit: 20 });

    // The two badges sit under the Cancelled (Credited) stage, so counting
    // any other cancellation status would report totals its rows never match.
    for (const side of ['BRAND', 'CREATOR']) {
      expect(count).toHaveBeenCalledWith({
        where: {
          status: 'CANCELLED_CREDITED',
          cancelledOnBehalfOf: side,
        },
      });
    }
  });

  it('keeps the side counts independent of the active tab', async () => {
    const { service, count } = makeService();

    // Asking for one side must not narrow the other side's badge, or the tab
    // an admin is not on would read 0 the moment they switched to this one.
    await service.listOrdersForAdmin({
      statuses: ['CANCELLED_CREDITED'] as never,
      cancelledBy: 'BRAND',
      page: 1,
      limit: 20,
    });

    expect(count).toHaveBeenCalledWith({
      where: {
        status: 'CANCELLED_CREDITED',
        cancelledOnBehalfOf: 'CREATOR',
      },
    });
  });

  it('matches dispute terminations by their resolved dispute, not by the missing side', async () => {
    const { service, count, findMany } = makeService();

    await service.listOrdersForAdmin({
      statuses: ['CANCELLED_CREDITED'] as never,
      cancelledBy: 'DISPUTE',
      page: 1,
      limit: 20,
    });

    // An admin ruling records no side, so a bare `cancelledOnBehalfOf: null`
    // would also sweep up rows that simply never had one. Pairing it with the
    // resolved-refunded dispute keeps this tab to orders a dispute actually
    // closed — and keeps it disjoint from the BRAND and CREATOR tabs, which a
    // dispute resolved the other way (restore, then cancel) would otherwise
    // overlap.
    const listWhere = {
      status: { in: ['CANCELLED_CREDITED'] },
      cancelledOnBehalfOf: null,
      disputes: { some: { status: 'RESOLVED_REFUNDED' } },
    };
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ where: listWhere }),
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: listWhere }),
    );
  });

  it('counts dispute terminations within CANCELLED_CREDITED only', async () => {
    const { service, count } = makeService();

    await service.listOrdersForAdmin({ page: 1, limit: 20 });

    expect(count).toHaveBeenCalledWith({
      where: {
        status: 'CANCELLED_CREDITED',
        cancelledOnBehalfOf: null,
        disputes: { some: { status: 'RESOLVED_REFUNDED' } },
      },
    });
  });

  it('returns all three route counts off one query batch', async () => {
    const { service } = makeService();

    const res = await service.listOrdersForAdmin({ page: 1, limit: 20 });

    // Every badge comes back on the same response, so switching sub-tab never
    // leaves one of the three reading stale or zero.
    expect(res.cancelledByBrandCount).toBe(15);
    expect(res.cancelledByCreatorCount).toBe(15);
    expect(res.cancelledViaDisputeCount).toBe(15);
  });
});
