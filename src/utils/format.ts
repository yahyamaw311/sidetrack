/** Display formatting shared by every screen. Pure and safe on bad input. */

/** "Dec 1", or "Dec 1, 2025" when it isn't this year. Empty for missing/unknown dates. */
export const formatShortDate = (iso: string | undefined, now: Date = new Date()): string => {
  const time = iso ? Date.parse(iso) : NaN;
  // 0 is the "unknown date" placeholder given to old entries without one.
  if (Number.isNaN(time) || time === 0) return '';
  const date = new Date(time);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
};

/**
 * A TMDB calendar date ("2008-01-20" -> "Jan 20, 2008"). Built from its parts:
 * parsing the string gives midnight UTC, which is the day before in the Americas.
 */
export const formatAirDate = (date: string | undefined | null): string => {
  const [y, m, d] = (date ?? '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

/** "Dec 19, 2026", or "Sat, December 19, 2026" when long. Always with the year. */
export const formatFullDate = (value: string | Date, long = false): string =>
  new Date(value).toLocaleDateString('en-US', long
    ? { weekday: 'short', year: 'numeric', month: 'long', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' });

/** 135 -> "2h 15m", 45 -> "45m", 0/undefined -> null (TMDB uses 0 for "unknown"). */
export const formatRuntime = (mins: number | null | undefined): string | null => {
  if (!mins || mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
};

/** Year of a TMDB date string ("2024-06-15" -> "2024"), or null. */
export const yearOf = (date: string | undefined | null): string | null => date?.split('-')[0] || null;

/** Join the parts that exist with a middle dot. */
export const joinMeta = (...parts: Array<string | null | undefined | false>): string =>
  parts.filter(Boolean).join(' · ');

/** "2008–2013", "2022–Present", or a single year. `status` is TMDB's show status. */
export const formatShowYears = (first?: string, last?: string, status?: string): string | null => {
  const start = yearOf(first);
  if (!start) return null;
  if (status === 'Ended' || status === 'Canceled') {
    const end = yearOf(last);
    return end && end !== start ? `${start}–${end}` : start;
  }
  return `${start}–Present`;
};
