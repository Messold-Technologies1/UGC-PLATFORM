import { describeFetchFailure } from './instagram.client';

/**
 * Node reports every network-level fetch failure as the literal string
 * "fetch failed". Unwrapped, a DNS failure, blocked egress and an expired
 * certificate are indistinguishable — which is exactly what an admin saw on
 * the Instagram page: a row that said nothing beyond "it did not work".
 */
describe('describeFetchFailure', () => {
  it('surfaces the DNS failure hidden under "fetch failed"', () => {
    const err = new TypeError('fetch failed');
    (err as { cause?: unknown }).cause = Object.assign(
      new Error('getaddrinfo ENOTFOUND graph.instagram.com'),
      { code: 'ENOTFOUND' },
    );

    const described = describeFetchFailure(err);
    expect(described).toContain('ENOTFOUND');
    expect(described).toContain('graph.instagram.com');
  });

  it('keeps the undici error code when the message omits it', () => {
    const err = new TypeError('fetch failed');
    (err as { cause?: unknown }).cause = Object.assign(
      new Error('Connect Timeout Error'),
      { code: 'UND_ERR_CONNECT_TIMEOUT' },
    );

    expect(describeFetchFailure(err)).toContain('UND_ERR_CONNECT_TIMEOUT');
  });

  it('does not repeat a code the message already carries', () => {
    const err = new TypeError('fetch failed');
    (err as { cause?: unknown }).cause = Object.assign(
      new Error('connect ECONNREFUSED 157.240.1.1:443'),
      { code: 'ECONNREFUSED' },
    );

    const described = describeFetchFailure(err);
    expect(described.match(/ECONNREFUSED/g)).toHaveLength(1);
  });

  it('lists the per-address attempts of an AggregateError', () => {
    // Happy Eyeballs tries every resolved address; each attempt carries its
    // own reason, and "they all failed" is itself the useful signal.
    const err = new TypeError('fetch failed');
    (err as { cause?: unknown }).cause = Object.assign(
      new AggregateError([
        Object.assign(new Error('connect ETIMEDOUT 157.240.1.1:443'), {
          code: 'ETIMEDOUT',
        }),
        Object.assign(new Error('connect EHOSTUNREACH 2a03::1:443'), {
          code: 'EHOSTUNREACH',
        }),
      ]),
      { code: 'ECONNREFUSED' },
    );

    const described = describeFetchFailure(err);
    expect(described).toContain('ETIMEDOUT');
    expect(described).toContain('EHOSTUNREACH');
  });

  it('keeps the top-level text, which says the failure was below HTTP', () => {
    const err = new TypeError('fetch failed');
    (err as { cause?: unknown }).cause = new Error('socket hang up');

    expect(describeFetchFailure(err)).toMatch(/^fetch failed: /);
  });

  it('survives an error with no cause at all', () => {
    expect(describeFetchFailure(new Error('something else'))).toBe(
      'something else',
    );
  });

  it('does not loop on a cause that points at itself', () => {
    const err = new TypeError('fetch failed');
    (err as { cause?: unknown }).cause = err;

    expect(() => describeFetchFailure(err)).not.toThrow();
  });
});
