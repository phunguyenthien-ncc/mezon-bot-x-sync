import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildMediaProxyUrl } from '../../api/client';
import { copyImageToClipboard, isImageAttachment } from '../imageClipboard';
import {
  buildXWebIntentUrl,
  composeXIntentText,
  countTotalXCharacters,
  formatClanInviteLine,
  openXWebIntent,
  X_WEB_INTENT_BASE_URL,
} from '../xWebIntent';

describe('MX-23: X Web Intent special characters & image clipboard QA', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('properly URL-encodes &, #, ?, %, +, =, CRLF/LF newlines, Vietnamese diacritics and emojis', () => {
    const text =
      'Thông báo sự kiện Mezon & X! 🚀🔥\r\nDòng 2: #MezonBot #NCC+ a=1&b=2 100% miễn phí?\nTiếng Việt có dấu: ĂÂĐÊÔƠƯ 🇻🇳';

    const intentUrl = buildXWebIntentUrl({
      text,
      includeUrl: false,
      customUrl: 'https://example.com/ignored-because-unchecked',
    });

    expect(intentUrl.startsWith(`${X_WEB_INTENT_BASE_URL}?`)).toBe(true);

    // Raw query string must NOT contain unescaped &, #, or raw newlines inside the text value
    const rawQuery = intentUrl.slice(X_WEB_INTENT_BASE_URL.length + 1);
    expect(rawQuery).not.toContain('&');
    expect(rawQuery).not.toContain('#');
    expect(rawQuery).not.toContain('\n');
    expect(rawQuery).not.toContain('\r');
    expect(rawQuery).not.toContain('url=');

    // Decoding via URL/URLSearchParams must restore the exact original text verbatim
    const parsed = new URL(intentUrl);
    expect(parsed.origin + parsed.pathname).toBe(X_WEB_INTENT_BASE_URL);
    expect(parsed.searchParams.get('text')).toBe(text);
    expect(parsed.searchParams.get('url')).toBeNull();
  });

  it('includes url param when includeUrl is true and customUrl has query params with & and #', () => {
    const text = 'Xem chi tiết tại đây 👇';
    const customUrl = 'https://mezon.ai/share?post=123&ref=x_sync#section-2';

    const intentUrl = buildXWebIntentUrl({
      text,
      includeUrl: true,
      customUrl: `  ${customUrl}  `,
    });

    const parsed = new URL(intentUrl);
    expect(parsed.searchParams.get('text')).toBe(text);
    expect(parsed.searchParams.get('url')).toBe(customUrl);
  });

  it('handles empty/whitespace text and blank customUrl cleanly', () => {
    expect(
      buildXWebIntentUrl({
        text: '   ',
        includeUrl: false,
        customUrl: null,
      }),
    ).toBe(X_WEB_INTENT_BASE_URL);

    const urlOnly = buildXWebIntentUrl({
      text: '   ',
      includeUrl: true,
      customUrl: 'https://mezon.ai/post/1',
    });
    const parsed = new URL(urlOnly);
    expect(parsed.searchParams.has('text')).toBe(false);
    expect(parsed.searchParams.get('url')).toBe('https://mezon.ai/post/1');

    const textOnly = buildXWebIntentUrl({
      text: 'Chỉ có nội dung text',
      includeUrl: true,
      customUrl: '   ',
    });
    expect(new URL(textOnly).searchParams.has('url')).toBe(false);
  });

  it('openXWebIntent opens a new tab with noopener,noreferrer and returns the built URL', () => {
    const openMock = vi.fn().mockReturnValue({});
    vi.stubGlobal('window', { open: openMock });

    const url = openXWebIntent({
      text: 'Test #Mezon & X',
      includeUrl: true,
      customUrl: 'https://mezon.ai/demo',
    });

    expect(openMock).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer');
    expect(new URL(url).searchParams.get('text')).toBe('Test #Mezon & X');
    expect(new URL(url).searchParams.get('url')).toBe('https://mezon.ai/demo');
  });

  it('appends clan invite prefix and link on the last line of X intent text', () => {
    expect(formatClanInviteLine('https://mezon.ai/invite/abc', 'Tham gia clan:')).toBe(
      'Tham gia clan: https://mezon.ai/invite/abc',
    );
    expect(formatClanInviteLine('https://mezon.ai/invite/abc', '   ')).toBe(
      'https://mezon.ai/invite/abc',
    );

    const composed = composeXIntentText({
      text: 'Thông báo mới!\n\n',
      includeClanInvite: true,
      clanInviteUrl: 'https://mezon.ai/invite/abc',
      clanInvitePrefix: 'Tham gia clan:',
    });
    expect(composed).toBe('Thông báo mới!\nTham gia clan: https://mezon.ai/invite/abc');

    const intentUrl = buildXWebIntentUrl({
      text: 'Thông báo mới!',
      includeUrl: true,
      customUrl: 'https://mezon.ai/blog/1',
      includeClanInvite: true,
      clanInviteUrl: 'https://mezon.ai/invite/abc',
      clanInvitePrefix: 'Join clan:',
    });
    const parsed = new URL(intentUrl);
    expect(parsed.searchParams.get('text')).toBe(
      'Thông báo mới!\nhttps://mezon.ai/blog/1\nJoin clan: https://mezon.ai/invite/abc',
    );
    expect(parsed.searchParams.get('url')).toBeNull();

    expect(
      countTotalXCharacters({
        text: 'Hello',
        includeUrl: true,
        customUrl: 'https://mezon.ai/blog/1',
        includeClanInvite: true,
        clanInviteUrl: 'https://mezon.ai/i',
        clanInvitePrefix: 'Clan:',
      }),
    ).toBe('Hello\nhttps://mezon.ai/blog/1\nClan: https://mezon.ai/i'.length);
  });

  it('detects image attachments by mime_type or file extension even with query/hash params', () => {
    expect(
      isImageAttachment({
        url: 'https://cdn.mezon.ai/a',
        mime_type: 'image/webp',
        filename: 'banner',
      }),
    ).toBe(true);

    expect(
      isImageAttachment({
        url: 'https://cdn.mezon.ai/photo.png?token=abc&v=1#top',
        mime_type: 'application/octet-stream',
        filename: '',
      }),
    ).toBe(true);

    expect(
      isImageAttachment({
        url: 'https://cdn.mezon.ai/report.pdf?dl=1',
        mime_type: 'application/pdf',
        filename: 'report.pdf',
      }),
    ).toBe(false);
  });

  it('copies PNG image via /api/media/proxy into navigator.clipboard.write', async () => {
    const sourceUrl = 'https://cdn.mezon.ai/uploads/event-poster.png?token=abc&v=1';
    const expectedProxyUrl = buildMediaProxyUrl(sourceUrl);
    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => pngBlob,
    } as unknown as Response);

    const writeMock = vi.fn().mockResolvedValue(undefined);
    class FakeClipboardItem {
      constructor(public readonly items: Record<string, Blob>) {}
    }

    vi.stubGlobal('navigator', {
      clipboard: { write: writeMock },
    });
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);

    await copyImageToClipboard(sourceUrl, fetchMock as unknown as typeof fetch);

    expect(fetchMock).toHaveBeenCalledWith(expectedProxyUrl);
    expect(writeMock).toHaveBeenCalledTimes(1);

    const writtenItems = writeMock.mock.calls[0][0] as FakeClipboardItem[];
    expect(writtenItems).toHaveLength(1);
    expect(writtenItems[0].items['image/png']).toBe(pngBlob);
  });

  it('converts non-PNG (JPEG) blob via Canvas to image/png before copying to clipboard', async () => {
    const jpegBlob = new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' });
    const convertedPngBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => jpegBlob,
    } as unknown as Response);

    const drawImage = vi.fn();
    const toBlob = vi.fn((cb: (b: Blob | null) => void, mimeType?: string) => {
      expect(mimeType).toBe('image/png');
      cb(convertedPngBlob);
    });
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue({ drawImage }),
      toBlob,
    };

    const createObjectURL = vi.fn().mockReturnValue('blob:mock-jpeg');
    const revokeObjectURL = vi.fn();
    const writeMock = vi.fn().mockResolvedValue(undefined);

    class FakeClipboardItem {
      constructor(public readonly items: Record<string, Blob>) {}
    }
    class FakeImage {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }

    vi.stubGlobal('navigator', { clipboard: { write: writeMock } });
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('document', { createElement: vi.fn().mockReturnValue(fakeCanvas) });
    vi.spyOn(URL, 'createObjectURL').mockImplementation(createObjectURL);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revokeObjectURL);

    await copyImageToClipboard(
      'https://cdn.mezon.ai/photo.jpg',
      fetchMock as unknown as typeof fetch,
    );

    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-jpeg');
    expect(writeMock).toHaveBeenCalledTimes(1);
    const writtenItems = writeMock.mock.calls[0][0] as FakeClipboardItem[];
    expect(writtenItems[0].items['image/png']).toBe(convertedPngBlob);
  });

  it('throws clear errors when clipboard is unsupported or proxy returns HTTP error', async () => {
    vi.stubGlobal('navigator', {});
    await expect(copyImageToClipboard('https://cdn.mezon.ai/a.png')).rejects.toThrow(
      /Clipboard/i,
    );

    vi.stubGlobal('navigator', { clipboard: { write: vi.fn() } });
    vi.stubGlobal('ClipboardItem', class {});
    const badFetch = vi.fn().mockResolvedValue({ ok: false, status: 502 } as Response);

    await expect(
      copyImageToClipboard('https://cdn.mezon.ai/a.png', badFetch as unknown as typeof fetch),
    ).rejects.toThrow(/502/);
  });
});
