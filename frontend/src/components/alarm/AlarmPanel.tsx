import { AlarmClock, Check, Loader2, Save, UserCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '../../api/client';
import type { PostAlarm, UpsertAlarmPayload } from '../../types/post';

interface MezonUserOption {
  id: string;
  name: string;
}

const CUSTOM_USER_OPTION = '__custom__';

const WEEKDAYS: Array<{ value: number; label: string }> = [
  { value: 1, label: 'T2' },
  { value: 2, label: 'T3' },
  { value: 3, label: 'T4' },
  { value: 4, label: 'T5' },
  { value: 5, label: 'T6' },
  { value: 6, label: 'T7' },
  { value: 0, label: 'CN' },
];

type AlarmMode = 'once' | 'repeat';

function getTodayDateString(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

function normalizeDateOnly(value: string | null | undefined): string {
  if (!value) return getTodayDateString();
  return value.slice(0, 10);
}

interface AlarmPanelProps {
  alarm: PostAlarm | null;
  authorMezonId: string;
  authorName: string;
  onSave: (payload: UpsertAlarmPayload) => Promise<void>;
  disabled?: boolean;
}

export function AlarmPanel({
  alarm,
  authorMezonId,
  authorName,
  onSave,
  disabled = false,
}: AlarmPanelProps) {
  const initialRepeatDays = Array.isArray(alarm?.repeatDays) ? alarm.repeatDays : [];
  const initialMode: AlarmMode = initialRepeatDays.length > 0 ? 'repeat' : 'once';

  const [isEnabled, setIsEnabled] = useState<boolean>(alarm?.isEnabled ?? false);
  const [alarmTime, setAlarmTime] = useState<string>(alarm?.alarmTime ?? '09:00');
  const [mode, setMode] = useState<AlarmMode>(initialMode);
  const [scheduledDate, setScheduledDate] = useState<string>(
    normalizeDateOnly(alarm?.scheduledDate),
  );
  const [repeatDays, setRepeatDays] = useState<number[]>(initialRepeatDays);
  const [targetUserId, setTargetUserId] = useState<string>(
    alarm?.targetMezonUserId ?? authorMezonId,
  );
  const [knownUsers, setKnownUsers] = useState<MezonUserOption[]>([]);
  const [useCustomUserId, setUseCustomUserId] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiClient.listContacts().catch(() => []),
      apiClient.listPosts({ limit: 100 }).catch(() => ({ items: [] })),
    ]).then(([contacts, res]) => {
      if (cancelled) return;
      const byId = new Map<string, string>();
      for (const contact of contacts) {
        if (contact.mezonUserId && !byId.has(contact.mezonUserId)) {
          byId.set(contact.mezonUserId, contact.username || contact.mezonUserId);
        }
      }
      for (const item of res.items ?? []) {
        if (item.authorMezonId && !byId.has(item.authorMezonId)) {
          byId.set(item.authorMezonId, item.authorName || item.authorMezonId);
        }
      }
      setKnownUsers(
        Array.from(byId.entries())
          .map(([id, name]) => ({ id, name }))
          .sort((a, b) => a.name.localeCompare(b.name, 'vi')),
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const userOptions = useMemo<MezonUserOption[]>(() => {
    const byId = new Map<string, string>();
    byId.set(authorMezonId, authorName);
    for (const user of knownUsers) {
      if (!byId.has(user.id)) byId.set(user.id, user.name);
    }
    return Array.from(byId.entries()).map(([id, name]) => ({ id, name }));
  }, [authorMezonId, authorName, knownUsers]);

  const isTargetInList = userOptions.some((u) => u.id === targetUserId);
  const selectValue = useCustomUserId || !isTargetInList ? CUSTOM_USER_OPTION : targetUserId;

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (disabled) setIsEnabled(false);
  }, [disabled]);

  useEffect(() => {
    if (!alarm) {
      setIsEnabled(false);
      setAlarmTime('09:00');
      setMode('once');
      setScheduledDate(getTodayDateString());
      setRepeatDays([]);
      setTargetUserId(authorMezonId);
      return;
    }
    const nextRepeat = Array.isArray(alarm.repeatDays) ? alarm.repeatDays : [];
    setIsEnabled(alarm.isEnabled);
    setAlarmTime(alarm.alarmTime);
    setMode(nextRepeat.length > 0 ? 'repeat' : 'once');
    setScheduledDate(normalizeDateOnly(alarm.scheduledDate));
    setRepeatDays(nextRepeat);
    setTargetUserId(alarm.targetMezonUserId || authorMezonId);
  }, [alarm, authorMezonId]);

  const toggleDay = (day: number) => {
    setRepeatDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedNotice(false);

    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(alarmTime)) {
      setErrorMsg('Giờ báo thức phải đúng định dạng HH:mm (vd: 09:30).');
      return;
    }
    if (isEnabled && mode === 'once' && !scheduledDate) {
      setErrorMsg('Vui lòng chọn ngày nhắc cho báo thức 1 lần.');
      return;
    }
    if (isEnabled && mode === 'repeat' && repeatDays.length === 0) {
      setErrorMsg('Vui lòng chọn ít nhất 1 thứ trong tuần (T2–CN).');
      return;
    }

    const payload: UpsertAlarmPayload = {
      alarm_time: alarmTime,
      scheduled_date: mode === 'once' ? scheduledDate || null : null,
      repeat_days: mode === 'repeat' ? repeatDays : [],
      target_mezon_user_id: targetUserId.trim() || authorMezonId,
      timezone: 'Asia/Ho_Chi_Minh',
      is_enabled: isEnabled,
    };

    try {
      setSaving(true);
      await onSave(payload);
      setSavedNotice(true);
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu cài đặt báo thức.');
    } finally {
      setSaving(false);
    }
  };

  const targetDisplayName =
    userOptions.find((u) => u.id === targetUserId)?.name || targetUserId || authorName;

  const repeatLabel = WEEKDAYS.filter((d) => repeatDays.includes(d.value))
    .map((d) => d.label)
    .join(', ');

  return (
    <section className="card">
      <form onSubmit={handleSubmit} className="alarm-form">
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="section-title">
              <AlarmClock size={15} />
              Lịch nhắc Mezon
            </h2>
            <p className="section-subtitle">
              {disabled
                ? 'Đã tắt vì bài viết ở trạng thái kết thúc.'
                : isEnabled
                  ? `Nhắc @${targetDisplayName} lúc ${alarmTime} (${
                      mode === 'once' ? scheduledDate || 'chưa chọn ngày' : repeatLabel || 'chưa chọn thứ'
                    })`
                  : 'Bật để bot tag nhắc bạn đúng giờ trên Mezon.'}
            </p>
          </div>

          <label className="switch" title={isEnabled ? 'Đang bật báo thức' : 'Đang tắt báo thức'}>
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              disabled={disabled || saving}
              aria-label="Bật hoặc tắt báo thức"
            />
            <span className="switch-slider" />
          </label>
        </div>

        {!disabled && (isEnabled || Boolean(alarm?.isEnabled)) && (
          <>
            <div className="form-field">
              <label className="field-label" htmlFor="alarm-time-input">
                Giờ nhắc (HH:mm · giờ VN)
              </label>
              <input
                id="alarm-time-input"
                type="time"
                className="input"
                value={alarmTime}
                onChange={(e) => setAlarmTime(e.target.value)}
                disabled={saving}
                required
              />
            </div>

            <div className="form-field">
              <span className="field-label">Tần suất</span>
              <div className="segmented" role="radiogroup" aria-label="Chế độ báo thức">
                <button
                  type="button"
                  className={`segmented-btn${mode === 'once' ? ' active' : ''}`}
                  onClick={() => setMode('once')}
                  disabled={saving}
                >
                  1 lần
                </button>
                <button
                  type="button"
                  className={`segmented-btn${mode === 'repeat' ? ' active' : ''}`}
                  onClick={() => setMode('repeat')}
                  disabled={saving}
                >
                  Lặp T2–CN
                </button>
              </div>
            </div>

            {mode === 'once' ? (
              <div className="form-field">
                <label className="field-label" htmlFor="alarm-date-input">
                  Ngày nhắc
                </label>
                <input
                  id="alarm-date-input"
                  type="date"
                  className="input"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  disabled={saving}
                />
              </div>
            ) : (
              <div className="form-field">
                <span className="field-label">Các thứ lặp lại</span>
                <div className="weekday-grid">
                  {WEEKDAYS.map((day) => {
                    const selected = repeatDays.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        className={`weekday-chip${selected ? ' selected' : ''}`}
                        onClick={() => toggleDay(day.value)}
                        disabled={saving}
                        aria-pressed={selected}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="form-field">
              <div className="field-label-row">
                <label className="field-label" htmlFor="alarm-target-select">
                  <UserCheck size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
                  Người được tag
                </label>
                {(targetUserId !== authorMezonId || useCustomUserId) && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setUseCustomUserId(false);
                      setTargetUserId(authorMezonId);
                    }}
                  >
                    Mặc định
                  </button>
                )}
              </div>

              <select
                id="alarm-target-select"
                className="select"
                value={selectValue}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === CUSTOM_USER_OPTION) {
                    setUseCustomUserId(true);
                  } else {
                    setUseCustomUserId(false);
                    setTargetUserId(next);
                  }
                }}
                disabled={saving}
              >
                {userOptions.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                    {user.id === authorMezonId ? ' (Người đăng)' : ''}
                  </option>
                ))}
                <option value={CUSTOM_USER_OPTION}>Nhập Mezon User ID khác...</option>
              </select>

              {selectValue === CUSTOM_USER_OPTION && (
                <input
                  id="alarm-target-user"
                  type="text"
                  className="input"
                  value={targetUserId}
                  onChange={(e) => setTargetUserId(e.target.value)}
                  placeholder="Dán Mezon User ID cần tag..."
                  disabled={saving}
                  style={{ marginTop: 4 }}
                />
              )}
            </div>

            {errorMsg && (
              <div className="alert alert-danger" style={{ marginTop: 0 }} role="alert">
                <span>{errorMsg}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-full" disabled={saving}>
              {saving ? (
                <Loader2 size={14} className="spin" />
              ) : savedNotice ? (
                <Check size={14} />
              ) : (
                <Save size={14} />
              )}
              {saving ? 'Đang lưu...' : savedNotice ? 'Đã lưu báo thức' : 'Lưu báo thức'}
            </button>
          </>
        )}
      </form>
    </section>
  );
}
