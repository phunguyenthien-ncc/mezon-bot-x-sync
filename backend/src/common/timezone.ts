export interface ZonedNow {
  hhmm: string;
  dateStr: string;
  dayOfWeek: number; // 0 = Sun, 1 = Mon, ..., 6 = Sat
  minuteKey: string; // YYYY-MM-DD HH:mm
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getZonedNow(date: Date, timeZone: string): ZonedNow {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '';

  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour') === '24' ? '00' : get('hour');
  const minute = get('minute');
  const weekday = get('weekday');

  const dateStr = `${year}-${month}-${day}`;
  const hhmm = `${hour}:${minute}`;

  return {
    hhmm,
    dateStr,
    dayOfWeek: WEEKDAY_MAP[weekday] ?? 0,
    minuteKey: `${dateStr} ${hhmm}`,
  };
}

export function isSameMinuteInTimezone(a: Date, b: Date, timeZone: string): boolean {
  return getZonedNow(a, timeZone).minuteKey === getZonedNow(b, timeZone).minuteKey;
}
