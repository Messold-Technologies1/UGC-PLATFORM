import { SocialConnectionStatus, SocialPlatform } from '@prisma/client';
import type { ConfigService } from '@nestjs/config';

import { SocialConnectionsService } from './social-connections.service';
import type { InstagramClient } from './instagram.client';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationEventsService } from '../notifications/dispatch/notification-events.service';

/**
 * The admin list is the screen someone uses to decide whether a creator is
 * at fault, so what it selects — and that it does not quietly drop a filter —
 * is the whole point of it.
 */
function build(rows: Record<string, unknown>[] = []) {
  const findMany = jest.fn().mockResolvedValue(rows);
  const count = jest.fn().mockResolvedValue(rows.length);
  const findUnique = jest.fn().mockResolvedValue(rows[0] ?? null);

  const service = new SocialConnectionsService(
    {
      creatorProfile: { findMany, count, findUnique },
    } as unknown as PrismaService,
    { get: () => undefined } as unknown as ConfigService,
    { isConfigured: () => true } as unknown as InstagramClient,
    {} as unknown as NotificationEventsService,
  );

  return { service, findMany, findUnique };
}

/** One creator, token killed by a password change three days after go-live. */
function expiredCreator(): Record<string, unknown> {
  return {
    id: 'creator-1',
    displayName: 'Rigya Chadha',
    contactEmail: 'c@example.com',
    completeProfile: true,
    isListed: false,
    user: { email: 'c@example.com', phone: '+910000000000' },
    creatorApproval: { status: 'SELF_COMPLETED' },
    socialConnections: [
      {
        status: SocialConnectionStatus.EXPIRED,
        username: 'asouljournal',
        followersCount: 1200,
        connectedAt: new Date('2026-12-10T04:55:24Z'),
        tokenExpiresAt: new Date('2027-02-08T04:55:23Z'),
        lastSyncedAt: new Date('2026-12-13T18:30:00Z'),
        lastSyncStatus: 'error',
        lastSyncError:
          'Error validating access token: The session has been invalidated ' +
          'because the user changed their password or Facebook has changed ' +
          'the session for security reasons.',
      },
    ],
  };
}

function whereOf(findMany: jest.Mock): { AND: Record<string, unknown>[] } {
  return (
    findMany.mock.calls[0] as [{ where: { AND: Record<string, unknown>[] } }]
  )[0].where;
}

describe('listInstagramConnectionsForAdmin', () => {
  it('keeps the search when never-connected creators are included', async () => {
    // Both conditions are an OR. Spread into one object literal the second
    // overwrote the first, so searching with this toggle on returned every
    // creator and ignored what was typed.
    const { service, findMany } = build();
    await service.listInstagramConnectionsForAdmin({
      search: 'asouljournal',
      includeNeverConnected: true,
    });

    const clauses = whereOf(findMany).AND;
    expect(clauses).toHaveLength(2);
    expect(JSON.stringify(clauses)).toContain('asouljournal');
  });

  it('defaults to connections that are not active', async () => {
    const { service, findMany } = build();
    await service.listInstagramConnectionsForAdmin({});

    expect(JSON.stringify(whereOf(findMany).AND)).toContain(
      SocialConnectionStatus.ACTIVE,
    );
  });

  it('drops the status filter when asked for every connection', async () => {
    const { service, findMany } = build();
    await service.listInstagramConnectionsForAdmin({ problemsOnly: false });

    const serialized = JSON.stringify(whereOf(findMany).AND);
    expect(serialized).toContain(SocialPlatform.INSTAGRAM);
    expect(serialized).not.toContain(SocialConnectionStatus.ACTIVE);
  });

  it('explains an expired row instead of calling it not connected', async () => {
    const { service } = build([expiredCreator()]);

    const result = await service.listInstagramConnectionsForAdmin({});
    const row = result.connections[0];

    expect(row.reason.code).toBe('password_changed');
    expect(row.reason.needsReconnect).toBe(true);
    // The admin needs Graph's own words, not only our paraphrase.
    expect(row.lastSyncError).toContain('changed their password');
    expect(row.username).toBe('asouljournal');
  });

  it('reports a creator with no connection row as never connected', async () => {
    const { service } = build([
      {
        id: 'creator-2',
        displayName: 'No Instagram',
        contactEmail: null,
        completeProfile: true,
        isListed: true,
        user: { email: 'x@example.com', phone: null },
        creatorApproval: { status: 'APPROVED' },
        socialConnections: [],
      },
    ]);

    const result = await service.listInstagramConnectionsForAdmin({
      includeNeverConnected: true,
    });

    expect(result.connections[0].reason.code).toBe('never_connected');
    expect(result.connections[0].status).toBeUndefined();
  });

  it('counts days to expiry as negative once the token is past it', async () => {
    const { service } = build([
      {
        id: 'creator-3',
        displayName: 'Lapsed',
        contactEmail: null,
        completeProfile: true,
        isListed: false,
        user: null,
        creatorApproval: null,
        socialConnections: [
          {
            status: SocialConnectionStatus.EXPIRED,
            username: null,
            followersCount: null,
            connectedAt: new Date(Date.now() - 70 * 86_400_000),
            tokenExpiresAt: new Date(Date.now() - 10 * 86_400_000),
            lastSyncedAt: null,
            lastSyncStatus: null,
            lastSyncError: null,
          },
        ],
      },
    ]);

    const result = await service.listInstagramConnectionsForAdmin({});
    expect(result.connections[0].daysUntilExpiry).toBe(-10);
  });

  it('caps the page size so one request cannot pull the whole table', async () => {
    const { service, findMany } = build();
    await service.listInstagramConnectionsForAdmin({ limit: 100_000 });

    expect((findMany.mock.calls[0] as [{ take: number }])[0].take).toBe(500);
  });
});

describe('getInstagramConnectionForAdmin', () => {
  it('gives the drawer the same reason the list shows', async () => {
    // The drawer and the list must agree: an admin who opens a creator from
    // the Instagram page and sees a different story there would not know
    // which to believe.
    const { service } = build([expiredCreator()]);

    const row = await service.getInstagramConnectionForAdmin('creator-1');

    expect(row?.reason.code).toBe('password_changed');
    expect(row?.reason.needsReconnect).toBe(true);
    expect(row?.username).toBe('asouljournal');
    expect(row?.lastSyncError).toContain('changed their password');
  });

  it('returns null for a creator that does not exist', async () => {
    const { service } = build([]);
    await expect(
      service.getInstagramConnectionForAdmin('missing'),
    ).resolves.toBeNull();
  });
});
