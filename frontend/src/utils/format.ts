import type { PostAlarm, PostStatus } from '../types/post';

export const STATUS_LABELS: Record<PostStatus, string> = {
  pending: 'Chờ đăng',
  scheduled: 'Đã hẹn giờ',
  posted: 'Đã đăng',
  ignored: 'Bỏ qua',
};

const WEEKDAY_LABELS: Record<number, string> = {
  0: 'CN',
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
};

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatAlarmSchedule(alarm: PostAlarm): string {
  const repeatDays = Array.isArray(alarm.repeatDays)
    ? alarm.repeatDays.filter((day): day is number => typeof day === 'number')
    : [];

  if (repeatDays.length > 0) {
    const labels = repeatDays.map((day) => WEEKDAY_LABELS[day] ?? String(day)).join(', ');
    return `${alarm.alarmTime} · ${labels}`;
  }

  if (alarm.scheduledDate) {
    const datePart = alarm.scheduledDate.slice(0, 10);
    const [year, month, day] = datePart.split('-');
    if (year && month && day) {
      return `${alarm.alarmTime} · ${day}/${month}/${year}`;
    }
    return `${alarm.alarmTime} · ${datePart}`;
  }

  return alarm.alarmTime;
}
