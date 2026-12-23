import type { AppConfig } from '../src/config/app-config';
import { MezonBotService } from '../src/mezon/mezon-bot.service';
import type { PostsService } from '../src/posts/posts.service';

describe('MezonBotService.sendAlarmReminder (MX-11)', () => {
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
      listenChannelIds: [],
      commandPrefix: '!post',
    },
    llm: null,
  };

  it('sends channel message tagging targetMezonUserId with /posts/:id preview link', async () => {
    const send = jest.fn().mockResolvedValue(undefined);
    const fetch = jest.fn().mockResolvedValue({ send });

    const bot = new MezonBotService(config, {} as PostsService);
    Object.assign(bot, {
      isConnected: true,
      client: { channels: { fetch } },
    });

    const ok = await bot.sendAlarmReminder({
      channelId: '111111111111111111',
      targetMezonUserId: '222222222222222222',
      targetDisplayName: 'Phu',
      postId: 'post-uuid-123',
      previewText: 'Nội dung bài viết nhắc lịch đăng X',
    });

    expect(ok).toBe(true);
    expect(fetch).toHaveBeenCalledWith('111111111111111111');
    expect(send).toHaveBeenCalledTimes(1);

    const [content, mentions] = send.mock.calls[0] as [
      { t: string },
      Array<{ user_id: string; s: number; e: number }>,
    ];
    expect(content.t).toContain('http://localhost:5173/posts/post-uuid-123');
    expect(mentions).toHaveLength(1);
    expect(mentions[0].user_id).toBe('222222222222222222');
    expect(content.t.slice(mentions[0].s, mentions[0].e)).toBe('@Phu');
  });
});
