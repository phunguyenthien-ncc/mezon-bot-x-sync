import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MediaService, sanitizeFilename } from './media.service';

@Controller('api/media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Get('sign')
  async sign(
    @Query('url') url: string | undefined,
    @Query('channel_id') channelId: string | undefined,
    @Query('refresh') refresh: string | undefined,
  ): Promise<{ url: string; signed: boolean }> {
    return this.mediaService.signMediaUrl(url ?? '', {
      channelId,
      forceRefresh: refresh === '1' || refresh === 'true',
    });
  }

  @Get('proxy')
  async proxy(
    @Query('url') url: string | undefined,
    @Query('download') download: string | undefined,
    @Query('filename') filename: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const media = await this.mediaService.fetchMedia(url ?? '');
    const resolvedFilename = sanitizeFilename(filename, media.filename);

    res.setHeader('Content-Type', media.contentType);
    res.setHeader('Content-Length', String(media.buffer.length));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    if (download === '1' || download === 'true') {
      const encoded = encodeURIComponent(resolvedFilename);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${resolvedFilename}"; filename*=UTF-8''${encoded}`,
      );
    }

    res.send(media.buffer);
  }

  @Get('threads-image')
  async threadsImage(
    @Query('url') url: string | undefined,
    @Query('exp') exp: string | undefined,
    @Query('sig') sig: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const compressed = await this.mediaService.getCompressedThreadsImage(
      url ?? '',
      exp ?? '',
      sig ?? '',
    );

    res.setHeader('Content-Type', compressed.contentType);
    res.setHeader('Content-Length', String(compressed.buffer.length));
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(compressed.buffer);
  }
}
