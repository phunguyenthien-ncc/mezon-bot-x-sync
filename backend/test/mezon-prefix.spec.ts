import type { ChannelMessage } from 'mezon-sdk';
import type { AppConfig } from '../src/config/app-config';
import { MezonBotService } from '../src/mezon/mezon-bot.service';
import type { PostsService } from '../src/posts/posts.service';

describe('MezonBotService !post prefix command', () => {
  const baseConfig: AppConfig = {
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

  function makeEvent(text: string, attachments: unknown[] = []): ChannelMessage {
    return {
      message_id: 'msg-prefix-1',
      channel_id: '111111111111111111',
      sender_id: '222222222222222222',
      display_name: 'Phu',
      content: { t: text },
      attachments,
    } as unknown as ChannelMessage;
  }

  it('strips !post prefix (inline or multiline) and ingests the content', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);

    await bot.handleChannelMessage(makeEvent('!post   Nội dung bài viết\nDòng 2'));

    expect(ingestFromMezon).toHaveBeenCalledTimes(1);
    expect(ingestFromMezon).toHaveBeenCalledWith(
      expect.objectContaining({
        rawContent: 'Nội dung bài viết\nDòng 2',
      }),
    );
  });

  it('ignores normal chat messages without !post prefix or partial matches like !posting', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);

    await bot.handleChannelMessage(makeEvent('Hello mọi người'));
    await bot.handleChannelMessage(makeEvent('!posting something'));
    await bot.handleChannelMessage(makeEvent('!post   '));

    expect(ingestFromMezon).not.toHaveBeenCalled();
  });

  it('captures image-only post when message is !post with attachments', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);

    await bot.handleChannelMessage(
      makeEvent('!POST', [{ url: 'https://cdn.mezon.ai/img.png', filetype: 'image/png' }]),
    );

    expect(ingestFromMezon).toHaveBeenCalledTimes(1);
    expect(ingestFromMezon).toHaveBeenCalledWith(
      expect.objectContaining({
        rawContent: '',
        attachments: [
          {
            url: 'https://cdn.mezon.ai/img.png',
            mime_type: 'image/png',
            filename: 'attachment',
          },
        ],
      }),
    );
  });

  it('captures original message content and author when replying !post to an older message', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);

    const replyEvent = {
      message_id: 'reply-msg-1',
      channel_id: '111111111111111111',
      sender_id: '333333333333333333',
      display_name: 'An',
      content: { t: '!post' },
      attachments: [],
      references: [
        {
          message_ref_id: 'orig-msg-999',
          message_sender_id: '222222222222222222',
          message_sender_display_name: 'Phu',
          content: JSON.stringify({ t: 'Bài viết cũ cần đồng bộ sang X 🚀' }),
          channel_id: '111111111111111111',
        },
      ],
    } as unknown as ChannelMessage;

    await bot.handleChannelMessage(replyEvent);

    expect(ingestFromMezon).toHaveBeenCalledTimes(1);
    expect(ingestFromMezon).toHaveBeenCalledWith({
      mezonMessageId: 'orig-msg-999',
      mezonChannelId: '111111111111111111',
      authorMezonId: '222222222222222222',
      authorName: 'Phu',
      rawContent: 'Bài viết cũ cần đồng bộ sang X 🚀',
      attachments: [],
    });
  });

  it('fetches cached original message attachments when replying !post', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);

    const fetchMessage = jest.fn().mockResolvedValue({
      content: { t: 'Bài viết có ảnh trong cache' },
      attachments: [
        { url: 'https://cdn.mezon.ai/cached.png', filetype: 'image/png', filename: 'cached.png' },
      ],
    });
    const fetchChannel = jest.fn().mockResolvedValue({ messages: { fetch: fetchMessage } });

    Object.assign(bot, {
      isConnected: true,
      client: { channels: { fetch: fetchChannel } },
    });

    const replyEvent = {
      message_id: 'reply-msg-2',
      channel_id: '111111111111111111',
      sender_id: '333333333333333333',
      display_name: 'An',
      content: { t: '!post' },
      attachments: [],
      references: [
        {
          message_ref_id: 'orig-msg-cached',
          message_sender_id: '222222222222222222',
          message_sender_clan_nick: 'Phu NCC',
          content: '',
          has_attachment: true,
        },
      ],
    } as unknown as ChannelMessage;

    await bot.handleChannelMessage(replyEvent);

    expect(fetchChannel).toHaveBeenCalledWith('111111111111111111');
    expect(fetchMessage).toHaveBeenCalledWith('orig-msg-cached');
    expect(ingestFromMezon).toHaveBeenCalledWith({
      mezonMessageId: 'orig-msg-cached',
      mezonChannelId: '111111111111111111',
      authorMezonId: '222222222222222222',
      authorName: 'Phu NCC',
      rawContent: 'Bài viết có ảnh trong cache',
      attachments: [
        { url: 'https://cdn.mezon.ai/cached.png', mime_type: 'image/png', filename: 'cached.png' },
      ],
    });
  });
});
