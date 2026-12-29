import { PublicationStatus, SocialPlatform } from '@prisma/client';
import type { MediaService } from '../src/media/media.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import {
  buildFacebookPostUrl,
  composeFacebookMessage,
  FacebookPublisher,
  FacebookPublishError,
  redactAccessToken,
} from '../src/publications/facebook.publisher';
import { PublicationsService } from '../src/publications/publications.service';

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('FacebookPublisher (FB-01)', () => {
  const PAGE_ID = '1029384756';
  const SECRET_TOKEN = 'EAAG_SUPER_SECRET_TEST_TOKEN_999';

  describe('helpers', () => {
    it('composes message with custom URL only when includeUrl is true and URL not already present', () => {
      expect(composeFacebookMessage('Hello world', false, 'https://ncc.plus')).toBe('Hello world');
      expect(composeFacebookMessage('Hello world', true, 'https://ncc.plus')).toBe(
        'Hello world\n\nhttps://ncc.plus',
      );
      expect(
        composeFacebookMessage('Check https://ncc.plus now', true, 'https://ncc.plus'),
      ).toBe('Check https://ncc.plus now');
      expect(composeFacebookMessage('   ', true, 'https://ncc.plus')).toBe('https://ncc.plus');
    });

    it('builds Facebook post URLs for both composite and simple IDs', () => {
      expect(buildFacebookPostUrl('12345', '12345_67890')).toBe(
        'https://www.facebook.com/12345_67890',
      );
      expect(buildFacebookPostUrl('12345', '67890')).toBe(
        'https://www.facebook.com/12345/posts/67890',
      );
    });

    it('redacts access tokens from error strings', () => {
      expect(redactAccessToken(`Failed with ${SECRET_TOKEN} inside`, SECRET_TOKEN)).toBe(
        'Failed with [REDACTED] inside',
      );
    });
  });

  describe('text-only publishing', () => {
    it('calls /{pageId}/feed with message, optional link, and access_token in body', async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValue(makeJsonResponse({ id: `${PAGE_ID}_11111` }));

      const publisher = new FacebookPublisher(undefined, {
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      const result = await publisher.publish({
        postId: 'post-1',
        content: 'Xin chào Facebook Page!',
        includeUrl: true,
        customUrl: 'https://mezon.ai',
        attachments: [],
        accessToken: SECRET_TOKEN,
        externalAccountId: PAGE_ID,
      });

      expect(result).toEqual({
        externalPostId: `${PAGE_ID}_11111`,
        externalUrl: `https://www.facebook.com/${PAGE_ID}_11111`,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(`https://graph.facebook.com/v21.0/${PAGE_ID}/feed`);
      expect(url).not.toContain(SECRET_TOKEN);
      expect(JSON.parse(String(init.body))).toEqual({
        message: 'Xin chào Facebook Page!\n\nhttps://mezon.ai',
        link: 'https://mezon.ai',
        access_token: SECRET_TOKEN,
      });
    });
  });

  describe('single-photo publishing', () => {
    it('calls /{pageId}/photos with signed URL and caption', async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValue(makeJsonResponse({ id: 'photo-1', post_id: `${PAGE_ID}_22222` }));
      const mediaService = {
        signMediaUrl: jest.fn().mockResolvedValue({
          url: 'https://cdn.mezon.ai/123/img.jpg?signature=fresh',
          signed: true,
        }),
        fetchMedia: jest.fn(),
      } as unknown as MediaService;

      const publisher = new FacebookPublisher(mediaService, {
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      const result = await publisher.publish({
        postId: 'post-2',
        content: 'Bài 1 ảnh cực nét',
        includeUrl: false,
        customUrl: null,
        attachments: [
          {
            url: 'https://cdn.mezon.ai/123/img.jpg',
            mime_type: 'image/jpeg',
            filename: 'img.jpg',
          },
        ],
        accessToken: SECRET_TOKEN,
        externalAccountId: PAGE_ID,
      });

      expect(result).toEqual({
        externalPostId: `${PAGE_ID}_22222`,
        externalUrl: `https://www.facebook.com/${PAGE_ID}_22222`,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(`https://graph.facebook.com/v21.0/${PAGE_ID}/photos`);
      expect(JSON.parse(String(init.body))).toEqual({
        url: 'https://cdn.mezon.ai/123/img.jpg?signature=fresh',
        published: true,
        caption: 'Bài 1 ảnh cực nét',
        access_token: SECRET_TOKEN,
      });
    });

    it('falls back to binary multipart upload via MediaService when URL fetch fails with FB error 324', async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValueOnce(
          makeJsonResponse(
            { error: { message: 'Missing or invalid image file', code: 324 } },
            400,
          ),
        )
        .mockResolvedValueOnce(makeJsonResponse({ id: 'photo-bin-1', post_id: `${PAGE_ID}_33333` }));

      const mediaService = {
        signMediaUrl: jest
          .fn()
          .mockResolvedValue({ url: 'https://cdn.mezon.ai/123/private.png', signed: true }),
        fetchMedia: jest.fn().mockResolvedValue({
          buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
          contentType: 'image/png',
          filename: 'private.png',
        }),
      } as unknown as MediaService;

      const publisher = new FacebookPublisher(mediaService, {
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      const result = await publisher.publish({
        postId: 'post-3',
        content: 'Binary fallback caption',
        includeUrl: false,
        customUrl: null,
        attachments: [
          {
            url: 'https://cdn.mezon.ai/123/private.png',
            mime_type: 'image/png',
            filename: 'private.png',
          },
        ],
        accessToken: SECRET_TOKEN,
        externalAccountId: PAGE_ID,
      });

      expect(result.externalPostId).toBe(`${PAGE_ID}_33333`);
      expect(mediaService.fetchMedia).toHaveBeenCalledWith('https://cdn.mezon.ai/123/private.png');
      expect(fetchMock).toHaveBeenCalledTimes(3);
      const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
      expect(secondInit.body).toBeInstanceOf(FormData);
      const form = secondInit.body as FormData;
      expect(form.get('published')).toBe('true');
      expect(form.get('caption')).toBe('Binary fallback caption');
      expect(form.get('source')).toBeTruthy();
    });
  });

  describe('multi-photo publishing (2-4 images)', () => {
    it('uploads unpublished photos and combines media_fbid into a single /{pageId}/feed post', async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValueOnce(makeJsonResponse({ id: 'fbid-1' }))
        .mockResolvedValueOnce(makeJsonResponse({ id: 'fbid-2' }))
        .mockResolvedValueOnce(makeJsonResponse({ id: 'fbid-3' }))
        .mockResolvedValueOnce(makeJsonResponse({ id: `${PAGE_ID}_44444` }));

      const publisher = new FacebookPublisher(undefined, {
        fetchImpl: fetchMock as unknown as typeof fetch,
      });

      const result = await publisher.publish({
        postId: 'post-4',
        content: 'Album 3 ảnh sự kiện',
        includeUrl: false,
        customUrl: null,
        attachments: [
          { url: 'https://cdn.example.com/1.jpg', mime_type: 'image/jpeg', filename: '1.jpg' },
          { url: 'https://cdn.example.com/2.jpg', mime_type: 'image/jpeg', filename: '2.jpg' },
          { url: 'https://cdn.example.com/3.jpg', mime_type: 'image/jpeg', filename: '3.jpg' },
          { url: 'https://cdn.example.com/doc.pdf', mime_type: 'application/pdf', filename: 'doc.pdf' },
        ],
        accessToken: SECRET_TOKEN,
        externalAccountId: PAGE_ID,
      });

      expect(result).toEqual({
        externalPostId: `${PAGE_ID}_44444`,
        externalUrl: `https://www.facebook.com/${PAGE_ID}_44444`,
      });
      expect(fetchMock).toHaveBeenCalledTimes(5);

      for (let i = 0; i < 3; i += 1) {
        const [url, init] = fetchMock.mock.calls[i] as [string, RequestInit];
        expect(url).toBe(`https://graph.facebook.com/v21.0/${PAGE_ID}/photos`);
        expect(JSON.parse(String(init.body))).toEqual({
          url: `https://cdn.example.com/${i + 1}.jpg`,
          published: false,
          access_token: SECRET_TOKEN,
        });
      }

      const [feedUrl, feedInit] = fetchMock.mock.calls[3] as [string, RequestInit];
      expect(feedUrl).toBe(`https://graph.facebook.com/v21.0/${PAGE_ID}/feed`);
      expect(JSON.parse(String(feedInit.body))).toEqual({
        message: 'Album 3 ảnh sự kiện',
        attached_media: [
          { media_fbid: 'fbid-1' },
          { media_fbid: 'fbid-2' },
          { media_fbid: 'fbid-3' },
        ],
        access_token: SECRET_TOKEN,
      });
    });
  });

  describe('error handling & security', () => {
    it('redacts token and marks 5xx / transient errors as retryable, 400 auth errors as non-retryable', async () => {
      const expiredFetch = jest.fn().mockResolvedValue(
        makeJsonResponse(
          { error: { message: `Invalid OAuth token ${SECRET_TOKEN}`, code: 190 } },
          400,
        ),
      );
      const publisher1 = new FacebookPublisher(undefined, {
        fetchImpl: expiredFetch as unknown as typeof fetch,
      });

      try {
        await publisher1.publish({
          postId: 'p-err-1',
          content: 'Test',
          includeUrl: false,
          customUrl: null,
          attachments: [],
          accessToken: SECRET_TOKEN,
          externalAccountId: PAGE_ID,
        });
        fail('Expected FacebookPublishError');
      } catch (err) {
        expect(err).toBeInstanceOf(FacebookPublishError);
        const fbErr = err as FacebookPublishError;
        expect(fbErr.message).not.toContain(SECRET_TOKEN);
        expect(fbErr.message).toContain('[REDACTED]');
        expect(fbErr.fbErrorCode).toBe(190);
        expect(fbErr.isRetryable).toBe(false);
      }

      const serverErrFetch = jest
        .fn()
        .mockResolvedValue(makeJsonResponse({ error: { message: 'Temporary error', code: 2 } }, 500));
      const publisher2 = new FacebookPublisher(undefined, {
        fetchImpl: serverErrFetch as unknown as typeof fetch,
      });

      try {
        await publisher2.publish({
          postId: 'p-err-2',
          content: 'Test',
          includeUrl: false,
          customUrl: null,
          attachments: [],
          accessToken: SECRET_TOKEN,
          externalAccountId: PAGE_ID,
        });
        fail('Expected error');
      } catch (err) {
        expect(err).toBeInstanceOf(FacebookPublishError);
        expect((err as FacebookPublishError).isRetryable).toBe(true);
      }
    });
  });

  describe('PublicationsService.publishNow & deleteAccount', () => {
    it('publishes immediately via registered FacebookPublisher adapter and records externalPostId', async () => {
      const adapter = {
        platform: SocialPlatform.facebook,
        publish: jest.fn().mockResolvedValue({
          externalPostId: `${PAGE_ID}_55555`,
          externalUrl: `https://www.facebook.com/${PAGE_ID}_55555`,
        }),
      };

      const update = jest.fn().mockResolvedValue({
        id: 'pub-1',
        status: PublicationStatus.published,
        externalPostId: `${PAGE_ID}_55555`,
      });

      const prisma = {
        postPublication: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'pub-1',
            platform: SocialPlatform.facebook,
            status: PublicationStatus.approved,
            post: {
              id: 'post-1',
              finalContent: 'Hello FB',
              rawContent: 'Hello FB',
              includeUrl: false,
              customUrl: null,
              attachments: [],
            },
            socialAccount: {
              id: 'acc-1',
              platform: SocialPlatform.facebook,
              accountName: 'NCC Page',
              externalId: PAGE_ID,
              accessToken: SECRET_TOKEN,
              isActive: true,
            },
          }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update,
        },
      } as unknown as PrismaService;

      const service = new PublicationsService(prisma, undefined, [adapter]);
      const result = await service.publishNow('pub-1');

      expect(adapter.publish).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'pub-1' },
          data: expect.objectContaining({
            status: PublicationStatus.published,
            externalPostId: `${PAGE_ID}_55555`,
          }),
        }),
      );
      expect(result.status).toBe(PublicationStatus.published);
    });

    it('deletes an existing social account', async () => {
      const del = jest.fn().mockResolvedValue({ id: 'acc-1' });
      const prisma = {
        socialAccount: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'acc-1',
            platform: SocialPlatform.facebook,
          }),
          delete: del,
        },
      } as unknown as PrismaService;

      const service = new PublicationsService(prisma);
      const res = await service.deleteAccount('acc-1');
      expect(res).toEqual({ deleted: true, id: 'acc-1' });
      expect(del).toHaveBeenCalledWith({ where: { id: 'acc-1' } });
    });
  });
});
