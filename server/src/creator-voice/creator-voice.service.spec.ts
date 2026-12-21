import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';

import { CreatorVoiceService } from './creator-voice.service';

const CREATOR_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = 'user-1';

type Lang = { rank: number; slug: string; label: string; sortOrder?: number };

function lang(slug: string, label: string, rank = 0, sortOrder = 0): Lang {
  return { rank, slug, label, sortOrder };
}

describe('CreatorVoiceService', () => {
  let prismaMock: any;
  let storageMock: any;
  let service: CreatorVoiceService;

  function setLanguages(langs: Lang[]) {
    prismaMock.creatorProfileLanguage.findMany.mockResolvedValue(
      langs.map((l) => ({
        rank: l.rank,
        option: { slug: l.slug, label: l.label, sortOrder: l.sortOrder ?? 0 },
      })),
    );
  }

  /** Ten lines for `slug`; any other language resolves to none. */
  function setScripts(slug: string) {
    prismaMock.voiceScriptLine.findMany.mockImplementation((args: any) =>
      Promise.resolve(
        args.where.languageSlug === slug
          ? Array.from({ length: 10 }, (_, i) => ({
              id: `${slug}-line-${i + 1}`,
              lineNumber: i + 1,
              text: `${slug} line ${i + 1} GoCollab`,
            }))
          : [],
      ),
    );
  }

  beforeEach(() => {
    prismaMock = {
      creatorProfile: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: CREATOR_ID, userId: USER_ID }),
      },
      creatorProfileLanguage: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        update: jest.fn(),
      },
      creatorFacetOption: { findFirst: jest.fn() },
      voiceScriptLine: {
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      creatorVoiceSample: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        delete: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn().mockResolvedValue([]),
    };
    storageMock = {
      buildObjectKey: jest.fn(() => `creator-voice/${CREATOR_ID}/new.webm`),
      createPresignedPutUpload: jest.fn().mockResolvedValue({ key: 'k' }),
      buildCdnUrl: jest.fn((k: string) => `https://cdn.example/${k}`),
      deleteObjectIfExists: jest.fn().mockResolvedValue(undefined),
    };
    service = new CreatorVoiceService(prismaMock, storageMock);
  });

  describe('primary language resolution', () => {
    it('treats a single language as primary without asking', async () => {
      setLanguages([lang('tamil', 'Tamil')]);
      setScripts('tamil');

      const res = await service.getSection(USER_ID);

      expect(res.primaryLanguageSlug).toBe('tamil');
      expect(res.scriptLines).toHaveLength(10);
      expect(res.languages[0].isPrimary).toBe(true);
    });

    it('asks nothing yet when several languages are all at the default rank', async () => {
      // Every row starts at rank 0, so "all zero" is the untouched state --
      // not a tie, and not a reason to pick one on the creator's behalf.
      setLanguages([lang('english', 'English'), lang('hindi', 'Hindi')]);

      const res = await service.getSection(USER_ID);

      expect(res.primaryLanguageSlug).toBeNull();
      expect(res.scriptLines).toEqual([]);
      expect(res.languages.every((l) => !l.isPrimary)).toBe(true);
    });

    it('uses the single rank-0 row once a choice has been made', async () => {
      setLanguages([
        lang('english', 'English', 1),
        lang('tamil', 'Tamil', 0),
        lang('hindi', 'Hindi', 1),
      ]);
      setScripts('tamil');

      const res = await service.getSection(USER_ID);

      expect(res.primaryLanguageSlug).toBe('tamil');
      expect(res.scriptLines[0].text).toContain('tamil');
    });
  });

  describe('script fallback', () => {
    it('falls back to English when the chosen language has no lines', async () => {
      setLanguages([lang('konkani', 'Konkani')]);
      setScripts('english');

      const res = await service.getSection(USER_ID);

      expect(res.scriptsFallbackToEnglish).toBe(true);
      expect(res.scriptLines).toHaveLength(10);
    });

    it('does not claim a fallback when the language has its own lines', async () => {
      setLanguages([lang('hindi', 'Hindi')]);
      setScripts('hindi');

      const res = await service.getSection(USER_ID);

      expect(res.scriptsFallbackToEnglish).toBe(false);
    });
  });

  describe('setPrimaryLanguage', () => {
    it('rejects a language the creator has not added to their profile', async () => {
      prismaMock.creatorFacetOption.findFirst.mockResolvedValue({ id: 'opt-1' });
      prismaMock.creatorProfileLanguage.findUnique.mockResolvedValue(null);

      await expect(
        service.setPrimaryLanguage(USER_ID, { languageSlug: 'french' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('rejects a slug that is not a language at all', async () => {
      prismaMock.creatorFacetOption.findFirst.mockResolvedValue(null);

      await expect(
        service.setPrimaryLanguage(USER_ID, { languageSlug: 'nonsense' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('demotes every row before promoting one, so exactly one stays primary', async () => {
      prismaMock.creatorFacetOption.findFirst.mockResolvedValue({ id: 'opt-1' });
      prismaMock.creatorProfileLanguage.findUnique.mockResolvedValue({
        id: 'cpl-1',
      });
      setLanguages([lang('tamil', 'Tamil', 0), lang('hindi', 'Hindi', 1)]);
      setScripts('tamil');

      await service.setPrimaryLanguage(USER_ID, { languageSlug: 'tamil' });

      expect(prismaMock.creatorProfileLanguage.updateMany).toHaveBeenCalledWith({
        where: { creatorProfileId: CREATOR_ID },
        data: { rank: 1 },
      });
      expect(prismaMock.creatorProfileLanguage.update).toHaveBeenCalledWith({
        where: { id: 'cpl-1' },
        data: { rank: 0 },
      });
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    });
  });

  describe('saveSample', () => {
    const goodKey = `creator-voice/${CREATOR_ID}/22222222-2222-4222-8222-222222222222.webm`;

    it("refuses a key under another creator's prefix", async () => {
      setLanguages([lang('tamil', 'Tamil')]);

      await expect(
        service.saveSample(USER_ID, {
          audioKey:
            'creator-voice/99999999-9999-4999-8999-999999999999/x.webm',
          lineNumber: 1,
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prismaMock.creatorVoiceSample.upsert).not.toHaveBeenCalled();
    });

    it('refuses to save before a language has been chosen', async () => {
      setLanguages([lang('english', 'English'), lang('hindi', 'Hindi')]);

      await expect(
        service.saveSample(USER_ID, { audioKey: goodKey, lineNumber: 1 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses a line number outside the chosen language', async () => {
      setLanguages([lang('tamil', 'Tamil')]);
      setScripts('tamil');

      await expect(
        service.saveSample(USER_ID, { audioKey: goodKey, lineNumber: 11 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('snapshots the line text rather than only its id', async () => {
      setLanguages([lang('tamil', 'Tamil')]);
      setScripts('tamil');

      await service.saveSample(USER_ID, { audioKey: goodKey, lineNumber: 3 });

      const args = prismaMock.creatorVoiceSample.upsert.mock.calls[0][0];
      expect(args.create.scriptText).toBe('tamil line 3 GoCollab');
      expect(args.create.scriptLineId).toBe('tamil-line-3');
      expect(args.create.languageSlug).toBe('tamil');
    });

    it('stores no scriptLineId when the lines came from the English fallback', async () => {
      // Pointing at an English row while languageSlug says "konkani" would be a
      // lie about which script was read.
      setLanguages([lang('konkani', 'Konkani')]);
      setScripts('english');

      await service.saveSample(USER_ID, { audioKey: goodKey, lineNumber: 2 });

      const args = prismaMock.creatorVoiceSample.upsert.mock.calls[0][0];
      expect(args.create.scriptLineId).toBeNull();
      expect(args.create.languageSlug).toBe('konkani');
      expect(args.create.scriptText).toBe('english line 2 GoCollab');
    });

    it('deletes the replaced object when re-recording', async () => {
      setLanguages([lang('tamil', 'Tamil')]);
      setScripts('tamil');
      prismaMock.creatorVoiceSample.findUnique
        .mockResolvedValueOnce({ audioKey: 'creator-voice/old.webm' })
        .mockResolvedValue(null);

      await service.saveSample(USER_ID, { audioKey: goodKey, lineNumber: 1 });

      expect(storageMock.deleteObjectIfExists).toHaveBeenCalledWith(
        'creator-voice/old.webm',
      );
    });

    it('keeps the row when deleting the old object fails', async () => {
      setLanguages([lang('tamil', 'Tamil')]);
      setScripts('tamil');
      prismaMock.creatorVoiceSample.findUnique
        .mockResolvedValueOnce({ audioKey: 'creator-voice/old.webm' })
        .mockResolvedValue(null);
      storageMock.deleteObjectIfExists.mockRejectedValue(new Error('S3 down'));

      await expect(
        service.saveSample(USER_ID, { audioKey: goodKey, lineNumber: 1 }),
      ).resolves.toBeDefined();
      expect(prismaMock.creatorVoiceSample.upsert).toHaveBeenCalled();
    });
  });

  it('404s when the user has no creator profile', async () => {
    prismaMock.creatorProfile.findUnique.mockResolvedValue(null);

    await expect(service.getSection(USER_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
