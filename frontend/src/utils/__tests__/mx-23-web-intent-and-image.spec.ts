import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  copyImageToClipboard,
  downloadAttachment,
  isClipboardImageSupported,
  isImageAttachment,
} from '../imageClipboard';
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

  it('copies PNG image directly from cdn.mezon.ai into ClipboardItem as Promise<Blob> without proxy', async () => {
    const sourceUrl = 'https://cdn.mezon.ai/uploads/event-poster.png?token=abc&v=1';
    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => pngBlob,
    } as unknown as Response);

    const writeMock = vi.fn(async (items: FakeClipboardItem[]) => {
      const resolved = await items[0].items['image/png'];
      expect(resolved).toBe(pngBlob);
    });
    class FakeClipboardItem {
      constructor(public readonly items: Record<string, Blob | Promise<Blob>>) {}
    }

    vi.stubGlobal('window', { isSecureContext: true });
    vi.stubGlobal('navigator', {
      clipboard: { write: writeMock },
    });
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);

    expect(isClipboardImageSupported()).toBe(true);
    await copyImageToClipboard(sourceUrl, fetchMock as unknown as typeof fetch);

    expect(fetchMock).toHaveBeenCalledWith(sourceUrl, {
      mode: 'cors',
      cache: 'no-cache',
    });
    expect(writeMock).toHaveBeenCalledTimes(1);
    const writtenItems = writeMock.mock.calls[0][0] as FakeClipboardItem[];
    expect(writtenItems[0].items['image/png']).toBeInstanceOf(Promise);
  });

  it('copies instantaneously from already-loaded <img> element with zero extra fetch calls', async () => {
    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const fetchMock = vi.fn();
    const drawImage = vi.fn();
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue({ drawImage }),
      toBlob: vi.fn((cb: (b: Blob | null) => void) => cb(pngBlob)),
    };
    let capturedBlob: Blob | null = null;
    const writeMock = vi.fn(async (items: FakeClipboardItem[]) => {
      capturedBlob = await items[0].items['image/png'];
    });
    class FakeClipboardItem {
      constructor(public readonly items: Record<string, Blob | Promise<Blob>>) {}
    }

    vi.stubGlobal('window', { isSecureContext: true });
    vi.stubGlobal('navigator', { clipboard: { write: writeMock } });
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('document', { createElement: vi.fn().mockReturnValue(fakeCanvas) });

    const loadedImg = {
      complete: true,
      naturalWidth: 800,
      naturalHeight: 600,
    } as unknown as HTMLImageElement;

    await copyImageToClipboard('https://cdn.mezon.ai/1d74ac4d76401000/photo.png', {
      imgElement: loadedImg,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(drawImage).toHaveBeenCalledWith(loadedImg, 0, 0);
    expect(capturedBlob).toBe(pngBlob);
  });

  it('retries with refreshed signed URL when direct CDN fetch returns 403', async () => {
    const expiredUrl = 'https://cdn.mezon.ai/1d74ac4d76401000/a.png?1798255294-expired';
    const freshUrl = 'https://cdn.mezon.ai/1d74ac4d76401000/a.png?1999999999-fresh';
    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 403 } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        blob: async () => pngBlob,
      } as unknown as Response);
    const refreshUrl = vi.fn().mockResolvedValue(freshUrl);
    const writeMock = vi.fn(async (items: FakeClipboardItem[]) => {
      await items[0].items['image/png'];
    });
    class FakeClipboardItem {
      constructor(public readonly items: Record<string, Blob | Promise<Blob>>) {}
    }

    vi.stubGlobal('window', { isSecureContext: true });
    vi.stubGlobal('navigator', { clipboard: { write: writeMock } });
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);

    await copyImageToClipboard(expiredUrl, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      refreshUrl,
    });

    expect(refreshUrl).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(2, freshUrl, { mode: 'cors', cache: 'no-cache' });
  });

  it('converts non-PNG (JPEG) blob via Canvas to image/png before resolving ClipboardItem', async () => {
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
    let capturedBlob: Blob | null = null;
    const writeMock = vi.fn(async (items: FakeClipboardItem[]) => {
      capturedBlob = await items[0].items['image/png'];
    });

    class FakeClipboardItem {
      constructor(public readonly items: Record<string, Blob | Promise<Blob>>) {}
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

    vi.stubGlobal('window', { isSecureContext: true });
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
    expect(capturedBlob).toBe(convertedPngBlob);
  });

  it('surfaces clear permission or CDN errors when copyImageToClipboard fails', async () => {
    vi.stubGlobal('window', { isSecureContext: false });
    vi.stubGlobal('navigator', { clipboard: { write: vi.fn() } });
    vi.stubGlobal('ClipboardItem', class {});
    expect(isClipboardImageSupported()).toBe(false);
    await expect(copyImageToClipboard('https://cdn.mezon.ai/a.png')).rejects.toThrow(
      /Copy image/i,
    );

    vi.stubGlobal('window', { isSecureContext: true });
    const notAllowed = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    vi.stubGlobal('navigator', {
      clipboard: { write: vi.fn().mockRejectedValue(notAllowed) },
      permissions: { query: vi.fn().mockResolvedValue({ state: 'denied' }) },
    });
    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
    } as unknown as Response);

    await expect(
      copyImageToClipboard('https://cdn.mezon.ai/a.png', okFetch as unknown as typeof fetch),
    ).rejects.toThrow(/Clipboard/i);
  });

  it('downloads attachment directly from cdn.mezon.ai without server proxy', async () => {
    const sourceUrl = 'https://cdn.mezon.ai/uploads/event-poster.png?token=abc&v=1';
    const pngBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => pngBlob,
    } as unknown as Response);

    const clickMock = vi.fn();
    const removeMock = vi.fn();
    const appendChildMock = vi.fn();
    const fakeAnchor = {
      href: '',
      download: '',
      click: clickMock,
      remove: removeMock,
    };

    const createObjectURL = vi.fn().mockReturnValue('blob:mock-direct-cdn');
    const revokeObjectURL = vi.fn();
    const setTimeoutMock = vi.fn();

    vi.stubGlobal('document', {
      createElement: vi.fn().mockReturnValue(fakeAnchor),
      body: { appendChild: appendChildMock },
    });
    vi.stubGlobal('window', { setTimeout: setTimeoutMock });
    vi.spyOn(URL, 'createObjectURL').mockImplementation(createObjectURL);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revokeObjectURL);

    await downloadAttachment(
      { url: sourceUrl, mime_type: 'image/png', filename: 'event-poster.png' },
      fetchMock as unknown as typeof fetch,
    );

    expect(fetchMock).toHaveBeenCalledWith(sourceUrl);
    expect(fakeAnchor.href).toBe('blob:mock-direct-cdn');
    expect(fakeAnchor.download).toBe('event-poster.png');
    expect(clickMock).toHaveBeenCalledTimes(1);
    expect(removeMock).toHaveBeenCalledTimes(1);
  });

  it('throws clear error when direct CDN download fails', async () => {
    const badFetch = vi.fn().mockResolvedValue({ ok: false, status: 404 } as Response);

    await expect(
      downloadAttachment(
        { url: 'https://cdn.mezon.ai/missing.png', mime_type: 'image/png', filename: 'missing.png' },
        badFetch as unknown as typeof fetch,
      ),
    ).rejects.toThrow(/404/);
  });
});
