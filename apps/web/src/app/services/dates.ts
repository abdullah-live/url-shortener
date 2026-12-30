// The date field works with local time, such as "2027-01-31T18:00". The API needs UTC.

export const toUtc = (localValue: string): string => new Date(localValue).toISOString();

export function toLocalValue(utc: string): string {
  const date = new Date(utc);
  const two = (part: number) => String(part).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  return `${day}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The last days up to today. Statistics use UTC days, the same for everyone. */
export function lastDays(days: number): { from: string; to: string } {
  const day = (time: number) => new Date(time).toISOString().slice(0, 10);
  return { from: day(Date.now() - (days - 1) * 24 * 60 * 60 * 1000), to: day(Date.now()) };
}
