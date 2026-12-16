import { BadRequestException } from '@nestjs/common';
import { BriefsService } from './briefs.service';
import { createBrandAccessMock } from '../brand-access/brand-access.test-util';

/**
 * Where a brief's brand-pronunciation recording is stored.
 *
 * The browser presigns through the brand-profile endpoint, which passes no
 * brandProfileId, so every upload lands on `brand-pronunciation-temp/{userId}/`
 * — a prefix whose objects do not survive. The brief used to be saved with
 * that key and its CDN URL verbatim, and the recording then 403'd on every
 * view of the brief: brand, creator and admin alike. The player showed a full
 * set of controls reading 0:00 / 0:00, so it looked like a silent recording
 * rather than a missing one.
 *
 * The rule these tests hold down is that a brief is never written pointing at
 * a temp key. The copy happens first; if it fails there is no brief. A brief
 * refused now can be saved again, a brief saved with a dead URL cannot be
 * repaired — the object is already gone.
 */
describe('BriefsService brand pronunciation audio', () => {
  const TEMP_KEY = 'brand-pronunciation-temp/user-1/abc.webm';
  const FINAL_KEY = (briefId: string) =>
    `brand-pronunciation/brief/${briefId}/abc.webm`;

  function makeService(opts?: { finalizeError?: Error }) {
    const briefCreate = jest.fn((args: { data: { id: string } }) =>
      Promise.resolve({ id: args.data.id }),
    );
    const prisma = {
      $transaction: jest.fn((fn: (tx: unknown) => unknown) =>
        Promise.resolve(
          fn({
            brief: { create: briefCreate },
            brandProfile: { update: jest.fn().mockResolvedValue(undefined) },
          }),
        ),
      ),
      brief: { update: jest.fn().mockResolvedValue(undefined) },
    };
    const storage = {
      isTempBrandPronunciationAudioKeyForUser: jest.fn(
        (userId: string, key: string) =>
          key.startsWith(`brand-pronunciation-temp/${userId}/`),
      ),
      isPermanentBrandPronunciationAudioKey: jest.fn((key: string) =>
        key.startsWith('brand-pronunciation/'),
      ),
      finalizeBriefPronunciationAudioKey: opts?.finalizeError
        ? jest.fn().mockRejectedValue(opts.finalizeError)
        : jest.fn(({ briefId }: { briefId: string }) =>
            Promise.resolve(FINAL_KEY(briefId)),
          ),
      buildCdnUrl: jest.fn((key: string) => `https://cdn.test/${key}`),
      deleteObjectIfExists: jest.fn().mockResolvedValue(undefined),
    };

    const service = new BriefsService(
      prisma as never,
      storage as never,
      createBrandAccessMock() as never,
      { recordBrandNameFromBrief: jest.fn() } as never,
      {} as never,
    );
    return { service, storage, briefCreate };
  }

  // A service brief, so nothing here hinges on the product-image rules.
  const dto = (over?: Record<string, unknown>) => ({
    brandName: 'Acme',
    productName: 'Acme Consulting',
    isProduct: false,
    ...over,
  });

  it('stores the recording under the brief, not the temp prefix it arrived on', async () => {
    const { service, storage, briefCreate } = makeService();

    const { id } = await service.createBrief({
      actorUserId: 'user-1',
      dto: dto({
        brandPronunciationAudioKey: TEMP_KEY,
        brandPronunciationAudioUrl: `https://cdn.test/${TEMP_KEY}`,
      }) as never,
    });

    // Promoted before the row exists, keyed on the brief: an agency-placed
    // brief has no brandId, so the brief id is the only one always there.
    expect(storage.finalizeBriefPronunciationAudioKey).toHaveBeenCalledWith({
      tempKey: TEMP_KEY,
      briefId: id,
      // The browser's upload outlives the copy on purpose — see below.
      deleteTemp: false,
    });

    const data = briefCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.brandPronunciationAudioKey).toBe(FINAL_KEY(id));
    // The url the client sent pointed at the temp object. It is derived from
    // the stored key instead, so the two columns cannot disagree.
    expect(data.brandPronunciationAudioUrl).toBe(
      `https://cdn.test/${FINAL_KEY(id)}`,
    );
  });

  it('sweeps up the temp object only once the row pointing at the copy is committed', async () => {
    // Deleting it with the copy would strand the brand: if the insert then
    // failed, their recording would be gone and saving again impossible.
    const { service, storage } = makeService();

    await service.createBrief({
      actorUserId: 'user-1',
      dto: dto({ brandPronunciationAudioKey: TEMP_KEY }) as never,
    });

    expect(storage.deleteObjectIfExists).toHaveBeenCalledWith(TEMP_KEY);
  });

  it('creates no brief at all when the recording cannot be stored', async () => {
    // The point of the whole change. A brief saved with an unplayable URL
    // cannot be repaired later, so the save is refused instead.
    const { service, briefCreate } = makeService({
      finalizeError: new Error('NoSuchKey'),
    });

    await expect(
      service.createBrief({
        actorUserId: 'user-1',
        dto: dto({ brandPronunciationAudioKey: TEMP_KEY }) as never,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(briefCreate).not.toHaveBeenCalled();
  });

  it('refuses a key that is neither this user’s upload nor already stored', async () => {
    // Another user's temp prefix is the one shape that would slip past the
    // copy and land in the database as a temp URL — the original bug.
    const { service, briefCreate, storage } = makeService();

    await expect(
      service.createBrief({
        actorUserId: 'user-1',
        dto: dto({
          brandPronunciationAudioKey: 'brand-pronunciation-temp/user-2/x.webm',
        }) as never,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(briefCreate).not.toHaveBeenCalled();
    expect(storage.finalizeBriefPronunciationAudioKey).not.toHaveBeenCalled();
  });

  it('leaves a key that is already stored alone', async () => {
    // An unchanged brief re-saved: the client echoes back the key from the
    // last save, and copying it onto itself would be pointless work.
    const { service, storage, briefCreate } = makeService();

    const { id } = await service.createBrief({
      actorUserId: 'user-1',
      dto: dto({
        brandPronunciationAudioKey: 'brand-pronunciation/brief/old/abc.webm',
      }) as never,
    });

    expect(storage.finalizeBriefPronunciationAudioKey).not.toHaveBeenCalled();
    expect(storage.deleteObjectIfExists).not.toHaveBeenCalled();
    const data = briefCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.brandPronunciationAudioKey).toBe(
      'brand-pronunciation/brief/old/abc.webm',
    );
    expect(id).toBeTruthy();
  });

  it('saves a brief with no recording without touching storage', async () => {
    const { service, storage, briefCreate } = makeService();

    await service.createBrief({ actorUserId: 'user-1', dto: dto() as never });

    expect(storage.finalizeBriefPronunciationAudioKey).not.toHaveBeenCalled();
    const data = briefCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.brandPronunciationAudioKey).toBeNull();
    expect(data.brandPronunciationAudioUrl).toBeNull();
  });
});
