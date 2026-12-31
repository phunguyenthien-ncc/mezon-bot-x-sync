import { SocialPlatform } from '@prisma/client';
import sharp from 'sharp';
import { MediaService } from '../src/media/media.service';
import {
  appendClanInviteToContent,
  countUnicodeChars,
  formatThreadsText,
  THREADS_MAX_CAROUSEL_ITEMS,
  THREADS_MAX_CHAR_COUNT,
  ThreadsPublisher,
  ThreadsPublishError,
} from '../src/publications/threads.publisher';

function mockJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('ThreadsPublisher (TH-01)', () => {
  describe('formatThreadsText (500-char limit)', () => {
    it('keeps short Vietnamese text intact and appends customUrl when includeUrl=true', () => {
      const result = formatThreadsText('Thông báo mới từ Mezon 🚀', true, 'https://mezon.ai/news');
      expect(result).toBe('Thông báo mới từ Mezon 🚀\n\nhttps://mezon.ai/news');
      expect(countUnicodeChars(result)).toBeLessThanOrEqual(THREADS_MAX_CHAR_COUNT);
    });

    it('does not duplicate customUrl if already present in content', () => {
      const result = formatThreadsText(
        'Xem thêm tại https://mezon.ai/news',
        true,
        'https://mezon.ai/news',
      );
      expect(result).toBe('Xem thêm tại https://mezon.ai/news');
    });

    it('truncates long text cleanly to <= 500 chars while preserving customUrl', () => {
      const longText = `${'Nội dung rất dài về sự kiện công nghệ Mezon '.repeat(20)}hết.`;
      const url = 'https://mezon.ai/events/2026';
      const result = formatThreadsText(longText, true, url);

      expect(countUnicodeChars(result)).toBeLessThanOrEqual(THREADS_MAX_CHAR_COUNT);
      expect(result.endsWith(`\n\n${url}`)).toBe(true);
      expect(result).toContain('…\n\nhttps://mezon.ai/events/2026');
    });

    it('handles emojis cleanly without splitting surrogate pairs at 500 chars', () => {
      const emojiText = '🔥'.repeat(550);
      const result = formatThreadsText(emojiText, false, null);

      expect(countUnicodeChars(result)).toBe(THREADS_MAX_CHAR_COUNT);
      expect(result.endsWith('…')).toBe(true);
    });

    it('appends clan invite link cleanly without duplicating when already present', () => {
      expect(
        appendClanInviteToContent('Bài đăng mới', 'https://mezon.ai/invite/abc', 'Tham gia clan:'),
      ).toBe('Bài đăng mới\n\nTham gia clan: https://mezon.ai/invite/abc');

      expect(
        appendClanInviteToContent(
          'Bài đăng mới\n\nhttps://mezon.ai/invite/abc',
          'https://mezon.ai/invite/abc',
          'Tham gia clan:',
        ),
      ).toBe('Bài đăng mới\n\nhttps://mezon.ai/invite/abc');

      expect(appendClanInviteToContent('Bài đăng mới', null, 'Tham gia clan:')).toBe(
        'Bài đăng mới',
      );
    });
  });

  describe('publish()', () => {
    const noopSleep = jest.fn().mockResolvedValue(undefined);

    beforeEach(() => {
      noopSleep.mockClear();
    });

    it('publishes text-only post via 2-step Threads API and fetches permalink', async () => {
      const calls: Array<{ url: string; method?: string; body?: string }> = [];
      const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, method: init?.method, body: String(init?.body ?? '') });

        if (url.endsWith('/12345/threads')) {
          return mockJsonResponse({ id: 'container-text-1' });
        }
        if (url.endsWith('/12345/threads_publish')) {
          return mockJsonResponse({ id: 'threads-post-999' });
        }
        if (url.includes('/threads-post-999?fields=permalink')) {
          return mockJsonResponse({ permalink: 'https://www.threads.net/@tester/post/ABC' });
        }
        throw new Error(`Unexpected URL: ${url}`);
      }) as unknown as typeof fetch;

      const publisher = new ThreadsPublisher();
      expect(publisher.platform).toBe(SocialPlatform.threads);

      const result = await publisher.publish(
        {
          postId: 'post-1',
          content: 'Xin chào Threads!',
          includeUrl: false,
          customUrl: null,
          attachments: [],
          accessToken: 'secret-threads-token',
          externalAccountId: '12345',
        },
        { fetchImpl: fetchMock, sleepImpl: noopSleep },
      );

      expect(result).toEqual({
        externalPostId: 'threads-post-999',
        externalUrl: 'https://www.threads.net/@tester/post/ABC',
      });
      expect(calls[0].body).toContain('media_type=TEXT');
      expect(calls[0].body).toContain('text=Xin+ch%C3%A0o+Threads%21');
      expect(calls[1].body).toContain('creation_id=container-text-1');
    });

    it('publishes single image post, refreshes Mezon CDN signature, and polls container status', async () => {
      const calls: Array<{ url: string; body?: string }> = [];
      let statusPollCount = 0;

      const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, body: String(init?.body ?? '') });

        if (url.endsWith('/12345/threads')) {
          return mockJsonResponse({ id: 'container-img-1' });
        }
        if (url.includes('/container-img-1?fields=status')) {
          statusPollCount += 1;
          return mockJsonResponse({
            status: statusPollCount === 1 ? 'IN_PROGRESS' : 'FINISHED',
          });
        }
        if (url.endsWith('/12345/threads_publish')) {
          return mockJsonResponse({ id: 'threads-img-post-1' });
        }
        if (url.includes('/threads-img-post-1?fields=permalink')) {
          return mockJsonResponse({ permalink: 'https://www.threads.net/@tester/post/IMG1' });
        }
        throw new Error(`Unexpected URL: ${url}`);
      }) as unknown as typeof fetch;

      const getCdnSignature = jest.fn().mockResolvedValue('signature=sig_fresh_123');
      const publisher = new ThreadsPublisher();

      const result = await publisher.publish(
        {
          postId: 'post-2',
          content: 'Ảnh sự kiện',
          includeUrl: false,
          customUrl: null,
          attachments: [
            {
              url: `https://cdn.mezon.ai/${BigInt('2089359329672040448').toString(16)}/photo.png`,
              mime_type: 'image/png',
              filename: 'photo.png',
            },
          ],
          accessToken: 'secret-token',
          externalAccountId: '12345',
        },
        {
          fetchImpl: fetchMock,
          sleepImpl: noopSleep,
          getCdnSignature,
          pollIntervalMs: 1,
        },
      );

      expect(result.externalPostId).toBe('threads-img-post-1');
      expect(getCdnSignature).toHaveBeenCalledWith('2089359329672040448');
      expect(calls[0].body).toContain('media_type=IMAGE');
      expect(decodeURIComponent(calls[0].body ?? '')).toContain('signature=sig_fresh_123');
      expect(statusPollCount).toBe(2);
      expect(noopSleep).toHaveBeenCalledTimes(1);
    });

    it('publishes carousel (2-20 images) and caps attachments at 20 items', async () => {
      const containerCreates: string[] = [];
      let itemCounter = 0;

      const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = String(init?.body ?? '');

        if (url.endsWith('/12345/threads')) {
          containerCreates.push(body);
          if (body.includes('is_carousel_item=true')) {
            itemCounter += 1;
            return mockJsonResponse({ id: `item-${itemCounter}` });
          }
          if (body.includes('media_type=CAROUSEL')) {
            return mockJsonResponse({ id: 'carousel-parent-1' });
          }
        }
        if (url.includes('?fields=status')) {
          return mockJsonResponse({ status: 'FINISHED' });
        }
        if (url.endsWith('/12345/threads_publish')) {
          return mockJsonResponse({ id: 'threads-carousel-1' });
        }
        if (url.includes('?fields=permalink')) {
          return mockJsonResponse({ permalink: 'https://www.threads.net/@tester/post/CAR1' });
        }
        throw new Error(`Unexpected URL: ${url}`);
      }) as unknown as typeof fetch;

      const attachments = Array.from({ length: 23 }, (_, i) => ({
        url: `https://example.com/img-${i + 1}.jpg`,
        mime_type: 'image/jpeg',
        filename: `img-${i + 1}.jpg`,
      }));

      const publisher = new ThreadsPublisher();
      const result = await publisher.publish(
        {
          postId: 'post-3',
          content: 'Album ảnh nhiều tấm',
          includeUrl: false,
          customUrl: null,
          attachments,
          accessToken: 'secret-token',
          externalAccountId: '12345',
        },
        { fetchImpl: fetchMock, sleepImpl: noopSleep, pollIntervalMs: 1 },
      );

      expect(result.externalPostId).toBe('threads-carousel-1');
      expect(itemCounter).toBe(THREADS_MAX_CAROUSEL_ITEMS);
      const carouselParentCall = containerCreates[containerCreates.length - 1];
      expect(carouselParentCall).toContain('media_type=CAROUSEL');
      expect(decodeURIComponent(carouselParentCall)).toContain('children=item-1,item-2');
      expect(decodeURIComponent(carouselParentCall)).toContain('item-20');
      expect(decodeURIComponent(carouselParentCall)).not.toContain('item-21');
    });

    it('rejects empty content with no valid images as non-retryable', async () => {
      const publisher = new ThreadsPublisher();
      await expect(
        publisher.publish({
          postId: 'post-empty',
          content: '   ',
          includeUrl: false,
          customUrl: null,
          attachments: [],
          accessToken: 'tok',
          externalAccountId: '12345',
        }),
      ).rejects.toMatchObject({
        name: 'ThreadsPublishError',
        options: { retryable: false },
      });
    });

    it('classifies 5xx as retryable, 4xx as non-retryable, and redacts access_token from errors', async () => {
      const secret = 'THQWJ_SUPER_SECRET_TOKEN_999';
      const fetch500 = jest.fn(async () =>
        mockJsonResponse({ error: { message: `Server failed for ${secret}`, code: 2 } }, 500),
      ) as unknown as typeof fetch;

      const publisher = new ThreadsPublisher();
      let caught500: unknown;
      try {
        await publisher.publish(
          {
            postId: 'p-500',
            content: 'Hello',
            includeUrl: false,
            customUrl: null,
            attachments: [],
            accessToken: secret,
            externalAccountId: '12345',
          },
          { fetchImpl: fetch500, sleepImpl: noopSleep },
        );
      } catch (err) {
        caught500 = err;
      }

      expect(caught500).toBeInstanceOf(ThreadsPublishError);
      expect((caught500 as ThreadsPublishError).options.retryable).toBe(true);
      expect((caught500 as ThreadsPublishError).message).not.toContain(secret);
      expect((caught500 as ThreadsPublishError).message).toContain('[REDACTED]');

      const fetch400 = jest.fn(async () =>
        mockJsonResponse(
          {
            error: {
              message: 'An unknown error occurred',
              error_user_msg: 'Image aspect ratio is not supported',
              code: 190,
              error_subcode: 2207026,
            },
          },
          400,
        ),
      ) as unknown as typeof fetch;

      let caught400: unknown;
      try {
        await publisher.publish(
          {
            postId: 'p-400',
            content: 'Hello',
            includeUrl: false,
            customUrl: null,
            attachments: [],
            accessToken: secret,
            externalAccountId: '12345',
          },
          { fetchImpl: fetch400, sleepImpl: noopSleep },
        );
      } catch (err) {
        caught400 = err;
      }

      expect(caught400).toBeInstanceOf(ThreadsPublishError);
      expect((caught400 as ThreadsPublishError).options).toMatchObject({
        retryable: false,
        statusCode: 400,
        code: 190,
      });
      expect((caught400 as ThreadsPublishError).message).toContain(
        'Image aspect ratio is not supported',
      );
      expect((caught400 as ThreadsPublishError).message).toContain('subcode=2207026');
    });

    it('uses prepareThreadsImageUrl and always invokes cleanup after publishing', async () => {
      const cleanup = jest.fn();
      const prepareThreadsImageUrl = jest.fn(async () => ({
        url: 'https://litter.catbox.moe/compressed.jpg',
        compressed: true,
        cleanup,
      }));

      const sentUrls: string[] = [];
      const fetchMock = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        if (u.endsWith('/threads') && init?.method === 'POST') {
          const params = new URLSearchParams(String(init.body ?? ''));
          sentUrls.push(params.get('image_url') ?? '');
          return mockJsonResponse({ id: 'img-container-1' });
        }
        if (u.includes('fields=status')) {
          return mockJsonResponse({ status: 'FINISHED' });
        }
        if (u.endsWith('/threads_publish')) {
          return mockJsonResponse({ id: 'published-1' });
        }
        return mockJsonResponse({ permalink: 'https://www.threads.net/@u/post/1' });
      }) as unknown as typeof fetch;

      const publisher = new ThreadsPublisher();
      const result = await publisher.publish(
        {
          postId: 'p-compress',
          content: 'Heavy photo',
          includeUrl: false,
          customUrl: null,
          attachments: [
            {
              url: 'https://cdn.mezon.ai/heavy.png',
              filename: 'heavy.png',
              mime_type: 'image/png',
            },
          ],
          accessToken: 'tok',
          externalAccountId: '12345',
        },
        { fetchImpl: fetchMock, sleepImpl: noopSleep, prepareThreadsImageUrl },
      );

      expect(result.externalPostId).toBe('published-1');
      expect(sentUrls).toEqual(['https://litter.catbox.moe/compressed.jpg']);
      expect(cleanup).toHaveBeenCalledTimes(1);
    });
  });

  describe('MediaService Threads image compression & Facebook temp CDN relay', () => {
    const publicLookup = async () => [{ address: '93.184.216.34' }];

    it('skips compression when HEAD reports small JPEG/PNG image', async () => {
      const mediaService = new MediaService();
      const fetchMock = jest.fn(async () => ({
        ok: true,
        status: 200,
        headers: new Headers({
          'content-length': String(1024 * 1024),
          'content-type': 'image/png',
        }),
      })) as unknown as typeof fetch;

      const res = await mediaService.prepareThreadsImageUrl('https://cdn.mezon.ai/small.png', {
        fetchImpl: fetchMock,
        lookup: publicLookup,
      });

      expect(res).toEqual({
        url: 'https://cdn.mezon.ai/small.png',
        compressed: false,
      });
    });

    it('throws clear 8MB PayloadTooLargeException when no active Facebook account is available', async () => {
      const mediaService = new MediaService();
      const fetchMock = jest.fn(async () => ({
        ok: true,
        status: 200,
        headers: new Headers({
          'content-length': String(24 * 1024 * 1024),
          'content-type': 'image/png',
        }),
      })) as unknown as typeof fetch;

      await expect(
        mediaService.prepareThreadsImageUrl('https://cdn.mezon.ai/heavy.png', {
          fetchImpl: fetchMock,
          lookup: publicLookup,
        }),
      ).rejects.toThrow(/vượt quá giới hạn 8MB của Threads/);
    });

    it('compresses and relays oversized image via Facebook temp photo CDN (fbcdn.net) when active Facebook account exists', async () => {
      const sampleWebp = await sharp({
        create: { width: 64, height: 64, channels: 3, background: { r: 24, g: 119, b: 242 } },
      })
        .webp()
        .toBuffer();

      const mockPrisma = {
        socialAccount: {
          findFirst: jest.fn().mockResolvedValue({
            externalId: '1572236139301216',
            accessToken: 'fb-page-token-123',
          }),
        },
      } as unknown as import('../src/prisma/prisma.service').PrismaService;

      const mediaService = new MediaService(undefined, undefined, mockPrisma);

      const fetchMock = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        if (u.includes('graph.facebook.com/v21.0/1572236139301216/photos') && init?.method === 'POST') {
          return mockJsonResponse({ id: 'temp-photo-999' });
        }
        if (u.includes('graph.facebook.com/v21.0/temp-photo-999?fields=images')) {
          return mockJsonResponse({
            images: [{ source: 'https://scontent.xx.fbcdn.net/v/t39.30808-6/compressed.jpg', width: 2048 }],
          });
        }
        if (init?.method === 'HEAD') {
          return {
            ok: true,
            status: 200,
            headers: new Headers({
              'content-length': String(sampleWebp.byteLength),
              'content-type': 'image/webp',
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers({
            'content-length': String(sampleWebp.byteLength),
            'content-type': 'image/webp',
          }),
          arrayBuffer: async () =>
            sampleWebp.buffer.slice(
              sampleWebp.byteOffset,
              sampleWebp.byteOffset + sampleWebp.byteLength,
            ),
        };
      }) as unknown as typeof fetch;

      const res = await mediaService.prepareThreadsImageUrl('https://cdn.mezon.ai/heavy.webp', {
        fetchImpl: fetchMock,
        lookup: publicLookup,
      });

      expect(res).toEqual({
        url: 'https://scontent.xx.fbcdn.net/v/t39.30808-6/compressed.jpg',
        compressed: true,
      });
    });
  });
});
