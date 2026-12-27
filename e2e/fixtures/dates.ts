/** Dates as the application writes them in these tests, which run in en-US and UTC. */

const format = (options: Intl.DateTimeFormatOptions, date: Date) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(date);

/** A day of a month counted from the current one; day 0 is the last of the month before. */
export function dayOfMonth(day: number, monthsAhead = 0): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsAhead, day));
}

export const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** "Saturday, August 1", as hour inputs are named. */
export const fullDay = (date: Date) =>
  format({ weekday: "long", month: "long", day: "numeric" }, date);

/** "Sat, Aug 1". */
export const shortDay = (date: Date) =>
  format({ weekday: "short", month: "short", day: "numeric" }, date);

/** "August 2026". */
export const monthName = (date: Date) => format({ month: "long", year: "numeric" }, date);

export function isoWeek(date: Date): number {
  // An ISO week belongs to the year of its Thursday.
  const thursday = new Date(date);
  thursday.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7) + 3);
  const days = (thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 86_400_000;
  return Math.floor(days / 7) + 1;
}
