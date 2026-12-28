import {
  appendCdnSignature,
  extractChannelIdFromMezonCdnUrl,
  mezonCdnUrlFor,
  parseRawAttachments,
  resolveParsedAttachments,
  toHexFolderId,
} from '../src/mezon/attachment-url';

describe('Mezon attachment-url utilities', () => {
  it('converts numeric channel/thread IDs to Hex folder and back', () => {
    expect(toHexFolderId('2072976348904689664')).toBe('1cc4b10198401000');
    expect(toHexFolderId('')).toBe('0000000000000000');
    expect(
      extractChannelIdFromMezonCdnUrl(
        'https://cdn.mezon.ai/1cc4b10198401000/2135666742347698176_pasted_image.png',
      ),
    ).toBe('2072976348904689664');
  });

  it('normalizes bare presign IDs and folderless Mezon CDN URLs with Hex folder', () => {
    expect(
      mezonCdnUrlFor(
        '2135666742347698176_pasted_image_1798017607140_0',
        '2072976348904689664',
        'cdn.mezon.ai',
      ),
    ).toBe(
      'https://cdn.mezon.ai/1cc4b10198401000/2135666742347698176_pasted_image_1798017607140_0',
    );

    expect(
      mezonCdnUrlFor('https://cdn.komu.vn/2097232515835105280.xlsx?1798017607-abc', '1950583386749800448'),
    ).toBe('https://cdn.komu.vn/1b11dd4170001000/2097232515835105280.xlsx?1798017607-abc');

    expect(mezonCdnUrlFor('https://example.com/photo.png', '2072976348904689664')).toBe(
      'https://example.com/photo.png',
    );
  });

  it('appends bare CDN signature (?sig) only on Mezon CDN hosts and replaces stale bare signatures', () => {
    const sig = '1798020000-abcdef123456';
    expect(
      appendCdnSignature('https://cdn.mezon.ai/1cc4b10198401000/img.png', sig),
    ).toBe(`https://cdn.mezon.ai/1cc4b10198401000/img.png?${sig}`);

    // Replace old bare signature (including raw base64 "=" or URL-encoded "%3D" padding)
    expect(
      appendCdnSignature('https://cdn.mezon.ai/1cc4b10198401000/img.png?1798010000-old', sig),
    ).toBe(`https://cdn.mezon.ai/1cc4b10198401000/img.png?${sig}`);
    expect(
      appendCdnSignature(
        'https://cdn.mezon.ai/1d74ac4d76401000/2136664133037199364_image.png?1798255294-MHjNThGxlgmDFPf/kByx2G2J6Sp2h7RqJ8MsRtebNuY=',
        sig,
      ),
    ).toBe(`https://cdn.mezon.ai/1d74ac4d76401000/2136664133037199364_image.png?${sig}`);
    expect(
      appendCdnSignature(
        'https://cdn.mezon.ai/1d74ac4d76401000/2136664133037199364_image.png?1798255294-MHjNThGxlgmDFPf%2FkByx2G2J6Sp2h7RqJ8MsRtebNuY%3D',
        sig,
      ),
    ).toBe(`https://cdn.mezon.ai/1d74ac4d76401000/2136664133037199364_image.png?${sig}`);

    // Append with & when existing key=value query params exist
    expect(
      appendCdnSignature('https://cdn.komu.vn/1cc4b10198401000/img.png?v=1', sig),
    ).toBe(`https://cdn.komu.vn/1cc4b10198401000/img.png?v=1&${sig}`);

    // Untouched for non-Mezon hosts
    expect(appendCdnSignature('https://images.example.com/img.png', sig)).toBe(
      'https://images.example.com/img.png',
    );
  });

  it('recursively parses presign_finish from JSON content, skips cycles and SDK noise', () => {
    const cyclic: Record<string, unknown> = {
      channel_id: '2072976348904689664',
      content: JSON.stringify({
        t: 'tét',
        presign_finish: ['2135666742347698176_pasted_image_1798017607140_0'],
      }),
      messageDB: { path: './mezon-cache/mezon-messages-cache.db' },
      gateway: { url: 'https://gw.mezon.ai:443' },
    };
    cyclic.self = cyclic;

    const parsed = parseRawAttachments(cyclic, undefined, 'cdn.mezon.ai');
    expect(parsed).toEqual([
      {
        filename: '2135666742347698176_pasted_image_1798017607140_0',
        filetype: '',
        url: 'https://cdn.mezon.ai/1cc4b10198401000/2135666742347698176_pasted_image_1798017607140_0',
      },
    ]);
  });

  it('probes extensionless presign IDs via HEAD with ?signature and resolves real extension + MIME', async () => {
    const sig = '1798020000-valid-sig';
    const expectedUrl = `https://cdn.mezon.ai/1cc4b10198401000/2135666742347698176_pasted_image_1798017607140_0.png?${sig}`;

    const fetchImpl = jest.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target === expectedUrl) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'image/png' }),
        } as Response;
      }
      return { ok: false, status: 404, headers: new Headers() } as Response;
    }) as unknown as typeof fetch;

    const resolved = await resolveParsedAttachments(
      [
        {
          filename: '2135666742347698176_pasted_image_1798017607140_0',
          filetype: '',
          url: 'https://cdn.mezon.ai/1cc4b10198401000/2135666742347698176_pasted_image_1798017607140_0',
        },
      ],
      {
        signature: sig,
        channelId: '2072976348904689664',
        fetchImpl,
      },
    );

    expect(resolved).toEqual([
      {
        url: expectedUrl,
        mime_type: 'image/png',
        filename: '2135666742347698176_pasted_image_1798017607140_0.png',
      },
    ]);
  });
});
