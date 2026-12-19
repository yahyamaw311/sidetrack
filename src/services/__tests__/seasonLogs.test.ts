import { seasonLogDate, unwatchedAired } from '../seasonLogs';
import { Episode } from '../../types';

const now = new Date(2026, 5, 15, 9, 0);
const ep = (id: number, air_date: string) => ({ id, air_date }) as Episode;

describe('unwatchedAired', () => {
  it('keeps aired, unlogged episodes: today counts, tomorrow and unknown dates do not', () => {
    const episodes = [ep(1, '2026-06-01'), ep(2, '2026-06-08'), ep(3, '2026-06-15'), ep(4, '2026-06-16'), ep(5, '')];
    expect(unwatchedAired(episodes, id => id === 1, now).map(e => e.id)).toEqual([2, 3]);
  });
});

describe('seasonLogDate', () => {
  it('keeps watch order when logging everything now', () => {
    const dates = [2, 1, 0].map(fromLast => seasonLogDate('2020-01-01', 'now', now, fromLast));
    expect([...dates].sort()).toEqual(dates);
    expect(dates[2]).toBe(now.toISOString());
  });
  it('uses the local day an episode aired', () => {
    const d = new Date(seasonLogDate('2011-04-17', 'aired', now, 0));
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2011, 3, 17]);
  });
  it('never dates a log in the future or before 1970 for lack of a date', () => {
    expect(seasonLogDate('2026-06-15', 'aired', now, 0)).toBe(now.toISOString());
    expect(seasonLogDate(undefined, 'aired', now, 0)).toBe(now.toISOString());
  });
});
