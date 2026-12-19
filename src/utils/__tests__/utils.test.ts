import { formatAirDate, formatRuntime, formatShortDate, formatShowYears, joinMeta, yearOf } from '../format';
import { appendUnique } from '../lists';

const now = new Date(2026, 5, 15);

describe('format', () => {
  it('shows the year only for other years, and nothing for unknown dates', () => {
    expect(formatShortDate(new Date(2026, 3, 4, 12).toISOString(), now)).toBe('Apr 4');
    expect(formatShortDate(new Date(2024, 3, 4, 12).toISOString(), now)).toBe('Apr 4, 2024');
    for (const bad of [undefined, '', 'nope', '1970-01-01T00:00:00.000Z']) expect(formatShortDate(bad, now)).toBe('');
  });
  it('keeps the calendar day of TMDB dates in every time zone', () => {
    expect(formatAirDate('2008-01-20')).toBe('Jan 20, 2008');
    expect(formatAirDate('')).toBe('');
    expect(formatAirDate(null)).toBe('');
  });
  it('formats runtimes and treats 0 as unknown', () => {
    expect([0, undefined, 45, 120, 135].map(formatRuntime)).toEqual([null, null, '45m', '2h', '2h 15m']);
  });
  it('describes show years by status', () => {
    expect(formatShowYears('2008-01-20', '2013-09-29', 'Ended')).toBe('2008–2013');
    expect(formatShowYears('2022-01-01', '2022-03-01', 'Canceled')).toBe('2022');
    expect(formatShowYears('2022-01-01', undefined, 'Returning Series')).toBe('2022–Present');
    expect(formatShowYears('', undefined, 'Planned')).toBeNull();
  });
  it('joins only the parts that exist', () => {
    expect(joinMeta(yearOf(''), '45m', false, undefined, 'Planned')).toBe('45m · Planned');
  });
});

describe('appendUnique', () => {
  it('drops items repeated across pages', () => {
    const key = (n: { id: number }) => String(n.id);
    expect(appendUnique([{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 3 }, { id: 3 }], key).map(n => n.id)).toEqual([1, 2, 3]);
  });
});
