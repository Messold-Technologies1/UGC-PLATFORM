import { signClickToken, verifyClickToken } from './click-token';

const SECRET = 'test-secret-at-least-16-chars-long';

describe('click-token', () => {
  it('round-trips a payload', () => {
    const token = signClickToken(
      { l: 'log-123', p: 'brand/orders/ord_1?utm_source=notification' },
      SECRET,
    );
    expect(token).toContain('.');
    const decoded = verifyClickToken(token, SECRET);
    expect(decoded).toEqual({
      l: 'log-123',
      p: 'brand/orders/ord_1?utm_source=notification',
    });
  });

  it('rejects a token signed with a different secret', () => {
    const token = signClickToken({ l: 'log-1', p: 'brand/orders/1' }, SECRET);
    expect(verifyClickToken(token, 'another-secret-16-chars')).toBeNull();
  });

  it('rejects a tampered payload (signature no longer matches)', () => {
    const token = signClickToken({ l: 'log-1', p: 'brand/orders/1' }, SECRET);
    const [body, sig] = token.split('.');
    // Forge a different log id while keeping the original signature.
    const forgedBody = Buffer.from(
      JSON.stringify({ l: 'log-999', p: 'brand/orders/1' }),
    )
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(verifyClickToken(`${forgedBody}.${sig}`, SECRET)).toBeNull();
    // And a token with a mangled signature.
    expect(verifyClickToken(`${body}.${sig}x`, SECRET)).toBeNull();
  });

  it('rejects malformed tokens', () => {
    expect(verifyClickToken('', SECRET)).toBeNull();
    expect(verifyClickToken('no-dot', SECRET)).toBeNull();
    expect(verifyClickToken('.sig', SECRET)).toBeNull();
  });
});
