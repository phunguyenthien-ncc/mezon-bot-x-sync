import type { ChannelMessage } from 'mezon-sdk';
import type { AppConfig } from '../src/config/app-config';
import { MezonBotService } from '../src/mezon/mezon-bot.service';
import type { PostsService } from '../src/posts/posts.service';

describe('MezonBotService attachments extraction (MX-05)', () => {
  const config: AppConfig = {
    port: 3001,
    appPublicUrl: 'http://localhost:5173',
    corsOrigin: 'http://localhost:5173',
    timezone: 'Asia/Ho_Chi_Minh',
    databaseUrl: 'postgresql://postgres:postgres@localhost:5432/mezon_x_sync?schema=public',
    mezon: {
      botId: '999999999999999999',
      token: 'test-token',
      host: 'gw.mezon.ai',
      port: '443',
      listenChannelIds: ['111111111111111111'],
      commandPrefix: '!post',
    },
    llm: null,
  };

  it('extracts valid attachments (url, mime_type, filename) even when text is empty', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const postsService = { ingestFromMezon } as unknown as PostsService;
    const bot = new MezonBotService(config, postsService);

    const event = {
      message_id: 'msg-att-1',
      channel_id: '111111111111111111',
      sender_id: '222222222222222222',
      display_name: 'Phu',
      content: { t: '!post' },
      attachments: [
        { url: 'https://cdn.mezon.ai/a.png', filetype: 'image/png', filename: 'a.png' },
        { url: '  https://cdn.mezon.ai/b.jpg  ', filetype: '', filename: '  ' },
        { url: '   ', filename: 'blank-url.png' },
        { filename: 'missing-url.png' },
      ],
    } as unknown as ChannelMessage;

    await bot.handleChannelMessage(event);

    expect(ingestFromMezon).toHaveBeenCalledTimes(1);
    expect(ingestFromMezon).toHaveBeenCalledWith({
      mezonMessageId: 'msg-att-1',
      mezonChannelId: '111111111111111111',
      authorMezonId: '222222222222222222',
      authorName: 'Phu',
      authorAvatarUrl: null,
      rawContent: '',
      attachments: [
        { url: 'https://cdn.mezon.ai/a.png', mime_type: 'image/png', filename: 'a.png' },
        {
          url: 'https://cdn.mezon.ai/b.jpg',
          mime_type: 'application/octet-stream',
          filename: 'attachment',
        },
      ],
    });
  });
});
