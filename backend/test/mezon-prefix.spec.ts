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
      authorAvatarUrl: null,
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
      authorAvatarUrl: null,
      rawContent: 'Bài viết có ảnh trong cache',
      attachments: [
        { url: 'https://cdn.mezon.ai/cached.png', mime_type: 'image/png', filename: 'cached.png' },
      ],
    });
  });

  it('preserves original attachments when presign_finish overwrites mezon-sdk cache before !post reply', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);

    // Simulate mezon-sdk cache already wiped to attachments: [] by presign_finish event
    const fetchMessage = jest.fn().mockResolvedValue({
      content: { t: 'tét', presign_finish: ['2135666742347698176_pasted_image'] },
      attachments: [],
    });
    const fetchChannel = jest.fn().mockResolvedValue({ messages: { fetch: fetchMessage } });

    Object.assign(bot, {
      isConnected: true,
      client: { channels: { fetch: fetchChannel } },
    });

    // Event 1: normal message with image arrives (no !post prefix)
    await bot.handleChannelMessage({
      message_id: 'orig-msg-presign',
      channel_id: '111111111111111111',
      sender_id: '222222222222222222',
      display_name: 'An',
      content: { t: 'tét' },
      attachments: [
        {
          url: 'https://cdn.mezon.ai/pasted.png',
          filetype: 'image',
          filename: 'pasted.png',
        },
      ],
    } as unknown as ChannelMessage);

    // Event 2: Mezon sends presign_finish follow-up with empty attachments
    await bot.handleChannelMessage({
      message_id: 'orig-msg-presign',
      channel_id: '111111111111111111',
      sender_id: '222222222222222222',
      display_name: 'An',
      content: { t: 'tét', presign_finish: ['2135666742347698176_pasted_image'] },
      attachments: [],
    } as unknown as ChannelMessage);

    expect(ingestFromMezon).not.toHaveBeenCalled();

    // Event 3: User replies !post to the original message
    await bot.handleChannelMessage({
      message_id: 'reply-msg-presign',
      channel_id: '111111111111111111',
      sender_id: '333333333333333333',
      display_name: 'An',
      content: { t: '!post' },
      attachments: [],
      references: [
        {
          message_ref_id: 'orig-msg-presign',
          message_sender_id: '222222222222222222',
          message_sender_display_name: 'An',
          content: JSON.stringify({ t: 'tét', presign_finish: ['2135666742347698176_pasted_image'] }),
          has_attachment: true,
        },
      ],
    } as unknown as ChannelMessage);

    expect(ingestFromMezon).toHaveBeenCalledTimes(1);
    expect(ingestFromMezon).toHaveBeenCalledWith({
      mezonMessageId: 'orig-msg-presign',
      mezonChannelId: '111111111111111111',
      authorMezonId: '222222222222222222',
      authorName: 'An',
      authorAvatarUrl: null,
      rawContent: 'tét',
      attachments: [
        {
          url: 'https://cdn.mezon.ai/pasted.png',
          mime_type: 'image',
          filename: 'pasted.png',
        },
      ],
    });
  });

  it('recovers attachment from presign_finish in ref.content via CDN signature + HEAD probing even for old messages (Layer 3 + Stage 4)', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);

    const sig = '1999999999-signed-token';
    const expectedSignedUrl = `https://cdn.mezon.ai/1cc4b10198401000/2135666742347698176_pasted_image_1798017607140_0.png?${sig}`;
    const generateCDNSignature = jest.fn().mockResolvedValue({ signature: sig });
    const fetchMessage = jest.fn().mockRejectedValue(new Error('Not in SQLite cache'));
    const fetchChannel = jest.fn().mockResolvedValue({
      messages: { fetch: fetchMessage, delete: jest.fn() },
    });
    const mockFetch = jest.fn(async (url: string | URL | Request) => {
      if (String(url) === expectedSignedUrl) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'image/png' }),
        } as Response;
      }
      return { ok: false, status: 404, headers: new Headers() } as Response;
    }) as unknown as typeof fetch;

    Object.assign(bot, {
      isConnected: true,
      retryDelayMs: 1,
      fetchImpl: mockFetch,
      client: {
        channels: { fetch: fetchChannel },
        generateCDNSignature,
      },
    });

    const replyEvent = {
      message_id: 'reply-old-presign',
      channel_id: '111111111111111111',
      sender_id: '333333333333333333',
      display_name: 'An',
      content: { t: '!post' },
      attachments: [],
      references: [
        {
          message_ref_id: '1840651401739382784',
          channel_id: '2072976348904689664',
          message_sender_id: '1950583386749800448',
          message_sender_clan_nick: 'luc.huynhtan',
          has_attachment: true,
          content: JSON.stringify({
            t: 'tét',
            presign_finish: ['2135666742347698176_pasted_image_1798017607140_0'],
          }),
        },
      ],
    } as unknown as ChannelMessage;

    await bot.handleChannelMessage(replyEvent);

    expect(generateCDNSignature).toHaveBeenCalledWith({ channel_id: '2072976348904689664' });
    expect(ingestFromMezon).toHaveBeenCalledWith({
      mezonMessageId: '1840651401739382784',
      mezonChannelId: '2072976348904689664',
      authorMezonId: '1950583386749800448',
      authorName: 'luc.huynhtan',
      authorAvatarUrl: null,
      rawContent: 'tét',
      attachments: [
        {
          url: expectedSignedUrl,
          mime_type: 'image/png',
          filename: '2135666742347698176_pasted_image_1798017607140_0.png',
        },
      ],
    });
  });

  it('busts SDK cache and retries when has_attachment=true and first fetch has no attachments (Layer 4)', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);

    const deleteCache = jest.fn();
    const fetchMessage = jest
      .fn()
      .mockResolvedValueOnce({ content: { t: 'Ảnh tới trễ' }, attachments: [] })
      .mockResolvedValueOnce({
        content: { t: 'Ảnh tới trễ' },
        attachments: [
          { url: 'https://cdn.mezon.ai/delayed.png', filetype: 'image/png', filename: 'delayed.png' },
        ],
      });
    const fetchChannel = jest.fn().mockResolvedValue({
      messages: { fetch: fetchMessage, delete: deleteCache },
    });

    Object.assign(bot, {
      isConnected: true,
      retryDelayMs: 1,
      client: { channels: { fetch: fetchChannel } },
    });

    await bot.handleChannelMessage({
      message_id: 'reply-retry-1',
      channel_id: '111111111111111111',
      sender_id: '333333333333333333',
      display_name: 'An',
      content: { t: '!post' },
      attachments: [],
      references: [
        {
          message_ref_id: 'orig-delayed-1',
          message_sender_id: '222222222222222222',
          message_sender_display_name: 'Phu',
          has_attachment: true,
          content: JSON.stringify({ t: 'Ảnh tới trễ' }),
        },
      ],
    } as unknown as ChannelMessage);

    expect(deleteCache).toHaveBeenCalledWith('orig-delayed-1');
    expect(fetchMessage).toHaveBeenCalledTimes(2);
    expect(ingestFromMezon).toHaveBeenCalledWith(
      expect.objectContaining({
        mezonMessageId: 'orig-delayed-1',
        attachments: [
          {
            url: 'https://cdn.mezon.ai/delayed.png',
            mime_type: 'image/png',
            filename: 'delayed.png',
          },
        ],
      }),
    );
  });

  it('scans parent reply chain up to 3 levels to recover attachments (Layer 5)', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);

    const fetchMessage = jest.fn(async (id: string) => {
      if (id === 'msg-B') {
        return {
          id: 'msg-B',
          content: { t: 'B reply A' },
          attachments: [],
          references: [{ message_ref_id: 'msg-A' }],
        };
      }
      if (id === 'msg-A') {
        return {
          id: 'msg-A',
          content: { t: 'A gửi ảnh' },
          attachments: [
            { url: 'https://cdn.mezon.ai/from-a.png', filetype: 'image/png', filename: 'from-a.png' },
          ],
        };
      }
      return null;
    });
    const fetchChannel = jest.fn().mockResolvedValue({
      messages: { fetch: fetchMessage, delete: jest.fn() },
    });

    Object.assign(bot, {
      isConnected: true,
      retryDelayMs: 1,
      client: { channels: { fetch: fetchChannel } },
    });

    await bot.handleChannelMessage({
      message_id: 'msg-C',
      channel_id: '111111111111111111',
      sender_id: '333333333333333333',
      display_name: 'An',
      content: { t: '!post' },
      attachments: [],
      references: [
        {
          message_ref_id: 'msg-B',
          message_sender_id: '222222222222222222',
          message_sender_display_name: 'Phu',
          content: JSON.stringify({ t: 'B reply A' }),
        },
      ],
    } as unknown as ChannelMessage);

    expect(ingestFromMezon).toHaveBeenCalledWith(
      expect.objectContaining({
        mezonMessageId: 'msg-B',
        attachments: [
          {
            url: 'https://cdn.mezon.ai/from-a.png',
            mime_type: 'image/png',
            filename: 'from-a.png',
          },
        ],
      }),
    );
  });

  it('coalesces split ChannelMessage events with the same message_id (Stage 0)', async () => {
    const ingestFromMezon = jest.fn().mockResolvedValue({ created: true });
    const bot = new MezonBotService(baseConfig, { ingestFromMezon } as unknown as PostsService);
    Object.assign(bot, { settleWindowMs: 20 });

    // Split event 1: text only
    bot.enqueueChannelMessage({
      message_id: 'split-msg-1',
      channel_id: '111111111111111111',
      sender_id: '222222222222222222',
      display_name: 'An',
      content: { t: '!post Bài viết tách đôi' },
      attachments: [],
    } as unknown as ChannelMessage);

    // Split event 2: attachment arrives 5ms later with same message_id
    bot.enqueueChannelMessage({
      message_id: 'split-msg-1',
      channel_id: '111111111111111111',
      sender_id: '222222222222222222',
      display_name: 'An',
      content: { t: '' },
      attachments: [
        { url: 'https://cdn.mezon.ai/split.png', filetype: 'image/png', filename: 'split.png' },
      ],
    } as unknown as ChannelMessage);

    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(ingestFromMezon).toHaveBeenCalledTimes(1);
    expect(ingestFromMezon).toHaveBeenCalledWith(
      expect.objectContaining({
        mezonMessageId: 'split-msg-1',
        rawContent: 'Bài viết tách đôi',
        attachments: [
          {
            url: 'https://cdn.mezon.ai/split.png',
            mime_type: 'image/png',
            filename: 'split.png',
          },
        ],
      }),
    );
  });
});
