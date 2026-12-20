/**
 * Returns current date ("YYYY-MM-DD") and time ("HH:mm") in Asia/Dhaka (UTC+6),
 * independent of the host server's local timezone.
 */
export function getDhakaNow(): {
  date: string;
  time: string;
  readable: string;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(new Date());
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '00';

  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  let hour = pick('hour');
  if (hour === '24') hour = '00';
  const minute = pick('minute');

  const date = `${year}-${month}-${day}`;
  const time = `${hour}:${minute}`;
  return {
    date,
    time,
    readable: `${date} ${time} (Asia/Dhaka, UTC+6)`,
  };
}

/**
 * Returns true if a slot's date/startTime has already passed in Asia/Dhaka time.
 */
export function isSlotInPast(date: string, startTime: string): boolean {
  const now = getDhakaNow();
  if (date < now.date) return true;
  if (date > now.date) return false;
  return startTime <= now.time;
}
