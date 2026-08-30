/**
 * How a photo deadline is written for a household.
 *
 * The upkeep window is configurable on the server (90 days normally, minutes
 * while testing), so a formatter that only ever prints a DATE is wrong at one
 * end or the other: with a two-hour window every token reads "due by 29 Aug"
 * and nothing appears to change until it has already lapsed.
 *
 * So the unit follows the distance. Inside two days the deadline is a
 * countdown, because that is what someone can still act on; beyond that it is
 * a calendar date, because "due in 63 days" is not how anyone plans.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Parse a timestamp as Postgres actually hands it over.
 *
 * The token functions are called through db.execute, so their timestamps reach
 * the app raw -- `2026-08-29 12:59:42.911+00` -- with a space instead of `T`
 * and a two-digit offset. Node's V8 accepts that; HERMES DOES NOT, and returns
 * Invalid Date. On the phone this showed as "Next photo due" followed by
 * nothing, which is worse than a wrong date: the household is told a deadline
 * exists and not what it is.
 *
 * Normalised here rather than at the call sites so a new screen reading a token
 * timestamp cannot reintroduce it.
 */
export function parseServerDate(value: string): number {
  if (!value) return NaN;
  const iso = value
    .replace(' ', 'T')
    // `+00` -> `+00:00`; a bare offset without minutes is not valid ISO 8601.
    .replace(/([+-]\d{2})$/, '$1:00');
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : new Date(value).getTime();
}

/** "in 1h 45m", "in 12 min", "in 9 days", "7 Sep 2026", "overdue". */
export function formatDeadline(iso: string, now: number = Date.now()): string {
  const at = parseServerDate(iso);
  if (!Number.isFinite(at)) return '';

  const left = at - now;
  if (left <= 0) return 'overdue';

  if (left < HOUR) return `in ${Math.max(1, Math.round(left / MINUTE))} min`;

  if (left < 2 * DAY) {
    const h = Math.floor(left / HOUR);
    const m = Math.round((left % HOUR) / MINUTE);
    return m ? `in ${h}h ${m}m` : `in ${h}h`;
  }

  if (left < 14 * DAY) return `in ${Math.round(left / DAY)} days`;

  return new Date(at).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** True when a deadline is close enough that the bell should raise it. */
export function isDueSoon(iso: string | null, windowMins: number, now: number = Date.now()): boolean {
  if (!iso) return false;
  const at = parseServerDate(iso);
  if (!Number.isFinite(at)) return false;

  // A quarter of the upkeep window, so the warning scales with the rule rather
  // than being a fixed 14 days: on a two-hour test window a fixed threshold
  // would flag every token from the moment it was approved, and the bell would
  // never be quiet enough to mean anything.
  const lead = Math.min(14 * DAY, Math.max(5 * MINUTE, (windowMins * MINUTE) / 4));
  return at - now <= lead;
}
