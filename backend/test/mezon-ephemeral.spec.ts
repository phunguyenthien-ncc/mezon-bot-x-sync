import type { ChannelMessage } from 'mezon-sdk';
import type { AppConfig } from '../src/config/app-config';
import { MezonBotService } from '../src/mezon/mezon-bot.service';
import type { PostsService } from '../src/posts/posts.service';

describe('MezonBotService ephemeral feedback', () => {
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

  it('sends success ephemeral message with preview link and attachment count', async () => {
    const sendEphemeral = jest.fn().mockResolvedValue({});
    const fetch = jest.fn().mockResolvedValue({ sendEphemeral });
    const ingestFromMezon = jest.fn().mockResolvedValue({
      created: true,
      post: { id: 'post-123', isDuplicate: false },
    });

    const bot = new MezonBotService(config, { ingestFromMezon } as unknown as PostsService);
    Object.assign(bot, { isConnected: true, client: { channels: { fetch } } });

    await bot.handleChannelMessage({
      message_id: 'msg-1',
      channel_id: '111111111111111111',
      sender_id: 'user-1',
      display_name: 'Phu',
      content: { t: '!post Hello X' },
      attachments: [
        { url: 'https://cdn.mezon.ai/a.png', filetype: 'image/png', filename: 'a.png' },
      ],
    } as unknown as ChannelMessage);

    expect(fetch).toHaveBeenCalledWith('111111111111111111');
    expect(sendEphemeral).toHaveBeenCalledWith(
      'user-1',
      {
        t: '✅ Đã lưu bài viết vào hàng đợi đăng X (1 tệp đính kèm)!\n🔗 Preview & Đăng lên X: http://localhost:5173/posts/post-123',
      },
      'msg-1',
    );
  });

  it('sends duplicate notice ephemeral when post was already saved', async () => {
    const sendEphemeral = jest.fn().mockResolvedValue({});
    const fetch = jest.fn().mockResolvedValue({ sendEphemeral });
    const ingestFromMezon = jest.fn().mockResolvedValue({
      created: false,
      post: { id: 'post-123', isDuplicate: false },
    });

    const bot = new MezonBotService(config, { ingestFromMezon } as unknown as PostsService);
    Object.assign(bot, { isConnected: true, client: { channels: { fetch } } });

    await bot.handleChannelMessage({
      message_id: 'msg-2',
      channel_id: '111111111111111111',
      sender_id: 'user-2',
      display_name: 'An',
      content: { t: '!post Hello X' },
      attachments: [],
    } as unknown as ChannelMessage);

    expect(sendEphemeral).toHaveBeenCalledWith(
      'user-2',
      {
        t: 'ℹ️ Bài viết này đã được lưu trước đó rồi.\n🔗 Preview & Đăng lên X: http://localhost:5173/posts/post-123',
      },
      'msg-2',
    );
  });
});
