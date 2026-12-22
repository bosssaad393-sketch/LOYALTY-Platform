// The day range for Reports and HR: Bahrain days, newest last, never in the future, at most 62 days.
const DAY = 86_400_000;
const key = (ms: number) => new Date(ms + 3 * 3_600_000).toISOString().slice(0, 10);

export function rangeOf(from: string | null, to: string | null, defaultDays: number, now = Date.now()): { from: string; to: string } {
  const today = key(now);
  let b = to && to <= today ? to : today;
  let a = from ?? key(Date.parse(`${b}T12:00:00Z`) - (defaultDays - 1) * DAY);
  if (a > b) [a, b] = [b, a];
  const min = key(Date.parse(`${b}T12:00:00Z`) - 61 * DAY);
  return { from: a < min ? min : a, to: b };
}
