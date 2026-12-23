import type { Post, PostAlarm, UpdatePostPayload, UpsertAlarmPayload } from '../types/post';

function makeSvgDataUrl(title: string, subtitle: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg}"/>
        <stop offset="100%" stop-color="#0f172a"/>
      </linearGradient>
    </defs>
    <rect width="800" height="500" fill="url(#g)"/>
    <text x="60" y="230" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="44" font-weight="700">${title}</text>
    <text x="60" y="290" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="24">${subtitle}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const INITIAL_MOCK_POSTS: Post[] = [
  {
    id: 'demo-post-1',
    mezonMessageId: 'mezon-msg-10001',
    mezonChannelId: 'channel-announcements',
    authorMezonId: 'user-luc-001',
    authorName: 'Luc Huynh',
    rawContent:
      'Thông báo ra mắt Mezon → X Sync! 🚀🔥\nHỗ trợ đồng bộ bài viết & hình ảnh từ Mezon sang X nhanh chóng #MezonBot #NCC+',
    finalContent:
      'Thông báo ra mắt Mezon → X Sync! 🚀🔥\nHỗ trợ đồng bộ bài viết & hình ảnh từ Mezon sang X nhanh chóng #MezonBot #NCC+',
    contentHash: 'a1b2c3d4e5f60001',
    isDuplicate: false,
    duplicateOfId: null,
    includeUrl: false,
    customUrl: null,
    attachments: [
      {
        url: makeSvgDataUrl('Mezon -> X Sync', 'Preview & Copy Image Demo #1', '#2563eb'),
        mime_type: 'image/svg+xml',
        filename: 'mezon-event-banner.svg',
      },
      {
        url: makeSvgDataUrl('Schedule Alarm', 'Auto remind & tag @author on Mezon', '#059669'),
        mime_type: 'image/svg+xml',
        filename: 'alarm-feature-card.svg',
      },
      {
        url: 'data:application/pdf;base64,JVBERi0xLjQK',
        mime_type: 'application/pdf',
        filename: 'release-notes.pdf',
      },
    ],
    status: 'scheduled',
    createdAt: '2026-12-23T06:30:00.000Z',
    postedAt: null,
    alarm: {
      id: 'alarm-demo-1',
      postId: 'demo-post-1',
      targetMezonUserId: 'user-luc-001',
      alarmTime: '09:30',
      scheduledDate: null,
      repeatDays: [1, 3, 5],
      timezone: 'Asia/Ho_Chi_Minh',
      isEnabled: true,
      lastTriggeredAt: null,
    },
    duplicateOf: null,
  },
  {
    id: 'demo-post-2',
    mezonMessageId: 'mezon-msg-10002',
    mezonChannelId: 'channel-announcements',
    authorMezonId: 'user-an-002',
    authorName: 'An Nguyen',
    rawContent:
      'Thông báo ra mắt Mezon → X Sync! 🚀🔥\nHỗ trợ đồng bộ bài viết & hình ảnh từ Mezon sang X nhanh chóng #MezonBot #NCC+',
    finalContent:
      'Thông báo ra mắt Mezon → X Sync! 🚀🔥\nXem chi tiết tính năng mới tại link đính kèm bên dưới 👇',
    contentHash: 'a1b2c3d4e5f60001',
    isDuplicate: true,
    duplicateOfId: 'demo-post-1',
    includeUrl: true,
    customUrl: 'https://mezon.ai/share?post=demo-post-2&ref=x_sync',
    attachments: [
      {
        url: makeSvgDataUrl('Duplicate Check', 'Soft Dedup Warning Demo', '#d97706'),
        mime_type: 'image/svg+xml',
        filename: 'duplicate-warning-demo.svg',
      },
    ],
    status: 'pending',
    createdAt: '2026-12-23T07:10:00.000Z',
    postedAt: null,
    alarm: null,
    duplicateOf: {
      id: 'demo-post-1',
      authorName: 'Luc Huynh',
      rawContent: 'Thông báo ra mắt Mezon → X Sync!',
      createdAt: '2026-12-23T06:30:00.000Z',
    },
  },
  {
    id: 'demo-post-3',
    mezonMessageId: 'mezon-msg-10003',
    mezonChannelId: 'channel-marketing',
    authorMezonId: 'user-phu-003',
    authorName: 'Phu Tran',
    rawContent:
      'Đây là một bài viết mẫu dài hơn 280 ký tự dùng để kiểm thử cảnh báo vượt quá giới hạn ký tự trên X (Twitter). Khi người dùng nhập hoặc dán đoạn nội dung dài từ Mezon, hệ thống sẽ tự động đếm chính xác số ký tự Unicode/emoji và hiển thị cảnh báo màu vàng giúp người đăng biên tập lại ngắn gọn hơn trước khi bấm Đăng lên X qua Web Intent.',
    finalContent:
      'Đây là một bài viết mẫu dài hơn 280 ký tự dùng để kiểm thử cảnh báo vượt quá giới hạn ký tự trên X (Twitter). Khi người dùng nhập hoặc dán đoạn nội dung dài từ Mezon, hệ thống sẽ tự động đếm chính xác số ký tự Unicode/emoji và hiển thị cảnh báo màu vàng giúp người đăng biên tập lại ngắn gọn hơn trước khi bấm Đăng lên X qua Web Intent.',
    contentHash: 'a1b2c3d4e5f60003',
    isDuplicate: false,
    duplicateOfId: null,
    includeUrl: false,
    customUrl: null,
    attachments: [],
    status: 'posted',
    createdAt: '2026-12-22T14:00:00.000Z',
    postedAt: '2026-12-22T15:05:00.000Z',
    alarm: {
      id: 'alarm-demo-3',
      postId: 'demo-post-3',
      targetMezonUserId: 'user-phu-003',
      alarmTime: '20:00',
      scheduledDate: '2026-12-22',
      repeatDays: [],
      timezone: 'Asia/Ho_Chi_Minh',
      isEnabled: false,
      lastTriggeredAt: '2026-12-22T13:00:00.000Z',
    },
    duplicateOf: null,
  },
];

const mockStore = new Map<string, Post>(
  INITIAL_MOCK_POSTS.map((item) => [item.id, structuredClone(item)]),
);

export function isMockPostId(id: string): boolean {
  return mockStore.has(id);
}

export function listMockPosts(): Post[] {
  return Array.from(mockStore.values()).map((item) => structuredClone(item));
}

export function getMockPostById(id: string): Post {
  const found = mockStore.get(id);
  if (!found) {
    throw new Error(`Không tìm thấy bài viết mẫu "${id}".`);
  }
  return structuredClone(found);
}

export function updateMockPost(id: string, payload: UpdatePostPayload): Post {
  const current = mockStore.get(id);
  if (!current) {
    throw new Error(`Không tìm thấy bài viết mẫu "${id}".`);
  }

  const next: Post = structuredClone(current);
  if (payload.final_content !== undefined) {
    next.finalContent = payload.final_content;
  }
  if (payload.include_url !== undefined) {
    next.includeUrl = payload.include_url;
  }
  if (payload.custom_url !== undefined) {
    next.customUrl = payload.custom_url;
  }
  if (payload.status !== undefined) {
    next.status = payload.status;
    if (payload.status === 'posted') {
      next.postedAt = new Date().toISOString();
      if (next.alarm?.isEnabled) {
        next.alarm.isEnabled = false;
      }
    }
  }

  mockStore.set(id, next);
  return structuredClone(next);
}

export function upsertMockPostAlarm(id: string, payload: UpsertAlarmPayload): PostAlarm {
  const current = mockStore.get(id);
  if (!current) {
    throw new Error(`Không tìm thấy bài viết mẫu "${id}".`);
  }

  const repeatDays = [...new Set(payload.repeat_days ?? [])].sort((a, b) => a - b);
  const isEnabled = payload.is_enabled ?? true;
  if (isEnabled && repeatDays.length === 0 && !payload.scheduled_date) {
    throw new Error(
      'Báo thức đang bật phải có scheduled_date hoặc ít nhất 1 ngày trong repeat_days',
    );
  }

  const nextAlarm: PostAlarm = {
    id: current.alarm?.id ?? `alarm-${id}`,
    postId: id,
    targetMezonUserId: payload.target_mezon_user_id?.trim() || current.authorMezonId,
    alarmTime: payload.alarm_time,
    scheduledDate: payload.scheduled_date ?? null,
    repeatDays,
    timezone: payload.timezone || 'Asia/Ho_Chi_Minh',
    isEnabled,
    lastTriggeredAt: current.alarm?.lastTriggeredAt ?? null,
  };

  const nextPost: Post = structuredClone(current);
  nextPost.alarm = nextAlarm;
  if (isEnabled && nextPost.status === 'pending') {
    nextPost.status = 'scheduled';
  } else if (!isEnabled && nextPost.status === 'scheduled') {
    nextPost.status = 'pending';
  }
  mockStore.set(id, nextPost);

  return structuredClone(nextAlarm);
}
