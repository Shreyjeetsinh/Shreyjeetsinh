const day = 86_400_000;
export const toDay = (time: number | Date) => new Date(time).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) => toDay(Date.parse(date) + n * day);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / day);
/** The Monday of that date's week. */
export const weekStart = (date: string) => addDays(date, -((new Date(date).getUTCDay() + 6) % 7));
