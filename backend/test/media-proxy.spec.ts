import {
  BadGatewayException,
  BadRequestException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';
import { MediaController } from '../src/media/media.controller';
import {
  isPrivateIp,
  MAX_MEDIA_BYTES,
  MediaService,
  validateProxyUrl,
} from '../src/media/media.service';

describe('Media Proxy (MX-08)', () => {
  const publicLookup = jest.fn().mockResolvedValue([{ address: '104.21.10.20' }]);

  it('rejects missing, invalid, non-http, or localhost/private URLs', () => {
    expect(() => validateProxyUrl('')).toThrow(BadRequestException);
    expect(() => validateProxyUrl('not-a-url')).toThrow(BadRequestException);
    expect(() => validateProxyUrl('file:///etc/passwd')).toThrow(BadRequestException);
    expect(() => validateProxyUrl('http://localhost:3001/secret')).toThrow(BadRequestException);
    expect(() => validateProxyUrl('http://127.0.0.1/test.png')).toThrow(BadRequestException);
    expect(() => validateProxyUrl('http://169.254.169.254/latest/meta-data')).toThrow(
      BadRequestException,
    );
    expect(() => validateProxyUrl('http://10.0.0.1/a.png')).toThrow(BadRequestException);
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('::ffff:192.168.1.10')).toBe(true);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
  });

  it('blocks hostnames resolving to private IPs (SSRF protection)', async () => {
    const service = new MediaService();
    const privateLookup = jest.fn().mockResolvedValue([{ address: '192.168.1.5' }]);

    await expect(
      service.fetchMedia('https://cdn.example.com/photo.png', { lookup: privateLookup }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks redirects targeting private addresses', async () => {
    const service = new MediaService();
    const fetchImpl = jest.fn().mockResolvedValue({
      status: 302,
      ok: false,
      headers: new Headers({ location: 'http://127.0.0.1:5432/' }),
    }) as unknown as typeof fetch;

    await expect(
      service.fetchMedia('https://cdn.mezon.ai/redirect', {
        lookup: publicLookup,
        fetchImpl,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws BadGatewayException when upstream returns non-2xx', async () => {
    const service = new MediaService();
    const fetchImpl = jest.fn().mockResolvedValue({
      status: 404,
      ok: false,
      headers: new Headers(),
    }) as unknown as typeof fetch;

    await expect(
      service.fetchMedia('https://cdn.mezon.ai/missing.png', {
        lookup: publicLookup,
        fetchImpl,
      }),
    ).rejects.toThrow(BadGatewayException);
  });

  it('throws PayloadTooLargeException when file exceeds MAX_MEDIA_BYTES', async () => {
    const service = new MediaService();
    const fetchImpl = jest.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers({
        'content-type': 'image/png',
        'content-length': String(MAX_MEDIA_BYTES + 1),
      }),
      arrayBuffer: jest.fn(),
    }) as unknown as typeof fetch;

    await expect(
      service.fetchMedia('https://cdn.mezon.ai/huge.png', {
        lookup: publicLookup,
        fetchImpl,
      }),
    ).rejects.toThrow(PayloadTooLargeException);
  });

  it('fetches image bytes and returns response headers via MediaController', async () => {
    const bytes = Uint8Array.from([137, 80, 78, 71]);
    const fetchImpl = jest.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers({
        'content-type': 'image/png; charset=binary',
        'content-length': String(bytes.byteLength),
      }),
      arrayBuffer: jest.fn().mockResolvedValue(bytes.buffer),
    }) as unknown as typeof fetch;

    const service = new MediaService();
    const media = await service.fetchMedia('https://cdn.mezon.ai/images/banner.png', {
      lookup: publicLookup,
      fetchImpl,
    });

    expect(media.contentType).toBe('image/png');
    expect(media.filename).toBe('banner.png');
    expect(media.buffer).toEqual(Buffer.from(bytes));

    const mockService = { fetchMedia: jest.fn().mockResolvedValue(media) };
    const controller = new MediaController(mockService as unknown as MediaService);
    const headers: Record<string, string> = {};
    const send = jest.fn();
    const res = {
      setHeader: jest.fn((name: string, value: string) => {
        headers[name] = value;
      }),
      send,
    } as unknown as Response;

    await controller.proxy('https://cdn.mezon.ai/images/banner.png', '1', 'anh-dep.png', res);

    expect(headers['Content-Type']).toBe('image/png');
    expect(headers['Cross-Origin-Resource-Policy']).toBe('cross-origin');
    expect(headers['Content-Disposition']).toContain('attachment; filename="anh-dep.png"');
    expect(send).toHaveBeenCalledWith(media.buffer);
  });

  it('auto-signs Mezon CDN URLs using channelId decoded from Hex folder and falls back across CDN hosts', async () => {
    const bytes = Uint8Array.from([137, 80, 78, 71]);
    const sig = '1999999999-fresh-sig';
    const getCdnSignature = jest.fn().mockResolvedValue(sig);

    const fetchImpl = jest.fn(async (url: string | URL | Request) => {
      const target = String(url);
      if (target === `https://cdn.komu.vn/1cc4b10198401000/photo.png?${sig}`) {
        return {
          status: 200,
          ok: true,
          headers: new Headers({
            'content-type': 'image/png',
            'content-length': String(bytes.byteLength),
          }),
          arrayBuffer: jest.fn().mockResolvedValue(bytes.buffer),
        } as unknown as Response;
      }
      return {
        status: 403,
        ok: false,
        headers: new Headers(),
      } as unknown as Response;
    }) as unknown as typeof fetch;

    const service = new MediaService();
    const media = await service.fetchMedia(
      'https://cdn.mezon.ai/1cc4b10198401000/photo.png',
      { lookup: publicLookup, fetchImpl, getCdnSignature },
    );

    expect(getCdnSignature).toHaveBeenCalledWith('2072976348904689664');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(media.contentType).toBe('image/png');
    expect(media.filename).toBe('photo.png');
  });

  it('re-signs expired Mezon CDN URL via signMediaUrl without proxying bytes', async () => {
    const freshSig = '1999999999-freshSig%3D';
    const getCdnSignature = jest.fn().mockResolvedValue(freshSig);
    const service = new MediaService();

    const result = await service.signMediaUrl(
      'https://cdn.mezon.ai/1d74ac4d76401000/2136664133037199364_image.png?1798255294-oldSig%3D',
      { forceRefresh: true, getCdnSignature },
    );

    expect(getCdnSignature).toHaveBeenCalledWith('2122510773094715392', true);
    expect(result).toEqual({
      url: `https://cdn.mezon.ai/1d74ac4d76401000/2136664133037199364_image.png?${freshSig}`,
      signed: true,
    });
  });
});
