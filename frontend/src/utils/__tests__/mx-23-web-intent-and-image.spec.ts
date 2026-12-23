import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildMediaProxyUrl } from '../../api/posts';
import { copyImageToClipboard, isImageAttachment } from '../imageClipboard';
import { buildXWebIntentUrl, X_WEB_INTENT_BASE_URL } from '../xWebIntent';

describe('MX-23: X Web Intent special characters & image clipboard QA', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('properly URL-encodes &, #, ?, %, +, newlines, Vietnamese diacritics and emojis', () => {
    const text =
      'Thông báo sự kiện Mezon & X! 🚀🔥\nDòng 2: #MezonBot #NCC+ 100% miễn phí?\nTiếng Việt có dấu: ĂÂĐÊÔƠƯ 🇻🇳';

    const intentUrl = buildXWebIntentUrl({
      text,
      includeUrl: false,
      customUrl: 'https://example.com/ignored-because-unchecked',
    });

    expect(intentUrl.startsWith(`${X_WEB_INTENT_BASE_URL}?`)).toBe(true);

    // Raw query string must NOT contain unescaped &, #, or raw newlines inside the text value
    const rawQuery = intentUrl.slice(X_WEB_INTENT_BASE_URL.length + 1);
    expect(rawQuery).not.toContain('#');
    expect(rawQuery).not.toContain('\n');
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

  it('omits url param when includeUrl is true but customUrl is blank', () => {
    const intentUrl = buildXWebIntentUrl({
      text: 'Chỉ có nội dung text',
      includeUrl: true,
      customUrl: '   ',
    });

    const parsed = new URL(intentUrl);
    expect(parsed.searchParams.get('text')).toBe('Chỉ có nội dung text');
    expect(parsed.searchParams.has('url')).toBe(false);
  });

  it('detects image attachments by mime_type or file extension', () => {
    expect(
      isImageAttachment({
        url: 'https://cdn.mezon.ai/a',
        mime_type: 'image/webp',
        filename: 'banner',
      }),
    ).toBe(true);

    expect(
      isImageAttachment({
        url: 'https://cdn.mezon.ai/photo.JPG',
        mime_type: 'application/octet-stream',
        filename: 'photo.JPG',
      }),
    ).toBe(true);

    expect(
      isImageAttachment({
        url: 'https://cdn.mezon.ai/report.pdf',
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
});
