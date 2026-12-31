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

  it('sends private DM to targetMezonUserId with /posts/:id preview link instead of posting publicly to channel', async () => {
    const sendDM = jest.fn().mockResolvedValue(undefined);
    const fetchUser = jest.fn().mockResolvedValue({ sendDM });
    const fetchChannel = jest.fn();

    const bot = new MezonBotService(config, {} as PostsService);
    Object.assign(bot, {
      isConnected: true,
      client: { users: { fetch: fetchUser }, channels: { fetch: fetchChannel } },
    });

    const ok = await bot.sendAlarmReminder({
      channelId: '111111111111111111',
      targetMezonUserId: '222222222222222222',
      targetDisplayName: 'Phu',
      postId: 'post-uuid-123',
      previewText: 'Nội dung bài viết nhắc lịch đăng X',
    });

    expect(ok).toBe(true);
    expect(fetchUser).toHaveBeenCalledWith('222222222222222222');
    expect(sendDM).toHaveBeenCalledTimes(1);
    expect(fetchChannel).not.toHaveBeenCalled();

    const [content] = sendDM.mock.calls[0] as [{ t: string }];
    expect(content.t).toContain('@Phu');
    expect(content.t).toContain('http://localhost:5173/posts/post-uuid-123');
  });
});
