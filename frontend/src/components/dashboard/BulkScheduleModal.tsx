import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../api/client';
import type { Post, SocialPlatform } from '../../types/post';

const DEFAULT_BULK_TIME_SLOTS = ['07:00', '09:00', '11:00', '14:00', '17:00', '20:00'];

function getDefaultBulkStartDate(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function computeBulkSlotDates(count: number, startDate: string, timeSlots: string[]): Date[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate);
  if (!match || count <= 0 || timeSlots.length === 0) return [];
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const sortedSlots = [...new Set(timeSlots)].sort();
  const nowMs = Date.now();
  const result: Date[] = [];
  const maxDays = Math.ceil(count / sortedSlots.length) + 7;

  for (let dayOffset = 0; dayOffset < maxDays && result.length < count; dayOffset += 1) {
    for (const slot of sortedSlots) {
      const [h, m] = slot.split(':').map(Number);
      const candidate = new Date(year, month - 1, day + dayOffset, h, m, 0, 0);
      if (candidate.getTime() >= nowMs - 60_000) {
        result.push(candidate);
        if (result.length >= count) break;
      }
    }
  }
  return result;
}

interface BulkScheduleModalProps {
  open: boolean;
  posts: Post[];
  submitting: boolean;
  onClose: () => void;
  onError: (message: string) => void;
  onSubmit: (payload: {
    post_ids: string[];
    platforms: SocialPlatform[];
    start_date: string;
    time_slots: string[];
    timezone_offset_minutes: number;
  }) => Promise<void>;
}

export function BulkScheduleModal({
  open,
  posts,
  submitting,
  onClose,
  onError,
  onSubmit,
}: BulkScheduleModalProps) {
  const [platforms, setPlatforms] = useState<SocialPlatform[]>(['facebook', 'threads']);
  const [startDate, setStartDate] = useState<string>(() => getDefaultBulkStartDate());
  const [availableSlots, setAvailableSlots] = useState<string[]>(DEFAULT_BULK_TIME_SLOTS);
  const [selectedSlots, setSelectedSlots] = useState<string[]>(['09:00', '14:00', '20:00']);
  const [customSlotInput, setCustomSlotInput] = useState<string>('08:30');

  useEffect(() => {
    if (!open) return;
    setStartDate(getDefaultBulkStartDate());
    void apiClient
      .listFixedAlarms()
      .then((alarms) => {
        const alarmTimes = alarms
          .filter((a) => a.isEnabled && /^\d{2}:\d{2}$/.test(a.alarmTime))
          .map((a) => a.alarmTime);
        if (alarmTimes.length > 0) {
          setAvailableSlots((prev) => [...new Set([...prev, ...alarmTimes])].sort());
        }
      })
      .catch(() => undefined);
  }, [open]);

  const previewDates = useMemo(
    () => computeBulkSlotDates(posts.length, startDate, selectedSlots),
    [posts.length, startDate, selectedSlots],
  );

  if (!open) return null;

  const togglePlatform = (platform: SocialPlatform) => {
    setPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform],
    );
  };

  const toggleSlot = (slot: string) => {
    setSelectedSlots((prev) =>
      prev.includes(slot) ? prev.filter((s) => s !== slot) : [...prev, slot].sort(),
    );
  };

  const handleAddCustomSlot = () => {
    const trimmed = customSlotInput.trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) {
      onError('Khung giờ không hợp lệ (định dạng HH:mm).');
      return;
    }
    setAvailableSlots((prev) => [...new Set([...prev, trimmed])].sort());
    setSelectedSlots((prev) => [...new Set([...prev, trimmed])].sort());
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (posts.length === 0) return;
    if (platforms.length === 0) {
      onError('Vui lòng chọn ít nhất 1 nền tảng (Facebook hoặc Threads).');
      return;
    }
    if (selectedSlots.length === 0) {
      onError('Vui lòng chọn ít nhất 1 khung giờ đăng.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      onError('Ngày bắt đầu không hợp lệ.');
      return;
    }
    void onSubmit({
      post_ids: posts.map((p) => p.id),
      platforms,
      start_date: startDate,
      time_slots: selectedSlots,
      timezone_offset_minutes: new Date().getTimezoneOffset(),
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-schedule-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <h2 id="bulk-schedule-title" style={{ margin: '0 0 6px', fontSize: 18 }}>
          Duyệt &amp; Hẹn giờ đăng hàng loạt ({posts.length} bài)
        </h2>
        <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-muted)' }}>
          Hệ thống sẽ xếp lịch lần lượt theo thứ tự danh sách từ trên xuống dưới.
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Nền tảng đích</div>
            <div style={{ display: 'flex', gap: 14 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={platforms.includes('facebook')}
                  onChange={() => togglePlatform('facebook')}
                  disabled={submitting}
                />
                Facebook Page
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={platforms.includes('threads')}
                  onChange={() => togglePlatform('threads')}
                  disabled={submitting}
                />
                Threads
              </label>
            </div>
          </div>

          <div>
            <label
              htmlFor="bulk-start-date"
              style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}
            >
              Ngày bắt đầu
            </label>
            <input
              id="bulk-start-date"
              type="date"
              className="input"
              value={startDate}
              min={getDefaultBulkStartDate()}
              onChange={(e) => setStartDate(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
              Chọn khung giờ đăng ({selectedSlots.length} khung giờ)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {availableSlots.map((slot) => {
                const active = selectedSlots.includes(slot);
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => toggleSlot(slot)}
                    disabled={submitting}
                    className={active ? 'btn btn-accent' : 'btn'}
                    style={{
                      padding: '6px 12px',
                      fontSize: 13,
                      fontWeight: active ? 600 : 500,
                      minWidth: 68,
                    }}
                  >
                    {slot}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="time"
                className="input"
                aria-label="Khung giờ tùy chỉnh"
                value={customSlotInput}
                onChange={(e) => setCustomSlotInput(e.target.value)}
                disabled={submitting}
                style={{ width: 130 }}
              />
              <button
                type="button"
                className="btn"
                onClick={handleAddCustomSlot}
                disabled={submitting}
              >
                + Thêm khung giờ
              </button>
            </div>
          </div>

          {previewDates.length > 0 ? (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--surface-muted)',
                fontSize: 12,
                color: 'var(--text-muted)',
                maxHeight: 160,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {posts.map((post, idx) => {
                const dt = previewDates[idx];
                if (!dt) return null;
                return (
                  <div key={post.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      Bài {idx + 1} ({post.authorName})
                    </span>
                    <strong style={{ flexShrink: 0, color: 'var(--text)' }}>
                      {dt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ·{' '}
                      {dt.toLocaleDateString('vi-VN')}
                    </strong>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--danger, #dc2626)' }}>
              Vui lòng chọn ít nhất 1 khung giờ để xem lịch đăng dự kiến.
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
            <button type="button" className="btn" onClick={onClose} disabled={submitting}>
              Hủy
            </button>
            <button
              type="submit"
              className="btn btn-accent"
              disabled={
                submitting ||
                platforms.length === 0 ||
                selectedSlots.length === 0 ||
                previewDates.length === 0
              }
            >
              {submitting ? 'Đang xếp lịch...' : `Xếp lịch ${posts.length} bài`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
