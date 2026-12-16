import { createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StorageService } from './storage.service';

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn(async () => 'https://signed.example.com/upload'),
}));

// Declared with the command parameter the real S3Client.send takes: without it
// TypeScript infers empty call tuples, so mock.calls[0][0] is unindexable.
const sendMock = jest.fn(async (_command: unknown) => ({}));

jest.mock('@aws-sdk/client-s3', () => {
  const actual = jest.requireActual('@aws-sdk/client-s3');
  return {
    ...actual,
    S3Client: jest.fn(() => ({ send: sendMock })),
  };
});

describe('StorageService', () => {
  const config = {
    getOrThrow: jest.fn((key: string) => {
      const map: Record<string, string> = {
        AWS_REGION: 'us-east-1',
        AWS_S3_ACCESS_KEY_ID: 'test',
        AWS_S3_SECRET_ACCESS_KEY: 'test',
        S3_BUCKET_NAME: 'bucket',
        CDN_BASE_URL: 'https://cdn.example.com/',
      };
      const value = map[key];
      if (!value) throw new Error(`Missing ${key}`);
      return value;
    }),
    get: jest.fn((key: string, fallback?: unknown) => {
      if (key === 'S3_UPLOAD_URL_TTL_SECONDS') return 900;
      return fallback as any;
    }),
  };

  it('rejects, rather than crashing the process, when the source stream errors', async () => {
    // `createReadStream` on a missing path emits 'error' asynchronously. Before
    // this was handled, that unhandled event took the whole process down —
    // which is how a poster backfill died 250 rows into a 2546-row run instead
    // of failing that one row.
    const storage = new StorageService(config as never);
    const missing = createReadStream(
      join(tmpdir(), `storage-spec-does-not-exist-${Date.now()}`),
    );

    await expect(
      storage.uploadStream({
        key: 'creator-portfolio/c1/thumbnails/x.jpg',
        body: missing,
        contentType: 'image/jpeg',
      }),
    ).rejects.toThrow(/ENOENT/);
  });

  it('builds a CDN url for a key', () => {
    const storage = new StorageService(config as any);
    expect(storage.buildCdnUrl('creator-profile/u1/a.jpg')).toBe(
      'https://cdn.example.com/creator-profile/u1/a.jpg',
    );
  });

  it('buildObjectKey creates a creator intro video key (existing profile)', () => {
    const storage = new StorageService(config as any);
    const key = storage.buildObjectKey({
      kind: 'creator_intro_video',
      userId: 'u1',
      creatorProfileId: 'c1',
      contentType: 'video/mp4',
    });
    expect(key.startsWith('creator-profile/c1/intro/')).toBe(true);
    expect(key.endsWith('.mp4')).toBe(true);
  });

  it('buildObjectKey rejects creator intro video without creatorProfileId', () => {
    const storage = new StorageService(config as any);
    expect(() =>
      storage.buildObjectKey({
        kind: 'creator_intro_video',
        userId: 'u1',
        contentType: 'video/mp4',
      } as any),
    ).toThrow('creatorProfileId is required');
  });

  it('deletes an object when a key is provided', async () => {
    sendMock.mockClear();
    const storage = new StorageService(config as any);
    await storage.deleteObjectIfExists('brand-logo/b1/a.jpg');
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it('buildObjectKey creates a temporary brand pronunciation audio key', () => {
    const storage = new StorageService(config as any);
    const key = storage.buildObjectKey({
      kind: 'brand_pronunciation_audio',
      userId: 'u1',
      contentType: 'audio/webm',
    });
    expect(key.startsWith('brand-pronunciation-temp/u1/')).toBe(true);
    expect(key.endsWith('.webm')).toBe(true);
  });

  it('buildObjectKey creates a temporary brief product image key', () => {
    const storage = new StorageService(config as any);
    const key = storage.buildObjectKey({
      kind: 'brief_product_image',
      userId: 'u1',
      contentType: 'image/png',
    });
    expect(key.startsWith('brief-product-temp/u1/')).toBe(true);
    expect(key.endsWith('.png')).toBe(true);
  });

  it('finalizes temporary brief product image key', async () => {
    sendMock.mockClear();
    const storage = new StorageService(config as any);
    const finalKey = await storage.finalizeBriefProductImageKey({
      tempKey: 'brief-product-temp/u1/a.png',
      briefId: 'b1',
    });
    expect(finalKey).toBe('brief-product/b1/a.png');
    expect(sendMock).toHaveBeenCalledTimes(2);
  });

  it('presigns brief pronunciation audio to a TEMP key, which is why it must be finalized', () => {
    // The brief form presigns through the brand-profile endpoint, which passes
    // no brandProfileId — so the browser always uploads to a temp prefix. A
    // brief that stores this key as-is ends up serving a 403 once the object
    // goes, which is exactly what happened before it was finalized.
    const storage = new StorageService(config as any);
    const key = storage.buildObjectKey({
      kind: 'brand_pronunciation_audio',
      userId: 'u1',
      contentType: 'audio/webm',
    });
    expect(key.startsWith('brand-pronunciation-temp/u1/')).toBe(true);
    expect(key.endsWith('.webm')).toBe(true);
  });

  it('finalizes a brief pronunciation audio key under the brief, not a brand', async () => {
    // Keyed on the brief because an agency-placed brief has no brandId at all,
    // and kept under the same brand-pronunciation/ prefix as profile audio so
    // one serving rule covers both.
    sendMock.mockClear();
    const storage = new StorageService(config as any);
    const finalKey = await storage.finalizeBriefPronunciationAudioKey({
      tempKey: 'brand-pronunciation-temp/u1/a.webm',
      briefId: 'b1',
    });
    expect(finalKey).toBe('brand-pronunciation/brief/b1/a.webm');
    // Copy, then delete the temp object.
    expect(sendMock).toHaveBeenCalledTimes(2);
  });

  it('does not copy a brief pronunciation audio key that is already final', async () => {
    sendMock.mockClear();
    const storage = new StorageService(config as any);
    const finalKey = await storage.finalizeBriefPronunciationAudioKey({
      tempKey: 'brand-pronunciation/brief/b1/a.webm',
      briefId: 'b1',
    });
    expect(finalKey).toBe('brand-pronunciation/brief/b1/a.webm');
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('copies a parent brief pronunciation audio to a fork without deleting it', async () => {
    // A fork that shared the parent's object would lose its audio the moment
    // the parent replaced it, so it gets its own copy — and the parent's stays.
    sendMock.mockClear();
    const storage = new StorageService(config as any);
    const forkKey = await storage.copyBriefPronunciationAudioToBrief({
      sourceKey: 'brand-pronunciation/brief/b1/a.webm',
      briefId: 'b2',
    });
    expect(forkKey).toBe('brand-pronunciation/brief/b2/a.webm');
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it('buildObjectKey creates an order chat voice message key', () => {
    const storage = new StorageService(config as any);
    const key = storage.buildObjectKey({
      kind: 'order_chat_voice_message',
      userId: 'u1',
      orderId: 'o1',
      contentType: 'audio/webm',
    });
    expect(key.startsWith('order-chat-voice/o1/u1/')).toBe(true);
    expect(key.endsWith('.webm')).toBe(true);
  });

  it('isOrderChatVoiceKeyForUser validates ownership', () => {
    const storage = new StorageService(config as any);
    expect(
      storage.isOrderChatVoiceKeyForUser(
        'o1',
        'u1',
        'order-chat-voice/o1/u1/abc.webm',
      ),
    ).toBe(true);
    expect(
      storage.isOrderChatVoiceKeyForUser(
        'o2',
        'u1',
        'order-chat-voice/o1/u1/abc.webm',
      ),
    ).toBe(false);
  });

  it('mimeTypeFromObjectKey resolves audio extensions', () => {
    const storage = new StorageService(config as any);
    expect(storage.mimeTypeFromObjectKey('order-chat-voice/o1/u1/a.webm')).toBe(
      'audio/webm',
    );
    expect(storage.mimeTypeFromObjectKey('order-chat-voice/o1/u1/a.m4a')).toBe(
      'audio/mp4',
    );
  });

  it('creates a presigned PUT upload result', async () => {
    const storage = new StorageService(config as any);
    const res = await storage.createPresignedPutUpload({
      key: 'creator-profile/c1/intro/a.mp4',
      contentType: 'video/mp4',
      contentLength: 10,
    });
    expect(res.uploadUrl).toBe('https://signed.example.com/upload');
    expect(res.headers['Content-Type']).toBe('video/mp4');
    expect(res.cdnUrl).toBe(
      'https://cdn.example.com/creator-profile/c1/intro/a.mp4',
    );
  });

  it('copies an order delivery asset into the portfolio prefix, keeping the source', async () => {
    sendMock.mockClear();
    const storage = new StorageService(config as any);
    const destKey = await storage.copyOrderAssetToPortfolio({
      sourceKey: 'order-deliveries/o1/r2/final.mp4',
      creatorProfileId: 'c1',
    });

    // Lands under the creator's portfolio videos prefix, keeping the extension.
    expect(destKey.startsWith('creator-portfolio/c1/videos/')).toBe(true);
    expect(destKey.endsWith('.mp4')).toBe(true);

    // Exactly one S3 op — a copy, never a delete — so the order keeps its object.
    expect(sendMock).toHaveBeenCalledTimes(1);
    const command = sendMock.mock.calls[0][0] as {
      input: { Bucket: string; Key: string; CopySource: string };
    };
    expect(command.input.CopySource).toBe(
      'bucket/order-deliveries/o1/r2/final.mp4',
    );
    expect(command.input.Key).toBe(destKey);
  });

  it('rejects an order asset key with no extension to copy', async () => {
    const storage = new StorageService(config as any);
    await expect(
      storage.copyOrderAssetToPortfolio({
        sourceKey: 'order-deliveries/o1/r2/noext',
        creatorProfileId: 'c1',
      }),
    ).rejects.toThrow('no file extension');
  });
});
