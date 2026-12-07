import { parseWhatsAppButtons } from './whatsapp-buttons';

/**
 * The config is admin JSON that becomes a WhatsApp send payload, where a value
 * at the wrong index is a hard reject — so anything malformed is dropped.
 */
describe('parseWhatsAppButtons', () => {
  it('keeps well-formed entries', () => {
    expect(
      parseWhatsAppButtons([
        { index: 0, source: 'action' },
        { index: 1, source: 'creator' },
      ]),
    ).toEqual([
      { index: 0, source: 'action' },
      { index: 1, source: 'creator' },
    ]);
  });

  it('returns [] for non-arrays', () => {
    expect(parseWhatsAppButtons(null)).toEqual([]);
    expect(parseWhatsAppButtons(undefined)).toEqual([]);
    expect(parseWhatsAppButtons('[]')).toEqual([]);
    expect(parseWhatsAppButtons({})).toEqual([]);
  });

  it('drops malformed entries without failing the rest', () => {
    expect(
      parseWhatsAppButtons([
        { index: 0, source: 'action' },
        { index: -1, source: 'action' }, // negative index
        { index: 1.5, source: 'action' }, // non-integer
        { index: 2, source: 'nope' }, // unknown source
        { source: 'action' }, // missing index
        null,
        'x',
      ]),
    ).toEqual([{ index: 0, source: 'action' }]);
  });
});
